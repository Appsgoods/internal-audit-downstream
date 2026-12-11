# AUDIT TAHAP 1 — Internal Audit Downstream (IA-DS)

> **Status laporan:** Audit read-only terhadap branch `main`. **Tidak ada kode yang diubah, tidak ada database produksi yang diubah, tidak ada secret/token/password yang diubah.** File ini adalah satu-satunya artefak hasil audit. Seluruh temuan di bawah adalah **belum diperbaiki** kecuali dinyatakan lain secara eksplisit.

| Item | Nilai |
|---|---|
| Repo | `Appsgoods/internal-audit-downstream` |
| Branch acuan | `main` |
| Commit HEAD saat audit | `5570ffe` — *ci: tambah job deploy otomatis ke Cloudflare D1, Worker, dan Pages* |
| Tanggal audit | 2026-12-11 |
| Cakupan | Frontend React/Vite, backend Hono/Workers, D1 migrations 0001–0007, R2, API + middleware, auth + authorization, GitHub Actions, Pages, Workers, logging + audit trail |
| Metode | Baca penuh seluruh source (64 file git-tracked), verifikasi silang FE↔BE, typecheck + unit test read-only |
| Verifikasi build (read-only) | `backend: tsc --noEmit` **lolos (exit 0)** · `backend: npm test` **13/13 lolos** · `frontend: tsc --noEmit` **lolos (exit 0)** |

**Definisi tingkat keparahan yang dipakai**

- **Kritikal** — dapat menyebabkan kehilangan/korupsi data, bypass keamanan yang nyata, atau kegagalan alur inti sistem.
- **Mayor** — bug nyata yang mengganggu fungsi, inkonsistensi FE–BE yang berdampak pengguna, atau celah validasi/keamanan yang terbukti dari kode.
- **Minor** — duplikasi, dead code, inkonsistensi kosmetik, performa yang memburuk seiring data tumbuh, atau risiko operasional kecil.

Setiap temuan mencantumkan **file + baris** dan **kutipan kode persis** dari repo, lalu **status** (terbuka / terverifikasi-kode). Tidak ada temuan yang dibuat-buat: semua dapat dicek ulang dengan membuka file pada baris tersebut di commit `5570ffe`.

---

## KRITIKAL

### K-01 — Unduhan bukti (`GET /:id`) ikut menerapkan aturan *hapus* bukti: Auditor tidak bisa mengunduh bukti temuan arsip, dan bukti plan `Selesai`/`Terverifikasi` pada temuan aktif tidak bisa dibuka siapa pun, termasuk Admin

**File:** `backend/src/routes/evidence.ts:79-84` (handler unduh) · `backend/src/lib/finding-status.ts:56-75`

```ts
// backend/src/routes/evidence.ts:79-84
  const delCheck = canDeleteEvidence(user.role, {
    isArchived: Boolean(ev.plan_archived_at || ev.finding_archived_at),
    findingStatus: String(ev.finding_status || ""),
    planStatus: String(ev.plan_status || ""),
  });
  if (!delCheck.ok) return c.json({ message: delCheck.message }, delCheck.status);
```

```ts
// backend/src/lib/finding-status.ts:56-75
export function canDeleteEvidence(
  userRole: string,
  opts: { isArchived: boolean; findingStatus: string; planStatus: string; }
): { ok: true } | { ok: false; status: 404 | 409; message: string } {
  if (opts.isArchived) {
    if (userRole === "Admin") return { ok: true };
    return { ok: false, status: 404, message: "File tidak ditemukan" };
  }
  if (opts.findingStatus !== "Closed" && (opts.planStatus === "Terverifikasi" || opts.planStatus === "Selesai")) {
    return { ok: false, status: 409,
      message: "Bukti pada Action Plan yang sedang menunggu verifikasi atau sudah terverifikasi tidak dapat dihapus" };
  }
  return { ok: true };
}
```

**Bukti & dampak (terverifikasi dari kode):** Handler `GET /:id` (unduh, baris 67) memanggil `canDeleteEvidence` — fungsi yang dirancang untuk *otorisasi hapus* — sebelum membaca objek R2. Konsekuensinya persis terhadap maksud desain:

1. Bukti pada Action Plan berstatus `Selesai` (menunggu verifikasi) atau `Terverifikasi` pada temuan yang belum `Closed` → **semua role** (Admin, Auditor, PIC pemilik) menerima **409** saat mencoba membuka/mengunduh bukti. Inilah justru bukti yang paling perlu dilihat Auditor saat memverifikasi.
2. Bukti milik temuan/plan yang terarsip → hanya Admin yang boleh mengunduh; Auditor menerima **404**.
3. Frontend menampilkan tombol "Buka" tanpa pengecualian status (`FindingDetail.tsx`, pemetaan `downloadEvidence` → `apiDownload(/api/evidence/${evId})`), sehingga pengguna melihat daftar bukti tetapi tidak dapat membukanya — perilaku menyesatkan dan mematahkan alur verifikasi berbasis bukti.

Handler hapus (`DELETE /:id`, baris 99-127) memakai fungsi yang sama secara benar; efek sampingnya hanya pada jalur baca.

**Status:** Terbuka. Belum diperbaiki.

---

### K-02 — Hapus bukti permanen tidak atomik dan tidak menulis audit log aktivitas yang andal: kegagalan di tengah jalan meninggalkan R2/DB tidak konsisten, dan kegagalan `writeLog` menggagalkan respons walau file sudah terhapus

**File:** `backend/src/routes/evidence.ts:119-127` · `backend/src/routes/evidence.ts:86-87`

