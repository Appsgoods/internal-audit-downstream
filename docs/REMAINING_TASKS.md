# Sisa Task Arsitektural (dipisah per task)

Dokumen ini memecah sisa risiko menjadi task terpisah agar tiap perubahan punya
ruang lingkup, pengujian, dan rollback sendiri. Kerjakan satu per satu; jangan
gabungkan dalam satu deploy.

## 1. Konsolidasi subsistem TTD
- **Masalah:** `signature_documents`/`signature_signers` (isi dokumen + PIN) dan
  `document_signatures` (ledger lintas entitas) berjalan paralel.
- **Lingkup:** pilih satu sumber kebenaran, migrasi data lama, satukan inbox,
  pertahankan endpoint lama (kompatibel) sampai UI selesai.
- **Verifikasi:** e2e buat dokumen → tanda tangan berurutan → kunci → unduh,
  serta TTD temuan/laporan dari ledger.
- **Risiko:** tinggi (menyentuh data tanda tangan existing).

## 2. Invalidasi cache sesi setelah ganti password
- **Masalah:** cache sesi GET 60 dtk dapat menerima token lama setelah password berubah.
- **Lingkup:** cache epoch per user + hapus epoch saat `session_version` naik.
- **Verifikasi:** ganti password → GET dengan token lama harus 401 segera.
- **Risiko:** sedang (auth).

## 3. Parser Word lanjutan
- **Masalah:** gambar hanya dihitung, tabel rumit menjadi teks, auto numbering
  tidak di-resolve, mapping PIC manual.
- **Lingkup bertahap:** ekstraksi gambar ke R2 per temuan → tabel bersarang →
  auto numbering → saran PIC.
- **Verifikasi:** fixture .docx sintetis per kasus + batas zip bomb.
- **Risiko:** sedang.

## 4. Seed demo report yang selesai
- **Lingkup:** 1 laporan demo approved, 2 temuan, 4 slot TTD, 1 review note,
  1 tabel naratif; pastikan `deleteDemoData` membersihkan semuanya.
- **Verifikasi:** aktivasi demo → buka laporan → hapus demo → reset.
- **Risiko:** sedang (data demo).

## 5. Pengukuran LCP di browser lokal
- **Lingkup:** Lighthouse mobile pada build produksi lokal, catat LCP/FCP/CLS.
- **Perintah:** lihat laporan Fase 5 sebelumnya.
- **Risiko:** rendah (tanpa perubahan kode).

## 6. Struktur tab `/admin` + purge CDN logo lama
- **Lingkup admin:** pecah menjadi `Pengguna | Peran & Delegasi | Branding |
  Penugasan | Jejak Audit`, hapus field yang tidak dibaca backend.
- **Lingkup CDN:** purge `/assets/logo.png` lama dari cache Cloudflare.
- **Verifikasi:** tiap form punya satu tombol simpan; tidak ada field mati.
- **Risiko:** rendah–sedang.
