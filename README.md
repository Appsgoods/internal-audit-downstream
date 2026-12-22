# IA-DS — Internal Audit Downstream

Aplikasi web internal untuk mengelola tindak lanjut temuan audit: temuan dan
action plan multi-PIC, bukti pendukung (R2), diskusi, verifikasi berjenjang
(PIC → Auditor → Super Admin), snapshot cut-off bulanan, import massal dari
Excel/CSV, saved views per pengguna, status online PIC, dan jejak audit.

## Stack

| Lapis | Teknologi |
|---|---|
| Frontend | React 18 + TypeScript + Vite + Tailwind CSS (tema terang, IBM Plex) |
| Backend | Cloudflare Worker (Hono) + D1 (SQLite) + R2 (bukti) |
| Deploy | Cloudflare Pages (frontend) + Worker (backend), cron cut-off harian |
| Auth | JWT HS256 (8 jam) + `session_version` untuk pencabutan sesi |

## Menjalankan lokal

Prasyarat: Node.js 22+, akun Cloudflare hanya untuk deploy (lokal tidak perlu).

### Backend (`backend/`)

```bash
npm ci
# buat backend/.dev.vars (gitignored) — nilai contoh untuk pengembangan lokal:
# JWT_SECRET=<minimal 32 karakter>
# BOOTSTRAP_ADMIN_EMAIL=admin@mock.local
# BOOTSTRAP_ADMIN_PASSWORD=AdminMock12345
npx wrangler d1 migrations apply internal-audit-downstream --local
npm test            # unit test library
npm run typecheck
npm run dev         # http://localhost:8787 (GET /health)
```

Login pertama memakai akun bootstrap di atas (membuat Admin pertama).

### Frontend (`frontend/`)

```bash
npm ci
npm run dev         # http://localhost:5173 — /api ter-proxy ke localhost:8787
```

Untuk build produksi, `VITE_API_URL` wajib menunjuk URL Worker (tanpa
trailing slash), misalnya:

```bash
VITE_API_URL=https://internal-audit-downstream-backend.<subdomain>.workers.dev npm run build
```

## Verifikasi sebelum rilis

```bash
cd backend && npm run typecheck && npm test && npx wrangler deploy --dry-run
cd frontend && npx tsc --noEmit --noUnusedLocals --noUnusedParameters && npm run build
python3 scripts/qa-mockup.py   # butuh Worker lokal berjalan; lihat header skrip
```

`scripts/qa-mockup.py` menjalankan ±50 pemeriksaan alur nyata terhadap D1
lokal bersih: login semua peran, CRUD temuan, workflow PIC→Auditor→tutup,
bukti, komentar, notifikasi, dashboard, display settings, saved views, diff
versi, revisi per plan, profil & presence, import CSV, dan backup JSON.

## Deploy produksi (manual)

Urutan ini penting — database dimigrasikan **sebelum** Worker baru melayani
traffic, dan backup diambil lebih dulu:

```bash
export CLOUDFLARE_API_TOKEN=...        # token scoped Worker/D1/Pages
export CLOUDFLARE_ACCOUNT_ID=...
cd backend
npx wrangler d1 export internal-audit-downstream --remote --output /tmp/d1-backup.sql
npx wrangler d1 migrations apply internal-audit-downstream --remote
npm run deploy                        # Worker
cd ../frontend
VITE_API_URL=https://internal-audit-downstream-backend.<subdomain>.workers.dev npm run build
../backend/node_modules/.bin/wrangler pages deploy dist --project-name=internal-audit-downstream --branch=main
curl https://<worker>/health          # smoke: {"status":"ok","database":"connected"}
```

Secret Worker (via `npx wrangler secret put <NAMA>` di `backend/`):
`JWT_SECRET` (≥32 karakter, wajib), `BOOTSTRAP_ADMIN_EMAIL`,
`BOOTSTRAP_ADMIN_PASSWORD` (provisioning Admin pertama). Variabel opsional:
`ALLOWED_ORIGINS` (origin frontend tambahan selain bawaan),
`APP_BASE_URL` (dasar tautan reset password dari Admin).

