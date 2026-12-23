-- Langkah 4: komentar pada teks laporan (anchor), thread, resolve, mention.
CREATE TABLE IF NOT EXISTS report_comments (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  parent_id TEXT REFERENCES report_comments(id),
  author_id TEXT NOT NULL REFERENCES users(id),
  body TEXT NOT NULL,
  anchor_id TEXT,
  quoted_text TEXT,
  mentions_json TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  resolved_by TEXT REFERENCES users(id),
  resolved_at TEXT,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS report_comments_report_idx
  ON report_comments(report_id, status, created_at);
CREATE INDEX IF NOT EXISTS report_comments_parent_idx
  ON report_comments(parent_id);
