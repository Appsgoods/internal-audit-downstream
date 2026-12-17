-- Langkah 2: pendukung peran Manajemen (read-only).
-- Role tersimpan tetap 'Auditor' untuk kompatibilitas CHECK lama, dan
-- access_mode='readonly' menandainya sebagai Manajemen: middleware auth
-- menolak semua mutasi darinya kecuali tindakan personal (profil,
-- password, presence, notifikasi dibaca, saved views). Kolom baru murni
-- aditif sehingga aman tanpa rebuild tabel users di D1.
ALTER TABLE users ADD COLUMN access_mode TEXT NOT NULL DEFAULT 'normal'
  CHECK (access_mode IN ('normal', 'readonly'));