```ts
  await c.env.EVIDENCE_BUCKET.delete(ev.r2_key);
  await c.env.DB.prepare("DELETE FROM evidence_files WHERE id = ?").bind(id).run();
  await c.env.DB.prepare(`INSERT INTO action_plan_activities
    (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
    VALUES (?, ?, ?, ?, 'EVIDENCE_DELETE', ?, ?)`)
    .bind(crypto.randomUUID(), ev.action_plan_id, user.id, user.role,
      `Menghapus bukti: ${String(ev.file_name || "").slice(0, 200)}`, new Date().toISOString()).run();
  await writeLog(c.env.DB, user, "DELETE_EVIDENCE",
    `Menghapus bukti ${String(ev.file_name || "")} pada Action Plan ${ev.action_plan_id}`);
  return c.json({ message: "Bukti berhasil dihapus" });
```

**Bukti & dampak (terverifikasi dari kode):**

1. Urutan eksekusi: hapus objek R2 (119) → hapus baris DB (120) → insert aktivitas (121-124) → `writeLog` (126). Tidak ada transaksi yang mencakup ketiganya.
2. Jika `INSERT action_plan_activities` atau `writeLog` gagal (mis. FK ke `users.id` tidak valid, error D1 sesaat), handler melempar error → `app.onError` mengembalikan **500** (`index.ts:73-76`), padahal **file fisik dan baris DB sudah terhapus permanen**. Pengguna menerima pesan gagal untuk aksi yang sebenarnya sudah terjadi, dan tidak ada jejak aktivitas/audit untuk penghapusan tersebut.
3. Jika proses mati setelah baris 119 tetapi sebelum 120 (timeout, crash isolated Worker), tersisa baris DB yatim yang menunjuk objek R2 yang sudah tidak ada; unduhan berikutnya mengembalikan 404 "File fisik tidak ditemukan" (`evidence.ts:86-87`) tanpa jalan pemulihan dari UI.
4. Berbeda dengan jalur upload yang membungkus `writeLog` dengan try/catch + `console.error` (baris 59-63) dan menghapus objek R2 bila batch DB gagal (baris 55-58), jalur hapus tidak memiliki kompensasi apa pun.

**Status:** Terbuka. Belum diperbaiki.

---

### K-03 — `POST /api/auth/register`: pencatatan percobaan pendaftaran terjadi *sebelum* validasi email-duplikat dan *sebelum* insert user, sehingga (a) satu IP yang sah dapat terkunci dari pendaftaran hanya dengan percobaan milik orang lain, dan (b) batas 10 percobaan dapat dicapai oleh request duplikat tanpa pernah membuat akun

**File:** `backend/src/routes/auth.ts:96-161` (khususnya 132-147)

```ts
  const regAttempt = await c.env.DB.prepare(
    "SELECT failed_count FROM login_attempts_v2 WHERE key = ?"
  ).bind(countKey).first<{ failed_count: number }>();
  const nextReg = (regAttempt?.failed_count ?? 0) + 1;
  await c.env.DB.prepare(
    `INSERT INTO login_attempts_v2 (key, failed_count, locked_until) VALUES (?, ?, NULL)
     ON CONFLICT(key) DO UPDATE SET failed_count = excluded.failed_count`
  ).bind(countKey, nextReg).run();
  if (nextReg >= 10) {
    const lockedUntil = new Date(now.getTime() + 10 * 60000).toISOString();
    await c.env.DB.prepare(
      `INSERT INTO login_attempts_v2 (key, failed_count, locked_until) VALUES (?, ?, ?)
       ON CONFLICT(key) DO UPDATE SET failed_count = excluded.failed_count, locked_until = excluded.locked_until`
    ).bind(lockKey, nextReg, lockedUntil).run();
    return c.json({ message: "Terlalu banyak percobaan pendaftaran. Coba lagi dalam 10 menit." }, 429);
  }

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);
```

**Bukti & dampak (terverifikasi dari kode):**

1. Setiap panggilan `POST /register` menaikkan `failed_count` untuk kunci `register|${ip}|${bucket}` (baris 132-138) **tanpa syarat sukses/gagal** — termasuk request yang kemudian ditolak karena email sudah terdaftar (pemeriksaan duplikat sesudah increment).
2. Akibatnya, 10 request pendaftaran apa pun dari satu IP dalam jendela 15 menit yang sama (termasuk 10 request dengan email yang sudah terdaftar, atau dari banyak pengguna di balik satu NAT kantor) memicu kunci 10 menit (penerapan kunci sesudah increment). Pengguna sah ke-11 dari IP yang sama ditolak 429.
3. Kunci dihitung dari bucket jendela 15 menit; setelah jendela berganti, counter mulai dari 0 tetapi `register-lock` tetap berlaku sampai `locked_until` lewat; tidak ada jalur reset oleh Admin dari UI.

Catatan konteks: pendaftaran publik hanya membuat akun PIC nonaktif dan hanya dibuka bila sudah ada Admin aktif (baris 108-113). Temuan ini tetap berlaku pada kondisi tersebut.

**Status:** Terbuka. Belum diperbaiki.

---

### K-04 — Tidak ada proteksi jumlah Admin aktif pada jalur bootstrap/login: bila tidak ada Admin aktif, login dengan kredensial bootstrap langsung mengangkat akun *apa pun* yang email-nya cocok (termasuk akun PIC/Auditor yang sudah ada) menjadi Admin aktif

**File:** `backend/src/routes/auth.ts:38-62`

```ts
  const activeAdmin = await c.env.DB.prepare(
    "SELECT id FROM users WHERE role = 'Admin' AND is_active = 1 LIMIT 1"
  ).first();
  if (!activeAdmin) {
    const bootEmail = c.env.BOOTSTRAP_ADMIN_EMAIL?.toLowerCase().trim();
    const bootPass = c.env.BOOTSTRAP_ADMIN_PASSWORD;
    if (bootEmail && bootPass && bootEmail === email && bootPass === password) {
      const hash = await hashPassword(password);
      const existing = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?")
        .bind(email).first<{ id: string }>();
      if (!existing) {
        try {
          await c.env.DB.prepare(
            "INSERT INTO users (id, nama, email, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 'Admin', 1, ?)"
          ).bind(crypto.randomUUID(), "Admin", email, hash, nowIso).run();
        } catch (error) {
          if (!String((error as Error)?.message || "").includes("UNIQUE")) throw error;
        }
      } else {
        await c.env.DB.prepare(
          "UPDATE users SET password_hash = ?, role = 'Admin', is_active = 1, session_version = session_version + 1 WHERE id = ?"
        ).bind(hash, existing.id).run();
      }
    }
  }
```

**Bukti & dampak (terverifikasi dari kode):** Blok ini berjalan pada *setiap* percobaan login selama belum ada Admin aktif. Jika email yang dimasukkan sama dengan `BOOTSTRAP_ADMIN_EMAIL` **dan** password-nya sama dengan `BOOTSTRAP_ADMIN_PASSWORD`, maka:

- bila belum ada user dengan email itu → dibuat user Admin baru (`INSERT ... 'Admin', 1`);
- bila user sudah ada (mis. akun PIC yang didaftarkan sebelum Admin pertama aktif, atau Auditor) → **password_hash ditimpa, role diubah menjadi `'Admin'`, `is_active` dipaksa 1** (`UPDATE users SET password_hash = ?, role = 'Admin', is_active = 1, ...`).

Tidak ada audit log untuk jalur ini (tidak ada `writeLog` di blok bootstrap). Risiko konkret: kredensial bootstrap yang bocor/terbaca (env Worker) dapat dipakai berulang kali kapan pun jumlah Admin aktif turun ke nol — misalnya setelah semua Admin dinonaktifkan lewat panel — untuk mengambil alih akun mana pun yang email-nya sama dengan email bootstrap, termasuk menimpa password akun yang ada. Dokumentasi `docs/PRODUCTION_READINESS.md:18` bahkan menyatakan perilaku ini disengaja ("Bootstrap Admin login runs whenever no active Admin exists"), tetapi tidak mengurangi risiko eskalasi di atas.

**Status:** Terbuka. Belum diperbaiki.

---

### K-05 — Cron cut-off bulanan: lebih dari satu periode yang hilang tidak pernah di-backfill, dan kegagalan di dalam `waitUntil` tidak teramati

**File:** `backend/src/index.ts:113-241` (khususnya `scheduled` 214-237, `generateMonthlyCutoff` 113-210)

```ts
// backend/src/index.ts:214-237
  async scheduled(controller: ScheduledController, env: Env["Bindings"], ctx: ExecutionContext) {
    const scheduledAt = new Date(controller.scheduledTime);
    const { year, month, day } = getJakartaDateParts(scheduledAt);
    if (!year || !month) return;

    const periods = new Set<string>();
    if (day === "01") {
      periods.add(previousPeriod(year, month));
    } else {
      const prev = previousPeriod(year, month);
      const prevRow = await env.DB.prepare("SELECT generation_status FROM monthly_cutoffs WHERE period = ?")
        .bind(prev).first<{ generation_status: string }>();
      if (!prevRow || prevRow.generation_status !== "Selesai") periods.add(prev);
    }

    const pending = await env.DB.prepare(
      "SELECT period FROM monthly_cutoffs WHERE generation_status = 'Berjalan' ORDER BY period DESC LIMIT 1"
    ).first<{ period: string }>();
    if (pending?.period) periods.add(pending.period);
    for (const period of periods) ctx.waitUntil(generateMonthlyCutoff(env.DB, period));

    // Notifikasi jatuh tempo/overdue (dedupe harian per action plan + type).
    ctx.waitUntil(createDeadlineNotifications(env.DB, scheduledAt.toISOString()));
  },
```

**Bukti & dampak (terverifikasi dari kode):**

1. **Tidak ada backfill multi-periode:** `periods` hanya dapat berisi (a) periode bulan sebelumnya bila hari ini tanggal 01 Jakarta, atau (b) periode bulan sebelumnya bila barisnya belum ada / belum `'Selesai'`, ditambah maksimal satu baris `'Berjalan'` terbaru (`ORDER BY period DESC LIMIT 1`). Bila Worker mati lebih dari satu bulan penuh (mis. 35 hari), hanya periode bulan sebelumnya yang dikejar; periode-periode tengah tidak pernah masuk `periods` karena tidak ada pemindaian seluruh periode yang hilang. Snapshot bulan-bulan tersebut tidak akan pernah terbentuk — tanpa peringatan apa pun di `audit_logs` maupun UI.
2. **Regenerasi terikat status:** `generateMonthlyCutoff` mengembalikan awal hanya bila status `'Selesai'`; untuk status lain ia memakai id yang sama, melakukan `INSERT OR IGNORE`, lalu `db.batch([DELETE items, INSERT items])` dengan subquery raksasa yang memakai 12 bind `cutoffEnd`. Dashboard hanya menampilkan periode `'Selesai'` (`dashboard.ts` `WHERE mc.generation_status = 'Selesai'`), sehingga kegagalan berulang membuat panel cut-off tampak kosong tanpa indikasi error — retry memang ada lewat cabang (b), tetapi tidak pernah terlihat oleh pengguna.
3. **Tidak ada observabilitas:** seluruh kegagalan di dalam `ctx.waitUntil(...)` hanya menjadi unhandled rejection di log Worker; `scheduled` tidak memiliki try/catch dan tidak menulis `audit_logs`. Dashboard menampilkan "Belum ada snapshot cut-off" (panel *Snapshot Cut-off Bulanan*) untuk kondisi gagal maupun belum waktunya — tidak dapat dibedakan.

**Status:** Terbuka. Belum diperbaiki.

---

### K-06 — Job `deploy` di GitHub Actions menerapkan migrasi D1 *remote* sebelum Worker yang sesuai di-deploy, tanpa backup, tanpa konfirmasi database_id, dan build frontend production memakai fallback `VITE_API_URL` hardcoded yang tidak diverifikasi

**File:** `.github/workflows/ci.yml:44-86`

```yaml
      - name: Apply D1 remote migrations
        run: npx wrangler d1 migrations apply internal-audit-downstream --remote
        working-directory: backend
      - name: Deploy Cloudflare Worker
        run: npm run deploy
        working-directory: backend
      - name: Build frontend for production
        run: npm run build
        working-directory: frontend
        env:
          VITE_API_URL: ${{ vars.VITE_API_URL || 'https://internal-audit-downstream-backend.yudatriutomo6.workers.dev' }}
      - name: Deploy Cloudflare Pages
        run: ../backend/node_modules/.bin/wrangler pages deploy dist --project-name=internal-audit-downstream --branch=main
```

**Bukti & dampak (terverifikasi dari kode):**

1. Urutan: migrasi remote (baris 74-75) → deploy Worker (77-78) → build+deploy Pages (80-86). Bila deploy Worker kemudian gagal, database berada pada skema baru sementara kode lama masih berjalan; dampak kompatibilitasnya bergantung pada isi migrasi yang diterapkan.
2. Tidak ada langkah backup/export sebelum migrasi remote, padahal `docs/PRODUCTION_READINESS.md` secara eksplisit mensyaratkan migrasi hanya diterapkan setelah konfirmasi target database dan backup/export — tidak diimplementasikan di workflow.
3. Database ditargetkan hanya dengan nama `internal-audit-downstream`; workflow tidak memverifikasi `database_id` terhadap `backend/wrangler.toml:10` (`20dd579c-4cd7-438c-bc92-1ca3b6ea9897`). Nama yang benar di akun yang salah akan menimpa database lain.
4. Fallback `VITE_API_URL` hardcoded ke `...workers.dev` (baris 84) berarti build produksi diam-diam mengarah ke satu host Worker tertentu meskipun variable `vars.VITE_API_URL` belum diset; tidak ada validasi bahwa host itu adalah Worker yang baru saja di-deploy.
5. Job `verify` (baris 33-37) hanya memvalidasi migrasi pada D1 lokal terisolasi dan `wrangler deploy --dry-run`; tidak ada smoke test pasca-deploy terhadap `/health` (`backend/src/index.ts:35`) maupun endpoint terautentikasi.

**Status:** Terbuka. Belum diperbaiki.

---

## MAYOR

### M-01 — Hitungan "overdue" tidak konsisten antar-tempat: filter daftar temuan, KPI dashboard, panel aging, dan notifikasi cron memakai definisi berbeda untuk hal yang sama

**File:** `backend/src/routes/findings.ts:81-92` · `backend/src/routes/dashboard.ts:67-145` · `backend/src/index.ts:82-92` · `frontend/src/pages/Dashboard.tsx` (KPI_CARDS)

```ts
// backend/src/routes/findings.ts:81-92 (filter ?status=overdue pada daftar & export)
  } else if (status === "overdue") {
    ...
    where.push(`EXISTS (
      SELECT 1 FROM action_plans ap3 WHERE ap3.finding_id = f.id AND ap3.archived_at IS NULL
      AND ap3.status != 'Terverifikasi' AND ap3.target_tanggal < ?
    )`);
    binds.push(today);
  }
```

```ts
// backend/src/routes/dashboard.ts:67-75 (overdue_count) dan 108-115 (aging)
       AND ap.status != 'Terverifikasi'
       AND ap.target_tanggal < ? ${scopePlan}`,
    [today, ...bindPlan]
  ).first<{ n: number }>();
