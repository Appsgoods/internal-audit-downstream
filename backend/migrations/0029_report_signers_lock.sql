-- Fase 2: kunci daftar penandatangan laporan setelah ditetapkan.
ALTER TABLE audit_reports ADD COLUMN signers_locked INTEGER NOT NULL DEFAULT 0;
