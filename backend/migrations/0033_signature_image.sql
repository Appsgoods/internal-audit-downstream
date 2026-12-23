-- Fase 5 lanjutan: gambar tanda tangan pada TTD terpusat (snapshot R2).
ALTER TABLE document_signatures ADD COLUMN signature_key TEXT;
ALTER TABLE document_signatures ADD COLUMN signature_content_type TEXT;
