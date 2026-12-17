# Audit Fitur & Tampilan IA-DS (Desember 2026)

Audit menyeluruh terhadap seluruh halaman dan alur fitur, berbasis kode
`main` yang tayang di https://internal-audit-downstream.pages.dev/.
Dokumen pendamping: `docs/AUDIT_UI_UX_2026.md` (audit tampilan + panduan
first-open sesi sebelumnya).

## Metode & bukti

1. **Tampilan live dibuka** — halaman login produksi di-screenshot (desktop
   1440px + mobile 390px) dengan Chrome headless.
2. **Semua halaman dalam dibuka dengan mock API stateful** — frontend lokal
   diarahkan ke server tiruan yang mengubah status sungguhan saat tombol
   diklik. 15 kombinasi diperiksa: Dashboard, Daftar Temuan, Detail Temuan
   (3 varian status), Import Temuan, Jejak Audit, Pengaturan Admin — untuk
   peran PIC, Auditor, Admin, desktop + mobile. Tanpa menyentuh data produksi
   dan tanpa kredensial produksi.
3. **Audit DOM otomatis per halaman:** overflow horizontal, error konsol &
   request gagal, id duplikat, tombol tanpa nama aksesibel, field tanpa
   label, target sentuh < 40px.
4. **Uji alur nyata:** PIC Mulai/Proses, komentar diskusi, replay panduan,
   pencarian Auditor, verifikasi action plan oleh Auditor, dan import CSV
   2 baris sampai langkah Hasil.
5. **Audit kode statis:** `tsc --noUnusedLocals --noUnusedParameters`,
   penelusuran field data yang tidak pernah ditampilkan, istilah campur,
   dan pembacaan handler (URL sync, pecah plan, backup ZIP, ekspor).

Hasil mentah: **0 error konsol, 0 overflow horizontal, 0 id duplikat** pada
ke-15 halaman. Semua alur uji di atas **lulus**. Tidak ditemukan bug kritis
atau crash — masalah yang ada adalah kelas kecil (konsistensi, target
sentuh, kode mati, payload mubazir) plus sejumlah fitur yang belum lengkap.

> **Catatan infrastruktur (di luar UI):** GitHub Actions CI untuk repo ini
> **tidak pernah berhasil berjalan** — semua run sejak 2026-12-10 gagal dalam
> ±3 detik pada job `verify` dengan nol langkah dan log tidak tersedia
> (pola khas runner Actions tidak bisa dimulai dari sisi akun/billing,
> bukan kegagalan kode). Akibatnya job backup/migrate/release tidak pernah
> jalan. Deployment frontend selama ini berjalan lewat integrasi GitHub →
> Cloudflare Pages, sedangkan deploy Worker harus manual (wrangler +
> token). Perlu pemeriksaan pemilik repo di Settings → Actions (status
> Actions akun, metode pembayaran/limit) — perbaikan payload dashboard di
> dokumen ini aman ditayangkan bertahap karena frontend tidak lagi membaca
> field yang dihapus, jadi perilaku lama Worker tetap kompatibel.

## Bug yang DIPERBAIKI pada audit ini

