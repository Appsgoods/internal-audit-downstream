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
                        settings (tampilan global), saved-views, master
backend/src/lib/        cutoff, finding-status, password(+reset), jwt, audit, appUrl
backend/migrations/     skema D1 berversi (0001–0013)
frontend/src/pages/     Dashboard, Daftar Temuan, Import, Detail (komponen),
                        Admin, Jejak Audit, Notifikasi, Login, Reset Password
frontend/src/components Layout (sidebar/header/menu profil), FindingDetail, dll.
scripts/qa-mockup.py    QA end-to-end lokal
.github/workflows/ci.yml  gate CI: typecheck+test+migrasi+dry-run+build,
                          lalu backup → migrasi → rilis produksi
```

## Catatan operasional

- `main` dipertahankan sebagai **satu commit konsolidasi**; riwayat penuh
  sebelum 17 Des 2026 ada di branch `backup/pre-squash-20261217`.
- Password reset hanya lewat tautan yang dibuat Super Admin (Admin Settings);
  tidak ada pengiriman email dan tidak ada endpoint lupa-password publik.
- Notifikasi bersifat in-app (lonceng + Pusat Notifikasi).
- Detail gate produksi ada di [`docs/PRODUCTION_READINESS.md`](docs/PRODUCTION_READINESS.md).
