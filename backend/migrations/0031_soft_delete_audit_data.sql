-- Fase 4: soft-delete data audit (jangan hard-delete oleh Admin).
ALTER TABLE audit_documents ADD COLUMN deleted_at TEXT;
ALTER TABLE audit_documents ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE audit_documents ADD COLUMN deleted_reason TEXT;

ALTER TABLE signature_documents ADD COLUMN deleted_at TEXT;
ALTER TABLE signature_documents ADD COLUMN deleted_by TEXT REFERENCES users(id);
ALTER TABLE signature_documents ADD COLUMN deleted_reason TEXT;

CREATE INDEX IF NOT EXISTS audit_documents_deleted_idx ON audit_documents(deleted_at, created_at);
CREATE INDEX IF NOT EXISTS signature_documents_deleted_idx ON signature_documents(deleted_at, created_at);