| # | Masalah | Bukti | Perbaikan |
|---|---|---|---|
| 1 | Di `/findings/import`, menu **Temuan** dan **Import Temuan** sama-sama berstatus aktif di sidebar | Screenshot import | NavLink Temuan kini `end` — hanya satu menu aktif |
| 2 | Satu halaman, tiga nama: menu "Audit Log", judul "Jejak Audit", heading sr-only "Audit Trail" | `Layout.tsx`, `AuditLogs.tsx` | Semua diseragamkan menjadi **Jejak Audit** |
| 3 | Dua kontrol bernama sama "Verifikasi" di layar Detail (chip lompat-seksi vs tombol aksi verifikasi) — membingungkan pengguna screen-reader dan mouse | Audit workflow menemukan klik uji mendarat di chip | Chip diganti nama **Verifikasi Temuan** |
| 4 | Textarea diskusi hanya mengandalkan placeholder, tanpa label aksesibel | DOM audit: 1 field tanpa label di semua halaman Detail | `aria-label` dinamis (Tulis komentar / Edit komentar) |
| 5 | Target sentuh di bawah 44px: tombol "Lihat" banner overdue, "Lihat semua", tombol "CSV" panel, tombol lipat sidebar (36px), checkbox Admin (20px) | DOM audit smallTargets | Diperbesar ke min-height 44px; checkbox 24px (memenuhi WCAG AA 24px) |
| 6 | Tombol Back dari detail me-reload daftar dengan parameter **awal** (closure basi pada handler `popstate` yang terdaftar sekali) | `FindingsList.tsx` useEffect `[]` memanggil `load` render pertama | `loadRef` selalu menunjuk fungsi terbaru |
| 7 | Kata kunci pencarian tidak punya chip filter dan tidak ikut terhapus oleh "Hapus semua" | `activeChips`/`clearParams` tidak memuat `q` | Chip "Cari: …" ditambahkan; `q` ikut terhapus |
| 8 | Badge jumlah filter tidak menghitung status, status plan, jatuh tempo, cut-off | `activeFilterCount` hanya 5 filter | Hitungan kini mencakup semua filter |
| 9 | Unduh Action Plan tidak mengirim filter status plan padahal backend mendukungnya | `downloadApExport` hanya mengirim pic+overdue; backend menerima `status` | `planStatus` kini dikirim |
| 10 | Pecah Action Plan gagal di tengah: baris yang sudah dibuat tidak diakui, modal tertutup, pesan generik → rawan dobel saat dicoba ulang | `submitSplit` loop POST sekuensial | Jumlah berhasil dihitung; pesan menyebut angka pastinya; modal tetap terbuka bila 0 berhasil |
| 11 | `saveCsv` mencabut URL objek unduhan seketika (sebagian browser membatalkan) dan ekspor cut-off manual tanpa escaping CSV | `Dashboard.tsx` revokeObjectURL langsung | Revoke ditunda 30 dtk; ekspor cut-off memakai `saveCsv` yang sudah punya `csvCell` anti-injection |
| 12 | Helper `api()` tanpa timeout — koneksi menggantung = skeleton memuat selamanya | `lib/api.ts` fetch polos | AbortController 30 detik + pesan timeout jelas (unggah/unduh berkas tidak dibatasi) |
| 13 | Payload dashboard mubazir tiap muat: query `recent` (5 baris) dan `aktivitas_terbaru` (UNION 2 tabel), payload `aging` dan hitungan `action_plans` — tidak satu pun ditampilkan UI (panelnya sudah dihapus di refactor sebelumnya) | Backend tetap mengeksekusinya; grep frontend = 0 pemakaian | Query & field dihapus dari backend + `types.ts` — menghemat kuota D1 gratis |
| 14 | Kode mati: impor `Finding` (Dashboard), `fmtDateTime`/`waktuRelatif` (FindingsList), `createZip` (Admin), variabel `year`/`DOS_EPOCH` (zip), ekspor `MAX_FILES_PER_UPLOAD` (didefinisikan, tak pernah dipakai) | `tsc --noUnused*` = 4 temuan | Dihapus; `tsc --noUnusedLocals --noUnusedParameters` kini **bersih** |
| 15 | Sisa istilah campur: "Download Template/Hasil Gagal", "Super Admin" (peran itu tidak ada), "Gagal upload file", "Gagal export data", "PIC (Auditee)", hint KPI "Menunggu auditor" yang dibaca Auditor sendiri | Grep istilah | Diseragamkan (Unduh/Admin/mengunggah/mengunduh/PIC); hint KPI dinamis per peran; label pseudo-filter menjadi "Belum Closed (semua)" |

## Masalah tersisa (backlog perbaikan)

