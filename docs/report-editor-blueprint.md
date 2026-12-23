# Blueprint Report Editor IA Downstream

Blueprint acuan editor report mirip Word (A4) untuk IA Downstream. Setiap langkah
dikerjakan satu per satu, diverifikasi, lalu berhenti menunggu konfirmasi.

## A. Tujuan akhir
- Editor A4 di web, draft/revisi/komentar/riwayat/finalisasi.
- Finalisasi mengalirkan temuan ke fitur Temuan untuk followup PIC.
- Upload Word jadi draft yang dapat diedit, export Word/PDF.
- Kolaborasi realtime (kursor, nama, presence) memakai stack existing + open source.
- Berjalan gratis di Cloudflare Pages/Workers/D1/R2 (+ Durable Objects nanti).

## B. Keputusan terkunci
1. TipTap open source saja (tanpa Pro/Platform/berbayar).
2. Tanpa VPS, tanpa migrasi framework.
3. Sumber utama isi = TipTap JSON; HTML/Word/PDF turunan.
4. File/gambar di R2, DB hanya metadata/key (bukan base64).
5. Metadata report & temuan terstruktur terpisah dari teks bebas.
6. Komentar & versi buatan sendiri; realtime memakai Yjs.
7. Report final terkunci; koreksi lewat revisi/addendum.
8. Generik multi-PT/plant, tanpa hardcode.
9. Tanpa dummy data; template hanya label/placeholder.
10. Satu langkah per iterasi, verifikasi, lalu berhenti.

## C. Arsitektur target
Frontend: daftar report, editor A4, panel kanan (Temuan, Komentar, Versi, Info).
Backend: API report di Workers dengan permission check server-side.
D1: metadata report, collaborator, draft temuan, komentar, metadata versi/file, activity.
R2: Word asli, gambar, export Word/PDF, snapshot versi besar.
Durable Objects: satu room realtime per report (langkah realtime).
localStorage: draft sementara Langkah 1 / cache darurat.

## D. Model data target (bertahap; sesuaikan schema existing)
`reports`, `report_collaborators`, `report_finding_drafts`, `report_comments`,
`report_versions`, `report_files`, `report_activity_logs`.

## E. Status & permission
Status: `draft → in_review → revision|final → archived`.
Role akses report: Super Admin, Auditor pemilik, Editor, Commenter, Viewer.
PIC hanya melihat report/temuan terkait dirinya. Permission wajib dicek backend
(dan WebSocket nanti).

## F. Isi report & temuan terstruktur
Metadata form: nomor, judul, PT, plant/area, periode, tanggal, auditor, reviewer.
Narasi di editor A4. Tiap temuan diawali heading `finding_key` unik + subjudul
tetap (Temuan Audit, Faktor Penyebab, Indikasi Risiko, Rekomendasi, Tanggapan
Manajemen, Action Plan). Panel Temuan menyimpan followup terstruktur. Sebelum
final wajib preview deteksi temuan; dilarang langsung membuat findings dari parse.

## G. Komentar, versi, realtime, final
- Komentar menempel via `anchor_id` + mark + quoted_text, thread, resolve.
- Versi dibuat saat simpan manual, restore, sebelum final, saat final, import Word.
  Restore membuat versi baru.
- Realtime Yjs + Durable Objects, satu room per report, presence/kursor/snapshot D1.
- Final → read only; finalisasi idempotent (status check, finding_id, finalization key).
- Finalisasi membuat findings dari draft yang sudah dipreview, mengunci report,
  versi final, dan activity log.

## H. Roadmap
- Langkah 0: simpan blueprint + pemetaan repo.
- Langkah 1: editor A4 satu user, draft localStorage TipTap JSON.
- Langkah 2: CRUD report, metadata, autosave D1, permission dasar, optimistic locking.
- Langkah 3: blok temuan terstruktur, panel Temuan, deteksi, preview followup.
- Langkah 4: komentar pada teks, panel, balasan, resolve, mention dasar.
- Langkah 5: riwayat versi, lihat versi lama, restore jadi versi baru.
- Langkah 6: upload Word, gambar R2, export Word/PDF.
- Langkah 7: finalisasi, kunci, buat findings, anti-dobel, activity log.
- Langkah 8: realtime Yjs, Durable Objects, presence, kursor, snapshot.
- Langkah 9: backup, peringatan storage, hardening permission/file, test multi-user,
  polish mobile, verifikasi deploy.

## I. Detail Langkah 1
Editor A4 satu user, localStorage `{ version: 1, contentJson, updatedAt }`,
toolbar lengkap (undo/redo, heading, marks, list, align, tabel, clear formatting),
kontrol tabel saat kursor di tabel, template awal LAPORAN HASIL AUDIT, status
tersimpan, Simpan Draft, Reset Template + konfirmasi, jumlah kata, layout A4
(±794×1123 px, padding 56/64 px, shadow), mobile friendly, tanpa HTML mentah user.

## Pemetaan Existing (hasil inspect repo)

| Area | Kondisi nyata |
|---|---|
| Framework frontend | React 18 + TypeScript + Vite + Tailwind CSS (`frontend/`) |
| Routing | `frontend/src/App.tsx`; route report existing: `/laporan`, `/laporan/baru`, `/laporan/:id`, `/report-format` |
| Halaman report existing | `pages/Laporan.tsx` (daftar + arsip), `pages/LaporanBaru.tsx` (wizard), `pages/LaporanDetail.tsx` (tab Konten/Temuan/Penandatangan/Catatan/Preview/Aktivitas), `pages/ReportFormat.tsx` (konfigurasi format) |
| Auth & role | JWT HS256 + `session_version` D1; role lama `Admin/Auditor/PIC` + `job_level` + `canonical_role` (Fase 1); middleware `backend/src/middleware/auth.ts` |
| Schema user & findings | `users`, `findings`, `action_plans`, `evidence_files`, `comments`, `audit_logs`; report: `audit_reports`, `report_sections`, `report_review_notes`, `report_narrative_tables`, `report_source_files`, `document_signatures` |
| Binding D1/R2 | `backend/wrangler.toml`: `DB` (D1 `internal-audit-downstream`) dan `EVIDENCE_BUCKET` (R2 `internal-audit-evidence`) |
| Menu report existing | Grup “Laporan & Arsip”: `/laporan` dan `/report-format`; PIC tidak berhak |
| Deploy | Worker via `wrangler deploy`; frontend via `wrangler pages deploy dist` (Pages project `internal-audit-downstream`) |
| TipTap | Belum ada sebelum Langkah 1; kini ditambahkan sebagai dependency open source |
| Tabel target yang belum ada | `reports` (generik), `report_collaborators`, `report_finding_drafts`, `report_comments`, `report_versions`, `report_files` (khusus file report; `report_source_files` sudah ada), `report_activity_logs` |
| Realtime / DO / Yjs | Belum ada |
| Export Word/PDF | Belum ada (PDF hanya print browser; import Word sudah ada) |
