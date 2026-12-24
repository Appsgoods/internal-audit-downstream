-- Kategori temuan pada draft editor (sumber tunggal terbaru menggantikan
-- payload findings_json lama). Baris kartu temuan menampilkan kategori ini.
ALTER TABLE report_finding_drafts ADD COLUMN kategori TEXT;
