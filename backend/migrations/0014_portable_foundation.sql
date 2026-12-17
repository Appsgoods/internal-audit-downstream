-- Langkah 1 (portabel): master data generik yang bisa diedit Admin
-- (cabang, departemen, jabatan, area audit, kategori temuan, tingkat
-- risiko, status temuan, status followup) + penanda data demo/fiktif
-- pada temuan dan pengguna demo. Setup wizard, mode demo portofolio,
-- dan profil auditor memakai app_settings (key: setup, demo_mode,
-- auditor_profile) sehingga tidak perlu tabel konfigurasi baru.
CREATE TABLE master_items (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  nama TEXT NOT NULL,
  kode TEXT,
  deskripsi TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX master_items_kind_idx ON master_items(kind, is_active, sort_order, nama);
CREATE UNIQUE INDEX master_items_kind_nama_idx ON master_items(kind, nama COLLATE NOCASE);

ALTER TABLE findings ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
CREATE INDEX findings_demo_idx ON findings(is_demo);
ALTER TABLE users ADD COLUMN is_demo INTEGER NOT NULL DEFAULT 0;
