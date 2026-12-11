# FIX TAHAP 2 BATCH 2 — K-06, K-03, K-05

> Perbaikan nyata pada branch `main`. **Tidak di-push, tidak di-deploy, tidak ada migrasi remote, tidak ada perubahan database produksi/secrets.** Perbaikan Batch 1 (K-04, K-01, K-02) **tidak disentuh ulang**. Temuan Mayor/Minor **tidak disentuh**. File `FIX_TAHAP2_BATCH1.md` tidak ditimpa.

## Verifikasi otomatis (dijalankan, lolos)

| Perintah | Hasil |
|---|---|
| `backend: npm run typecheck` (`tsc --noEmit`) | ✅ exit 0 |
| `backend: npm test` | ✅ **18/18 lolos** (14 test Batch 1 + 4 test baru `periodsToBackfill`) |
| `frontend: npx tsc --noEmit` | ✅ exit 0 |
| `.github/workflows/ci.yml` parse YAML | ✅ valid |

Diff Batch 2 terbatas pada 5 file: `.github/workflows/ci.yml`, `backend/src/routes/auth.ts`, `backend/src/lib/cutoff.ts`, `backend/src/lib/cutoff.test.ts`, `backend/src/index.ts` (+294/−39).

---

## K-06 — Deploy CI: migrasi remote kini di balik verifikasi database_id, backup D1, dan approval manual

**File:** `.github/workflows/ci.yml` (job `deploy` lama dipecah menjadi 3 job berurutan: `backup` → `migrate` → `release`)

| Baris | Perubahan |
|---|---|
| 47-110 | Job baru **`backup`** (`needs: verify`): validasi kredensial, verifikasi target (baris 67-90), `wrangler d1 export --remote` + sha256 (baris 91-98), upload artefak `actions/upload-artifact@v4` `retention-days: 90` (baris 99-110) |
| 113-176 | Job baru **`migrate`** (`needs: backup`, baris 113): terikat `environment: production-migration` (baris 117) — **approval manual wajib** sebelum job berjalan (lihat catatan konfigurasi di bawah); verifikasi `database_id` diulang (baris 137-160); artefak backup diunduh dan **keberadaannya dikonfirmasi sebagai syarat keras** (baris 166-173); migrasi remote hanya dijalankan sesudahnya (baris 174-176) |
| 179-240 | Job baru **`release`** (`needs: migrate`): `VITE_API_URL` wajib dari variable repository, **fallback hardcoded dihapus** (baris 205-210); deploy Worker → build → deploy Pages (urutan lama dipertahankan, kini sesudah migrasi berhasil); **smoke test `/health`** 10× retry (baris 226-240) |

**Mekanisme verifikasi database_id (bukan sekadar komentar):** kedua job membaca `database_name` + `database_id` dari `backend/wrangler.toml` (`20dd579c-4cd7-438c-bc92-1ca3b6ea9897`), lalu menanyakan Cloudflare API (`GET /accounts/{account_id}/d1/database?name=...`) dan **gagal dengan exit 1** bila database tidak ditemukan atau `uuid`-nya tidak sama persis. Migrasi dan backup tidak pernah berjalan pada target yang salah.

**Kenapa memperbaiki K-06:** (1) Tidak ada lagi migrasi remote otomatis tanpa pagar — urutannya sekarang *verifikasi → backup ter-artefak → approval manual → migrasi → deploy kode*, sehingga kegagalan deploy kode tidak lagi meninggalkan skema baru di atas kode lama tanpa jejak backup. (2) Salah akun/nama tidak dapat lagi menimpa database lain karena `database_id` diverifikasi terhadap Cloudflare sebelum backup/migrasi. (3) `VITE_API_URL` tidak lagi diam-diam mengarah ke host hardcoded yang tidak terverifikasi. (4) `/health` di-smoke-test pasca-deploy.

