import { Hono, type Context } from "hono";
import type { Env } from "../middleware/auth";
import { hashPassword } from "../lib/password";
import { isValidEmail } from "../lib/validation";
import { writeLog } from "../lib/audit";
import { createNotification } from "../lib/notifications";
import { buildBackupSnapshot } from "../lib/backup";
import { UNASSIGNED_PIC_EMAIL } from "../lib/findings-import";
import { generateResetToken, hashResetToken, resetTokenExpiry } from "../lib/password-reset";
import { resolveAppBaseUrl } from "../lib/appUrl";
import { parseCsvText } from "../lib/csv";
import { deleteDemoData, generateTempPassword, getDemoStatus, resetCompanyData, seedDemo } from "../lib/demo";
import { restoreBackup } from "../lib/restore";
import { CACHE_KEYS, cacheDelete, sessionEpochKey } from "../lib/cache";
import { dashboardStatsStatement } from "../lib/dashboard-stats";
import { canonicalRole, isAdminSystem, isJobLevel } from "../lib/access-control";
import {
  deleteAnalyticsImportPermanent,
  deleteAssignmentPermanent,
  deleteDocumentPermanent,
  deleteFindingPermanent,
  deleteReportPermanent,
  deleteSignatureDocumentPermanent,
} from "../lib/permanent-delete";

const app = new Hono<Env>();

function canonicalFrom(role: string, level: string): string {
  if (role === "PIC" || level === "pic") return "auditee_pic";
  if (level === "admin") return "admin";
  if (level === "manager") return "manager";
  if (level === "supervisor") return "supervisor";
  return "staff_auditor";
}

// GET /api/admin/users
app.get("/users", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, jabatan, is_active, is_demo, access_mode, job_level, created_at FROM users ORDER BY created_at DESC"
  ).all();
  return c.json({ data: rows.results });
});

// POST /api/admin/users - tambah user
app.post("/users", async (c) => {
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  const email = String(body.email || "").trim().toLowerCase();
  const password = String(body.password || "");
  const role = String(body.role || "");
  const departemen = body.departemen ? String(body.departemen).trim() : null;
  const jabatan = body.jabatan ? String(body.jabatan).trim() : null;

  if (!nama || !email || !password || !role) {
    return c.json({ message: "Nama, email, password, dan role wajib diisi" }, 400);
  }
  if (nama.length > 120) return c.json({ message: "Nama terlalu panjang" }, 400);
  if (!isValidEmail(email)) return c.json({ message: "Format email tidak valid" }, 400);
  if (password.length < 10) return c.json({ message: "Password minimal 10 karakter" }, 400);
  if (!["Admin", "Auditor", "PIC"].includes(role)) {
    return c.json({ message: "Role tidak valid" }, 400);
  }
  const accessMode = String(body.access_mode || "normal");
  if (!["normal", "readonly"].includes(accessMode)) {
    return c.json({ message: "Mode akses tidak valid" }, 400);
  }
  if (accessMode === "readonly" && role !== "Auditor") {
    return c.json({ message: "Mode Manajemen (read-only) hanya untuk role Auditor" }, 400);
  }
  if (departemen && departemen.length > 120) return c.json({ message: "Departemen terlalu panjang" }, 400);
  if (jabatan && jabatan.length > 120) return c.json({ message: "Jabatan terlalu panjang" }, 400);
  const jobLevelRaw = body.job_level !== undefined ? String(body.job_level) : "";
  if (jobLevelRaw && !isJobLevel(jobLevelRaw)) return c.json({ message: "Level jabatan tidak valid" }, 400);
  const jobLevel = jobLevelRaw || (role === "PIC" ? "pic" : role === "Admin" ? "manager" : "staff");
  const canonical = canonicalFrom(role, jobLevel);

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);

  const hash = await hashPassword(password);
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      "INSERT INTO users (id, nama, email, password_hash, role, departemen, jabatan, is_active, access_mode, job_level, canonical_role, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?, ?, ?)"
    ).bind(id, nama, email, hash, role, departemen, jabatan, accessMode, jobLevel, canonical, new Date().toISOString()).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("UNIQUE")) {
      return c.json({ message: "Email sudah terdaftar" }, 409);
    }
    throw error;
  }
  await writeLog(c.env.DB, c.get("user"), "CREATE_USER", `Membuat akun ${email} dengan role ${role}`);

  return c.json({ id }, 201);
});

