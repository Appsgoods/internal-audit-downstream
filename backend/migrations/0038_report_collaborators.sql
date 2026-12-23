-- Langkah 2: collaborator per report (editor/commenter/viewer).
CREATE TABLE IF NOT EXISTS report_collaborators (
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  user_id TEXT NOT NULL REFERENCES users(id),
  access_role TEXT NOT NULL DEFAULT 'viewer',
  invited_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  PRIMARY KEY (report_id, user_id)
);
CREATE INDEX IF NOT EXISTS report_collaborators_user_idx
  ON report_collaborators(user_id, access_role);
