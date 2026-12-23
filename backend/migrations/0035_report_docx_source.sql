-- Upload Laporan Audit Word (.docx): metadata sumber, file asli di R2,
-- dan penanda idempotensi finalisasi ke findings.
ALTER TABLE audit_reports ADD COLUMN source TEXT NOT NULL DEFAULT 'manual';
ALTER TABLE audit_reports ADD COLUMN parser_version TEXT;
ALTER TABLE audit_reports ADD COLUMN parse_warnings_json TEXT;
ALTER TABLE audit_reports ADD COLUMN source_file_id TEXT;

CREATE TABLE IF NOT EXISTS report_source_files (
  id TEXT PRIMARY KEY,
  report_id TEXT NOT NULL REFERENCES audit_reports(id),
  file_name TEXT NOT NULL,
  content_type TEXT,
  size_bytes INTEGER NOT NULL,
  sha256 TEXT NOT NULL,
  r2_key TEXT NOT NULL UNIQUE,
  uploaded_by TEXT NOT NULL REFERENCES users(id),
  created_at TEXT NOT NULL,
  deleted_at TEXT,
  deleted_by TEXT REFERENCES users(id)
);
CREATE INDEX IF NOT EXISTS report_source_files_report_idx ON report_source_files(report_id, created_at DESC);
CREATE INDEX IF NOT EXISTS report_source_files_hash_idx ON report_source_files(sha256);

ALTER TABLE findings ADD COLUMN source_report_id TEXT;
ALTER TABLE findings ADD COLUMN source_finding_key TEXT;
CREATE UNIQUE INDEX IF NOT EXISTS findings_source_report_uidx
  ON findings(source_report_id, source_finding_key)
  WHERE source_report_id IS NOT NULL;
