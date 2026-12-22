-- Alur TTD berurutan + tautan notifikasi yang langsung mengarah ke target.
ALTER TABLE document_signatures ADD COLUMN sign_order INTEGER NOT NULL DEFAULT 1;
ALTER TABLE notifications ADD COLUMN link TEXT;

CREATE INDEX IF NOT EXISTS document_signatures_entity_order_idx
  ON document_signatures(entity_type, entity_id, document_version, sign_order);
