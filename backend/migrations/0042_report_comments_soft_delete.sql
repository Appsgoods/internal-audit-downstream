-- Soft-delete komentar laporan.
ALTER TABLE report_comments ADD COLUMN deleted_at TEXT;
ALTER TABLE report_comments ADD COLUMN deleted_by TEXT REFERENCES users(id);
