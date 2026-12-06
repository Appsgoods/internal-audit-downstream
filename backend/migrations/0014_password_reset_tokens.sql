CREATE TABLE password_reset_tokens (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES users(id),
  token_hash TEXT NOT NULL UNIQUE,
  expires_at TEXT NOT NULL,
  used_at TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX password_reset_tokens_user_idx ON password_reset_tokens(user_id, used_at);
CREATE INDEX password_reset_tokens_expiry_idx ON password_reset_tokens(expires_at);

CREATE TABLE password_reset_attempts (
  ip_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, window_start)
);
CREATE INDEX password_reset_attempts_window_idx ON password_reset_attempts(window_start);
