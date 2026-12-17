# Audit Tampilan IA-DS & Panduan First-Open (Desember 2026)

Audit ini dilakukan terhadap kode yang benar-benar tayang di
https://internal-audit-downstream.pages.dev/ (`main` @ `1d8ab14`), bukan dari
salinan lokal lama. Tampilan login live dibuka dan di-screenshot (desktop +
mobile), build produksi dijalankan, dan halaman dalam aplikasi diverifikasi
dengan mock API memakai token peran PIC/Auditor/Admin (tanpa menyentuh data
produksi).

> **Temuan kritis saat audit dimulai:** folder lokal tertinggal 31 commit dari
> `origin/main`. Deploy dari folder lama akan membuat tampilan mundur ke versi
> sebelum redesign 2026. Sudah diperbaiki di sesi ini: `main` lokal di-fast-forward
> ke `origin/main`; perubahan backend lokal yang belum di-commit
> (`backend/src/lib/validation.ts` + test-nya) tetap utuh dan tidak ikut diubah.

## Yang sudah baik — PERTAHANKAN

- Halaman login solid dua panel: label form jelas, tombol intip password,
  ikon SVG konsisten, footer bantuan, tampilan mobile dengan banner ringkas.
- Sistem ikon SVG tunggal (`components/icons.tsx`) dan pill status tunggal
  (`components/StatusPill.tsx`) — tidak ada lagi emoji/glyph yang renderingnya
  berbeda antarperangkat.
- Font Inter self-host (Fontsource), meta deskripsi/theme/favicon di
  `index.html`, `lang="id"`.
- Dashboard: kartu KPI dan baris bisa diklik (drill-down sungguhan), bagian
  Analisis & Distribusi tertutup secara default, laporan cut-off bisa dicetak
  per seksi dan diekspor, tersedia unduhan PPT eksekutif untuk rapat komite.
- Temuan: kartu mobile + tabel desktop, filter dengan chip aktif yang bisa
  dihapus satu per satu, form dengan label dan validasi.
- Detail temuan: sub-navigasi bagian, progress verifikasi, thumbnail bukti
  gambar, salin tautan + cetak, arti status/prioritas tampil di ringkasan.
- Aksesibilitas: skip-link, focus trap pada modal, `aria-label`/`role` pada
  kontrol penting, target sentuh 44px, penghormatan `prefers-reduced-motion`,
  gaya cetak yang membuka kunci overflow shell aplikasi.

## HAPUS

### Sudah dihapus pada perubahan ini

| Halaman | Yang dihapus | Alasan |
|---|---|---|
| `Layout.tsx` | Field `subtitle` pada `PAGE_META` (tidak pernah ditampilkan) dan judul Inggris "Executive Dashboard", "Admin Settings", "Audit Trail" | Kode mati + judul header tidak sama dengan label menu. Kini satu judul berbahasa Indonesia ("Dashboard", "Pengaturan Admin", "Jejak Audit"). |
| `Dashboard.tsx` + `types.ts` | Variabel/field `aging` yang dihitung lalu tidak dipakai | Data mati yang membingungkan pemeliharaan. Backend masih boleh mengembalikannya; hapus dari backend pada rilis backend berikutnya. |
| Dashboard (peran PIC) | Tombol **Cetak Ringkasan** dan **Unduh PPT Eksekutif** | Artefak rapat komite. PIC tidak memerlukannya dan PPT dari data ter-scope PIC bisa menyesatkan. Tetap tampil untuk Auditor/Admin. |
| `FindingDetail.tsx` | Urutan tombol PIC lama (Mulai → **Kirim Verifikasi** → Unggah) | Tombol utama teal berada di tengah sebelum bukti diunggah. Kini urutannya Mulai / Proses → Unggah Bukti → Kirim Verifikasi. |

### Rekomendasi hapus berikutnya (belum dikerjakan, perlu keputusan)

1. **Opsi filter status ganda** — dropdown Status berisi "Belum Closed"
   (`status=open`, pseudo-filter backend) berdampingan dengan "Open"
   (enum status). Dua opsi yang tampak sama membingungkan. Samakan labelnya,
   mis. "Belum Closed" saja dengan penjelasan, setelah memastikan semua
   drill-down dashboard tetap kompatibel.
2. **Tombol unduh bertumpuk di toolbar Temuan** — Unduh CSV, Unduh Action
   Plan, Unduh Overdue sejajar lima tombol lain. Gabungkan menjadi satu menu
   "Unduh ▾" agar toolbar bersih dan beda isinya dijelaskan per item.
3. **Label menu "Audit Log"** — samakan dengan judul halamannya "Jejak Audit".

## UBAH

### Sudah diubah pada perubahan ini

| Area | Perubahan |
|---|---|
| Istilah campur (`Export`/`Upload`/`Top Performance`) | Diseragamkan: "Unduh CSV", "Unduh Action Plan", "Unduh Overdue", "Unggah Bukti", "Kinerja PIC Teratas". Nilai data backend (enum status) tidak diubah. |
| Typo tampil | "Resiko:" → "Risiko:", "Dampak Resiko" → "Dampak Risiko" (sebelumnya tidak konsisten dengan "Tipe Risiko"). |
| Inisial pengguna | `nama.split(" ")` → split whitespace + filter kosong, agar nama dengan spasi ganda tidak menghasilkan inisial kosong. |
| Kosakata kosong | "Belum ada temuan yang closed." → "Belum ada temuan yang ditutup (Closed)." |
| Kotak petunjuk PIC | Di Detail Temuan bagian Action Plan kini ada kotak "Langkah Anda: Mulai / Proses → Unggah Bukti (maks. 10 MB) → Kirim Verifikasi" khusus PIC pada temuan aktif. |

