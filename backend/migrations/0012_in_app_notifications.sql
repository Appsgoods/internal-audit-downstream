CREATE TABLE notifications (
  id TEXT PRIMARY KEY,
  recipient_user_id TEXT NOT NULL REFERENCES users(id),
  actor_user_id TEXT REFERENCES users(id),
  finding_id TEXT REFERENCES findings(id),
  action_plan_id TEXT REFERENCES action_plans(id),
  type TEXT NOT NULL,
  title TEXT NOT NULL,
  message TEXT NOT NULL,
  created_at TEXT NOT NULL,
  read_at TEXT
);

CREATE INDEX notifications_recipient_created_idx
  ON notifications(recipient_user_id, created_at DESC);
CREATE INDEX notifications_unread_idx
  ON notifications(recipient_user_id, read_at, created_at DESC);
