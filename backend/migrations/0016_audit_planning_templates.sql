-- Langkah 2: Template Manager, Audit Universe, PKPT, Penugasan +
-- Surat Tugas, Program Audit & Checklist. Semua template awal adalah
-- data yang bisa diedit/dihapus Admin dari panel Template — bukan teks
-- yang tertanam di kode aplikasi.

CREATE TABLE audit_templates (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL,
  nama TEXT NOT NULL,
  deskripsi TEXT,
  konten TEXT NOT NULL,
  is_active INTEGER NOT NULL DEFAULT 1,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX audit_templates_kind_idx ON audit_templates(kind, is_active, sort_order, nama);

CREATE TABLE audit_universe (
  id TEXT PRIMARY KEY,
  nama TEXT NOT NULL,
  area_audit TEXT NOT NULL,
  tingkat_risiko TEXT NOT NULL DEFAULT 'Sedang',
  prioritas TEXT,
  deskripsi TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX audit_universe_area_idx ON audit_universe(area_audit, is_active);

CREATE TABLE audit_pkpt (
  id TEXT PRIMARY KEY,
  tahun INTEGER NOT NULL,
  nama TEXT NOT NULL,
  area_audit TEXT NOT NULL,
  tujuan TEXT,
  ruang_lingkup TEXT,
  jadwal_mulai TEXT,
  jadwal_selesai TEXT,
  penanggung_jawab TEXT,
  status TEXT NOT NULL DEFAULT 'Direncanakan',
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX audit_pkpt_tahun_idx ON audit_pkpt(tahun, status);

CREATE TABLE audit_assignments (
  id TEXT PRIMARY KEY,
  pkpt_id TEXT REFERENCES audit_pkpt(id),
  nomor_surat TEXT NOT NULL,
  judul TEXT NOT NULL,
  area_audit TEXT NOT NULL,
  auditor_id TEXT NOT NULL REFERENCES users(id),
  tanggal_mulai TEXT,
  tanggal_selesai TEXT,
  status TEXT NOT NULL DEFAULT 'Aktif',
  template_id TEXT REFERENCES audit_templates(id),
  surat_tugas_text TEXT,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX audit_assignments_auditor_idx ON audit_assignments(auditor_id, status);

CREATE TABLE audit_programs (
  id TEXT PRIMARY KEY,
  assignment_id TEXT NOT NULL REFERENCES audit_assignments(id),
  template_id TEXT REFERENCES audit_templates(id),
  nama TEXT NOT NULL,
  created_by TEXT REFERENCES users(id),
  created_at TEXT NOT NULL
);
CREATE INDEX audit_programs_assignment_idx ON audit_programs(assignment_id);

CREATE TABLE audit_checklist_items (
  id TEXT PRIMARY KEY,
  program_id TEXT NOT NULL REFERENCES audit_programs(id),
  item_text TEXT NOT NULL,
  is_done INTEGER NOT NULL DEFAULT 0,
  done_by TEXT REFERENCES users(id),
  done_at TEXT,
  sort_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX audit_checklist_program_idx ON audit_checklist_items(program_id, sort_order);

ALTER TABLE findings ADD COLUMN assignment_id TEXT REFERENCES audit_assignments(id);
CREATE INDEX findings_assignment_idx ON findings(assignment_id);

-- Template awal generik (bisa diedit/dihapus Admin). Placeholder memakai
-- format {{kunci}} yang diisi otomatis saat surat tugas dibuat.
INSERT OR IGNORE INTO audit_templates (id, kind, nama, deskripsi, konten, is_active, sort_order, created_by, created_at, updated_at) VALUES
('tpl-seed-ar','program_audit','Program Audit — Piutang Usaha (AR)','Pengujian pengendalian piutang dan umur piutang','Tujuan: memastikan piutang tercatat akurat, tertagih sesuai kebijakan, dan dicadangkan secara memadai.
1. Pahami kebijakan kredit dan batas umur piutang perusahaan.
2. Lakukan aging piutang dan telusuri faktur melewati jatuh tempo.
3. Uji sampel penagihan: bukti kontak, janji bayar, dan tindak lanjutnya.
4. Periksa persetujuan perubahan limit kredit dan termin pembayaran.
5. Uji pencadangan piutang ragu-ragu terhadap realisasi tertagih.
6. Telusuri penerimaan kas setelah akhir periode ke faktur terkait.',1,10,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-sales','program_audit','Program Audit — Penjualan dan Program Sales','Pengujian penjualan, diskon, retur, dan insentif sales','Tujuan: memastikan penjualan tercatat lengkap dan program sales dijalankan sesuai ketentuan.
1. Petakan program sales/insentif yang berjalan beserta kriterianya.
2. Uji sampel perhitungan insentif terhadap kriteria program.
3. Periksa persetujuan diskon khusus dan retur penjualan.
4. Telusuri penjualan tanpa dokumen pendukung yang memadai.
5. Analisis penjualan tidak wajar: lonjakan akhir periode, konsentrasi pelanggan, dan pembatalan berulang.
6. Periksa pemisahan tugas antara sales, gudang, dan penagihan.',1,20,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-payroll','program_audit','Program Audit — Payroll, Kehadiran, dan Lembur','Pengujian gaji, kehadiran, lembur, dan pemutakhiran data karyawan','Tujuan: memastikan payroll akurat, lembur terkendali, dan data karyawan mutakhir.
1. Rekonsiliasi daftar gaji dengan data karyawan aktif.
2. Uji sampel perhitungan gaji dan potongan terhadap komponen yang berhak.
3. Periksa persetujuan lembur dibandingkan sisa anggaran departemen.
4. Analisis anomali lembur: jam berlebih berulang dan lembur di hari libur.
5. Uji mutasi karyawan (masuk, pindah, keluar) ke payroll dan hak akses.
6. Periksa pembayaran gaji manual dan lembur tunai.',1,30,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-inventory','program_audit','Program Audit — Persediaan dan Gudang','Pengujian pencatatan, mutasi, dan opname persediaan','Tujuan: memastikan persediaan ada secara fisik, tercatat akurat, dan dilindungi dari kehilangan.
1. Hadiri/saksikan stock opname dan uji hitung sampel dua arah (system-to-floor dan floor-to-system).
2. Telusuri selisih opname dan tindak lanjut jurnal koreksinya.
3. Uji mutasi antar-gudang dan kelengkapan dokumen pendukungnya.
4. Periksa barang rusak/lambat bergerak dan pencadangannya.
5. Uji cut-off penerimaan dan pengeluaran barang akhir periode.
6. Periksa pemisahan tugas gudang, pencatatan, dan opname.',1,40,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-procurement','program_audit','Program Audit — Pengadaan','Pengujian proses pengadaan dari permintaan sampai penerimaan','Tujuan: memastikan pengadaan kompetitif, sesuai kebutuhan, dan bebas konflik kepentingan.
1. Petakan proses pengadaan dan batas kewenangan persetujuannya.
2. Uji sampel pengadaan: permintaan, perbandingan harga, dan persetujuan.
3. Periksa pemisahan tugas peminta, pembeli, pemeriksa, dan pembayaran.
4. Telusuri pembelian di luar daftar pemasok yang disetujui.
5. Uji penerimaan barang/jasa terhadap spesifikasi dan jumlah tagihan.
6. Periksa pengadaan mendadak dan pemecahan nilai untuk menghindari tender.',1,50,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-gl','program_audit','Program Audit — Jurnal Umum (GL) dan Jurnal Manual','Pengujian jurnal manual, koreksi, dan jurnal akhir periode','Tujuan: memastikan jurnal manual sah, didukung bukti, dan tidak menyembunyikan penyimpangan.
1. Analisis jurnal manual bernilai besar dan di luar jam kerja normal.
2. Telusuri jurnal koreksi berulang pada akun yang sama.
3. Uji sampel jurnal manual ke bukti pendukung dan persetujuannya.
4. Periksa jurnal akhir periode yang dibalik pada periode berikutnya.
5. Analisis akun yang jarang dipakai tetapi bernilai material.
6. Uji rekonsiliasi rekening kunci terhadap buku besar.',1,60,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-assets','program_audit','Program Audit — Aset Tetap','Pengujian perolehan, kapitalisasi, penyusutan, dan pelepasan aset tetap','Tujuan: memastikan aset tetap ada, dimiliki perusahaan, dinilai benar, dan disusutkan sesuai kebijakan.
1. Lakukan inspeksi fisik sampel aset dan telusuri ke daftar aset.
2. Uji kapitalisasi biaya perawatan: mana yang dikapitalisasi dan mana yang dibebankan.
3. Periksa perhitungan penyusutan dan masa manfaat terhadap kebijakan.
4. Telusuri pelepasan/penghapusan aset dan persetujuannya.
5. Periksa aset menganggur dan potensi penurunan nilai.
6. Uji perolehan aset dari pengadaan sampai pencatatan.',1,70,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-surat','surat_tugas','Template Surat Tugas Audit','Surat tugas penugasan audit generik','SURAT TUGAS AUDIT
Nomor: {{nomor_surat}}

Pada hari ini {{tanggal_mulai}}, kami yang bertanda tangan di bawah ini menugaskan pelaksanaan audit sebagai berikut:

Perusahaan: {{perusahaan}}
Judul penugasan: {{judul}}
Area audit: {{area_audit}}
Auditor yang ditugaskan: {{auditor}}
Periode pelaksanaan: {{tanggal_mulai}} s.d. {{tanggal_selesai}}

Kepada auditor yang ditugaskan agar melaksanakan audit sesuai program audit yang berlaku, menjaga kerahasiaan informasi, dan melaporkan hasil temuan beserta rekomendasi selambatnya pada akhir periode penugasan.

Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.',1,10,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-berita','berita_acara','Template Berita Acara Pemeriksaan','Berita acara pembahasan hasil pemeriksaan','BERITA ACARA PEMERIKSAAN

Pada hari {{tanggal}} bertempat di {{perusahaan}}, telah dilaksanakan pembahasan hasil audit atas area {{area_audit}} untuk penugasan {{judul}}.

Auditor: {{auditor}}

Hasil pembahasan dan tindak lanjut yang disepakati dicatat pada temuan audit terkait dalam aplikasi, termasuk kondisi, sebab, akibat, rekomendasi, dan rencana aksi beserta penanggung jawab dan target tanggalnya.

Berita acara ini dibuat untuk menjadi dasar tindak lanjut dan sebagai bukti kesepakatan pembahasan.',1,10,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z'),
('tpl-seed-lha','laporan','Template Laporan Hasil Audit (LHA)','Kerangka laporan hasil audit generik','LAPORAN HASIL AUDIT

Perusahaan: {{perusahaan}}
Judul penugasan: {{judul}}
Area audit: {{area_audit}}
Periode: {{periode}}
Auditor: {{auditor}}

1. Ringkasan eksekutif
Ringkasan singkat mengenai tujuan, ruang lingkup, dan kesimpulan umum audit.

2. Hasil pemeriksaan
{{temuan}}

3. Rekomendasi
{{rekomendasi}}

4. Tanggapan manajemen dan rencana aksi
Tanggapan manajemen, penanggung jawab, dan target tanggal penyelesaian setiap rekomendasi dicatat pada action plan masing-masing temuan.',1,10,NULL,'2026-01-01T00:00:00.000Z','2026-01-01T00:00:00.000Z');