// PATCH /api/admin/users/:id - ubah user / nonaktifkan
app.patch("/users/:id", async (c) => {
  const self = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  if (body.is_active !== undefined && ![true, false, 0, 1].includes(body.is_active)) {
    return c.json({ message: "Status aktif harus berupa boolean atau 0/1" }, 400);
  }
  if (body.role !== undefined && !["Admin", "Auditor", "PIC"].includes(body.role)) {
    return c.json({ message: "Role tidak valid" }, 400);
  }
  const willDeactivate = body.is_active === false || body.is_active === 0;
  const target = await c.env.DB.prepare("SELECT id, role, is_active, nama FROM users WHERE id = ?")
    .bind(id).first<{ id: string; role: string; is_active: number; nama: string }>();
  if (!target) return c.json({ message: "Pengguna tidak ditemukan" }, 404);

  const removesPicResponsibility = target.role === "PIC" &&
    (willDeactivate || (body.role !== undefined && body.role !== "PIC"));
  if (removesPicResponsibility) {
    const assigned = await c.env.DB.prepare(`SELECT COUNT(*) AS n FROM action_plans
      WHERE pic_id = ? AND archived_at IS NULL AND status != 'Terverifikasi'`)
      .bind(id).first<{ n: number }>();
    if ((assigned?.n ?? 0) > 0) {
      return c.json({ message: `PIC masih memiliki ${assigned?.n ?? 0} Action Plan yang belum terverifikasi. Alihkan penanggung jawab terlebih dahulu.` }, 409);
    }
  }

  // Proteksi jumlah Admin aktif juga diterapkan di klausa UPDATE agar aman dari dua perubahan bersamaan.
  const removesAdminAccess = target.role === "Admin" &&
    ((body.role !== undefined && body.role !== "Admin") || willDeactivate);

  // Cegah admin menonaktifkan akun sendiri
  if (self.id === id && willDeactivate) {
    return c.json({ message: "Anda tidak bisa menonaktifkan akun sendiri" }, 400);
  }

  const updates: string[] = [];
  const binds: unknown[] = [];

  if (body.is_active !== undefined) {
    updates.push("is_active = ?");
    binds.push(body.is_active ? 1 : 0);
  }
  if (body.role !== undefined) {
    if (!["Admin", "Auditor", "PIC"].includes(body.role)) {
      return c.json({ message: "Role tidak valid" }, 400);
    }
    updates.push("role = ?");
    binds.push(body.role);
  }
  if (body.nama !== undefined) {
    const nama = String(body.nama).trim();
    if (!nama) return c.json({ message: "Nama tidak boleh kosong" }, 400);
    if (nama.length > 120) return c.json({ message: "Nama terlalu panjang" }, 400);
    updates.push("nama = ?");
    binds.push(nama);
  }
  if (body.email !== undefined) {
    const email = String(body.email).trim().toLowerCase();
    if (!email) return c.json({ message: "Email tidak boleh kosong" }, 400);
    if (!isValidEmail(email)) return c.json({ message: "Format email tidak valid" }, 400);
    const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ? AND id != ?").bind(email, id).first();
    if (exists) return c.json({ message: "Email sudah digunakan pengguna lain" }, 409);
    updates.push("email = ?");
    binds.push(email);
  }
  if (body.departemen !== undefined) {
    const dep = body.departemen ? String(body.departemen).trim() : null;
    if (dep && dep.length > 120) return c.json({ message: "Departemen terlalu panjang" }, 400);
    updates.push("departemen = ?");
    binds.push(dep);
  }
  if (body.jabatan !== undefined) {
    const jabatan = body.jabatan ? String(body.jabatan).trim() : null;
    if (jabatan && jabatan.length > 120) return c.json({ message: "Jabatan terlalu panjang" }, 400);
    updates.push("jabatan = ?");
    binds.push(jabatan);
  }
  if (body.access_mode !== undefined) {
    const mode = String(body.access_mode);
    if (!["normal", "readonly"].includes(mode)) {
      return c.json({ message: "Mode akses tidak valid" }, 400);
    }
    const effectiveRole = body.role !== undefined ? String(body.role) : target.role;
    if (mode === "readonly" && effectiveRole !== "Auditor") {
      return c.json({ message: "Mode Manajemen (read-only) hanya untuk role Auditor" }, 400);
    }
    updates.push("access_mode = ?");
    binds.push(mode);
  }
  if (body.job_level !== undefined) {
    const level = String(body.job_level);
    if (!isJobLevel(level)) return c.json({ message: "Level jabatan tidak valid" }, 400);
    const effectiveRole = body.role !== undefined ? String(body.role) : target.role;
    updates.push("job_level = ?", "canonical_role = ?");
    binds.push(level, canonicalFrom(effectiveRole, level));
  } else if (body.role !== undefined) {
    const level = body.role === "PIC" ? "pic" : body.role === "Admin" ? "manager" : "staff";
    updates.push("job_level = ?", "canonical_role = ?");
    binds.push(level, canonicalFrom(String(body.role), level));
  }
  if (body.password !== undefined && String(body.password).length > 0) {
    if (String(body.password).length < 10) {
      return c.json({ message: "Password minimal 10 karakter" }, 400);
    }
    updates.push("password_hash = ?");
    binds.push(await hashPassword(String(body.password)));
    updates.push("session_version = session_version + 1");
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  binds.push(id);
  const guard = removesAdminAccess
    ? " AND (role != 'Admin' OR is_active != 1 OR (SELECT COUNT(*) FROM users WHERE role = 'Admin' AND is_active = 1) > 1)"
    : "";
  const result = await c.env.DB.prepare(
    `UPDATE users SET ${updates.join(", ")} WHERE id = ?${guard}`
  ).bind(...binds).run();
  if (!result.success) return c.json({ message: "Gagal memperbarui pengguna" }, 500);
  if ((result.meta?.changes ?? 0) !== 1) {
    return c.json({ message: "Perubahan ditolak: minimal harus ada satu Admin aktif." }, 409);
  }
  // Perubahan password / status / level/role membatalkan cache sesi pengguna itu.
  if (body.password !== undefined || body.is_active !== undefined || body.role !== undefined || body.job_level !== undefined) {
    await cacheDelete(c, sessionEpochKey(id));
  }
  await writeLog(c.env.DB, self, "EDIT_USER", `Memperbarui akun ${target.nama} (${id})`);

  return c.json({ message: "User diperbarui" });
});

// Buat tautan reset password untuk pengguna — khusus Super Admin (route /api/admin
// sudah dilindungi allow("Admin")). Token asli hanya dikembalikan sekali di respons ini;
// Super Admin membagikannya lewat kanal tepercaya miliknya kepada pengguna.
app.post("/users/:id/reset-link", async (c) => {
  const self = c.get("user");
  const id = c.req.param("id");
  const target = await c.env.DB.prepare("SELECT id, nama, email, is_active FROM users WHERE id = ?")
    .bind(id).first<{ id: string; nama: string; email: string; is_active: number }>();
  if (!target) return c.json({ message: "Pengguna tidak ditemukan" }, 404);
  if (target.is_active !== 1) return c.json({ message: "Akun belum aktif; tautan reset tidak dibuat." }, 400);
  const nowIso = new Date().toISOString();
  const token = generateResetToken();
  const expiresAt = resetTokenExpiry();
  await c.env.DB.batch([
    c.env.DB.prepare("UPDATE password_reset_tokens SET used_at = ? WHERE user_id = ? AND used_at IS NULL").bind(nowIso, id),
    c.env.DB.prepare(
      "INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), id, await hashResetToken(token), expiresAt, nowIso),
  ]);
  await writeLog(c.env.DB, self, "RESET_LINK_CREATED", `Membuat tautan reset password untuk ${target.nama} (${target.email})`);
  // Tautan harus mengarah ke origin frontend (Pages), bukan origin Worker.
  const origin = resolveAppBaseUrl(c.env, c.req.header("Origin"), new URL(c.req.url).origin);
  return c.json({ reset_url: `${origin}/reset-password?token=${token}`, expires_at: expiresAt });
});

app.get("/backup", async (c) => {
  const snapshot = await buildBackupSnapshot(c.env.DB);
  await writeLog(c.env.DB, c.get("user"), "BACKUP_EXPORT", "Mengunduh backup data (JSON)");
  return c.json(snapshot);
});

// Ringkasan seluruh bukti untuk pengelolaan kapasitas R2.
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

// Daftar bukti untuk backup ZIP: metadata + URL unduhan file fisik dari R2
// agar browser dapat memasukkan file asli hasil upload PIC ke dalam ZIP.
app.get("/evidence-files", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT ef.id, ef.file_name FROM evidence_files ef ORDER BY ef.created_at ASC`
  ).all<{ id: string; file_name: string }>();
  const files = (rows.results ?? []).map((row) => ({
    id: row.id,
    file_name: row.file_name,
    download_url: `/api/evidence/${row.id}`,
  }));
  return c.json({ data: files });
});

// POST /api/admin/findings/archive-all — arsipkan seluruh temuan aktif sekaligus.
// Sengaja berupa pengarsipan lunak (archived_at), bukan DELETE permanen: temuan
// tetap dapat dipulihkan satu per satu oleh Admin dari daftar arsip, dan bukti
// di R2 tidak ikut terhapus. Wajib konfirmasi ketik "HAPUS SEMUA" dari UI.
app.post("/findings/archive-all", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Akses ditolak" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  if (body.confirm !== "HAPUS SEMUA") {
    return c.json({ message: "Konfirmasi tidak valid. Ketik HAPUS SEMUA untuk melanjutkan." }, 400);
  }
  const countRow = await c.env.DB.prepare("SELECT COUNT(*) AS n FROM findings WHERE archived_at IS NULL AND is_demo = 0").first<{ n: number }>();
  const archived = countRow?.n ?? 0;
  if (archived === 0) return c.json({ message: "Tidak ada temuan aktif untuk diarsipkan", archived: 0 });

  const now = new Date().toISOString();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE action_plans SET archived_at = ?, updated_at = ?
       WHERE archived_at IS NULL AND finding_id IN (SELECT id FROM findings WHERE archived_at IS NULL AND is_demo = 0)`
    ).bind(now, now),
    c.env.DB.prepare("UPDATE findings SET archived_at = ?, updated_at = ? WHERE archived_at IS NULL AND is_demo = 0").bind(now, now),
    dashboardStatsStatement(c.env.DB, 0),
  ]);
  await writeLog(c.env.DB, user, "ARCHIVE_ALL_FINDINGS", `Mengarsipkan semua temuan aktif (${archived} temuan beserta action plan-nya)`);
  return c.json({ message: `Berhasil mengarsipkan ${archived} temuan aktif`, archived });
});