**Rollback**: Worker — `npx wrangler rollback` di `backend/`. Pages —
deploy ulang dist versi sebelumnya (`wrangler pages deploy`) atau dari
dashboard Pages. Database: pulihkan dari ekspor D1 yang diambil sebelum rilis.

## Struktur

```
backend/src/routes/     auth, findings, findings-import, evidence, comments,
                        dashboard, admin, audit-logs, notifications,
                        settings (tampilan global + profil auditor),
                        saved-views, master (+ master_items generik),
                        branding (white-label: teks publik, mutasi Admin),
                        setup (wizard pertama)
backend/src/lib/        cutoff, finding-status, password(+reset), jwt, audit, appUrl, branding
backend/migrations/     skema D1 berversi (0001–0020; branding/setup/demo/izin memakai app_settings)
frontend/src/pages/     Dashboard, Daftar Temuan, Import, Detail (komponen),
                        Admin, Jejak Audit, Notifikasi, Login, Reset Password
frontend/src/components Layout (sidebar/header/menu profil), FindingDetail,
                        BrandingSettings (panel Admin), dll.
frontend/src/lib/       branding (konteks white-label), displaySettings, dll.
scripts/qa-mockup.py    QA end-to-end lokal
.github/workflows/ci.yml  gate CI: typecheck+test+migrasi+dry-run+build,
                          lalu backup → migrasi → rilis produksi
```

## White-label / branding perusahaan (Admin)

Super Admin dapat mengganti identitas aplikasi tanpa ubah kode — buka menu
**Admin → Branding & Tampilan Perusahaan**:

- **Logo perusahaan** (PNG/JPG/WebP, maks. 2MB) — tampil di sidebar, halaman
  login, layar muat, reset password, dan favicon.
- **Nama perusahaan, nama aplikasi, sub-judul, teks footer, judul dan
  deskripsi login** — menggantikan seluruh teks bawaan "IA-DS / Internal
  Audit" (sidebar, login, judul tab browser, dan template import Excel).
- **Latar belakang** — gambar latar panel login (maks. 5MB), gambar latar
  aplikasi (maks. 5MB), dan/atau warna latar aplikasi (hex).

Perubahan tersimpan di tabel `app_settings` (kunci `branding`) dan berkas
gambar di R2, lalu berlaku untuk semua pengguna (Admin, Auditor, PIC)
maksimal 30 detik tanpa login ulang. Baca branding bersifat publik
(`GET /api/branding`) karena halaman login membutuhkannya sebelum masuk;
semua mutasi hanya untuk Super Admin. Menghapus gambar kustom mengembalikan
tampilan bawaan (`frontend/public/assets/logo.png` dan `bg-factory.jpg`).
Untuk memakai aplikasi oleh perusahaan lain, cukup deploy seperti biasa lalu
isi panel branding ini dari akun Super Admin perusahaan tersebut. Gambar
branding dimuat dari origin Worker, jadi bila domain Worker produksi berubah,
originnya wajib ditambahkan ke `img-src` dan `connect-src` di
`frontend/public/_headers`, kalau tidak browser akan memblokir gambarnya.

## Langkah 1 — Aplikasi portabel milik auditor

Aplikasi ini dibangun sebagai alat kerja **pribadi milik auditornya**, bukan
produk untuk perusahaan tertentu. Tidak ada nama perusahaan, logo,
departemen, atau area audit yang tertanam permanen di kode — semuanya
diisi lewat **Setup Wizard** dan **Pengaturan Admin**, sehingga pindah
tempat kerja cukup deploy ulang lalu isi ulang dari Admin.

- **Setup Wizard (deploy pertama, ±10 menit):** database kosong menampilkan
  wizard 3 langkah — profil perusahaan, akun Super Admin pertama, dan
  paket industri awal (Umum / Manufaktur / Retail / Jasa). Wizard hanya
  berjalan sekali; sesudahnya endpoint setup tertutup permanen. Instalasi
  lama yang memakai bootstrap Admin (env) tetap bekerja seperti sebelumnya.
