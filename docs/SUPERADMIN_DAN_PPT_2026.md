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
- **Catatan integritas:** penghapusan keseluruhan dicatat sebagai satu baris
  baru `AUDIT_LOG_PURGE` atas nama Super Admin yang melakukan, agar
  pembersihan massal tetap memiliki bukti. Penghapusan satuan tidak menulis
  baris baru, sehingga jumlah catatan benar-benar berkurang.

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

## 3. Kustomisasi tampilan oleh Super Admin (global)

- **Dashboard → Atur Tampilan:** tampil/sembunyikan Banner Overdue, Kartu KPI,
  Worklist, Laporan Cut-off, Analisis & Distribusi.
- **Daftar Temuan → Atur Kolom:** tampil/sembunyikan kolom Prioritas, Nilai
  Temuan, Diskusi pada tabel desktop. Kartu mobile selalu lengkap.
- Pilihan Super Admin disimpan di server (tabel `app_settings`, kunci
  `display`; `GET /api/settings/display` untuk semua pengguna login,
  `PUT` khusus Admin) dan **langsung diikuti Auditor & PIC** — bukan lagi
  `localStorage` per browser. Minimal satu seksi Dashboard harus tetap tampil.

## 3b. Checklist massal di Daftar Temuan (khusus Admin)

- Desktop (tabel) dan mobile (kartu) punya checkbox per temuan + pilih semua
  per halaman. Bar aksi massal menampilkan jumlah terpilih dengan tombol
  **Arsipkan Terpilih** (atau **Pulihkan Terpilih** di tampilan Arsip),
  dikonfirmasi lewat dialog yang menyebut jumlahnya.
- Eksekusi memanggil endpoint arsip/pulih yang sudah ada per temuan;
  temuan yang gagal dilaporkan per nomor laporan. Pilihan dibersihkan setiap
  ganti halaman/filter.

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