// GET /api/admin/action-plans/unassigned — jumlah action plan yang masih
// ber-PIC "PIC Belum Ditentukan" (hasil import dengan nama PIC tak dikenal).
app.get("/action-plans/unassigned", async (c) => {
  const ph = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(UNASSIGNED_PIC_EMAIL).first<{ id: string }>();
  if (!ph) return c.json({ count: 0, pic_id: null });
  const row = await c.env.DB.prepare(
    "SELECT COUNT(*) AS n FROM action_plans WHERE pic_id = ? AND archived_at IS NULL"
  ).bind(ph.id).first<{ n: number }>();
  return c.json({ count: row?.n ?? 0, pic_id: ph.id });
});

// POST /api/admin/action-plans/reassign-unassigned — tetapkan semua action plan
// "PIC Belum Ditentukan" kepada satu PIC aktif secara massal.
app.post("/action-plans/reassign-unassigned", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const toPicId = String(body.to_pic_id || "");
  if (!toPicId) return c.json({ message: "PIC tujuan wajib dipilih" }, 400);
  const pic = await c.env.DB.prepare("SELECT id, nama FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_demo = 0")
    .bind(toPicId).first<{ id: string; nama: string }>();
  if (!pic) return c.json({ message: "PIC tujuan tidak ditemukan atau tidak aktif" }, 400);
  const ph = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(UNASSIGNED_PIC_EMAIL).first<{ id: string }>();
  if (!ph || ph.id === toPicId) return c.json({ message: "Tidak ada action plan yang belum ditentukan", reassigned: 0 });

  const now = new Date().toISOString();
  const res = await c.env.DB.prepare(
    "UPDATE action_plans SET pic_id = ?, updated_at = ? WHERE pic_id = ? AND archived_at IS NULL"
  ).bind(toPicId, now, ph.id).run();
  const reassigned = res.meta?.changes ?? 0;
  if (reassigned > 0) {
    await writeLog(c.env.DB, user, "REASSIGN_UNASSIGNED_PLANS", `Menetapkan ${reassigned} action plan yang belum ditentukan kepada ${pic.nama}`);
    await createNotification(c.env.DB, {
      userId: toPicId,
      type: "PLAN_ASSIGNED",
      title: "Action Plan ditugaskan (massal)",
      message: `${reassigned} action plan ditetapkan kepada Anda melalui penetapan massal Admin.`,
    });
  }
  return c.json({ message: `${reassigned} action plan ditetapkan kepada ${pic.nama}`, reassigned });
});

