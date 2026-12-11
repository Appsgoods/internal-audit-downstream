# FIX TAHAP 1 (FINAL) — Ringkasan Gabungan Batch 1 + Batch 2

> Finalisasi perbaikan temuan Kritikal TAHAP 1 (`AUDIT_TAHAP1.md`): **K-04, K-01, K-02 (Batch 1)** dan **K-06, K-03, K-05 (Batch 2)**. Semua perubahan lokal di branch `main`, **tidak di-push, tidak di-deploy, tidak ada migrasi remote, tidak ada perubahan database produksi/secrets**. Temuan Mayor dan Minor **tidak disentuh** dalam finalisasi ini. Detail per batch ada di `FIX_TAHAP2_BATCH1.md` dan `FIX_TAHAP2_BATCH2.md`; file ini adalah ringkasan gabungannya.

## Verifikasi final (dijalankan ulang, lolos)

| Perintah | Hasil |
|---|---|
| `backend: npm run typecheck` (`tsc --noEmit`) | ✅ exit 0 |
| `backend: npm test` | ✅ **18/18 lolos** |
| `frontend: npx tsc --noEmit` | ✅ exit 0 |
| `.github/workflows/ci.yml` parse YAML | ✅ valid |

## File yang diubah (8 file kode/workflow, +371/−51)

| File | Batch | Temuan |
|---|---|---|
| `backend/src/routes/auth.ts` | 1 + 2 | K-04, K-03 |
| `backend/src/routes/evidence.ts` | 1 | K-01, K-02 |
| `backend/src/lib/finding-status.ts` | 1 | K-01 |
| `backend/src/lib/finding-status.test.ts` | 1 | K-01 (test) |
| `.github/workflows/ci.yml` | 2 | K-06 |
| `backend/src/routes/auth.ts` (register) | 2 | K-03 |
| `backend/src/index.ts` | 2 | K-05 |
| `backend/src/lib/cutoff.ts` | 2 | K-05 |
| `backend/src/lib/cutoff.test.ts` | 2 | K-05 (test) |

File pendukung (tidak ter-commit sebelumnya, kini ikut commit finalisasi): `AUDIT_TAHAP1.md`, `FIX_TAHAP2_BATCH1.md`, `FIX_TAHAP2_BATCH2.md`, `FIX_TAHAP1_FINAL.md` (file ini).

## Temuan yang ditutup

### Batch 1

**K-04 — Bootstrap tidak lagi mengangkat/menimpa akun yang sudah ada** (`auth.ts`): jalur bootstrap hanya bisa `INSERT` Admin baru bila email bootstrap *belum memiliki user sama sekali* (`!bootUser`) dan belum ada Admin aktif; cabang `UPDATE` (timpah password + ubah role + aktifkan) dihapus; perbandingan password constant-time (`timingSafeEqualText`); pembuatan Admin pertama tercatat sebagai `BOOTSTRAP_ADMIN_CREATE` di `audit_logs`. Akun yang sudah ada tidak pernah disentuh jalur ini.

**K-01 — Unduhan bukti memakai aturan baca** (`finding-status.ts`, `evidence.ts`): fungsi baru `canViewEvidence` untuk `GET /:id` — arsip hanya Admin, selain itu semua role boleh membuka tanpa memandang `planStatus`/`findingStatus`; batas kepemilikan PIC tetap. `canDeleteEvidence` tetap hanya untuk DELETE. Bukti plan `Selesai`/`Terverifikasi` kini bisa dibuka Auditor/PIC pemilik (sebelumnya selalu 409).

**K-02 — Hapus bukti atomik** (`evidence.ts` DELETE): satu `db.batch` berisi DELETE baris bukti + INSERT aktivitas `EVIDENCE_DELETE` + INSERT `audit_logs` `DELETE_EVIDENCE`; kegagalan batch → 500 tanpa menghapus apa pun; objek R2 baru dihapus *sesudah* commit berhasil (kegagalan dicatat sebagai orphan untuk dibersihkan manual, respons tetap sukses). Tidak ada lagi file hilang tanpa jejak.

### Batch 2

