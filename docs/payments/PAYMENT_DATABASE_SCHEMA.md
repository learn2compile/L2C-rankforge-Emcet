# Payment database plan

Proposed only. None of these migrations exists yet and none has been run. They continue the numbering after `007_practice_engine.sql` (numbers are provisional and shift if other work ships first), are additive, and never edit an applied migration.

## Reconciliation with what already exists

| Spec table | Existing | Plan |
|---|---|---|
| users, sessions, user_roles, audit_logs | Yes (001, 006) | Reuse. `audit_logs` gets an immutability trigger in 012. |
| xp_transactions | `xp_events` (002) | Unrelated to payments; unchanged. |
| subscription_plans, plan entitlements | No | 008 |
| payment_orders, payment_transactions | No | 009 |
| payment_webhook_events, payment_events (ledger), payment_outbox | No | 010 |
| subscriptions, subscription_entitlements | No | 008 |
| payment_refunds, payment_disputes, invoices | No | 011 |

Existing id types: `users.id` is UUID. All new payment ids are UUID (`gen_random_uuid()`), matching the spec.

## Migration 008: plans, subscriptions, entitlements

```sql
CREATE TABLE subscription_plans (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  code VARCHAR(40) NOT NULL UNIQUE,                       -- e.g. PREMIUM_TILL_EXAM_2027 (names to be approved)
  name VARCHAR(80) NOT NULL,
  description TEXT,
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0), -- paise
  currency CHAR(3) NOT NULL DEFAULT 'INR' CHECK (currency IN ('INR')),
  billing_interval VARCHAR(12) NOT NULL CHECK (billing_interval IN ('one_time','monthly','quarterly','yearly')),
  duration_days INTEGER CHECK (duration_days > 0),        -- fixed passes use this; renewing plans use billing_interval
  price_version INTEGER NOT NULL DEFAULT 1,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE plan_entitlements (
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  entitlement_code VARCHAR(40) NOT NULL,
  PRIMARY KEY (plan_id, entitlement_code)
);
CREATE TABLE subscriptions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  payment_order_id UUID UNIQUE,                           -- FK added in 009; UNIQUE = one subscription per paid order
  status VARCHAR(12) NOT NULL CHECK (status IN ('PENDING','ACTIVE','PAST_DUE','PAUSED','CANCELLED','EXPIRED','SUSPENDED')),
  provider VARCHAR(20), provider_subscription_id VARCHAR(64),
  started_at TIMESTAMPTZ, current_period_start TIMESTAMPTZ, current_period_end TIMESTAMPTZ,
  cancel_at_period_end BOOLEAN NOT NULL DEFAULT FALSE, cancelled_at TIMESTAMPTZ, ended_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX subscriptions_user_status_idx ON subscriptions(user_id, status, current_period_end);
CREATE TABLE subscription_entitlements (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id UUID NOT NULL REFERENCES subscriptions(id),
  user_id UUID NOT NULL REFERENCES users(id),
  entitlement_code VARCHAR(40) NOT NULL,
  starts_at TIMESTAMPTZ NOT NULL, ends_at TIMESTAMPTZ NOT NULL,
  status VARCHAR(10) NOT NULL CHECK (status IN ('ACTIVE','REVOKED','EXPIRED')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CHECK (ends_at > starts_at)
);
CREATE INDEX entitlements_lookup_idx ON subscription_entitlements(user_id, entitlement_code, ends_at) WHERE status = 'ACTIVE';
```
Buying again while active extends from the current period end instead of overlapping. Plan prices and codes are seeded only after you approve them; no price is invented here.

## Migration 009: orders and transactions

```sql
CREATE SEQUENCE payment_order_number_seq;
CREATE TABLE payment_orders (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  order_number VARCHAR(24) NOT NULL UNIQUE DEFAULT ('RF-' || lpad(nextval('payment_order_number_seq')::text, 6, '0')),
  user_id UUID NOT NULL REFERENCES users(id),
  plan_id UUID NOT NULL REFERENCES subscription_plans(id),
  provider VARCHAR(20) NOT NULL, provider_order_id VARCHAR(64),
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0),
  tax_amount_minor BIGINT NOT NULL DEFAULT 0 CHECK (tax_amount_minor >= 0),
  discount_minor BIGINT NOT NULL DEFAULT 0 CHECK (discount_minor >= 0),
  final_amount_minor BIGINT NOT NULL CHECK (final_amount_minor >= 0),
  currency CHAR(3) NOT NULL CHECK (currency IN ('INR')),
  status VARCHAR(10) NOT NULL CHECK (status IN ('CREATED','PENDING','PAID','FAILED','EXPIRED','CANCELLED')),
  idempotency_key VARCHAR(80) NOT NULL, request_hash CHAR(64) NOT NULL,
  plan_snapshot JSONB NOT NULL,                         -- plan code, name, price_version, interval, entitlements at order time
  refunded_minor BIGINT NOT NULL DEFAULT 0 CHECK (refunded_minor >= 0),
  fulfilled_at TIMESTAMPTZ,
  needs_reconciliation BOOLEAN NOT NULL DEFAULT FALSE, reconciliation_reason VARCHAR(40),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), expires_at TIMESTAMPTZ NOT NULL,
  CHECK (final_amount_minor = amount_minor - discount_minor + tax_amount_minor),
  CHECK (refunded_minor <= final_amount_minor),
  UNIQUE (user_id, idempotency_key)
);
CREATE UNIQUE INDEX payment_orders_provider_order_uq ON payment_orders(provider, provider_order_id) WHERE provider_order_id IS NOT NULL;
CREATE INDEX payment_orders_user_created_idx ON payment_orders(user_id, created_at DESC);
CREATE INDEX payment_orders_open_idx ON payment_orders(status, created_at) WHERE status IN ('CREATED','PENDING');
ALTER TABLE subscriptions ADD FOREIGN KEY (payment_order_id) REFERENCES payment_orders(id);

CREATE TABLE payment_transactions (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_order_id UUID NOT NULL REFERENCES payment_orders(id),
  user_id UUID NOT NULL REFERENCES users(id),
  provider VARCHAR(20) NOT NULL, provider_payment_id VARCHAR(64) NOT NULL,
  payment_method VARCHAR(20),
  status VARCHAR(20) NOT NULL CHECK (status IN ('CREATED','PENDING','AUTHORIZED','CAPTURED','FAILED','CANCELLED','EXPIRED','REFUND_PENDING','PARTIALLY_REFUNDED','REFUNDED','DISPUTED')),
  provider_status VARCHAR(30),                          -- raw provider value, kept for debugging
  amount_minor BIGINT NOT NULL CHECK (amount_minor >= 0), currency CHAR(3) NOT NULL,
  failure_code VARCHAR(60), failure_message_safe VARCHAR(200),
  authorized_at TIMESTAMPTZ, captured_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (provider, provider_payment_id)
);
```
One order can have several transactions (failed attempts, then a success), as Razorpay allows multiple attempts per order. Student access is always `WHERE id = $1 AND user_id = $2`.