// --- Langkah 1 portabel: import PIC, mode demo, reset data perusahaan ---

// Import PIC dari CSV (nama,email,departemen). Akun dibuat nonaktif
// (menunggu diaktifkan Admin + tautan reset) dengan kata sandi acak
// yang tidak dibagikan — Admin membagikan tautan reset seperti biasa.
app.post("/users/import-pic", async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas CSV wajib diisi" }, 400);
  if (file.size > 2 * 1024 * 1024) return c.json({ message: "Ukuran berkas CSV maksimal 2MB" }, 400);
  const rows = parseCsvText(await file.text());
  if (!rows.length) return c.json({ message: "Berkas CSV kosong atau tidak terbaca" }, 400);
  const first = rows[0].map((cell) => cell.trim().toLowerCase());
  const hasHeader = first[0] === "nama" || first[1] === "email";
  const dataRows = hasHeader ? rows.slice(1) : rows;
  if (dataRows.length > 200) return c.json({ message: "Maksimum 200 PIC per import" }, 400);

  let created = 0;
  let skipped = 0;
  const errors: string[] = [];
  const statements: D1PreparedStatement[] = [];
  const now = new Date().toISOString();
  for (let i = 0; i < dataRows.length; i++) {
    const nama = String(dataRows[i][0] || "").trim();
    const email = String(dataRows[i][1] || "").trim().toLowerCase();
    const departemenRaw = String(dataRows[i][2] || "").trim();
    const departemen = departemenRaw ? departemenRaw.slice(0, 120) : null;
    const rowNo = hasHeader ? i + 2 : i + 1;
    if (!nama || nama.length > 120 || !isValidEmail(email)) {
      skipped++;
      if (errors.length < 10) errors.push(`Baris ${rowNo}: nama/email tidak valid`);
      continue;
    }
    const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
    if (exists) {
      skipped++;
      continue;
    }
    const hash = await hashPassword(generateTempPassword(16));
    statements.push(
      c.env.DB.prepare(
        "INSERT INTO users (id, nama, email, password_hash, role, departemen, is_active, created_at) VALUES (?, ?, ?, ?, 'PIC', ?, 0, ?)"
      ).bind(crypto.randomUUID(), nama, email, hash, departemen, now)
    );
    created++;
  }
  // Hash password tetap dihitung per baris (CPU), tetapi INSERT dikirim
  // sebagai batch agar tidak satu round trip per PIC.
  for (let i = 0; i < statements.length; i += 50) {
    await c.env.DB.batch(statements.slice(i, i + 50));
  }
  await writeLog(c.env.DB, user, "USERS_IMPORTED_PIC", `Import PIC dari CSV: ${created} akun dibuat (nonaktif), ${skipped} dilewati`);
  return c.json({
    created,
    skipped,
    errors,
    message: `Import PIC selesai: ${created} akun dibuat (nonaktif, aktifkan lalu bagikan tautan reset), ${skipped} dilewati`,
  });
});

