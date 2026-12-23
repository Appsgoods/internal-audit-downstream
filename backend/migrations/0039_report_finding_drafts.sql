-- Langkah 3: draft temuan terstruktur per report (terpisah dari teks editor).
CREATE TABLE IF NOT EXISTS report_finding_drafts (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  finding_key TEXT NOT NULL,
  finding_id TEXT REFERENCES findings(id),
  sort_order INTEGER NOT NULL DEFAULT 0,
  title TEXT NOT NULL DEFAULT '',
  cause TEXT,
  impact TEXT,
  risk_level TEXT,
  amount REAL NOT NULL DEFAULT 0,
  recommendation TEXT,
  management_response TEXT,
  action_plan TEXT,
  pic_user_id TEXT REFERENCES users(id),
  pic_name TEXT,
  target_date TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  UNIQUE(report_id, finding_key)
);
CREATE INDEX IF NOT EXISTS report_finding_drafts_report_idx
  ON report_finding_drafts(report_id, sort_order);
