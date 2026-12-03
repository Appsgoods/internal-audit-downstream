# Internal Audit - Downstream (Langkah 1)

Fondasi awal aplikasi sesuai spesifikasi PT Citra Borneo Utama Tbk. Stack: React + Vite + Tailwind-ready frontend, Hono + Cloudflare Workers, D1, R2, Drizzle ORM.

## Cakupan yang dibuat
- Login dengan JWT 8 jam dan password bcrypt.
- Bootstrap satu Admin awal saat database kosong.
- Role Admin, Auditor, PIC.
- Daftar temuan dengan pagination 20 data; filter PIC dilakukan di backend.
- Form temuan cepat (Judul, Deskripsi, PIC, Target Tanggal).
- Admin dapat menambah dan menonaktifkan user.
- Schema D1 untuk users, findings, action_plans, action_plan_activities, monthly_cutoffs, monthly_cutoff_items.
- Database kosong; tidak ada data dummy.

## Batas tahap
Ini hanya Langkah 1. Komentar, upload bukti, verifikasi, notifikasi, eskalasi, export, backup ZIP, dan proses cut-off otomatis belum diaktifkan. Tabel pendukung cut-off telah disiapkan sesuai spesifikasi. Implementasi proses cut-off berada pada Langkah 3.

## Persiapan
1. Install Node.js LTS dan Git.
2. Buat akun Cloudflare, aktifkan Workers, D1, R2, dan Pages.
3. Buat database: `Database D1 sudah dibuat dengan nama `followupia-ds`; jangan buat database baru.`.
4. Buat bucket: `npx wrangler r2 bucket create ia-downstream-evidence`.
5. Isi `database_id` pada `wrangler.toml`.
6. Install dependensi: `npm install`.
7. Jalankan migrasi lokal: `npm run db:local`.
8. Jalankan frontend: `npm run dev`.
9. Jalankan API lokal pada terminal lain: `npm run dev:api`.

## Secret Admin dan JWT
Atur secret (jangan commit password ke Git):
- `npx wrangler secret put JWT_SECRET`
- `npx wrangler secret put BOOTSTRAP_ADMIN_EMAIL`
- `npx wrangler secret put BOOTSTRAP_ADMIN_PASSWORD`

Untuk uji lokal, buat `.dev.vars` (jangan commit) berisi ketiga variabel tersebut. Password Admin awal minimal 12 karakter. Setelah API berjalan dan D1 kosong, panggil sekali:
`POST http://localhost:8787/api/auth/bootstrap`
Lalu login melalui halaman aplikasi.

## Deploy
- Deploy API: `npm run deploy:api`
- Build frontend: `npm run build`
- Deploy Pages: `npm run deploy:web`

Sebelum deploy produksi, tambahkan URL domain Pages ke daftar CORS di `backend/src/index.ts`, isi D1 database ID, jalankan migrasi remote, dan verifikasi seluruh binding. Pastikan `JWT_SECRET` berupa nilai acak kuat.

## Catatan keamanan tahap fondasi
- Jangan membagikan akun Admin awal.
- PIC hanya menerima daftar temuan yang ditugaskan melalui action plan miliknya; akses detail langsung juga wajib diuji sebelum produksi.
- Rate limit login, audit log, password reset, dan mekanisme administrasi lanjutan masih perlu diselesaikan sebelum penggunaan produksi.