// Status Mode Demo: aktif + sisa artefak (akun/temuan/bukti) meski sudah nonaktif.
app.get("/demo/status", async (c) => {
  return c.json({ data: await getDemoStatus(c.env.DB) });
});

// Mode Demo Portofolio: buat data contoh fiktif (sekali tampilkan kredensial).
app.post("/demo/activate", async (c) => {
  const user = c.get("user");
  try {
    const result = await seedDemo(c.env.DB, c.env.EVIDENCE_BUCKET, user);
    await cacheDelete(c, CACHE_KEYS.branding);
    if (result.alreadyActive) {
      return c.json({ message: "Data demo sudah ada. Reset akun & data demo terlebih dahulu untuk membuat ulang." }, 409);
    }
    return c.json({
      data: { findings_created: result.findingsCreated, credentials: result.credentials },
      message: `Mode demo aktif dengan ${result.findingsCreated} temuan fiktif. Kredensial demo hanya tampil sekali di sini.`,
    }, 201);
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Gagal mengaktifkan mode demo" }, 400);
  }
});

// Hapus seluruh data demo (temuan fiktif + akun demo) sekali klik.
app.delete("/demo", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  if (String(body?.confirm || "") !== "HAPUS DEMO") {
    return c.json({ message: "Ketik HAPUS DEMO untuk konfirmasi" }, 400);
  }
  const result = await deleteDemoData(c.env.DB, c.env.EVIDENCE_BUCKET, user);
  await cacheDelete(c, CACHE_KEYS.branding);
  return c.json({ ...result, message: `Data demo dihapus (${result.findingsDeleted} temuan fiktif, ${result.usersDeleted} akun demo)` });
});