| # | Masalah | Tingkat | Rekomendasi |
|---|---|---|---|
| R1 | Pecah Action Plan tetap non-atomik di backend (POST satu per satu dari frontend). Mitigasi pesan sudah ada, tapi tidak ada rollback | Sedang | Endpoint backend `POST .../action-plans/split` dalam satu transaksi D1 |
| R2 | Filter `plan_status` dan `due` hanya bisa datang dari drill-down dashboard — **tidak ada kontrolnya di panel filter Daftar Temuan**, padahal logika, chip, dan ekspornya sudah siap | Sedang (fitur tersembunyi) | Tambahkan dua `<select>` ke panel filter memakai `updateParam` yang sudah ada (effort kecil, nilai besar) |
| R3 | Field hasil import tidak terlihat di Detail: `management_response`, `follow_up_status`, `department`, `pic_name`, `done_date`, `urutan` terisi dari Excel tapi tidak pernah dirender (hanya `risk_level`, `faktor_penyebab`, `indikasi_risiko` yang tampil) | Sedang | Render blok "Respons Manajemen & Tindak Lanjut" di Ringkasan bila field terisi (data sudah ada, effort kecil) |
| R4 | Tidak ada alur **Lupa password** — pengguna terkunci harus menghubungi Admin TI (footer login memang menyuruh begitu) | Sedang | Token reset sekali pakai via email + halaman reset |
| R5 | Ekspor Action Plan hanya mengikuti PIC + status plan + overdue; tidak mendukung kata kunci/status temuan/prioritas seperti ekspor temuan | Rendah | Samakan parameter backend `export-action-plans` dengan filter daftar |
| R6 | Sinkronisasi URL ↔ state di FindingsList tersebar di 3 effect terpisah — memicu muat ganda saat mount (ditahan `loadSeq`) dan rapuh | Rendah | Satu effect sinkronisasi gabungan |
| R7 | Backup ZIP Admin mengunduh bukti **sekuensial satu per satu** tanpa indikator progres — lambat untuk banyak berkas/video 100 MB | Rendah | Unduh paralel terbatas (mis. 4 bersamaan) + teks progres "3/25 berkas" |
| R8 | Thumbnail bukti mengunduh berkas asli berukuran penuh untuk gambar 44px; video tidak punya preview sama sekali | Rendah | Endpoint thumbnail server; poster frame untuk video |
| R9 | Polling komentar tiap 15 dtk tidak memeriksa `visibilityState` (notifikasi sudah) | Rendah | Lewati polling saat tab tersembunyi |
| R10 | Nama verifier/penutup (`verified_by`, `closed_by`) ada di data tapi Detail hanya menampilkan tanggal | Rendah | Backend join nama pengguna; tampilkan "Diverifikasi oleh X · Ditutup oleh Y" |
| R11 | Sidebar terlipat & panel Analisis terbuka tidak persisten antar-refresh | Rendah | Simpan di localStorage |
| R12 | Di Admin, pesan error tampil dua kali (kotak merah halaman + toast) untuk gagal tambah/edit user | Rendah | Pilih satu saluran (toast) |
| R13 | Label header Excel "Dampak Resiko" / "Resiko Temuan" pada definisi import **sengaja dipertahankan** — itu nama kolom file Excel audit asli; mengubahnya tanpa alias pemetaan akan merusak import file nyata | Info | Jangan diubah; bila ingin label UI baku, tambahkan alias pencocokan "Risiko" di `findingsImport.ts` |

## Yang dihapus (sesi ini + sebelumnya)

- Payload dashboard tak terpakai: `recent`, `aktivitas_terbaru`, `aging`,
  `action_plans` (query + tipe + respons) — menghemat 2 query D1 per muat
  dashboard dan memperkecil respons.
- Kode mati: `subtitle` PAGE_META, impor tak terpakai, `DOS_EPOCH`,
  `MAX_FILES_PER_UPLOAD`.
- Tombol Cetak/PPT dari Dashboard PIC; urutan tombol PIC yang terbalik.
- **Kandidat berikutnya:** kolom SQL `due_soon_n`/`on_track_n` pada agregasi
  plansAgg (kini tak dipakai setelah `aging` dihapus); opsi dropdown status
  "Open" — jangan dihapus sebelum perilaku `<select>` saat nilai URL tidak
  ada di opsi ditangani, karena drill-down Distribusi Status memakai
  `?status=Open`.

## Yang dipertahankan (sudah baik, jangan dihapus)