### Rekomendasi ubah berikutnya

1. **Dashboard PIC dipangkas** — PIC tetap melihat Laporan Snapshot Cut-off
   lengkap (grafik tren + komposisi + tabel). Untuk PIC cukup kartu snapshot
   terakhir + tautan; laporan lengkap menjadi domain Auditor/Admin.
2. **Hint KPI "Menunggu Verifikasi"** — teks "Menunggu auditor" dibaca
   janggal oleh Auditor sendiri. Buat dinamis: PIC → "Menunggu auditor",
   Auditor/Admin → "Siap diperiksa".
3. **Badge jumlah filter** — saat ini hanya menghitung 5 filter dan tidak
   menghitung status/status action plan/jatuh tempo/cut-off, sehingga badge
   bisa menunjukkan 0 padahal ada chip aktif. Samakan hitungannya dengan
   daftar chip.

## Panduan first-open (BARU)

Setiap pengguna sekarang disambut panduan interaktif **sekali** saat pertama
kali masuk — seperti aplikasi yang baru terpasang diarahkan dahulu:

- **Cara kerja:** wizard modal dengan progress bar, titik navigasi yang bisa
  diklik, tombol Lewati / Kembali / Lanjut / Selesai, dukungan Escape dan
  focus trap, serta tampilan penuh di mobile (bottom sheet).
- **Penyimpanan:** status selesai disimpan per pengguna di localStorage
  dengan kunci `ia_ds_guide_v1_<role>_<userId>`. Buka ulang kapan pun lewat
  tombol **Panduan** di header — tanpa perlu menghapus data browser.
- **Menampilkan lagi ke semua pengguna:** naikkan `ONBOARDING_VERSION` di
  `frontend/src/components/OnboardingGuide.tsx` (mis. `v2`) pada rilis
  berikutnya yang mengubah isi panduan secara besar.

Isi per peran:

| Peran | Langkah | Pokok isi |
|---|---|---|
| **PIC** (6) | Selamat datang → Dashboard/Worklist → Menu Temuan + glosarium status → urutan Mulai→Unggah→Kirim → bukti yang baik (format & 10 MB) → hasil verifikasi, diskusi, notifikasi | Fokus tugas harian PIC dan urutan kerja yang benar. |
| **Auditor** (7) | Selamat datang → Dashboard pemantauan & cut-off → buat temuan manual/import → halaman Detail → verifikasi per action plan → menutup temuan → jejak audit, ekspor, notifikasi | Fokus siklus verifikasi dan kapan temuan boleh ditutup. |
| **Admin** (7 + 1) | Seluruh langkah Auditor + langkah khusus Admin: persetujuan user, penetapan PIC massal, backup ZIP bukti, zona berbahaya | Admin mendapat panduan Auditor ditambah pengelolaan sistem. |

## Bug yang ditemukan

| # | Tingkat | Masalah | Status |
|---|---|---|---|
| 1 | Kritis | Salinan lokal tertinggal 31 commit dari live; deploy dari lokal akan meregresikan seluruh redesign | **Diperbaiki** (ff-merge `main` ke `origin/main`, WIP backend lokal utuh) |
| 2 | Sedang | PIC melihat tombol PPT Eksekutif/Cetak Ringkasan komite | **Diperbaiki** (disembunyikan untuk PIC) |
| 3 | Sedang | Urutan tombol PIC menempatkan "Kirim Verifikasi" sebelum "Unggah Bukti" | **Diperbaiki** (diurutkan ulang + kotak petunjuk) |
| 4 | Rendah | Typo "Resiko" pada pill dan judul dampak di Detail | **Diperbaiki** |
| 5 | Rendah | Judul header Inggris tidak sama dengan menu; field subtitle mati | **Diperbaiki** |
| 6 | Rendah | Field `aging` dashboard tidak pernah dirender | **Diperbaiki** (frontend; backend menyusul) |
| 7 | Rendah | Inisial kosong bila nama mengandung spasi ganda | **Diperbaiki** |
| 8 | Sedang | Opsi filter "Belum Closed" vs "Open" terasa duplikat | Rekomendasi (lihat HAPUS #1) |
| 9 | Rendah | Badge filter tidak menghitung semua filter aktif | Rekomendasi (lihat UBAH #3) |
| 10 | Rendah | Belum ada tes UI otomatis untuk alur login→panduan→dashboard | Rekomendasi (tambah smoke test Playwright) |

Tidak ditemukan `TODO`/`FIXME`/`console.log` debug maupun emoji/glyph sisa di
kode frontend. Build produksi lulus (`tsc --noEmit && vite build`) dan test
backend lulus 30/30 pada baseline sesi ini (backend tidak diubah oleh
perubahan frontend ini).

## Cara memverifikasi panduan secara manual

1. Login dengan akun yang belum pernah membuka panduan → panduan tampil
   otomatis sesuai peran.
2. Klik **Lewati panduan** atau **Selesai** → login berikutnya tidak ditawari
   lagi.
3. Klik **Panduan** di header kanan atas → panduan tampil kembali dari
   langkah 1 dan semua langkahnya bisa dilompati lewat titik navigasi.
4. Ganti akun/peran → panduan yang sesuai peran itulah yang tampil.
