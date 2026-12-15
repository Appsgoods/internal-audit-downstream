# Import Temuan Massal — Cara Pakai & Cara Tes

Import massal adalah cara utama menambah temuan: unggah satu file Excel/CSV berisi banyak temuan, periksa preview-nya, lalu klik **Import**.
Form tambah temuan manual di halaman **Daftar Temuan** tetap berfungsi seperti sebelumnya untuk temuan satuan.

## Siapa yang bisa import?

Hanya **Auditor** dan **Super Admin** (role `Admin` pada sistem). Pengguna PIC tidak melihat menu ini dan akan ditolak server (403).

## Prasyarat

- Backend sudah mendukung `POST /api/findings/import` dan migrasi database `0009_import_fields.sql` sudah diterapkan.
- File yang diunggah: `.xlsx` atau `.csv`, ukuran maksimal **10 MB**.

## Cara pakai

1. Buka menu **Temuan → Import Temuan** di sidebar, atau tombol **Import Temuan** di halaman Daftar Temuan.
2. Klik **Download Template** untuk mendapatkan file `template-import-temuan.xlsx` dengan format yang persis benar (sheet `Database 31082026` + sheet `Petunjuk`). Gunakan file ini sebagai acuan kolom.
3. Isi data pada template. Baris header **tidak harus baris 1** — sistem otomatis mencari baris yang mengandung kolom **"No. dan Judul Temuan Audit"** (pada template baris ke-4). Isi data mulai baris setelah header.
4. **Tarik & letakkan** file ke area drag-drop, atau klik **Pilih File**.
5. Periksa **preview 10 baris pertama** dan tabel **mapping kolom** (kolom Excel → kolom database → wajib/opsional). Kolom wajib yang tidak terdeteksi ditandai dengan peringatan.
6. Klik **Import** dan tunggu proses selesai.
7. Lihat ringkasan di bawah: **Baru**, **Di-update**, dan **Gagal**.

## Format kolom

Template mengikuti format file asli (27 kolom: No, Team Leader, Pembuat Issue, Tanggal, Bulan, Tahun, No.Laporan Audit, Urutan, Nama PT/Entity, Quartal, No. dan Judul Temuan Audit, Penyebab, Dampak Resiko, Urutan 2, Resiko Temuan (H/M/L), Nilai Temuan (Rp), Rekomendasi Audit dan Tindakan Perbaikan, Due Date, IA Follow Up (on Progress/Done), Departemen yang Bertanggung Jawab, PIC Yang Bertanggung Jawab, Respond Update dari Manajemen dan Estimasi Penyelesaian, Today, Melebihi Due Date(hari), Tanggal Done, Tipe Risiko, Kategori Risiko). Kolom No, Team Leader, Pembuat Issue, Bulan, Tahun, Quartal, Urutan 2, Melebihi Due Date(hari), dan Kategori Risiko **diabaikan** server.

| Kolom Excel | Kolom Database | Wajib | Keterangan |
|---|---|---|---|
| No.Laporan Audit | `findings.no_laporan` | Ya | Kunci dedup bagian 1 |
| Urutan | `findings.urutan` | Tidak | Kunci dedup bagian 2 (bukan "Urutan 2") |
| Nama PT/Entity | `findings.nama_pt` | Ya* | |
| No. dan Judul Temuan Audit | `findings.judul` | Ya | Isi judul temuan di kolom ini |
| Penyebab | `findings.faktor_penyebab` | Tidak | |
| Dampak Resiko | `findings.indikasi_risiko` | Tidak | Teks dampak — bukan kolom level resiko |
| Resiko Temuan (H/M/L) | `findings.risk_level` | Ya | Isi `H`, `M`, `L`, atau High/Medium/Low |
| Nilai Temuan (Rp) | `findings.nilai_temuan` | Tidak | Angka, boleh format `Rp 1.500.000`. Kosong = 0 |
| Rekomendasi Audit dan Tindakan Perbaikan (Kesepakatan dengan Auditee saat Closing Audit) | `findings.rekomendasi` (+ action plan) | Tidak | Menjadi isi action plan pertama temuan |
| Due Date | `action_plans.target_tanggal` | Tidak | `YYYY-MM-DD`, `DD/MM/YYYY`, atau `27 Jul 2026`. **Kosong → target diisi dari kolom Today, lalu Tanggal, lalu tanggal import (dengan peringatan)** |
| IA Follow Up (on Progress/Done) | `findings.follow_up_status` (+ status temuan) | Tidak | Kosong/`Progress` = temuan **Open**, action plan `Belum Jalan` (menunggu tindak lanjut & verifikasi normal). **`Done` = temuan langsung Closed** dan action plan `Terverifikasi` |
| Departemen yang Bertanggung Jawab | `findings.department` | Tidak | |
| PIC Yang Bertanggung Jawab | `findings.pic_name` | Tidak | Nama PIC (label jabatan seperti "Manager Produksi & Marketing" ikut tersimpan apa adanya). Jika cocok dengan pengguna PIC aktif, action plan tertugaskan kepadanya; jika tidak, tertugaskan sementara ke pengimpor (muncul sebagai peringatan) |
| Respond Update dari Manajemen dan Estimasi Penyelesaian | `findings.management_response` | Tidak | |
| Tanggal Done | `findings.done_date` | Tidak | `YYYY-MM-DD` atau `DD/MM/YYYY` |
| Tanggal | `findings.tanggal_audit` | Tidak | Tanggal audit, mis. `27 Jul 2026`. Periode temuan diturunkan dari tanggal ini |
| Tipe Risiko | `findings.tipe_risiko` | Tidak | Mis. `Risiko Operasional` / `Risiko Keuangan`. Tak dikenal → `Operasional` + peringatan |
| Today | `action_plans.target_tanggal` (fallback) | Tidak | Dipakai sebagai target tanggal hanya bila Due Date kosong |

