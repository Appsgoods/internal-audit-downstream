-- Perbaikan kolaborasi laporan: draft signer, notifikasi TTD tertarget,
-- dan soft-delete tabel naratif.
ALTER TABLE audit_reports ADD COLUMN signers_draft_json TEXT;
ALTER TABLE notifications ADD COLUMN signature_id TEXT;
ALTER TABLE report_narrative_tables ADD COLUMN deleted_at TEXT;
ALTER TABLE report_narrative_tables ADD COLUMN deleted_by TEXT REFERENCES users(id);

CREATE INDEX IF NOT EXISTS notifications_signature_idx ON notifications(signature_id);
