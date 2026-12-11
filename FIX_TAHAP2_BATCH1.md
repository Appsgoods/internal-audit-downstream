# FIX TAHAP 2 BATCH 1 — K-04, K-01, K-02

> Perbaikan nyata pada branch `main`. **Tidak di-push, tidak di-deploy, tidak ada migrasi remote, tidak ada perubahan database produksi/secrets.** Branch backup `backup/audit-tahap1` (= `main` @ `5570ffe`) dibuat sebelum perubahan. Temuan lain (K-03, K-05, K-06, Mayor, Minor) **sengaja tidak disentuh**.

## Verifikasi otomatis (dijalankan, lolos)

| Perintah | Hasil |
|---|---|
| `backend: npm run typecheck` (`tsc --noEmit`) | ✅ exit 0 |
| `backend: npm test` | ✅ **14/14 lolos** (13 test lama + 1 test baru `canViewEvidence`) |
| `frontend: npx tsc --noEmit` | ✅ exit 0 |

Diff terbatas pada 4 file: `auth.ts`, `evidence.ts`, `finding-status.ts`, `finding-status.test.ts` (+102/−26).

---

## K-04 — Bootstrap login tidak lagi mengangkat/menimpa akun yang sudah ada

**File:** `backend/src/routes/auth.ts`

| Baris | Perubahan |
|---|---|
| 13-22 | Helper baru `timingSafeEqualText()` — perbandingan password bootstrap constant-time (sebelumnya `===` biasa) |
| 48-50 | Komentar eksplisit: bootstrap hanya untuk first-user yang sah |
| 57-60 | Syarat diperketat: `bootEmail && bootPass && !bootUser && bootEmail === email && timingSafeEqualText(bootPass, password)` — `bootUser` dicek *sebelum* percobaan insert/update |
| 68 | `writeLog(..., "BOOTSTRAP_ADMIN_CREATE", ...)` — pembuatan Admin pertama sekarang tercatat di `audit_logs` |
| (~dihapus) | Cabang `else { UPDATE users SET password_hash=?, role='Admin', is_active=1, session_version+1 }` **dihapus seluruhnya** |

**Kenapa memperbaiki K-04:** Sebelumnya, bila belum ada Admin aktif, login apa pun dengan email+password bootstrap langsung (a) membuat Admin baru, atau (b) bila email itu sudah punya akun (PIC/Auditor), **menimpa password_hash-nya, mengubah role menjadi Admin, dan mengaktifkannya** — tanpa audit log. Sekarang jalur bootstrap hanya bisa `INSERT` akun Admin baru bila email bootstrap *belum memiliki user sama sekali* (`!bootUser`) dan belum ada Admin aktif. Akun yang sudah ada tidak pernah disentuh jalur ini; ia jatuh ke verifikasi login normal (`verifyPassword` terhadap hash tersimpan). Pembuatan Admin pertama juga tercatat (`BOOTSTRAP_ADMIN_CREATE`).

**Perilaku yang dipertahankan:** first-user tetap dapat dibuat lewat login pertama dengan kredensial bootstrap pada instalasi kosong (tidak ada fitur yang dihapus).

## K-01 — Unduhan bukti memakai aturan baca (`canViewEvidence`), bukan aturan hapus

**File:** `backend/src/lib/finding-status.ts` · `backend/src/routes/evidence.ts` · `backend/src/lib/finding-status.test.ts`

| File:baris | Perubahan |
|---|---|
| `finding-status.ts:86-99` | Fungsi baru `canViewEvidence(userRole, opts)` — arsip → hanya Admin (404 untuk lainnya); selain itu `ok` untuk semua role tanpa memandang `planStatus`/`findingStatus` |
| `finding-status.ts:56-75` | `canDeleteEvidence` **tidak diubah** (tetap dipakai jalur DELETE) |
| `evidence.ts:5` | Import ditambah `canViewEvidence` |
| `evidence.ts:79-84` | Handler `GET /:id` mengganti `canDeleteEvidence` → `canViewEvidence` |
| `finding-status.test.ts:77-99` | Test baru: Auditor/PIC dapat membuka bukti `Selesai`/`Terverifikasi` pada temuan aktif; bukti arsip hanya Admin yang boleh |

**Kenapa memperbaiki K-01:** Sebelumnya handler unduh memanggil `canDeleteEvidence`, sehingga bukti pada plan `Selesai` (menunggu verifikasi) atau `Terverifikasi` pada temuan belum-Closed selalu dijawab **409 untuk semua role** — termasuk Auditor yang sedang memverifikasi — dan bukti arsip hanya bisa dibuka Admin. Sekarang unduhan hanya dibatasi oleh (a) arsip = Admin saja dan (b) batas kepemilikan PIC yang sudah ada di handler (`user.role === "PIC" && ev.pic_id !== user.id` → 403) — status plan/finding tidak lagi menghalangi pembacaan. Frontend tidak perlu diubah: tombol "Buka" yang sudah ada sekarang berfungsi.

