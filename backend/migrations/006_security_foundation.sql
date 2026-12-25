-- 006: security foundation (additive and backward compatible).
-- Sessions gain revocation and device metadata. Roles and an audit log are introduced.

ALTER TABLE sessions ADD COLUMN IF NOT EXISTS revoked_at TIMESTAMPTZ;
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS user_agent VARCHAR(255);
ALTER TABLE sessions ADD COLUMN IF NOT EXISTS ip_address VARCHAR(64);
CREATE INDEX IF NOT EXISTS sessions_active_user_idx ON sessions(user_id, expires_at) WHERE revoked_at IS NULL;

-- Every user is a student implicitly. Only elevated roles are stored here.
CREATE TABLE IF NOT EXISTS user_roles (
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role VARCHAR(32) NOT NULL CHECK (role IN ('admin', 'content_editor', 'support')),
  granted_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  granted_by UUID REFERENCES users(id) ON DELETE SET NULL,
  PRIMARY KEY (user_id, role)
);

-- Append-only record of sensitive actions. Never store passwords, tokens or OTPs in metadata.
CREATE TABLE IF NOT EXISTS audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  action VARCHAR(64) NOT NULL,
  target_type VARCHAR(40),
  target_id VARCHAR(64),
  request_id VARCHAR(64),
  metadata JSONB NOT NULL DEFAULT '{}'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS audit_logs_actor_created_idx ON audit_logs(actor_user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS audit_logs_action_created_idx ON audit_logs(action, created_at DESC);