\* Nama PT wajib diisi per baris.

## Aturan penting

- **Satu file = satu transaksi.** Semua baris divalidasi terlebih dahulu. Jika ada satu baris saja yang tidak valid, **seluruh file ditolak** (Baru: 0, Di-update: 0) dan semua kesalahan ditampilkan sekaligus — perbaiki file memakai tombol **Download Hasil Gagal (Excel)**, lalu import ulang file yang sudah diperbaiki.
- **Dedup (anti-duplikat):** temuan dikenali dari kombinasi **No. Laporan + Urutan + Judul** (huruf besar/kecil dan spasi di tepi diabaikan). Bila sudah ada, hanya field follow-up-nya yang diperbarui (IA Follow Up, Respond Update, Tanggal Done, Departemen, PIC) — data inti tidak ditimpa dan **tidak dibuat duplikat**. Bila belum ada, temuan baru dibuat beserta 1 action plan dari kolom Rekomendasi dan Due Date.
- **Status dari IA Follow Up:** baris `Done` menghasilkan temuan **Closed** dengan action plan **Terverifikasi** (berlaku juga saat re-upload: temuan existing yang barisnya kini Done akan ditutup). Baris `Progress`/kosong menghasilkan temuan **Open** dengan action plan `Belum Jalan` — status temuan existing tidak diubah oleh baris Progress, jadi alur tindak lanjut PIC → verifikasi auditor tetap berjalan normal.
- Baris yang No. Laporan **dan** Judulnya sama-sama kosong dilewati (baris kosong/catatan/footer).
- **Gagal** pada ringkasan adalah jumlah **baris unik** yang gagal validasi. Tabel baris gagal mengelompokkan semua alasan per baris.

## Cara tes dengan file contoh (224 baris)

1. Login sebagai **Auditor** atau **Super Admin (Admin)**.
2. (Opsional) Buka **Daftar Temuan** dan catat jumlah temuan saat ini.
3. Buka **Temuan → Import Temuan**, unggah **file contoh berisi 224 baris** (drag-drop atau Pilih File). Periksa preview: baris header terdeteksi pada baris yang benar dan mapping kolomnya lengkap.
4. Klik **Import**. Hasil yang benar:
   - **Baru: 224, Di-update: 0, Gagal: 0**
   - Jumlah temuan di Daftar Temuan bertambah 224.
5. Tanpa mengubah file apa pun, **upload file yang sama persis sekali lagi** dan klik **Import**. Hasil yang benar:
   - **Baru: 0, Di-update: 224, Gagal: 0**
   - Jumlah temuan di Daftar Temuan **tetap sama — bukan 448**. Ini membuktikan dedup bekerja: 224 baris yang sama dikenali sebagai temuan yang sudah ada dan hanya follow-up-nya yang diperbarui.
6. Verifikasi tambahan (opsional): halaman **Audit Log** menampilkan entri `IMPORT_FINDINGS` dengan ringkasan `224 dibuat` pada upload pertama dan `224 diperbarui` pada upload kedua.

### Jika hasil tes tidak sesuai

- **Baru: 0 dan Gagal > 0:** ada baris tidak valid menurut aturan di atas. Unduh hasil gagal (Excel), perbaiki baris pada tabelnya, lalu ulangi dari langkah 3.
- **Baris header tidak ditemukan:** pastikan file memuat kolom "No. dan Judul Temuan Audit" pada baris header (gunakan template), atau unggah sebagai `.xlsx`/`.csv` asli (bukan file yang di-rename ekstensinya).
- **Muncul peringatan PIC:** nama PIC pada file belum terdaftar sebagai pengguna PIC aktif — import tetap berhasil, tetapi daftarkan PIC tersebut (Admin → Pengaturan) bila ingin action plan langsung tertugaskan kepadanya pada import berikutnya.