- **Master Data editable:** cabang, departemen, jabatan, area audit,
  kategori temuan, tingkat risiko, serta daftar referensi status temuan &
  followup — bisa ditambah/diubah/dinonaktifkan/dihapus/import CSV
  (kolom `nama,kode,deskripsi`) dari Admin. Isi awal paket industri hanya
  titik berangkat dan bisa dihapus seluruhnya.
- **Mode Demo Portofolio:** data fiktif terpisah (temuan + action plan +
  bukti R2 + komentar + aktivitas + akun PIC/Auditor demo, kredensial tampil
  sekali saat aktivasi) untuk demo interview. Halaman login menandai mode
  demo secara jelas. Akun demo hanya melihat data demo dan tidak bisa
  menembus data asli; sebaliknya akun asli tidak melihat data demo (kecuali
  Admin menampilkannya lewat filter “Tampilkan Data Demo”). Panel Admin
  menampilkan sisa artefak demo dan bisa me-reset akun & data demo sekali
  klik meski mode demo sudah nonaktif.
- **Reset Data Perusahaan:** menghapus semua temuan/action plan/bukti/
  komentar/notifikasi operasional (termasuk objek R2) **beserta akun dan
  seluruh jejak demo** untuk siap dipakai dengan data asli, **tanpa**
  menghapus pengguna asli, master data, template, branding, dan pengaturan.
- **Profil Auditor:** nama, jabatan, ringkasan, skill, pengalaman, dan
  sertifikasi dapat diisi Super Admin maupun akun Auditor sendiri (bukan
  akun demo/Manajemen read-only) dari menu Profil Auditor.
- **Import PIC dari CSV** (nama,email,departemen; akun nonaktif, aktifkan
  lalu bagikan Tautan Reset) dan **peringatan storage** di panel bukti bila
  mendekati kuota gratis R2 10GB. Backup ZIP kini juga memuat `master_items`.

Ditunda ke Langkah 2 secara sadar: peran **Manajemen (read-only)**.
Perubahan `CHECK(role)` di D1 tidak bisa dilakukan lewat migrasi in-place
(rebuild tabel gagal oleh foreign key yang selalu aktif di D1 — sudah
diuji), sehingga akan masuk lewat prosedur ekspor → sunting skema →
impor ulang pada awal Langkah 2, lengkap dengan penegakan read-only.

### Deploy ulang di akun/perusahaan baru

1. Buat database D1 + bucket R2 baru, isi kredensial Cloudflare pada
   `backend/wrangler.toml`, lalu terapkan migrasi:
   `npx wrangler d1 migrations apply internal-audit-downstream --remote`.
2. Deploy Worker (`npm run deploy` di `backend/`) dan Pages (build frontend
   dengan `VITE_API_URL` menunjuk Worker baru, lalu
   `wrangler pages deploy dist --project-name=<proyek> --branch main`).
   Detail urutan backup → migrasi → rilis ada di bagian Deploy produksi.
3. Buka halaman login — Setup Wizard akan tampil. Isi profil perusahaan,
   buat Super Admin, pilih paket industri, selesai. Atur logo/warna di
   Admin → Branding bila perlu.

## Langkah 2 — Perencanaan, penugasan, dan template

- **Peran Manajemen (read-only):** akun role Auditor dengan
  `access_mode='readonly'` (kolom aditif pada migrasi 0015 — sengaja tanpa
  rebuild tabel `users` karena rebuild ber-jadwal foreign-key tidak bisa
  dilakukan in-place di D1, sudah diuji). Middleware auth menolak semua
  mutasi darinya kecuali tindakan personal (profil, password, presence,
  notifikasi dibaca, saved views). Di UI ia tampil sebagai “Manajemen”.