...
       COALESCE(SUM(CASE WHEN ap.target_tanggal < ? THEN 1 ELSE 0 END), 0) AS overdue,
       COALESCE(SUM(CASE WHEN ap.target_tanggal >= ? AND ap.target_tanggal <= date(?, '+7 day') THEN 1 ELSE 0 END), 0) AS due_soon,
```

```ts
// backend/src/index.ts:88-92 (notifikasi cron harian)
      AND ap.status != 'Terverifikasi'
      AND (ap.target_tanggal < ? OR ap.target_tanggal <= ?)
  `).bind(today, soon).all<...>();
```

**Bukti & dampak (terverifikasi dari kode):**

| Sumber | Definisi overdue | Satuan |
|---|---|---|
| Filter daftar `?status=overdue` (`findings.ts:81-92`) | ∃ plan aktif, `status != 'Terverifikasi'`, `target < today` | **temuan** |
| KPI Dashboard `overdue_count` (`dashboard.ts:67-75`) | `status != 'Terverifikasi'`, `target < today` | **action plan** |
| Panel Aging (`dashboard.ts:108-115`) | sama seperti KPI, tetapi dikelompokkan overdue/due_soon/on_track | **action plan** |
| Notifikasi cron (`index.ts:88-92`) | `target < today` **atau** `target <= today+7` | **action plan** (termasuk yang belum overdue) |

Akibatnya angka pada kartu KPI "Overdue" (`Dashboard.tsx` KPI_CARDS `key: "overdue"`, `hint: "Lewat target tanggal"`), yang diklik menuju `/findings?status=overdue`, **tidak akan sama** dengan jumlah baris pada halaman tujuan: KPI menghitung *action plan*, filter menghitung *temuan yang memiliki minimal satu plan overdue*. Satu temuan dengan 3 plan overdue berkontribusi 3 pada KPI tetapi 1 pada daftar. Perbedaan ini tidak didokumentasikan di UI mana pun.

Catatan tambahan: definisi `status != 'Terverifikasi'` mencakup plan berstatus `Selesai` (sudah dikirim PIC, menunggu auditor) sehingga plan yang menunggu verifikasi ikut dihitung "overdue" — konsisten di semua tempat, tetapi tidak dijelaskan ke pengguna.

**Status:** Terbuka. Belum diperbaiki.

---

### M-02 — `PATCH /api/findings/:id`: `snapshotFinding` dijalankan sebelum batch update, tetapi kegagalannya ditelan (`try/catch` + `console.error` saja) — edit tetap berjalan tanpa snapshot, sehingga restore versi dapat menimpa data dengan versi yang tidak lengkap

**File:** `backend/src/routes/findings.ts:19-41` (definisi `snapshotFinding`) · pemanggilan pada baris 372 dan 597

