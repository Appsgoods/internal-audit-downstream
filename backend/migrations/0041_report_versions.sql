-- Langkah 5: riwayat versi laporan. Metadata di D1, konten versi di R2.
CREATE TABLE IF NOT EXISTS report_versions (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  version_no INTEGER NOT NULL,
  label TEXT,
  reason TEXT,
  content_key TEXT NOT NULL,
  content_hash TEXT,
  findings_snapshot TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  UNIQUE(report_id, version_no)
);
CREATE INDEX IF NOT EXISTS report_versions_report_idx
  ON report_versions(report_id, version_no DESC);