- **Template Manager** (`audit_templates`): program audit, checklist
  prosedur, surat tugas, berita acara, dan laporan hasil audit — semua
  CRUD dari Admin → Template Audit. Template awal generik ter-seed lewat
  migrasi (AR, Sales, Payroll, Persediaan, Pengadaan, Jurnal Umum/GL,
  Aset Tetap, surat tugas, berita acara, LHA) dan bebas diedit/dihapus.
  Placeholder `{{perusahaan}}`, `{{nomor_surat}}`, `{{auditor}}`, dst.
  diisi otomatis saat surat tugas dibuat.
- **Audit Universe** (`audit_universe`) dan **PKPT tahunan** (`audit_pkpt`)
  di menu Perencanaan Audit; area audit mengambil saran dari Master Data.
- **Penugasan** (`audit_assignments`): nomor surat, auditor bertugas,
  opsional terkait PKPT dan template surat tugas (snapshot teksnya bisa
  diubah). Dari penugasan dibuat **Program Audit + Checklist**
  (`audit_programs`/`audit_checklist_items`) dari template, dicentang
  Auditor saat pengerjaan, dan **temuan terikat penugasan**
  (`findings.assignment_id`, filter `?assignment_id=`).
- Backup kini juga memuat tabel-tabel perencanaan; Reset Data Perusahaan
  turut membersihkan universe/PKPT/penugasan/program (template dipertahankan).

## Langkah 3 — Laporan, analytics, dan restore

- **Laporan Hasil Audit** (`/laporan`): dokumen berkop perusahaan aktif
  (logo + nama dari Branding) per penugasan atau semua temuan — kondisi,
  sebab, akibat, rekomendasi, dan tabel action plan. Bisa dicetak/disimpan
  PDF dari browser atau diunduh Excel (.xlsx). **Berita Acara** dibuat dari
  template (`berita_acara`) per penugasan dengan daftar temuan terisi
  otomatis, lengkap dengan kop dan tombol cetak.
- **Analytics Red Flag** (`/analytics`): import Excel/CSV dianalisis di
  Worker — jam lembur berlebih, piutang jatuh tempo yang belum terbayar,
  selisih stok sistem vs fisik, serta nilai penjualan outlier statistik
  (jenis data terdeteksi dari nama kolom; ambang bisa diisi manual).
  Template Excel per jenis (sheet Data berisi contoh baris yang memicu red
  flag + sheet Petunjuk) dapat diunduh langsung dari halaman ini. Hasil
  (riwayat import) tersimpan di `analytics_imports`; setiap flag bisa
  diubah menjadi temuan audit nyata dalam satu klik.
- **Restore Backup** (Admin): pulihkan snapshot JSON hasil unduhan backup.
  Akun pengguna tidak pernah ditimpa (backup memang tanpa kata sandi),
  baris dengan referensi pengguna yang tidak ada di database tujuan
  dilewati dan dilaporkan; objek bukti R2 tidak ikut dalam JSON sehingga
  restore paling aman dilakukan pada deployment yang sama.

## Perbaikan lanjutan (setelah Langkah 3)

- **Izin akses per menu** (Admin → Izin Akses per Menu): matriks
  Auditor/PIC/Manajemen untuk setiap menu. Ditegakkan di server
  (`lib/menu-permissions.ts` di middleware auth) dan sidebar, bukan hanya
  tampilan. Admin pemilik selalu penuh.
- **Aturan alur kerja editable** (Admin → Aturan Alur Kerja): apakah
  Auditor boleh memverifikasi, menutup manual, atau membuka kembali temuan.
  Default mempertahankan perilaku lama; dibaca langsung oleh endpoint alur.
- **5K lengkap pada temuan**: Kriteria, Sebab (faktor penyebab), Akibat
  (indikasi risiko), dan Rekomendasi kini bisa diisi/diedit dari form,
  tampil di detail, dan ikut tercetak di LHA/Excel.
- **Master data terhubung ke form temuan**: tipe risiko dari Master
  Kategori Temuan (backend menerima teks bebas tervalidasi, bukan enum
  tetap) dan PT dari Master Cabang (digabung dengan master PT lama).
