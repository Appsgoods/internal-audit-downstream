-- Fleksibilitas tata letak TTD per slot: lebar kolom, ukuran gambar, perataan.
ALTER TABLE report_format_signature_slots ADD COLUMN column_span INTEGER NOT NULL DEFAULT 4;
ALTER TABLE report_format_signature_slots ADD COLUMN signature_width_mm INTEGER NOT NULL DEFAULT 40;
ALTER TABLE report_format_signature_slots ADD COLUMN signature_height_mm INTEGER NOT NULL DEFAULT 25;
ALTER TABLE report_format_signature_slots ADD COLUMN alignment TEXT NOT NULL DEFAULT 'center';