## K-02 — Hapus bukti: batch DB atomik (baris + aktivitas + audit log), R2 dihapus setelah commit

**File:** `backend/src/routes/evidence.ts:118-148` (blok DELETE)

| Perubahan | Sebelum | Sesudah |
|---|---|---|
| Urutan | R2 delete → DB DELETE → INSERT aktivitas → `writeLog` (4 langkah terpisah; kegagalan di tengah = file hilang tanpa jejak / 500 palsu) | Satu `db.batch` berisi: ① `DELETE FROM evidence_files`, ② `INSERT action_plan_activities (EVIDENCE_DELETE)`, ③ `INSERT INTO audit_logs (DELETE_EVIDENCE)` — ketiganya atomik |
| Kegagalan batch | Tidak diperiksa | `batchResult.some(!success)` → **500 tanpa menghapus apa pun** (R2 belum disentuh) |
| Hapus R2 | Langkah pertama, sebelum DB | **Sesudah** batch commit berhasil; dibungkus try/catch — kegagalan dicatat `console.error("...orphan object needs cleanup...")` dan respons tetap sukses (tidak ada 500 palsu; satu-satunya sisa adalah objek R2 yatim yang dapat dibersihkan manual, dengan jejak DB+log sudah lengkap) |
| `writeLog` lepas | `await writeLog(...)` terpisah yang dapat menggagalkan respons | Baris `audit_logs` ditulis **di dalam batch yang sama** dengan penghapusan — mustahil terpisah |

**Kenapa memperbaiki K-02:** Jaminan baru adalah *tidak ada bukti yang hilang tanpa log*. Either (i) seluruh batch gagal → tidak ada yang terhapus (R2 utuh, baris utuh, tidak ada log palsu), atau (ii) batch commit → baris bukti hilang **bersamaan** dengan aktivitas dan audit log yang mencatatnya, baru kemudian objek R2 dihapus. Tidak ada lagi jendela di mana file fisik sudah lenyap tetapi DB/audit belum tercatat, dan tidak ada respons 500 untuk penghapusan yang sebenarnya sudah terjadi.

---

## Cara tes manual (lokal, tanpa menyentuh produksi)

Prasyarat: `cd backend && npm run db:migrate:local && npx wrangler dev` (D1 lokal), frontend `npm run dev`. Semua dilakukan pada DB lokal.

### Tes K-04 (bootstrap)
1. DB lokal kosong (belum ada user). Set env lokal `BOOTSTRAP_ADMIN_EMAIL=admin@local.test`, `BOOTSTRAP_ADMIN_PASSWORD=<password-uji>` pada `.dev.vars` lokal.
2. Login dengan kredensial bootstrap → akun Admin pertama terbuat; cek `audit_logs` berisi aksi `BOOTSTRAP_ADMIN_CREATE`.
3. **Uji negatif (inti K-04):** nonaktifkan semua Admin lewat panel Admin, lalu login kembali dengan kredensial bootstrap yang email-nya sudah menjadi akun lain (mis. tautkan email bootstrap ke akun PIC yang sudah ada dengan password berbeda) → akun PIC tersebut **tidak** berubah role/password-nya; login hanya berhasil bila password tersimpan akun itu yang dimasukkan.
4. Login ulang normal sebagai Admin yang sudah ada tetap berfungsi. Ganti password lewat UI → token lama ditolak (perilaku lama, tidak berubah).

### Tes K-01 (unduh bukti)
1. Sebagai PIC: unggah bukti pada Action Plan sendiri, ubah status plan menjadi `Selesai` (Kirim Verifikasi). Klik **Buka** pada bukti → file terunduh (sebelum perbaikan: 409).
2. Sebagai Auditor: buka bukti yang sama pada plan `Selesai` dan setelah diverifikasi (`Terverifikasi`, temuan belum Closed) → terunduh.
3. Sebagai PIC lain (bukan pemilik plan): **Buka** → tetap 403.
4. Arsipkan temuan (Admin) → sebagai Auditor membuka bukti arsip = 404; sebagai Admin = terunduh.

### Tes K-02 (hapus bukti)
1. Hapus bukti biasa (Admin/Auditor, plan belum `Selesai`) → baris bukti hilang, `action_plan_activities` berisi `EVIDENCE_DELETE`, `audit_logs` berisi `DELETE_EVIDENCE`, objek R2 hilang. Tombol "Buka" tidak lagi menunjuk file yang sudah tiada.
2. Hapus bukti pada plan `Selesai`/`Terverifikasi` (temuan aktif) → tetap **409** (aturan hapus tidak berubah), bukti utuh.
3. Sebagai PIC mencoba hapus → tetap **403**.
4. (Opsional, simulasi kegagalan) hentikan D1 lokal di tengah? — tidak perlu: jaminan atomik terlihat dari satu `db.batch`; cukup verifikasi (1) bahwa ketiga catatan (baris hilang + aktivitas + audit) selalu muncul bersamaan pada setiap penghapusan sukses.
