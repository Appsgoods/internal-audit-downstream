ALTER TABLE users
ADD COLUMN approval_status TEXT NOT NULL DEFAULT 'approved'
CHECK (approval_status IN ('pending', 'approved'));

CREATE INDEX users_approval_status_idx ON users(approval_status, is_active, is_deleted);

CREATE TABLE registration_ip_attempts (
  ip_hash TEXT NOT NULL,
  window_start INTEGER NOT NULL,
  request_count INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (ip_hash, window_start)
);
CREATE INDEX registration_ip_attempts_window_idx ON registration_ip_attempts(window_start);