- **Template Laporan**: kerangka LHA dapat dibuat dari template `laporan`
  dengan placeholder terisi, lalu dicetak atau diarsipkan. Surat tugas
  dapat dicetak/PDF dari detail penugasan.
- **Arsip dokumen** (`audit_documents`): Berita Acara dan LHA yang disimpan
  tidak hilang saat refresh dan dapat dibuka/cetak ulang dari menu Laporan.
- **Data demo terpisah**: daftar temuan, dashboard, diskusi, bukti, log,
  analitik, presence PIC, dan laporan default selalu dipisah per dunia
  (akun demo ↔ data demo, akun asli ↔ data asli); Admin bisa menampilkan
  data demo lewat filter “Tampilkan Data Demo”. Cron cut-off dan notifikasi
  jatuh tempo tidak pernah menyentuh data demo.
- **Restore aman**: metadata bukti hanya dipulihkan bila objek R2-nya ada;
  analitik dan dokumen ikut backup/restore/reset.
- **Penugasan tim**: satu penugasan dapat melibatkan beberapa auditor
  (`audit_assignment_auditors`) dengan notifikasi ke setiap anggota, dan
  PKPT dapat merujuk objek Audit Universe.
- **Manifest PWA & meta** mengikuti branding saat runtime; ada unit test
  frontend (`npm test` di `frontend/`) yang juga dijalankan CI.

Catatan jujur yang masih tersisa: matriks izin per menu bersifat per peran
(bukan per pengguna individu), dan restore berkas bukti biner R2 tetap harus
pada deployment yang sama (ZIP backup memuat berkasnya, JSON restore tidak).

## Tanda Tangan Online Internal

Modul tanda tangan berurutan untuk Surat Tugas, Berita Acara, Tanggapan
Manajemen, dan Laporan Hasil Audit (`/tanda-tangan`):

- **Tanda tangan pribadi di profil:** setiap pengguna menggambar di canvas
  (jari/mouse) atau mengunggah PNG/WebP transparan sekali, lalu membuat PIN
  6–12 digit. Gambar disimpan privat di R2; hanya pemilik yang bisa
  mengambilnya. PIN di-hash (PBKDF2) dan dikunci 15 menit setelah 5 kali salah.
- **Menandatangani berurutan:** hanya penandatangan yang sedang giliran,
  dengan PIN miliknya sendiri. Admin/rekan tidak bisa mewakili orang lain.
  Aksi memerlukan tanda tangan + PIN yang sudah diatur di profil.
- **Dokumen terkunci:** setelah semua tanda tangan, Worker menghitung
  SHA-256 kanonik (isi dokumen + identitas/waktu penandatangan), menyimpan
  token verifikasi, dan dokumen tidak bisa diubah. Revisi selalu membuat
  **versi baru** yang harus ditandatangani ulang; versi lama tetap utuh.
- **QR verifikasi:** halaman publik `/verify/<token>` menampilkan validitas
  hash (dihitung ulang saat dibuka), judul, dan daftar penandatangan — tanpa
  isi dokumen.
- **Tolak dengan alasan** dan **notifikasi giliran** berikutnya.
- **Jejak audit:** setiap aksi (buat, tanda tangan, tolak, kunci, revisi,
  PIN salah) dicatat di `signature_events` + `audit_logs` dengan perangkat
  (ringkasan User-Agent) dan IP.
- Snapshot tanda tangan disimpan per dokumen saat ditandatangani, sehingga
  mengganti tanda tangan profil tidak mengubah dokumen lama.

Slot penandatangan (urutan + jabatan) dapat diedit Admin di
Admin → Template Audit, lalu dipakai saat membuat dokumen tanda tangan.
`user_signatures` sengaja **tidak** ikut backup (memuat hash PIN pribadi).

## Hemat free-tier (Cloudflare Free Plan)

- **Tanpa KV/DO/Queue/Images/Stream/Logpush/Workers AI.** Hanya D1 + R2;
  Cache API dipakai untuk branding dan dashboard. Sesi tetap JWT +
  `session_version` di D1.