// Restore backup JSON (hasil unduhan Admin → Backup). Pengguna tidak
// pernah ditimpa (backup tidak memuat kata sandi); baris yang referensi
// penggunanya tidak ada di database ini dilewati dan dilaporkan.
app.post("/restore", async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  if (String(form.confirm || "") !== "RESTORE") {
    return c.json({ message: "Ketik RESTORE untuk konfirmasi restore" }, 400);
  }
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas backup JSON wajib diisi" }, 400);
  if (file.size > 20 * 1024 * 1024) return c.json({ message: "Ukuran berkas backup maksimal 20MB" }, 400);
  let snapshot: unknown;
  try {
    snapshot = JSON.parse(await file.text());
  } catch {
    return c.json({ message: "Berkas backup bukan JSON yang valid" }, 400);
  }
  try {
    const result = await restoreBackup(c.env.DB, c.env.EVIDENCE_BUCKET, snapshot, user);
    await cacheDelete(c, CACHE_KEYS.branding);
    return c.json({
      ...result,
      message: `Restore selesai. ${Object.values(result.restored).reduce((a, b) => a + b, 0)} baris dipulihkan, ${result.skipped} dilewati. Muat ulang halaman untuk melihat data.` ,
    });
  } catch (error) {
    return c.json({ message: error instanceof Error ? error.message : "Restore gagal" }, 400);
  }
});

