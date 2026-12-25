-- Records every sign-in attempt so account takeover attempts can be seen and investigated.
-- No raw email addresses or passwords are stored for unknown accounts: only a hash of the email.
CREATE TABLE IF NOT EXISTS login_events (
  id BIGSERIAL PRIMARY KEY,
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  identifier_hash TEXT,
  method TEXT NOT NULL CHECK (method IN ('password','phone_otp','google')),
  outcome TEXT NOT NULL CHECK (outcome IN ('success','invalid_credentials','email_not_verified','account_disabled','invalid_otp','oauth_refused')),
  ip_address TEXT,
  user_agent TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS login_events_user_created_idx ON login_events(user_id, created_at DESC);
CREATE INDEX IF NOT EXISTS login_events_identifier_created_idx ON login_events(identifier_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS login_events_created_idx ON login_events(created_at);