```ts
// backend/src/routes/findings.ts:18-41
async function snapshotFinding(
  db: D1Database, findingId: string, userId: string, userName: string, reason: string
) {
  try {
    const finding = await db.prepare("SELECT * FROM findings WHERE id = ?").bind(findingId).first<any>();
    if (!finding) return;
    const plans = await db.prepare(
      "SELECT * FROM action_plans WHERE finding_id = ? AND archived_at IS NULL"
    ).bind(findingId).all<any>();
    const snapshot = JSON.stringify({ finding, plans: plans.results ?? [], snapshot_at: new Date().toISOString() });
    await db.prepare(
      `INSERT INTO finding_versions (id, finding_id, snapshot, changed_by, changed_by_nama, reason, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`
    ).bind(crypto.randomUUID(), findingId, snapshot, userId, userName, reason, new Date().toISOString()).run();
  } catch (error) {
    console.error("snapshotFinding failed:", error);
  }
}
```

**Bukti & dampak (terverifikasi dari kode):**

1. `snapshotFinding` dipanggil di `PATCH /:id` (baris 372: `await snapshotFinding(c.env.DB, id, user.id, user.nama, "Sebelum edit temuan");`) dan di restore versi (baris 590). Error apa pun di dalamnya hanya dicatat ke `console.error` dan pemanggil melanjutkan modifikasi.
2. Konsekuensinya: PATCH tetap sukses, tetapi tidak ada baris `finding_versions` untuk keadaan sebelumnya. Pengguna Admin yang kemudian membuka "Riwayat Versi" melihat daftar yang bolong tanpa indikasi; keadaan sebelum edit itu tidak dapat dipulihkan.
3. Snapshot menyimpan `SELECT *` atas `findings` dan `action_plans` termasuk kolom internal, dan restore hanya membaca sebagian (`f.judul`, `f.deskripsi` wajib) lalu menimpa kolom teks temuan dan `tindakan` plan primer saja. Plan non-primer yang ikut ter-snapshot tidak pernah dipulihkan — inkonsistensi implisit yang tidak dijelaskan di UI.

**Status:** Terbuka. Belum diperbaiki.

---

### M-03 — `PATCH /:id/action-plans/:planId`: aksi Auditor "Perlu Perbaikan" dan "Terverifikasi" hanya boleh dari status `Selesai`, tetapi PIC tidak dapat bertransisi dari `Perlu Perbaikan` kembali ke `Selesai` tanpa upload bukti baru — dan bila bukti lama sudah ada, tidak ada jalur membedakan "bukti lama yang ditolak" dengan bukti baru

**File:** `backend/src/routes/findings.ts:626-735` (khususnya 641-658)

```ts
  if (user.role === "PIC") {
    ...
    if (plan.status === "Selesai") return c.json({ message: "Action Plan sudah dikirim dan sedang menunggu verifikasi auditor" }, 409);
    if (plan.status === nextStatus) return c.json({ message: "Status Action Plan tidak berubah" }, 409);
    if (nextStatus === "Selesai") {
      const evidence = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM evidence_files WHERE action_plan_id = ?")
        .bind(planId).first<{ n: number }>();
      if ((evidence?.n ?? 0) < 1) return c.json({ message: "Unggah minimal satu bukti sebelum mengirim tindak lanjut untuk verifikasi" }, 409);
    }
  } else if (user.role === "Auditor" || user.role === "Admin") {
    ...
    if (plan.status !== "Selesai") return c.json({ message: "Action Plan harus dikirim ulang oleh PIC sebelum diverifikasi auditor" }, 409);
  }
```

**Bukti & dampak (terverifikasi dari kode):**

1. Transisi yang diizinkan: PIC: `Belum Jalan|Jalan|Perlu Perbaikan → Jalan|Selesai`; Auditor/Admin: `Selesai → Terverifikasi|Perlu Perbaikan` (baris 641-659).
2. Syarat bukti dihitung sebagai `COUNT(*) FROM evidence_files WHERE action_plan_id = ?` — tanpa filter tanggal, tanpa penanda pengajuan. Setelah Auditor mengembalikan plan (`Perlu Perbaikan`) karena bukti tidak memadai, PIC dapat langsung menekan "Kirim Verifikasi" lagi tanpa mengunggah bukti baru dan syarat tetap terpenuhi oleh bukti lama yang baru saja ditolak. Backend menerima pengiriman ulang yang identik.
3. Sebaliknya, bukti tidak dapat dibedakan per pengajuan di UI: daftar bukti pada `FindingDetail.tsx` hanya digroup berdasarkan `action_plan_id`, tanpa tanggal pengajuan terakhir terpisah dari `created_at` file.

Ini adalah celah logika alur, bukan sekadar UX: verifikasi auditor tidak terikat pada bukti yang diajukan pada pengiriman tersebut.

**Status:** Terbuka. Belum diperbaiki.

---

### M-04 — Kolom risiko `likelihood`, `impact`, `sumber`, `tanggal_audit` dan kolom awal `faktor_penyebab`, `indikasi_risiko`, `rekomendasi` tidak pernah dapat diisi: tidak ada di form frontend, tidak ada di payload POST/PATCH backend — tetapi dashboard menghitung matriks risiko darinya

**File:** `backend/migrations/0005_features.sql:29-32` · `backend/migrations/0001_initial.sql:23-25` · `backend/src/routes/dashboard.ts:117-125` · `frontend/src/pages/FindingsList.tsx:388-399` (form state) · `frontend/src/types.ts`

```sql
-- backend/migrations/0005_features.sql:29-32
ALTER TABLE findings ADD COLUMN likelihood INTEGER;
ALTER TABLE findings ADD COLUMN impact INTEGER;
ALTER TABLE findings ADD COLUMN sumber TEXT;
ALTER TABLE findings ADD COLUMN tanggal_audit TEXT;
```

```ts
// backend/src/routes/dashboard.ts:117-125
  // 8. Matriks risiko (likelihood x impact)
  const riskRows = await runQuery(
    c.env.DB,
    `SELECT f.likelihood, f.impact, COUNT(*) AS n
     FROM findings f
     WHERE f.archived_at IS NULL AND f.likelihood IS NOT NULL AND f.impact IS NOT NULL ${scopeFinding}
     GROUP BY f.likelihood, f.impact`,
    bindFinding
  ).all<{ likelihood: number; impact: number; n: number }>();
```

**Bukti & dampak (terverifikasi dari kode):**

- Kata `likelihood`/`impact`/`sumber`/`tanggal_audit` hanya muncul di: migrasi 0005, query dashboard di atas, dan tipe `risk_matrix` di `frontend/src/types.ts:120`. Tidak ada input form, tidak ada kolom pada `INSERT INTO findings` maupun daftar `allowed` pada `PATCH /:id`.
- Akibatnya `risk_matrix` akan selalu kosong untuk data yang dibuat lewat aplikasi; panel tidak dirender sama sekali di `Dashboard.tsx` (tidak ada konsumen `risk_matrix` selain tipe). Fitur setengah-selesai yang tampak hidup di backend.
- Hal yang sama untuk `faktor_penyebab`, `indikasi_risiko`, `rekomendasi` (migrasi 0001 baris 23-25): tidak dibaca/ditulis di route mana pun; `grep` atas seluruh repo hanya menemukan definisi migrasinya.
- `action_plans.jenis` (`Korektif`/`Preventif` menurut CHECK migrasi 0001) selalu diisi hardcoded `'Korektif'` saat pembuatan temuan, tidak pernah dapat dipilih pengguna; tipe frontend `jenis: string` menyamarkan hal ini.

**Status:** Terbuka. Belum diperbaiki.

---

### M-05 — Nilai default `tipe_risiko` tidak konsisten: backend memvalidasi daftar yang memuat `"Operasional"` polos, frontend hanya mengirim `"Risiko Operasional"` dan memetakan data lama secara diam-diam

**File:** `backend/src/routes/findings.ts:10` · `backend/src/routes/findings.ts:258` · `frontend/src/pages/FindingsList.tsx:393-395` · `frontend/src/pages/FindingsList.tsx:531-533`

```ts
// backend/src/routes/findings.ts:10
const RISK_TYPES = ["Risiko Kepatuhan", "Risiko Keuangan", "Risiko Legal", "Risiko Operasional", "Operasional"];
```

```ts
// frontend/src/pages/FindingsList.tsx:393-395
    tipe_risiko: !initialData || initialData.tipe_risiko === "Operasional"
      ? "Risiko Operasional"
      : initialData.tipe_risiko,
```

```tsx
// frontend/src/pages/FindingsList.tsx:531-533
        <select value={form.tipe_risiko} onChange={e => setForm({...form, tipe_risiko: e.target.value})} className={`${inputClass} select-chevron`}>
          <option>Risiko Kepatuhan</option><option>Risiko Keuangan</option><option>Risiko Legal</option><option>Risiko Operasional</option>
        </select>
```

**Bukti & dampak (terverifikasi dari kode):**

1. Backend `POST /` memakai default `String(b.tipe_risiko || "Operasional")` dan menerima kedua bentuk; migrasi 0003 memberi default kolom `'Operasional'`.
2. Frontend tidak pernah menawarkan `"Operasional"`; saat mengedit data lama yang bernilai `"Operasional"`, frontend memetakannya ke `"Risiko Operasional"` hanya pada *state form* (baris 393-395) — tombol Simpan lalu menulis nilai baru tanpa pemberitahuan.
3. `FindingDetail.tsx:362` menampilkan `finding.tipe_risiko` apa adanya, sehingga dua label untuk risiko yang sama tampil berdampingan di daftar temuan. Filter/export tidak menyediakan filter tipe risiko, jadi dampaknya saat ini kosmetik-data, bukan fungsional — tetapi merupakan sumber kebingungan audit.

**Status:** Terbuka. Belum diperbaiki.

---

### M-06 — Login: kegagalan pada akun nonaktif dengan password benar tidak dihitung sebagai percobaan gagal, tetapi percobaan pada akun nonexistent tetap dihitung — penyerang dapat membedakan keberadaan akun aktif/nonaktif dari perilaku rate-limit

**File:** `backend/src/routes/auth.ts:66-93`

```ts
  if (user && await verifyPassword(password, user.password_hash)) {
    if (user.is_active !== 1) {
      return c.json({ message: "Akun belum aktif. Jika baru mendaftar, tunggu persetujuan Admin." }, 403);
    }
    ...
  }

  const previousCount = attempt?.locked_until && attempt.locked_until <= nowIso ? 0 : (attempt?.failed_count ?? 0);
  const nextCount = previousCount + 1;
```

**Bukti & dampak (terverifikasi dari kode):**

1. Urutan: verifikasi password → bila benar tetapi `is_active !== 1`, kembalikan 403 (baris 68-70) **tanpa** menaikkan `failed_count` dan tanpa menghapus `login_attempts_v2`.
2. Bila password salah (akun ada maupun tidak ada), counter naik (baris 82-89). Bila password benar dan akun aktif, counter dihapus (baris 75).
3. Pola yang dapat diamati penyerang: untuk email terdaftar-nonaktif, password yang benar menghasilkan 403 berulang tanpa pernah terkunci; password yang salah menghasilkan counter yang akhirnya 429. Untuk email aktif, password benar menghasilkan 200. Perbedaan ini membocorkan (a) apakah email terdaftar, (b) apakah akunnya nonaktif — informasi yang tidak seharusnya diberikan endpoint login. Rate limit per (email+IP) (baris 28) membatasi dampak brute-force, tetapi enumerasi akun tetap dimungkinkan secara berurutan.

**Status:** Terbuka. Belum diperbaiki.

---

### M-07 — JWT disimpan di `localStorage` tanpa mekanisme mitigasi XSS; tidak ada `HttpOnly cookie`, tidak ada CSP, dan token berlaku 8 jam penuh

**File:** `frontend/src/lib/api.ts:5-13` · `backend/src/lib/jwt.ts:4,7-9` · `frontend/index.html:6-15`

```ts
// frontend/src/lib/api.ts:5-13
const TOKEN_KEY = "ia_ds_token";

export function getToken(): string | null {
  return localStorage.getItem(TOKEN_KEY);
}

export function setToken(token: string | null): void {
  if (token) localStorage.setItem(TOKEN_KEY, token);
  else localStorage.removeItem(TOKEN_KEY);
}
```

```ts
// backend/src/lib/jwt.ts:4,7-9
const EXP_SECONDS = 8 * 60 * 60;
...
  return sign({ id: userId, sv: sessionVersion, iat: now, exp: now + EXP_SECONDS }, secret, "HS256");
```

**Bukti & dampak (terverifikasi dari kode):**

1. Token JWT 8 jam disimpan persisten di `localStorage` (`api.ts:7-12`). Skrip pihak ketiga mana pun yang berhasil dieksekusi (XSS, atau dependensi/compromised-build) dapat membaca token dan menggunakannya dari mana saja sampai kedaluwarsa atau `session_version` berubah.
2. `frontend/index.html` memuat font Google eksternal (baris 9-14) dan tidak mendeklarasikan Content-Security-Policy apa pun; tidak ada header keamanan (`X-Content-Type-Options` hanya pada respons bukti, `evidence.ts:94`) pada respons Pages/Worker secara global.
3. Mitigasi yang *sudah ada* dan dicatat agar adil: berubahnya password menaikkan `session_version` (`auth.ts:179-181`, migrasi 0006) sehingga token lama ditolak; middleware memverifikasi `sv` integer dan mencocokkannya dengan DB pada setiap request (`middleware/auth.ts:28-51`). Ini mengurangi jendela, tetapi tidak mengatasi pencurian token aktif.
4. Pencarian `dangerouslySetInnerHTML|innerHTML|eval(` pada `frontend/src` tidak menemukan penggunaan — jalur XSS saat ini hanya lewat dependensi/`href` tidak terverifikasi. Tetap, penyimpanan token di `localStorage` adalah pola yang secara inheren tidak tahan terhadap XSS apa pun di masa depan.

**Status:** Terbuka. Belum diperbaiki.

---

### M-08 — `GET /api/admin/backup`: seluruh tabel di-`SELECT *` tanpa batas/paginasi, dimuat sekaligus ke memori, dan dikembalikan sebagai satu JSON — akan gagal/timeout seiring data tumbuh, dan berisi kolom internal yang tidak perlu

**File:** `backend/src/routes/admin.ts:157-176`

```ts
app.get("/backup", async (c) => {
  const tables = [
    "users", "findings", "action_plans", "action_plan_activities", "evidence_files",
    "comments", "audit_logs", "master_pt", "notifications", "monthly_cutoffs",
    "monthly_cutoff_items", "finding_versions", "finding_activities",
  ];
  const data: Record<string, unknown[]> = {};
  const counts: Record<string, number> = {};
  for (const table of tables) {
    const rows = await c.env.DB.prepare(`SELECT * FROM ${table}`).all<any>();
    let items = rows.results ?? [];
    if (table === "users") {
      items = items.map(({ password_hash, session_version, ...rest }) => rest);
    }
    data[table] = items;
    counts[table] = items.length;
  }
  await writeLog(c.env.DB, c.get("user"), "BACKUP_EXPORT", "Mengunduh backup data (JSON)");
  return c.json({ app: "IA-DS", exported_at: new Date().toISOString(), counts, data });
});
```

**Bukti & dampak (terverifikasi dari kode):**

1. 13 tabel di-`SELECT *` tanpa `LIMIT` (baris 166) dan seluruh hasil ditampung dalam satu objek `data` sebelum `c.json` (baris 175). Pada Workers, batas memori/CPU per isolated akan terlampaui jauh sebelum backup benar-benar berguna pada skala audit nyata; tidak ada streaming, tidak ada paginasi, tidak ada kompresi.
2. `finding_versions.snapshot` adalah JSON snapshot besar per versi yang ikut ter-export utuh — memperbesar payload secara kuadratik terhadap jumlah edit.
3. Pembersihan hanya untuk `users`: `password_hash` dan `session_version` dibuang (baris 168-170) — baik — tetapi email, `departemen` tetap terekspos dalam backup plaintext yang dapat diunduh admin mana pun; tidak ada enkripsi/konfirmasi ulang password untuk ekspor sensitif ini.
4. Tidak ada batasan ukuran respons; frontend `apiDownload` akan menampung seluruh blob di memori browser (`api.ts:100-135`).

**Status:** Terbuka. Belum diperbaiki.

---

### M-09 — Export CSV `GET /api/findings/export` terpotong diam-diam pada 5.000 baris tanpa indikasi di file maupun UI

**File:** `backend/src/routes/findings.ts:111-138`

```ts
app.get("/export", async (c) => {
  const user = c.get("user");
  const filter = buildFindingFilters((key) => c.req.query(key), user);
  if (filter.error) return c.json({ message: filter.error }, 400);
  const rows = await runQuery(c.env.DB,
    `SELECT f.no_laporan, f.periode, f.nama_pt, f.judul, f.tipe_risiko, f.prioritas,
            f.nilai_temuan, f.status, f.created_at
     FROM findings f ${filter.whereSql} ORDER BY f.created_at DESC LIMIT 5000`,
    filter.binds).all<any>();
```

**Bukti & dampak (terverifikasi dari kode):** Query dibatasi `LIMIT 5000` (baris 118) dengan urutan `created_at DESC` — pemotongan selalu membuang temuan *terlama*, tanpa baris peringatan, tanpa header `X-Truncated`, tanpa field meta. Frontend `handleExport` (`FindingsList.tsx:133-152`) mengunduh dan menampilkan toast sukses tanpa mengetahui adanya pemotongan. Untuk sistem audit, ekspor yang diam-diam tidak lengkap adalah risiko integritas laporan, bukan sekadar batas teknis.

**Status:** Terbuka. Belum diperbaiki.

---

### M-10 — Daftar bukti Admin (`GET /api/admin/evidence`) dibatasi 1000 baris tanpa paginasi, tetapi total dihitung dari seluruh tabel — UI menampilkan "total" yang tidak dapat dijangkau dari daftar

**File:** `backend/src/routes/admin.ts:179-193` · `frontend/src/pages/AdminSettings.tsx:50-63`

```ts
app.get("/evidence", async (c) => {
  const rows = await c.env.DB.prepare(`SELECT ef.id, ef.file_name, ef.content_type, ef.size_bytes, ef.created_at,
      ef.finding_id, ef.action_plan_id, f.judul AS finding_judul, f.nomor,
      u.nama AS uploaded_by_nama
    FROM evidence_files ef
    JOIN findings f ON f.id = ef.finding_id
    JOIN users u ON u.id = ef.uploaded_by
    ORDER BY ef.created_at DESC LIMIT 1000`).all();
  const total = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n, COALESCE(SUM(size_bytes), 0) AS bytes FROM evidence_files"
  ).first<{ n: number; bytes: number }>();
  return c.json({ data: rows.results ?? [], total_count: total?.n ?? 0, total_bytes: total?.bytes ?? 0 });
});
```

**Bukti & dampak (terverifikasi dari kode):** Daftar dibatasi `LIMIT 1000` terurut terbaru (baris 184), sedangkan `total_count`/`total_bytes` dihitung dari seluruh tabel (baris 186-188). Setelah bukti ke-1001, Admin melihat total yang lebih besar dari jumlah baris yang dapat dikelola dari halaman tersebut, tanpa cara memuat sisanya (tidak ada parameter `page`/`limit`/`offset`). Bukti terlama — yang paling mungkin memenuhi syarat penghapusan retensi — justru tidak terjangkau.

**Status:** Terbuka. Belum diperbaiki.

---

### M-11 — Komentar per Action Plan tidak pernah dibuat dari UI: backend mendukung `action_plan_id` pada komentar, frontend selalu mengirim tanpa plan

**File:** `backend/src/routes/comments.ts:47-93` (khusus POST) · `frontend/src/components/FindingDetail.tsx:169-189`

```ts
// backend/src/routes/comments.ts:55-65
  let planId: string | null = null;
  let planPicId: string | null = null;
  if (body.action_plan_id) {
    planId = String(body.action_plan_id);
    const plan = await c.env.DB.prepare("SELECT id, pic_id FROM action_plans WHERE id = ? AND finding_id = ? AND archived_at IS NULL")
      .bind(planId, findingId).first<{ id: string; pic_id: string }>();
    if (!plan) return c.json({ message: "Action Plan tidak ditemukan pada temuan ini" }, 400);
    if (user.role === "PIC" && plan.pic_id !== user.id) return c.json({ message: "Anda bukan PIC untuk Action Plan ini" }, 403);
    planPicId = plan.pic_id;
  }
```

```ts
// frontend/src/components/FindingDetail.tsx:176-180
        await api("/api/comments/" + findingId + "/" + editingCommentId, { method: "PATCH", body: JSON.stringify({ content: newComment }) });
        ...
        await api("/api/comments/" + findingId, { method: "POST", body: JSON.stringify({ content: newComment }) });
```

**Bukti & dampak (terverifikasi dari kode):**

1. Backend mendukung komentar terikat Action Plan: validasi plan, visibilitas PIC per plan, dan notifikasi ke PIC plan (`planPicId`).
2. Frontend tidak pernah mengirim `action_plan_id`: form komentar hanya mengirim `{ content }`. Pencarian `action_plan_id` di `frontend/src` hanya menemukan pembacaan tampilan (`FindingDetail.tsx` filter bukti, dan label `action_plan_name` dari respons).
3. Akibatnya seluruh mesin visibilitas per-plan di backend tidak pernah terpicu dari UI resmi; komentar selalu level temuan. Fitur backend yang hidup tetapi tidak terhubung.

**Status:** Terbuka. Belum diperbaiki.

---

### M-12 — `GET /api/findings/:id/versions`: kegagalan memuat versi ditelan oleh frontend dan ditampilkan sebagai "Belum ada versi tersimpan" — menyembunyikan error dan menyesatkan Admin

**File:** `frontend/src/components/FindingDetail.tsx:104-108` · `backend/src/routes/findings.ts:562-573`

```ts
// frontend/src/components/FindingDetail.tsx:104-108
      const versionsReq = user.role !== "PIC"
        ? api<{ data: FindingVersion[] }>(`/api/findings/${findingId}/versions`).catch(() => ({ data: [] as FindingVersion[] }))
        : Promise.resolve({ data: [] as FindingVersion[] });
```

**Bukti & dampak (terverifikasi dari kode):** Error apa pun pada request versi (403, 500, jaringan) diubah menjadi `{ data: [] }`, lalu seksi Riwayat Versi menampilkan "Belum ada versi tersimpan." (`FindingDetail.tsx`, seksi Versi). Admin tidak dapat membedakan "memang tidak ada versi" dengan "gagal memuat". Pola yang sama muncul pada polling komentar (`refreshComments` dengan `.catch` diam, baris 122-132) — dapat diterima untuk polling, tetapi untuk data versi yang memengaruhi keputusan restore, pelaporan diam-diam adalah cacat.

**Status:** Terbuka. Belum diperbaiki.

---

### M-13 — Polling 15 detik pada komentar dan notifikasi tanpa syarat visibilitas tab dan tanpa penanganan 401 terpusat

**File:** `frontend/src/components/FindingDetail.tsx:145-149` · `frontend/src/components/Layout.tsx:163`

```ts
// frontend/src/components/FindingDetail.tsx:145-149
  // Sinkronisasi diskusi mendekati real-time lewat polling ringan.
  useEffect(() => {
    const timer = window.setInterval(refreshComments, 15000);
    return () => window.clearInterval(timer);
  }, [findingId]);
```

```ts
// frontend/src/components/Layout.tsx:163
    const timer = window.setInterval(load, 15000);
```

**Bukti & dampak (terverifikasi dari kode):**

1. Dua interval 15 detik berjalan terus-menerus selama detail temuan/notifikasi bell ter-mount, termasuk saat tab tidak terlihat (tidak ada pemeriksaan `document.visibilityState` di mana pun pada `frontend/src`).
2. `refreshComments` menelan error (`catch { /* diamkan polling error */ }`, baris 129-131) dan `load` notifikasi juga menelan error (`catch { /* abaikan */ }`, `Layout.tsx`). Bila sesi berakhir di tengah jalan (token kedaluwarsa 8 jam / `session_version` berubah), polling akan terus gagal 401 selamanya tanpa mengarahkan pengguna ke login — `App.tsx` hanya memeriksa `/api/auth/me` sekali saat mount (baris 15-27) dan `api()` tidak memiliki handler 401 global.
3. Biaya: setiap tab terbuka = 2 request/15 detik (komentar + notifikasi), tidak ada backoff.

**Status:** Terbuka. Belum diperbaiki.

---

### M-14 — Temuan berstatus `Closed` masih dapat diedit metadata-nya lewat `PATCH /:id`, dan tombol Edit di daftar temuan juga tidak disembunyikan untuk temuan Closed

**File:** `backend/src/routes/findings.ts:294-410` · `frontend/src/pages/FindingsList.tsx:311`

```ts
// backend/src/routes/findings.ts:294-304 (tidak ada pemeriksaan status Closed)
app.patch("/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(id).first();
  if (!existing) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  const b = await c.req.json<any>().catch(() => ({}));
  const allowed: Record<string, string> = {
    judul: "judul", deskripsi: "deskripsi", action_plan: "action_plan", no_laporan: "no_laporan",
    periode: "periode", nama_pt: "nama_pt", prioritas: "prioritas", tipe_risiko: "tipe_risiko",
    nilai_temuan: "nilai_temuan",
  };
```

```ts
// frontend/src/pages/FindingsList.tsx:311
                              <button onClick={() => handleEdit(f.id)} className="text-amber-400 hover:text-amber-300 font-bold text-xs">Edit</button>
```

**Bukti & dampak (terverifikasi dari kode):**

1. `PATCH /:id` hanya memeriksa `archived_at IS NULL` (baris 298-301); tidak ada pemeriksaan `status`, tidak ada panggilan `isFindingLockedForPlanMutation` (fungsi itu hanya dipakai pada transisi plan di baris 634 dan upload bukti di `evidence.ts:33`). Satu-satunya pengaman terhadap perubahan plan pada temuan Closed adalah larangan mengubah plan berstatus `Terverifikasi` (baris 362, 367) — yang tidak melindungi kolom metadata temuan itu sendiri.
2. Akibatnya Auditor/Admin dapat mengubah `judul`, `deskripsi`, `no_laporan`, `periode`, `nama_pt`, `prioritas`, `tipe_risiko`, `nilai_temuan`, dan teks `action_plan` temuan yang sudah `Closed` dan terverifikasi, tanpa membuka kembali temuan (tidak ada `FINDING_REVISION`, tidak ada perubahan status). Ini bertentangan dengan prinsip "temuan Closed terkunci kecuali lewat Minta Revisi" yang diterapkan konsisten pada mutasi plan dan bukti.
3. Frontend juga tidak menyembunyikan tombol Edit untuk baris Closed (`FindingsList.tsx:311` — tombol hanya bergantung pada `canCreate`), sehingga perilaku ini tersaji sebagai fitur normal, bukan sekadar celah API.
4. Tiap edit meninggalkan snapshot versi (lihat M-02), sehingga perubahan tetap tercatat — tetapi status keseluruhan temuan yang sudah ditutup dapat berubah diam-diam, yang untuk sistem audit adalah integritas temuan yang dipertanyakan.

**Status:** Terbuka. Belum diperbaiki.

---

## MINOR

### m-01 — CORS: mengembalikan `""` untuk origin tidak dikenal dan mengaktifkan `credentials: true` bersama allowlist berbasis string persis

**File:** `backend/src/index.ts:17-33`

```ts
app.use("*", cors({
  origin: (origin, c) => {
    if (!origin) return "";
    const configured = (c.env.ALLOWED_ORIGINS || "").split(",").map((item: string) => item.trim()).filter(Boolean);
    const builtIn = [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://internal-audit-downstream.pages.dev",
      "https://i-audit-downstream.pages.dev",
    ];
    if (builtIn.includes(origin) || configured.includes(origin)) return origin;
    return "";
  },
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));
```

**Bukti & dampak:** Perubahan perilaku kecil: untuk origin tak dikenal fungsi mengembalikan string kosong yang oleh `hono/cors` diperlakukan sebagai "tidak ada origin yang diizinkan" — request tetap diproses tanpa header CORS (bukan ditolak di server). Karena autentikasi memakai header `Authorization` (bukan cookie), risiko CSRF berbasis CORS praktis rendah. `credentials: true` tidak diperlukan untuk skema Bearer saat ini, tetapi dipertahankan — bila kelak cookie ditambahkan, konfigurasi ini harus ditinjau ulang. Domain preview `*.pages.dev` selain dua yang terdaftar akan gagal CORS secara diam-diam (frontend menampilkan error jaringan); `docs/PRODUCTION_READINESS.md:10` sudah mengakui hal ini.

**Status:** Terbuka. Belum diperbaiki.

---

### m-02 — Pencarian daftar temuan dan audit log memakai `LIKE '%q%'` tanpa escape wildcard dan tanpa batas panjang yang konsisten

**File:** `backend/src/routes/findings.ts:73-78` · `backend/src/routes/audit-logs.ts:16-20`

```ts
// backend/src/routes/findings.ts:73-78
  if (q) {
    where.push("(f.judul LIKE ? OR f.no_laporan LIKE ? OR f.nama_pt LIKE ?)");
    binds.push(`%${q}%`, `%${q}%`, `%${q}%`);
  }
```

```ts
// backend/src/routes/audit-logs.ts:16-20
  const q = (c.req.query("q") || "").trim();
  ...
  if (q) {
    where.push("(details LIKE ? OR user_nama LIKE ? OR action LIKE ?)");
    const like = `%${q}%`;
    binds.push(like, like, like);
  }
```

**Bukti & dampak:** Di `findings.ts`, `q` dibatasi `slice(0, 150)` — baik — tetapi karakter `%` dan `_` dari pengguna tidak di-escape, sehingga pencarian `%` cocok dengan semua baris. Di `audit-logs.ts` (`details LIKE ? OR user_nama LIKE ? OR action LIKE ?`) tidak ada batas panjang sama sekali dan tidak ada escape. Kerusakan terbatas pada hasil pencarian yang tidak akurat dan pemanfaatan LIKE tanpa indeks (full scan) pada tabel yang tumbuh. SQL injection tidak terjadi (semua memakai bind parameter).

**Status:** Terbuka. Belum diperbaiki.

---

### m-03 — `register` menghitung percobaan sebelum memeriksa duplikat email (lihat K-03) dan tidak pernah mengaudit pendaftaran berhasil ke `audit_logs`

**File:** `backend/src/routes/auth.ts:96-161` · `backend/src/routes/auth.ts:163-188`

**Bukti:** `writeLog` untuk pendaftaran tidak ada; `grep writeLog` atas `backend/src` menemukan pemakaian di `CHANGE_PASSWORD`, `CREATE_USER`, `EDIT_USER`, `BACKUP_EXPORT`, workflow temuan, komentar, bukti, dan `MASTER_PT_ADD` — tetapi tidak ada `REGISTER`. Audit trail tidak mencatat kapan akun PIC pending dibuat, oleh IP mana. Login berhasil/gagal juga tidak masuk `audit_logs` (hanya dihitung di `login_attempts_v2` yang dapat terhapus oleh login sukses, baris 75).

**Status:** Terbuka. Belum diperbaiki.

---

### m-04 — Duplikasi query "status historis" di `generateMonthlyCutoff`: subquery yang sama disalin tiga kali di dalam satu `INSERT ... SELECT`

**File:** `backend/src/index.ts:125-186`

**Bukti:** Ekspresi `COALESCE((SELECT COALESCE(a.status_after, CASE ... END) FROM action_plan_activities a WHERE ...), CASE WHEN ap.updated_at <= ? ... END, 'Belum Jalan')` muncul tiga kali berurutan (untuk `followup_flag`, `status_at_cutoff`, dan `is_on_progress`), masing-masing dengan bind `cutoffEnd` terpisah (total 12 bind `cutoffEnd` pada baris 184-188). Secara fungsional benar sejauh teruji unit test `cutoff.ts`, tetapi setiap perubahan definisi status historis harus dilakukan di tiga tempat; tidak ada tes integrasi yang memverifikasi hasil snapshot terhadap data aktivitas nyata. Risiko drift saat pemeliharaan.

**Status:** Terbuka. Belum diperbaiki.

---

### m-05 — `verifyToken` di `lib/jwt.ts` tidak dipakai di mana pun (dead export), dan `login_attempts` (v1) adalah tabel yatim

**File:** `backend/src/lib/jwt.ts:11-21` · `backend/migrations/0001_initial.sql:59-63`

**Bukti:** `grep` atas seluruh repo: `verifyToken` hanya terdefinisi, tidak pernah diimpor. Middleware auth memverifikasi inline dengan `hono/jwt` (`middleware/auth.ts:28-30`). Tabel `login_attempts` (0001) tidak pernah dibaca/ditulis kode mana pun (yang dipakai adalah `login_attempts_v2`, migrasi 0005); tabel lama tertinggal tanpa migrasi pembersihan. Dampak: kebingungan pemeliharaan, bukan bug aktif.

**Status:** Terbuka. Belum diperbaiki.

---

### m-06 — Tipe sampah di frontend/backend: `Finding` pada `types.ts` mendeklarasikan kolom yang tidak disediakan backend untuk daftar temuan, dan beberapa field backend tidak terwakili di tipe

**File:** `frontend/src/types.ts:64-96` · `backend/src/routes/findings.ts:190-233` (list) · `backend/src/routes/findings.ts:140-188` (detail)

**Bukti:**

1. Tipe `Finding` menyatakan `no_laporan: string`, `periode: string`, `nama_pt: string` sebagai non-nullable, padahal kolom-kolom itu *nullable* di skema awal (migrasi 0003: `ALTER TABLE findings ADD COLUMN no_laporan TEXT` tanpa NOT NULL) dan catatan migrasi lama dapat bernilai NULL. Frontend mengaksesnya langsung (mis. `FindingsList.tsx` kolom No. Laporan) tanpa fallback untuk beberapa tempat, yang menampilkan string kosong/React tidak melempar — dampak rendah, tetapi tipe tidak jujur terhadap skema.
2. Respons daftar menyertakan `comment_count`, `last_comment`, `last_comment_at`, `last_comment_by` yang ditambahkan manual (`findings.ts:226-232`) — terwakili di tipe. Sebaliknya respons detail menyertakan seluruh baris `findings` (`...finding`, baris 181) termasuk kolom yang tidak dideklarasikan di tipe frontend (`likelihood`, `impact`, `sumber`, `tanggal_audit`, `faktor_penyebab`, dst.), sehingga konsumen tidak dapat mengetahui field apa yang tersedia tanpa membaca SQL.

**Status:** Terbuka. Belum diperbaiki.

---

### m-07 — Halaman Admin: daftar user memuat seluruh user tanpa paginasi/filter, dan label status menyamakan "nonaktif" dengan "Pending (Belum Disetujui)"

**File:** `backend/src/routes/admin.ts:10-16` · `frontend/src/pages/AdminSettings.tsx:236-252`

```ts
// backend/src/routes/admin.ts:10-16
app.get("/users", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, is_active, created_at FROM users ORDER BY created_at DESC"
  ).all();
  return c.json({ data: rows.results });
});
```

```tsx
// frontend/src/pages/AdminSettings.tsx (badge status)
u.is_active === 1 ? "Aktif" : "Pending (Belum Disetujui)"
```

**Bukti & dampak:** `GET /users` tanpa `LIMIT` (aman untuk skala saat ini, tidak untuk ribuan akun). Label UI memperlakukan semua `is_active = 0` sebagai "Pending (Belum Disetujui)" padahal keadaan yang sama juga berarti "dinonaktifkan oleh Admin" — dua makna operasional berbeda yang ditampilkan identik. Tidak ada kolom `disabled_at`/`updated_at` pada `users` yang memungkinkan pembedaan.

**Status:** Terbuka. Belum diperbaiki.

---

### m-08 — `POST /api/master/pt`: nama PT di-`trim` tetapi tidak dibatasi panjangnya selain keunikan DB; frontend membatasi 150 karakter hanya pada input tambah-baru

**File:** `backend/src/routes/master.ts:14-28` · `frontend/src/pages/FindingsList.tsx` (form PT baru)

```ts
app.post("/pt", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  if (!nama) return c.json({ message: "Nama PT wajib diisi" }, 400);

  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO master_pt (id, nama, created_at) VALUES (?, ?, ?)")
      .bind(id, nama, new Date().toISOString()).run();
    await writeLog(c.env.DB, user, "MASTER_PT_ADD", `Menambah PT: ${nama}`);
    return c.json({ id }, 201);
  } catch (e) {
    return c.json({ message: "PT sudah ada atau gagal disimpan" }, 400);
  }
});
```

**Bukti & dampak:** Backend tidak membatasi panjang `nama` (frontend memakai `maxLength={150}` pada input PT baru hanya untuk tampilan). Klien API lain dapat menyisipkan nama PT sangat panjang yang kemudian menggelembungkan dropdown pilih PT. `INSERT` juga tidak memakai `trim` tambahan terhadap spasi internal atau normalisasi case — `PT ABC` dan `pt abc` adalah dua baris berbeda (unik bersifat case-sensitive pada SQLite untuk TEXT), sehingga duplikasi semantik mudah terjadi. Seluruh kegagalan insert disamarkan menjadi pesan 400 yang sama ("PT sudah ada atau gagal disimpan").

**Status:** Terbuka. Belum diperbaiki.

---

### m-09 — `index.html` memuat font eksternal Google tanpa `preconnect` yang dioptimalkan penuh dan tanpa fallback CSP; tidak ada meta keamanan lain

**File:** `frontend/index.html:9-14`

```html
    <link rel="preconnect" href="https://fonts.googleapis.com" />
    <link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
    <link
      href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700;800;900&display=swap"
      rel="stylesheet"
    />
```

**Bukti & dampak:** Ketergantungan runtime pada origin eksternal untuk aplikasi audit internal: bila Google Fonts tidak terjangkau, UI jatuh ke font sistem (dapat diterima), tetapi permintaan keluar ini juga membocorkan alamat IP dan user-agent pengguna ke pihak ketiga pada setiap pemuatan halaman, dan menambah permukaan pasokan. Tidak ada `<meta http-equiv="Content-Security-Policy">` maupun header keamanan dari Pages (tidak ada `public/_headers` di repo; hanya `_redirects` SPA fallback yang berisi `/* /index.html 200`).

**Status:** Terbuka. Belum diperbaiki.

---

### m-10 — `scheduled` cron mengekspor helper cutoff dari `index.ts` sebagai re-export tanpa konsumen

**File:** `backend/src/index.ts:76-80`

```ts
import { getCutoffWindow, getJakartaDateParts, previousPeriod } from "./lib/cutoff";
export { getCutoffWindow, getJakartaDateParts, previousPeriod };
```

**Bukti:** Tidak ada file lain yang mengimpor simbol-simbol ini dari `index.ts` (pencarian atas repo hanya menemukan definisi di `lib/cutoff.ts` dan pemakaiannya di dalam `index.ts` sendiri). Re-export tidak berbahaya, tetapi menandakan sisa refactor dan mengaburkan modul mana yang menjadi sumber kebenaran.

**Status:** Terbuka. Belum diperbaiki.

---

### m-11 — Inversi komentar, duplikasi konstanta status, dan utilitas kecil yang tersebar tanpa sumber tunggal

**File pola (beberapa contoh terverifikasi):**

- Daftar status temuan tersalin sebagai literal di: `findings.ts:7` (`STATUSES`), `dashboard.ts:24-26` (inisialisasi `findings`/`action_plans`), `FindingDetail.tsx:38-44` (`STATUS_BADGE`, `STATUS_HELP`), `Dashboard.tsx` `PillBadge` (`PRIO`/`STATUS`), `FindingsList.tsx` badge status inline. Backend memiliki `deriveFindingStatus` terpusat (`lib/finding-status.ts:15-29`), tetapi frontend tidak berbagi konstanta apa pun dengan backend — perubahan satu status memerlukan penyuntingan di banyak file.
- Helper `runQuery(db, sql, binds)` diduplikasi identik di `findings.ts:12-15` dan `dashboard.ts:8-11`.
- Perhitungan tanggal Jakarta hari ini (`Intl.DateTimeFormat` + `formatToParts`) diduplikasi di `findings.ts:82-88`, `dashboard.ts:56-61`, dan `lib/cutoff.ts` (`getJakartaDateParts`) — dua versi pertama tidak memakai helper yang sudah ada dan teruji.
- `formatBytes` didefinisikan lokal di `AdminSettings.tsx:20-24` tanpa padanan backend; tidak masalah fungsional.

**Status:** Terbuka. Belum diperbaiki.

---

### m-12 — `POST /api/evidence/upload` mengandalkan `file.type` dari klien untuk disposisi MIME sebelum pemeriksaan signature; file tanpa tipe atau dengan tipe tepian ditolak, tetapi pemeriksaan signature hanya membaca 16 byte pertama

**File:** `backend/src/routes/evidence.ts:20-31` · `backend/src/lib/validation.ts:65-100`

```ts
  const validation = validateUpload(file.type, file.size);
  if (validation) return c.json({ message: validation }, 400);
  const nameValidation = validateUploadFileName(file.name, file.type);
  if (nameValidation) return c.json({ message: nameValidation }, 400);
  const signatureError = await validateUploadSignature(file, file.type);
  if (signatureError) return c.json({ message: signatureError }, 400);
```

```ts
// backend/src/lib/validation.ts:85-100
export async function validateUploadSignature(file: File, contentType: string): Promise<string | null> {
  const rule = ALLOWED_UPLOADS[contentType];
  if (!rule) return "Tipe file tidak diizikan";
  const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
  if (head.length < 4) return "Konten file tidak valid";
  const ok = rule.signatures.some((fn) => fn(head));
  if (!ok) return "Konten file tidak sesuai dengan tipe yang diizinkan";
  return null;
}
```

**Bukti & dampak:** Urutan validasi benar (MIME allowlist → nama/ekstensi → magic bytes). Kelemahan yang tersisa bersifat inheren pada pendekatan header-check: untuk format ZIP-based (docx/xlsx/pptx) tanda tangan hanya `PK..`, sehingga file ZIP arbitrer yang berganti nama/ekstensi akan lolos; untuk file OLE hanya 8 byte pertama yang diperiksa. Unduhan memakai `Content-Disposition: attachment` (`evidence.ts:93`) dan `X-Content-Type-Options: nosniff` (baris 94), sehingga risiko eksekusi di browser rendah; tetapi penyimpanan menerima konten yang tidak sepenuhnya cocok dengan ekstensinya. Ini adalah keterbatasan desain yang perlu disadari, didokumentasikan di sini sebagai Minor karena mitigasi unduhan sudah ada.

**Status:** Terbuka. Belum diperbaiki.

---

## Catatan positif yang terverifikasi (bukan temuan)

Agar laporan tidak berat sebelah, hal-hal berikut diperiksa dan **sudah benar** pada commit ini:

1. **Otorisasi per-route konsisten** untuk peran: PIC dibatasi pada plan miliknya di daftar (`findings.ts:104-107`), detail (`findings.ts:156-164`), komentar (`comments.ts:9-20`), bukti (`evidence.ts:37`), dan dashboard (`dashboard.ts:15-22`). PIC tidak dapat membuat/mengedit temuan (`findings.ts:237, 296`), tidak dapat mengarsipkan (`findings.ts:419`), tidak dapat melihat audit log (`audit-logs.ts:9`) maupun versi temuan (`findings.ts:564`).
2. **Pemisahan tugas** auditor: pengguna yang menjadi PIC pada plan tidak boleh memverifikasi plan-nya sendiri (`findings.ts:657`).
3. **Transisi status optimistik** pada `PATCH .../action-plans/:planId`: `UPDATE ... WHERE status = ?` + `INSERT ... SELECT ... WHERE changes() > 0`, lalu pemeriksaan `meta.changes !== 1` → 409 (`findings.ts:671-690`). Aktivitas audit hanya ditulis bila transisi benar-benar terjadi.
4. **Jejak audit pada mutasi utama** melalui `writeLog` (`lib/audit.ts`) untuk buat/edit/arsip/restore/versi/workflow temuan, transisi plan, komentar, bukti, user, backup, dan master PT. (Pengecualian dicatat pada m-03 dan K-02.)
5. **Validasi upload berlapis**: ukuran 10MB, allowlist MIME, kecocokan ekstensi, pemeriksaan magic bytes, sanitasi nama file, kunci R2 acak-UUID, rollback objek R2 bila batch DB gagal (`evidence.ts:20-58`).
6. **Anti CSV-injection** pada export: sel yang diawali `= + - @` dinetralkan dengan prefix apostrof (`findings.ts:120-124`).
7. **Proteksi sesi**: JWT HS256 8 jam dengan `sv` (session_version) yang diverifikasi terhadap DB aktif pada setiap request (`middleware/auth.ts:45-60`); perubahan password menaikkan `sv` (`auth.ts:179-181`).
8. **Rate limit login per (email+IP)** dengan kunci 5 menit setelah 5 kegagalan (`auth.ts:10-11, 28-33, 82-89`) — kecuali kelemahan enumerasi pada M-06.
9. **Typecheck dan unit test lolos** pada saat audit: backend `tsc --noEmit` bersih, `npm test` 13/13 lolos; frontend `tsc --noEmit` bersih. Test mencakup `deriveFindingStatus`, `canDeleteEvidence`, klasifikasi notifikasi, cutoff WIB, dan validasi upload dasar (`finding-status.test.ts`, `cutoff.test.ts`, `validation.test.ts`).
10. **Tidak ditemukan** SQL injection (semua query memakai bind; satu-satunya interpolasi adalah daftar nama tabel statis pada backup dan jumlah placeholder `?` yang dibangun dari jumlah role/ID), tidak ditemukan `dangerouslySetInnerHTML`/`eval`, tidak ditemukan secret yang ter-commit di repo (`.gitignore` mencakup `.dev.vars`, `.env`, `.env.local`).

## Keterbatasan audit ini

- Audit ini **statis terhadap kode di branch `main` commit `5570ffe`**. Tidak ada akses ke database D1 produksi, bucket R2 produksi, dashboard Cloudflare, maupun log runtime; kondisi data nyata (mis. apakah ada snapshot cut-off yang hilang, apakah `risk_matrix` pernah terisi dari sumber lain) tidak dapat dikonfirmasi dari repo saja dan tidak diklaim di laporan ini.
- Tidak ada pengujian dinamis (tidak menjalankan `wrangler dev`, tidak memanggil endpoint dengan kredensial apa pun) demi mematuhi aturan "jangan ubah database produksi / jangan ubah secrets". Dampak yang dinyatakan diturunkan dari alur kode, bukan dari observasi runtime.
- Nomor baris mengacu pada isi file pada commit tersebut; perubahan setelah audit dapat menggesernya.

## Ringkasan hitungan

| Tingkat | Jumlah | ID |
|---|---|---|
| Kritikal | 6 | K-01 … K-06 |
| Mayor | 14 | M-01 … M-14 |
| Minor | 12 | m-01 … m-12 |
| **Total** | **32** | |

*— Akhir laporan TAHAP 1. Tidak ada perbaikan yang dilakukan dalam tahap ini.*