## Migration 010: webhook inbox, ledger, outbox

```sql
CREATE TABLE payment_webhook_events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  provider VARCHAR(20) NOT NULL, provider_event_id VARCHAR(80) NOT NULL, event_type VARCHAR(60) NOT NULL,
  payload JSONB NOT NULL,                               -- only what processing needs; never card data
  signature_verified BOOLEAN NOT NULL,
  processing_status VARCHAR(12) NOT NULL DEFAULT 'RECEIVED' CHECK (processing_status IN ('RECEIVED','PROCESSING','PROCESSED','RETRY','DEAD_LETTER','IGNORED')),
  attempt_count INTEGER NOT NULL DEFAULT 0, last_error_code VARCHAR(60), next_retry_at TIMESTAMPTZ,
  received_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), processed_at TIMESTAMPTZ,
  UNIQUE (provider, provider_event_id)
);
CREATE INDEX webhook_events_due_idx ON payment_webhook_events(next_retry_at) WHERE processing_status IN ('RECEIVED','RETRY');

CREATE TABLE payment_events (                           -- append-only financial ledger of status changes
  id BIGSERIAL PRIMARY KEY, event_type VARCHAR(40) NOT NULL,
  payment_order_id UUID REFERENCES payment_orders(id), payment_transaction_id UUID REFERENCES payment_transactions(id),
  amount_minor BIGINT, currency CHAR(3), provider_reference VARCHAR(80),
  source VARCHAR(20) NOT NULL CHECK (source IN ('checkout','webhook','reconciliation','admin','system')),
  actor_user_id UUID REFERENCES users(id), correlation_id VARCHAR(64), metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  occurred_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE TABLE payment_outbox (
  id BIGSERIAL PRIMARY KEY, event_type VARCHAR(40) NOT NULL, aggregate_id UUID NOT NULL, payload JSONB NOT NULL,
  status VARCHAR(10) NOT NULL DEFAULT 'PENDING' CHECK (status IN ('PENDING','SENT','FAILED')),
  attempt_count INTEGER NOT NULL DEFAULT 0, created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(), processed_at TIMESTAMPTZ
);
```
`payment_events` is a status and audit ledger, not a double-entry accounting ledger. If you need accounting-grade books, that is a separate design with your accountant (spec 10.3).

## Migration 011: refunds, disputes, invoices

`payment_refunds` (provider_refund_id unique, amount_minor > 0, status PENDING/PROCESSED/FAILED, idempotency_key unique, requested_by, approved_by with `CHECK (approved_by IS NULL OR approved_by <> requested_by)`), `payment_disputes` (provider_dispute_id unique, status, reason_code, amount_minor, opened_at, response_due_at, resolved_at), `invoices` (invoice_number unique, subtotal, tax, total). Invoice columns wait for the accountant. Refund rows are never deleted. The refundable-balance rule is enforced inside a transaction that locks the order row.

## Migration 012: integrity and least privilege

- Trigger that raises on `UPDATE` or `DELETE` for `payment_events`, `audit_logs` and `payment_refunds` deletes.
- Role setup script (not a migration, run by the database owner): `rankforge_migrator` (DDL), `rankforge_app` (DML on needed tables only, no superuser, no `CREATE`), `rankforge_readonly` (reporting). The app's `DATABASE_URL` uses `rankforge_app`; `npm run db:migrate` uses the migrator URL. Tests check that the app role cannot alter a table or update the ledger.
- `SET statement_timeout` on the app role.

## Indexes and checks to test

Duplicate idempotency key, duplicate provider order, duplicate provider payment, duplicate webhook event, a second subscription for one order, a negative amount, `final = amount - discount + tax`, refund above balance under concurrency, and ledger update or delete refused. Each has a test in the P2 to P6 phases.