- Login dua panel + wizard import 3 langkah + laporan cut-off yang semua
  angkanya bisa diklik ke sumber data — ini pembeda utama aplikasi.
- Kartu KPI drill-down, accordion Analisis, PPT eksekutif (Auditor/Admin).
- Bukti: thumbnail gambar, batas media 100 MB, hapus massal khusus bukti
  yang sudah masuk ZIP backup.
- Riwayat Versi + Pulihkan, Jejak Audit, diskusi dengan polling ringan.
- Panduan first-open per peran + tombol Panduan untuk replay.

## Analisa fitur yang kurang

Inventaris saat ini: autentikasi + persetujuan PIC baru, dashboard
(KPI/worklist/cut-off/analisis/PPT), CRUD temuan + arsip, import massal
tertransaksi, multi action plan per temuan (tambah/ubah/pecah), bukti
(dokumen/gambar/video/audio), diskusi, notifikasi in-app, Jejak Audit,
riwayat aktivitas & versi, ekspor CSV (temuan/action plan/overdue), cetak,
admin pengguna (termasuk reset password oleh Admin) + backup ZIP + penetapan
PIC massal.

### P0 — cepat, dampak langsung terasa

| Fitur | Masalah pengguna saat ini | Usaha |
|---|---|---|
| Kontrol filter **Status Action Plan** & **Jatuh tempo** di panel Daftar Temuan | R2 — filter ada tapi tak bisa dipilih di halaman | S |
| Tampilkan field import (respons manajemen, status follow-up, departemen, PIC teks, tanggal done) di Detail | R3 — data masuk dari Excel tapi tak terlihat | S |
| Pencarian global di header (semua halaman) | Pencarian hanya ada di halaman Temuan; di mobile hanya ikon kecil | S |
| Lupa password (token reset via email) | R4 — terkunci = hubungi Admin TI manual | M |
| Preview bukti inline (modal gambar/PDF/video) + unggah banyak berkas dengan progres | Saat ini "Buka" = unduh; unggah satu-satu tanpa progres | M |

### P1 — nilai operasional menengah

| Fitur | Masalah pengguna saat ini | Usaha |
|---|---|---|
| Pengingat otomatis overdue (cron mengirim notifikasi ke PIC + Auditor, bukan hanya snapshot) | Overdue hanya terlihat bila membuka dashboard; cron yang ada hanya membuat snapshot cut-off | M |
| Halaman pusat notifikasi (daftar semua, filter belum dibaca, tandai semua) | Lonceng hanya panel kecil berisi notifikasi terbaru | S–M |
| Diff Riwayat Versi sebelum Pulihkan | Pulihkan buta: hanya alasan perubahan yang tampil, bukan isinya | M |
| Views tersimpan (preset filter per pengguna, mis. "Tugas overdue saya") | Filter harus dirangkai ulang tiap kunjungan | S–M |
| Aksi massal pada daftar terpilih (arsipkan, ekspor terpilih) | Kurasi temuan lama satu per satu | M |
| Riwayat batch import + rollback batch terakhir | Import salah massal sulit dilacak batch-nya | M |
| UI Restore dari backup (JSON+ZIP) untuk Admin | Backup bisa diunduh, tidak bisa dikembalikan lewat UI | M–L (hati-hati) |
| PWA: manifest + ikon agar bisa "Install" di HP | Tampilan mobile bagus tapi belum bisa dipasang seperti aplikasi | S–M |
| Dashboard PIC-first: PIC cukup snapshot ringkas + worklist; laporan cut-off lengkap untuk Auditor/Admin | PIC melihat laporan komite yang panjang di bawah tugasnya | S–M |

### P2 — strategis / belakangan