- **Statistik dashboard pra-hitung** (`dashboard_stats`, satu baris per dunia
  data) diperbarui pada batch mutasi yang sama dan direkonsiliasi cron
  harian; respons dashboard di-cache 45 detik per pengguna.
- **Parsing Excel/CSV di browser** (ExcelJS). Worker menerima baris JSON pada
  `POST /api/findings/import` dan `POST /api/analytics/import`; template
  analitik dikirim sebagai spesifikasi JSON dan workbook dibangun di browser.
  Tidak ada XLSX/PDF di Worker.
- **Bukti streaming ke R2** (`file.stream()`); gambar dikompres di browser
  sebelum upload. Batas 10 MB untuk dokumen, 100 MB untuk video/audio.
- **Snapshot versi temuan di R2** (`finding_versions.snapshot_r2_key`);
  metadata versi tetap di D1.
- **Retensi cron:** pangkas `login_attempts_v2`, arsipkan `audit_logs` lama
  ke R2 (JSONL) sebelum dihapus, dan rekonsiliasi `dashboard_stats`.
- **Log request tidak ditulis per request**; hanya error server atau request
  lebih dari 1 detik.
- **Backup D1**: cron tanggal 1 menyimpan snapshot JSON ke R2
  (`backups/d1/YYYY-MM.json`). Sebelum deploy/migrasi tetap unduh export SQL:
  `npx wrangler d1 export internal-audit-downstream --remote --output=backup-$(date +%F).sql`
- **Sisa risiko:** upload media besar masih melewati Worker (presigned S3
  butuh kredensial S3), keyset pagination hanya aktif untuk urutan
  `created_at` menurun (urutan waiting-first tetap OFFSET), dan PBKDF2 100k
  tetap memakai CPU saat login (semua hash produksi sudah PBKDF2; bcrypt
  hanya fallback lama yang di-rehash saat login).

## RBAC berjenjang, acting, dan TTD terpusat

- `users.job_level` (`staff`/`supervisor`/`manager`/`admin`/`pic`) melengkapi
  role lama tanpa mengubah `CHECK(role)` di D1.
- Manager dapat mendelegasikan wewenang final approval lewat `delegations`
  (berlaku sampai tanggal tertentu). Acting wajib menyertakan delegasi aktif;
  self-approval selalu ditolak, dan Admin Sistem (`job_level=admin`) tidak
  dapat approve/close temuan.
- `document_signatures` menyimpan TTD lintas entitas (perencanaan, penugasan,
  kertas kerja, temuan, action plan, verifikasi, penutupan, laporan, berita
  acara, executive summary, format laporan) beserta metode
  (`digital`/`upload_basah`/`otp_email`), `signature_ref`, `acting_as`, dan
  `delegation_id`.
- Endpoint terkait: `GET /api/signatures/inbox`,
  `GET /api/signatures/entity/:type/:id`, `POST /api/signatures/request`,
  `POST /api/signatures/:id/sign|reject|external`, `GET/POST /api/delegations`,
  `GET /api/delegations/active`, `DELETE /api/delegations/:id`, dan
  `GET/PUT /api/preferences`.
- Preferensi UI per pengguna (`user_preferences`) menyimpan seksi dashboard
  tersembunyi, mode ringkas, state sidebar, filter lanjutan, dan accordion.
- Data lama tidak diisi TTD palsu: `document_signatures` hanya berisi aksi
  nyata setelah migrasi.

## Catatan operasional

- `main` dipertahankan sebagai **satu commit konsolidasi**; riwayat penuh
  sebelum 17 Des 2026 ada di branch `backup/pre-squash-20261217`.
- Password reset hanya lewat tautan yang dibuat Super Admin (Admin Settings);
  tidak ada pengiriman email dan tidak ada endpoint lupa-password publik.
- Notifikasi bersifat in-app (lonceng + Pusat Notifikasi).
- Detail gate produksi ada di [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md).
