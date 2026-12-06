CREATE TABLE login_ip_attempts (
  ip_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, window_start)
);

CREATE INDEX login_ip_attempts_window_idx ON login_ip_attempts(window_start);