**⚠️ Konfigurasi GitHub yang wajib dilakukan sekali (di luar kode):** buat Environment bernama **`production-migration`** di *Settings → Environments* dan aktifkan **Required reviewers**. Tanpa itu, GitHub memperlakukan environment job tanpa proteksi sebagai berjalan otomatis — approval manual hanya benar-benar mengikat setelah required reviewers diset. Selain itu pastikan variable repository **`VITE_API_URL`** terisi (sebelumnya ada fallback; sekarang build produksi gagal tanpa itu).

**Yang sengaja tidak diubah:** isi migration, `wrangler.toml`, secrets, dan job `verify`.

## K-03 — Rate-limit register: cek duplikat email sekarang mendahului pencatatan percobaan

**File:** `backend/src/routes/auth.ts` (handler `POST /register`)

| Baris | Perubahan |
|---|---|
| 124-130 | `SELECT id FROM users WHERE email = ?` + `409 Email sudah terdaftar` **dipindah ke sebelum** seluruh blok rate-limit; request duplikat ditolak tanpa menyentuh `login_attempts_v2` |
| (~dihapus dari bawah) | Pemeriksaan duplikat lama sesudah increment counter dihapus (tidak ada lagi dua tempat pemeriksaan duplikat) |
| Tetap | Ambang 10 percobaan/15 menit + kunci 10 menit, cek lock-key, dan cabang `UNIQUE` pada `INSERT` tidak berubah |

**Kenapa memperbaiki K-03:** Sebelumnya setiap `POST /register` menaikkan `register|{ip}|{bucket}` *terlebih dahulu*, termasuk request yang akhirnya 409 karena email sudah terdaftar — sehingga 10 percobaan duplikat dari satu IP (atau banyak pengguna di balik satu NAT kantor) mengunci pendaftaran pengguna sah ke-11 dengan 429. Sekarang hanya percobaan yang *lolos* validasi duplikat yang tercatat ke rate-limit; percobaan duplikat tidak menghabiskan kuota IP sama sekali, dan tidak dapat mengunci pengguna lain. Perilaku lain (validasi input, gerbang Admin-aktif, pesan 201/409/429) tidak berubah; jalur bootstrap/login Batch 1 (K-04) tidak disentuh.

## K-05 — Cron cut-off: backfill semua periode yang terlewat, kronologis dan idempotent

**File:** `backend/src/lib/cutoff.ts` · `backend/src/index.ts` · `backend/src/lib/cutoff.test.ts`

| File:baris | Perubahan |
|---|---|
| `cutoff.ts:38-71` | Helper baru murni **`periodsToBackfill(existing, targetPeriod)`** (+ `isValidPeriod`/`nextPeriod`): mengembalikan, secara kronologis, semua periode ≤ target yang belum ada barisnya atau statusnya ≠ `Selesai` sejak periode tercatat tertua; instalasi baru (tabel kosong) → hanya `targetPeriod`; periode sesudah target dan baris tidak valid diabaikan |
| `index.ts:79` | Import ditambah `periodsToBackfill` |
| `index.ts:219-238` | Handler `scheduled` ditulis ulang: target = bulan sebelumnya (Jakarta) **setiap hari**, bukan hanya tanggal 01; memuat semua baris `monthly_cutoffs` ≤ target, menghitung daftar backfill, lalu memprosesnya **berurutan dalam satu `waitUntil`** dengan try/catch per periode (`console.error`) — kegagalan satu periode tidak menghentikan periode berikutnya |
| `index.ts` (tetap) | `generateMonthlyCutoff` dan `createDeadlineNotifications` tidak diubah |
| `cutoff.test.ts:22-67` | 4 test baru: fresh install, backfill multi-periode kronologis, idempotent (semua `Selesai` → `[]`), abaikan periode sesudah target/baris invalid |