// Reset data perusahaan: hapus semua temuan/action plan/bukti/notifikasi
// operasional BESERTA akun & jejak demo, tanpa menyentuh pengguna asli,
// master data, branding, dan pengaturan.
app.post("/reset-company-data", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  if (String(body?.confirm || "") !== "RESET") {
    return c.json({ message: "Ketik RESET untuk konfirmasi" }, 400);
  }
  const result = await resetCompanyData(c.env.DB, c.env.EVIDENCE_BUCKET, user);
  await cacheDelete(c, CACHE_KEYS.branding);
  return c.json({
    ...result,
    message: `Reset selesai: ${result.findingsDeleted} temuan dan ${result.evidenceDeleted} berkas bukti dihapus` +
      `${result.demoUsersDeleted ? `, termasuk ${result.demoUsersDeleted} akun demo` : ""}. Aplikasi siap dipakai dengan data asli; pengguna asli, master data, dan pengaturan dipertahankan.`,
  });
});

// --- Hapus permanen (khusus Admin Sistem / "akun dewa") ---
// Berbeda dari arsip: data dan turunannya benar-benar dihapus. Wajib konfirmasi
// ketik "HAPUS PERMANEN"; aksi tetap dicatat di audit log.
async function permanentDeleteGuard(c: Context<Env>): Promise<{ reason: string } | Response> {
  const user = c.get("user");
  if (!isAdminSystem(user)) return c.json({ message: "Hanya Admin Sistem yang dapat menghapus permanen" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  if (String(body?.confirm || "") !== "HAPUS PERMANEN") {
    return c.json({ message: 'Ketik "HAPUS PERMANEN" untuk konfirmasi' }, 400);
  }
  return { reason: typeof body?.reason === "string" ? body.reason.trim().slice(0, 500) : "" };
}

app.delete("/permanent/findings/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteFindingPermanent(c.env.DB, c.env.EVIDENCE_BUCKET, id);
  if (!result) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen temuan ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""} (${JSON.stringify(result.deleted)}, ${result.r2Deleted} objek R2)`);
  return c.json({ ...result, message: "Temuan dihapus permanen" });
});

app.delete("/permanent/reports/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteReportPermanent(c.env.DB, c.env.EVIDENCE_BUCKET, id);
  if (!result) return c.json({ message: "Laporan tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen laporan ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""} (${JSON.stringify(result.deleted)}, ${result.r2Deleted} objek R2)`);
  return c.json({ ...result, message: "Laporan dihapus permanen" });
});

app.delete("/permanent/documents/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteDocumentPermanent(c.env.DB, c.env.EVIDENCE_BUCKET, id);
  if (!result) return c.json({ message: "Dokumen arsip tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen dokumen arsip ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""}`);
  return c.json({ ...result, message: "Dokumen arsip dihapus permanen" });
});

app.delete("/permanent/assignments/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteAssignmentPermanent(c.env.DB, id);
  if (!result) return c.json({ message: "Penugasan tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen penugasan ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""} (${JSON.stringify(result.deleted)})`);
  return c.json({ ...result, message: "Penugasan dihapus permanen (temuan terkait dilepas tautannya)" });
});

app.delete("/permanent/signature-documents/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteSignatureDocumentPermanent(c.env.DB, c.env.EVIDENCE_BUCKET, id);
  if (!result) return c.json({ message: "Dokumen tanda tangan tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen dokumen tanda tangan ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""}`);
  return c.json({ ...result, message: "Dokumen tanda tangan dihapus permanen" });
});

app.delete("/permanent/analytics-imports/:id", async (c) => {
  const guard = await permanentDeleteGuard(c);
  if (guard instanceof Response) return guard;
  const id = c.req.param("id") ?? "";
  const result = await deleteAnalyticsImportPermanent(c.env.DB, id);
  if (!result) return c.json({ message: "Import analitik tidak ditemukan" }, 404);
  await writeLog(c.env.DB, c.get("user"), "PERMANENT_DELETE",
    `Menghapus permanen import analitik ${id}${guard.reason ? ` — alasan: ${guard.reason}` : ""}`);
  return c.json({ ...result, message: "Import analitik dihapus permanen" });
});

export default app;
