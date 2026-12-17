-- Format Report resmi (Executive Summary, Audit Report, temuan, tanda tangan).
-- Template report disimpan di app_settings (key report_template) agar bisa
-- diedit Admin; jabatan pengguna dipakai untuk kolom PIC pada tabel Action Plan.
ALTER TABLE users ADD COLUMN jabatan TEXT;