**Kenapa memperbaiki K-05:** Sebelumnya `periods` hanya dapat berisi periode bulan sebelumnya (tanggal 01, atau bila belum `Selesai`) ditambah maksimal satu baris `Berjalan` terbaru — bila Worker mati >1 bulan (mis. 35 hari), periode-periode tengah tidak pernah masuk daftar dan snapshot-nya hilang permanen. Sekarang setiap run cron memeriksa *seluruh* rentang sejak catatan tertua sampai bulan sebelumnya dan membuat semua yang hilang. Idempotent karena (a) helper tidak pernah menyertakan periode `Selesai`, (b) `generateMonthlyCutoff` sendiri mengembalikan awal untuk periode `Selesai` dan mengganti item secara atomik (`db.batch` DELETE+INSERT) untuk periode lain, dan (c) kegagalan per periode tertangkap, tercatat di log Worker, dicoba lagi alami pada run berikutnya (periode itu tetap ≠ `Selesai`).

---

## Cara tes manual (lokal, tanpa menyentuh produksi)

### Tes K-03 (register vs rate-limit)
Prasyarat: `cd backend && npm run db:migrate:local && npx wrangler dev` (D1 lokal; pastikan ada 1 Admin aktif agar pendaftaran dibuka).
1. Akses `login_attempts_v2` lokal (`npx wrangler d1 execute internal-audit-downstream --local --command "SELECT key, failed_count FROM login_attempts_v2 WHERE key LIKE 'register%'"`).
2. Kirim ≥10 request `POST /api/auth/register` dengan email yang **sudah terdaftar** (password ≥10 karakter) dari IP yang sama → semua **409**, dan tabel `login_attempts_v2` **tetap kosong untuk kunci `register|...`** (sebelum perbaikan: counter naik dan IP terkunci 429).
3. Kirim request dengan email baru yang valid → **201**, counter `register|{ip}|{bucket}` = 1 pada saat itu juga.
4. Ulangi 9 request email-baru-valid lainnya (total 10) → request ke-10 memicu 429 + `register-lock|{ip}` terisi 10 menit (perilaku lama dipertahankan).

### Tes K-05 (backfill cron)
Paling aman lewat unit test yang sudah jalan (`npm test` — 4 test `periodsToBackfill`). Untuk uji integrasi lokal:
1. Seed D1 lokal: satu baris `monthly_cutoffs` periode lama `Selesai` dengan selang beberapa bulan, satu baris `Berjalan`, lalu kosongkan 2 bulan di antaranya. Jalankan `wrangler dev` dan picu scheduled handler (`--test-scheduled` + `curl localhost:8787/__scheduled?cron=*+*+*+*+*`).
2. Periksa `monthly_cutoffs` lokal: semua periode pengisi kini berstatus `Selesai` secara kronologis; jalankan scheduled sekali lagi → tidak ada perubahan (idempotent, tidak ada duplikat item).

### Tes K-06 (workflow — tanpa menjalankan deploy)
1. Validasi YAML: `python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"` → sukses (sudah diverifikasi sesi ini).
2. **Dry-run tidak tersedia untuk `d1 export --remote`** — jangan jalankan dari mesin lokal terhadap produksi. Uji di GitHub: buat branch uji/PR ke `main` hanya untuk job `verify`; untuk alur deploy, push ke `main` pada jadwal dummy yang Anda siapkan adalah satu-satunya cara melihat job `backup`/`migrate`/`release` berjalan — **jangan lakukan pada repo produksi tanpa keputusan sadar**, karena `backup` mengekspor D1 remote (aman, read-only) tetapi `migrate` akan memicu migrasi nyata setelah approval.
3. Uji negatif terpenting: pada Environment `production-migration` **tanpa** required reviewers, pastikan perilaku disadari (job berjalan tanpa penundaan approval); setelah required reviewers diaktifkan, job `migrate` harus tertahan pada status *Waiting* sampai reviewer menyetujui. Ubah sementara `database_id` di `wrangler.toml` pada branch uji → job `backup` harus gagal di langkah verifikasi sebelum export apa pun.
