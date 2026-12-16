# Super Admin, Hapus Audit Log, Dashboard Custom & PPT Profesional (2026)

Role `Admin` pada model data diperlakukan sebagai **Super Admin** di seluruh
aplikasi. Dokumen ini mencatat kemampuan barunya dan batasannya dengan jujur.

## 1. Jejak Audit — hapus satuan & keseluruhan (khusus Admin)

- Setiap baris punya tombol **Hapus** (ikon tempat sampah) dengan dialog
  konfirmasi. Auditor tidak melihat tombol apa pun; PIC tidak punya akses
  halaman ini sama sekali.
- Tombol **Hapus Semua Log** membuka modal yang mewajibkan ketik
  `HAPUS SEMUA LOG`.
- Backend menegakkan aturan yang sama: `DELETE /api/audit-logs/:id` dan
  `DELETE /api/audit-logs` (body `{confirm:"HAPUS SEMUA LOG"}`) menolak
  non-Admin dengan 403.
- **Catatan integritas:** penghapusan selalu dicatat sebagai satu baris baru
  (`AUDIT_LOG_DELETE` untuk satuan, `AUDIT_LOG_PURGE` untuk keseluruhan)
  atas nama Super Admin yang melakukan. Jadi isi lama benar-benar hilang,
  tetapi tetap ada satu bukti bahwa pembersihan pernah terjadi, oleh siapa,
  dan kapan. Ini disengaja agar koreksi tidak menjadi penghapusan jejak
  tanpa saksi.

## 2. Super Admin bebas mengedit (tanpa terkunci status)

Kunci lama (temuan Closed / action plan Terverifikasi / bukti terkunci)
kini **tidak berlaku untuk Admin**, di frontend maupun backend:

| Aksi | Auditor | PIC | Super Admin (Admin) |
|---|---|---|---|
| Edit temuan incl. penugasan plan Terverifikasi | Terblokir 409 | Ditolak | **Boleh** |
| Tambah action plan pada temuan Closed | Terblokir 409 | Ditolak | **Boleh** |
| Ubah data plan Terverifikasi | Terblokir 409 | Ditolak | **Boleh** |
| Tetapkan status plan apa pun dari status apa pun | Hanya Terverifikasi/Perlu Perbaikan dari status Selesai, bukan milik sendiri | Hanya Jalan/Selesai milik sendiri | **Bebas** (pemilih status khusus di modal Ubah Action Plan) |
| Hapus (arsip) plan Terverifikasi | — | — | **Boleh** |
| Unggah bukti ke plan Terverifikasi / temuan Closed | Terblokir 409 | Terblokir 409 | **Boleh** |
| Hapus bukti plan Selesai/Terverifikasi | Terblokir 409 | Ditolak | **Boleh** |
| Buka kembali temuan Closed | — | — | **Boleh** (tombol *Buka Kembali*, status → In Progress, tercatat di riwayat) |

Pengaman yang dipertahankan: mengubah status plan pada temuan Closed oleh
Super Admin **tidak diam-diam mengubah status temuan** (tetap Closed) —
pembukaan kembali hanya lewat tombol eksplisit di atas. Semua aksi tetap
tertulis di Jejak Audit dan Riwayat Aktivitas.

## 3. Kustomisasi tampilan oleh Super Admin

- **Dashboard → Atur Tampilan:** tampil/sembunyikan Banner Overdue, Kartu KPI,
  Worklist, Laporan Cut-off, Analisis & Distribusi. Tersimpan di
  `localStorage` dengan kunci `ia_ds_dash_sections_<userId>`.
- **Daftar Temuan → Atur Kolom:** tampil/sembunyikan kolom Prioritas, Nilai
  Temuan, Diskusi pada tabel desktop. Tersimpan di
  `ia_ds_findings_cols_<userId>`. Kartu mobile selalu lengkap.
- Sifatnya **per akun Super Admin di browser ini**, bukan global semua
  pengguna — agar perubahan Admin tidak mengubah wajah aplikasi untuk
  Auditor/PIC. Versi global (tabel settings di D1) adalah pekerjaan backend
  lanjutan bila diinginkan.

## 4. PPT Eksekutif profesional + versi Y7U

- Sampul: logo IA-DS perusahaan, marka **RAHASIA — INTERNAL**, judul dan
  penekanan draf komite seperti sebelumnya.
- Setiap slide: logo kecil di kanan atas, footer
  `IA-DS v1.0.0 · Edisi 2026 · Internal Audit Downstream · <tanggal> · Dibuat oleh Y7U`.
- Metadata dokumen: pembuat `Y7U`, perusahaan `Internal Audit — Downstream`.
- Slide penutup baru **"Informasi Versi & Dokumen"** memuat tabel versi:
  aplikasi IA-DS v1.0.0 Edisi 2026, fungsi Internal Audit — Downstream,
  dibuat oleh **Y7U**, tanggal terbit, klasifikasi, dan sumber data.
- Footer login juga kini menampilkan `IA-DS v1.0.0 · Edisi 2026 · Dibuat oleh Y7U`.
- Nama perusahaan spesifik tidak dikarang: branding memakai identitas yang
  memang ada di aplikasi (logo IA-DS + Internal Audit Downstream). Bila nama
  PT resmi ingin dicantumkan di sampul, tinggal sebutkan namanya.

## Status deploy

Perubahan frontend (termasuk UI di atas) tayang otomatis lewat integrasi
GitHub → Cloudflare Pages saat push ke `main`. Perubahan backend
(endpoint hapus log + pelonggaran Super Admin) memerlukan deploy Worker;
CI GitHub saat ini tidak berjalan (lihat `docs/AUDIT_FITUR_UI_2026.md`),
jadi deploy Worker dilakukan manual dengan `wrangler deploy` memakai token
Cloudflare pemilik repo.
