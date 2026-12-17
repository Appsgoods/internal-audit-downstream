-- Tahap perbaikan P2: kolom Kriteria pada temuan agar 5K lengkap
-- (Kondisi, Kriteria, Sebab, Akibat, Rekomendasi) dapat diisi dan diedit.
ALTER TABLE findings ADD COLUMN kriteria TEXT;
