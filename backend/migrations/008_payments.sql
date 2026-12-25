-- 008: payments, Premium passes and entitlements.
-- Money is stored as integer paise. Only the server decides prices, payment status and access.
-- Refunds, disputes and invoices are intentionally NOT here yet; they ship in a later migration.

CREATE TABLE IF NOT EXISTS subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE CHECK (code ~ '^[A-Z0-9_]{3,40}$'),
  name VARCHAR(80) NOT NULL,
  description VARCHAR(400),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR')),
  duration_days INTEGER NOT NULL CHECK (duration_days BETWEEN 1 AND 800),
  price_version INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT FALSE,           -- plans start inactive until someone approves the price
  sort_order SMALLINT NOT NULL DEFAULT 0,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS plan_entitlements (
  plan_id UUID NOT NULL REFERENCES subscription_plans(id) ON DELETE CASCADE,
  entitlement_code VARCHAR(40) NOT NULL CHECK (entitlement_code ~ '^[A-Z0-9_]{3,40}$'),
  PRIMARY KEY (plan_id, entitlement_code)
);

CREATE SEQUENCE IF NOT EXISTS payment_order_number_seq;

CREATE TABLE IF NOT EXISTS payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(24) NOT NULL UNIQUE DEFAULT ('RF-' || lpad(nextval('payment_order_number_seq')::text, 6, '0')),
  user_id UUID NOT NULL REFERENCES users(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  provider VARCHAR(20) NOT NULL,
  provider_order_id VARCHAR(64),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  tax_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount_minor >= 0),
  discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  final_amount_minor BIGINT NOT NULL CHECK (final_amount_minor >= 0),
  currency CHAR(3) NOT NULL CHECK (currency IN ('INR')),
  status VARCHAR(10) NOT NULL CHECK (status IN ('CREATED', 'PENDING', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED')),
  idempotency_key VARCHAR(80) NOT NULL,
  request_hash CHAR(64) NOT NULL,
  plan_snapshot JSONB NOT NULL,                       -- plan code, name, price, duration and entitlements as they were at order time
  fulfilled_at TIMESTAMPTZ,
  needs_reconciliation BOOLEAN NOT NULL DEFAULT FALSE,
  reconciliation_reason VARCHAR(40),
  last_checked_at TIMESTAMPTZ,                        -- last time the provider was asked about this order
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL,
  CONSTRAINT payment_orders_amount_consistent CHECK (final_amount_minor = amount_minor - discount_minor + tax_amount_minor),
  CONSTRAINT payment_orders_paid_has_fulfilled CHECK (status <> 'PAID' OR fulfilled_at IS NOT NULL),
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_orders_provider_order_uq ON payment_orders(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS payment_orders_user_created_idx ON payment_orders(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS payment_orders_open_idx ON payment_orders(status, created_at) WHERE status IN ('CREATED', 'PENDING');
CREATE INDEX IF NOT EXISTS payment_orders_review_idx ON payment_orders(created_at) WHERE needs_reconciliation;

CREATE TABLE IF NOT EXISTS payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_order_id UUID NOT NULL REFERENCES payment_orders(id),
  user_id UUID NOT NULL REFERENCES users(id),
  provider VARCHAR(20) NOT NULL,
  provider_payment_id VARCHAR(64) NOT NULL,
  payment_method VARCHAR(20),
  status VARCHAR(12) NOT NULL CHECK (status IN ('PENDING', 'AUTHORIZED', 'CAPTURED', 'FAILED', 'REFUNDED')),
  provider_status VARCHAR(30),                        -- raw provider value, kept for debugging
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  currency CHAR(3) NOT NULL,
  failure_code VARCHAR(60),
  failure_message_safe VARCHAR(200),
  authorized_at TIMESTAMPTZ,
  captured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_payment_id)
);
CREATE INDEX IF NOT EXISTS payment_transactions_order_idx ON payment_transactions(payment_order_id, created_at DESC);

CREATE TABLE IF NOT EXISTS subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  payment_order_id UUID NOT NULL UNIQUE REFERENCES payment_orders(id),   -- UNIQUE: one paid order can create only one subscription
  status VARCHAR(12) NOT NULL CHECK (status IN ('ACTIVE', 'EXPIRED', 'CANCELLED')),
  current_period_start TIMESTAMPTZ NOT NULL,
  current_period_end TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (current_period_end > current_period_start)
);
CREATE INDEX IF NOT EXISTS subscriptions_user_idx ON subscriptions(user_id, current_period_end DESC);

CREATE TABLE IF NOT EXISTS subscription_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id),
  user_id UUID NOT NULL REFERENCES users(id),
  entitlement_code VARCHAR(40) NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL,
  ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'ACTIVE' CHECK (status IN ('ACTIVE', 'REVOKED', 'EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at),
  UNIQUE (subscription_id, entitlement_code)
);
CREATE INDEX IF NOT EXISTS entitlements_lookup_idx ON subscription_entitlements(user_id, entitlement_code, ends_at) WHERE status = 'ACTIVE';

-- Durable inbox for provider webhooks. A row is written before the provider is told "received".
CREATE TABLE IF NOT EXISTS payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(20) NOT NULL,
  provider_event_id VARCHAR(80) NOT NULL,
  event_type VARCHAR(60) NOT NULL,
  payload JSONB NOT NULL,
  processing_status VARCHAR(12) NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN ('RECEIVED', 'PROCESSING', 'PROCESSED', 'RETRY', 'DEAD_LETTER', 'IGNORED')),
  attempt_count INTEGER NOT NULL DEFAULT 0,
  last_error_code VARCHAR(60),
  next_retry_at TIMESTAMPTZ,
  claimed_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  processed_at TIMESTAMPTZ,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX IF NOT EXISTS webhook_events_due_idx ON payment_webhook_events(received_at) WHERE processing_status IN ('RECEIVED', 'RETRY', 'PROCESSING');

-- Append-only history of every financial status change. Rows are never updated or deleted.
CREATE TABLE IF NOT EXISTS payment_events (
  id BIGSERIAL PRIMARY KEY,
  event_type VARCHAR(40) NOT NULL,
  payment_order_id UUID REFERENCES payment_orders(id),
  payment_transaction_id UUID REFERENCES payment_transactions(id),
  user_id UUID REFERENCES users(id),
  amount_minor BIGINT,
  currency CHAR(3),
  provider_reference VARCHAR(80),
  source VARCHAR(16) NOT NULL CHECK (source IN ('checkout', 'webhook', 'status_poll', 'reconciliation', 'system')),
  correlation_id VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS payment_events_order_idx ON payment_events(payment_order_id, occurred_at);

CREATE OR REPLACE FUNCTION payment_events_block_changes() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'payment_events is append-only';
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS payment_events_no_update ON payment_events;
CREATE TRIGGER payment_events_no_update BEFORE UPDATE OR DELETE ON payment_events FOR EACH ROW EXECUTE FUNCTION payment_events_block_changes();