**K-06 — CI deploy aman** (`.github/workflows/ci.yml`): job `deploy` lama dipecah menjadi `backup` → `migrate` → `release`. `database_id` wajib cocok antara `wrangler.toml` dan Cloudflare API (gagal = exit 1) sebelum backup/migrasi; `wrangler d1 export --remote` + sha256 diunggah sebagai artefak (90 hari) *sebelum* migrasi apa pun; job `migrate` terikat GitHub Environment `production-migration` (approval manual) dan wajib menemukan artefak backup; `VITE_API_URL` wajib dari variable repo (fallback hardcoded dihapus); smoke test `/health` pasca-deploy. **Prasyarat di luar kode:** aktifkan *Required reviewers* pada Environment `production-migration` dan isi variable `VITE_API_URL`.

**K-03 — Rate-limit register tidak lagi dihitung sebelum cek duplikat** (`auth.ts` register): `SELECT ... WHERE email = ?` + 409 kini mendahului seluruh blok pencatatan `login_attempts_v2`; hanya percobaan yang lolos validasi duplikat yang tercatat (ambang 10/15 menit + kunci 10 menit tidak berubah). Percobaan duplikat tidak dapat lagi mengunci pendaftaran pengguna sah lain dari IP yang sama.

**K-05 — Cron cut-off backfill multi-periode, idempotent** (`cutoff.ts`, `index.ts`): helper murni `periodsToBackfill(existing, targetPeriod)` menghitung semua periode ≤ bulan sebelumnya yang hilang/belum `Selesai` sejak catatan tertua; handler `scheduled` memprosesnya kronologis-berurutan dalam satu `waitUntil` dengan try/catch per periode. `generateMonthlyCutoff` yang sudah idempotent tidak diubah. +4 unit test.

## Cara tes manual (lokal, tanpa menyentuh produksi)

Prasyarat umum: `cd backend && npm run db:migrate:local && npx wrangler dev`, frontend `npm run dev` — semua pada D1 lokal.

- **K-04:** DB kosong + env bootstrap lokal → login pertama membuat Admin dan tercatat `BOOTSTRAP_ADMIN_CREATE`. Nonaktifkan semua Admin, lalu login dengan kredensial bootstrap yang emailnya sudah menjadi akun lain → akun itu **tidak** berubah role/password-nya.
- **K-01:** PIC unggah bukti → ubah plan ke `Selesai` → tombol **Buka** sebagai PIC pemilik dan sebagai Auditor berhasil (sebelumnya 409); PIC lain tetap 403; bukti arsip hanya Admin yang bisa membuka.
- **K-02:** Hapus bukti biasa → baris hilang, `action_plan_activities` berisi `EVIDENCE_DELETE`, `audit_logs` berisi `DELETE_EVIDENCE`, objek R2 hilang. Hapus bukti plan `Selesai`/`Terverifikasi` (temuan aktif) tetap 409.
- **K-03:** Kirim ≥10 `POST /api/auth/register` dengan email terdaftar dari satu IP → semua 409 dan `login_attempts_v2` tetap kosong untuk kunci `register|...`; 10 request email-baru-valid memicu kunci 429 seperti sebelumnya.
- **K-05:** `npm test` (4 test `periodsToBackfill`). Integrasi lokal: seed `monthly_cutoffs` dengan celah beberapa bulan, picu scheduled handler (`--test-scheduled`), semua periode pengisi menjadi `Selesai` kronologis; jalankan lagi → tidak ada perubahan.
- **K-06:** parse YAML (`python3 -c "import yaml; yaml.safe_load(open('.github/workflows/ci.yml'))"`). Uji di GitHub hanya pada repo/branch uji: job `migrate` harus tertahan *Waiting* sampai reviewer menyetujui (setelah Environment `production-migration` dikonfigurasi); ubah `database_id` di branch uji → job `backup` gagal di langkah verifikasi sebelum export. **Jangan jalankan alur deploy terhadap produksi tanpa keputusan sadar** — `wrangler d1 export --remote` bersifat read-only, tetapi `migrate` menjalankan migrasi nyata setelah approval.