| Fitur | Catatan | Usaha |
|---|---|---|
| SSO perusahaan (OIDC) menggantikan password lokal | Perlu kesepakatan TI perusahaan | L |
| Alur verifikasi berjenjang (dua pemeriksa) & delegasi PIC saat cuti | Desain proses bisnis dulu, bukan sekadar UI | L |
| @mention & lampiran di Diskusi, tanda baca | Diskusi teks polos saat ini | M |
| Report builder periode bebas + jadwal kirim PPT/email ke komite | PPT saat ini dibuat manual per klik | M–L |
| Mode gelap konsisten? Sudah gelap semua — pertimbangkan mode terang untuk cetak/layar terang | Gaya cetak sudah menangani versi kertas | M |
| Kebijakan retensi bukti (arsip otomatis setelah Closed sekian lama) | Saat ini manual per berkas oleh Admin | M |
| Bahasa Inggris (toggle i18n) | Nilai tambah rendah untuk pengguna internal saat ini | L |

## Verifikasi sesi ini

- DOM audit 15 halaman: **0 error konsol, 0 overflow, 0 id duplikat**;
  field tanpa label 1 → **0** (textarea diskusi); target sentuh kecil hanya
  tersisa skip-link (sengaja 1px) dan checkbox 24px (memenuhi WCAG AA).
- Alur lulus: PIC Mulai/Proses → status Jalan; komentar terkirim & tampil;
  replay Panduan; pencarian Auditor menyaring ke PT Samudra; verifikasi plan
  → hint "Seluruh Action Plan sudah Terverifikasi"; import CSV 2 baris →
  mapping terdeteksi → Hasil Import tampil.
- `npm run build` ✅ · `tsc --noUnusedLocals --noUnusedParameters` ✅ bersih ·
  backend `typecheck` ✅ · backend test **30/30** ✅.

## Update pasca-review — Batch 1–3 dikerjakan (commit setelah audit ini)

Disetujui pemilik repo lalu dikerjakan dan diverifikasi ulang di browser:

- **Hapus:** kolom SQL `due_soon_n`/`on_track_n`; logo PPT kini hanya di sampul +
  slide versi (media PPT 9→2 berkas, ukuran 793KB→374KB pada data uji);
  opsi dropdown "Open" hanya muncul bila nilai URL memang Open;
  hapus satuan audit log tidak lagi menulis baris pengganti (total benar-benar
  berkurang; marker hanya untuk hapus keseluruhan).
- **Perbaiki:** guard pagination Jejak Audit (tak nyangkut di halaman kosong);
  guard minimal satu seksi tampil pada kustomisasi Dashboard; label aktivitas
  `ADMIN_VERIFY`/`ADMIN_RETURN`/`ADMIN_EDIT` untuk Super Admin;
  ekspor Action Plan kini mengikuti kata kunci, status temuan, dan prioritas;
  ekspor CSV memakai helper `saveCsv` (revoke tertunda + escaping).
- **Baru (Batch 2/3):** select filter Status Action Plan & Jatuh Tempo di
  Daftar Temuan; field import (respons manajemen, status follow-up, departemen,
  PIC teks, tanggal done, urutan) tampil di Detail; lupa/reset password
  (token SHA-256 1 jam sekali pakai, tautan dibuat Super Admin di Pengaturan
  Admin — migrasi `0010`); pencarian global di header; pratinjau bukti inline
  (gambar/PDF/video/audio) + unggah banyak berkas berprogres; Pusat Notifikasi
  (`/notifications`); manifest PWA + ikon 192/512; endpoint pecah-plan atomik
  `POST .../action-plans/split` (satu batch D1, arsip asal dalam batch yang sama).
- **Koreksi temuan audit:** pengingat overdue via cron ternyata **sudah ada**
  (dedupe per hari ke PIC); yang ditambahkan adalah eskalasi ke Auditor/Admin
  aktif untuk yang overdue.
- **Tersisa:** diff Riwayat Versi, saved views, rollback batch import, undo
  hapus massal, SSO, approval berjenjang, report builder terjadwal,
  setting global server-side. CI GitHub Actions masih gagal instan (bukan kode).
- **Verifikasi batch ini:** build ✅ · tsc unused ✅ bersih · backend typecheck ✅ ·
  test **33/33** (termasuk 3 test token reset) ✅ · uji browser: filter baru,
  field import, preview bukti, pusat notifikasi, lupa/reset password, tautan
  reset Admin, hapus satuan 3→2 aktivitas, PPT 9 slide 374KB ✅.

