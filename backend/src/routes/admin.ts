import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { hashPassword } from "../lib/password";
import { isValidEmail } from "../lib/validation";
import { auditLogStatement, auditLogStatementAfterChange } from "../lib/audit";
import { notifyUserStatement } from "../lib/notifications";

const app = new Hono<Env>();

app.get("/action-plans", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.tindakan, ap.target_tanggal, ap.status, ap.pic_id,
            f.judul, u.nama AS pic_nama, u.email AS pic_email
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     JOIN users u ON u.id = ap.pic_id
     WHERE ap.archived_at IS NULL AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL
     ORDER BY ap.target_tanggal ASC, f.nomor ASC
     LIMIT 200`
  ).all();
  return c.json({ data: rows.results ?? [] });
});

app.post("/action-plans/reassign", async (c) => {
  const body = await c.req.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
  const rawIds = body.action_plan_ids;
  const picId = typeof body.pic_id === "string" ? body.pic_id : "";
  if (!Array.isArray(rawIds) || rawIds.length === 0 || rawIds.length > 50 ||
      rawIds.some((id) => typeof id !== "string" || !id) || !picId) {
    return c.json({ message: "Pilih 1–50 tindak lanjut dan PIC tujuan yang valid" }, 400);
  }
  const actionPlanIds = [...new Set(rawIds as string[])];
  if (actionPlanIds.length !== rawIds.length) {
    return c.json({ message: "Daftar tindak lanjut tidak boleh berisi duplikat" }, 400);
  }

  const targetPic = await c.env.DB.prepare(
    "SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_deleted = 0"
  ).bind(picId).first();
  if (!targetPic) return c.json({ message: "PIC tujuan tidak ditemukan atau tidak aktif" }, 400);

  const placeholders = actionPlanIds.map(() => "?").join(", ");
  const selected = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.pic_id, f.nomor, f.judul
     FROM action_plans ap JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id IN (${placeholders}) AND ap.archived_at IS NULL
       AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL`
  ).bind(...actionPlanIds).all<{
    id: string;
    finding_id: string;
    pic_id: string;
    nomor: string;
    judul: string;
  }>();
  const plans = selected.results ?? [];
  if (plans.length !== actionPlanIds.length) {
    return c.json({ message: "Sebagian tindak lanjut sudah berubah atau tidak lagi dapat dialihkan. Muat ulang daftar." }, 409);
  }
  if (plans.some((plan) => plan.pic_id === picId)) {
    return c.json({ message: "PIC tujuan sudah memiliki salah satu tindak lanjut yang dipilih" }, 400);
  }

  const user = c.get("user");
  const now = new Date().toISOString();
  const activityIds = plans.map(() => crypto.randomUUID());
  const activitySelects: string[] = [];
  const activityBinds: unknown[] = [];
  for (const [index, plan] of plans.entries()) {
    activitySelects.push("SELECT ?, ?, ?, ?, 'ASSIGNMENT_CHANGE', ?, ? WHERE changes() = ?");
    activityBinds.push(
      activityIds[index],
      plan.id,
      user.id,
      user.role,
      JSON.stringify({ from_pic_id: plan.pic_id, to_pic_id: picId }),
      now,
      actionPlanIds.length
    );
  }
  const statements: D1PreparedStatement[] = [
    c.env.DB.prepare(
      `UPDATE action_plans SET pic_id = ?, updated_at = ?
       WHERE id IN (${placeholders}) AND archived_at IS NULL AND status != 'Terverifikasi'
         AND pic_id != ?
         AND EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_deleted = 0)
         AND (SELECT COUNT(*) FROM action_plans ap
              JOIN findings f ON f.id = ap.finding_id
              WHERE ap.id IN (${placeholders}) AND ap.archived_at IS NULL
                AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL
                AND ap.pic_id != ?) = ?`
    ).bind(picId, now, ...actionPlanIds, picId, picId, ...actionPlanIds, picId, actionPlanIds.length),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
       ${activitySelects.join(" UNION ALL ")}`
    ).bind(...activityBinds),
  ];

  for (const [index, plan] of plans.entries()) {
    const activityId = activityIds[index];
    statements.push(c.env.DB.prepare(
      `INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at)
       SELECT ?, ?, ?, ?, 'REASSIGN_ACTION_PLAN', ?, ?
       WHERE EXISTS (SELECT 1 FROM action_plan_activities WHERE id = ?)`
    ).bind(
      crypto.randomUUID(), user.id, user.nama, user.role,
      `Mengalihkan tindak lanjut ${plan.id} dari ${plan.pic_id} ke ${picId}`,
      now, activityId
    ));
    statements.push(notifyUserStatement(c.env.DB, {
      recipientId: picId,
      actor: user,
      findingId: plan.finding_id,
      actionPlanId: plan.id,
      type: "ACTION_REASSIGNED",
      title: "Tindak lanjut dialihkan kepada Anda",
      message: `Tindak lanjut untuk temuan "${plan.judul}" kini menjadi tanggung jawab Anda.`,
      createdAt: now,
      activityId,
    }));
  }

  const results = await c.env.DB.batch(statements);
  if ((results[0]?.meta.changes ?? 0) !== actionPlanIds.length) {
    return c.json({ message: "Pengalihan tidak diterapkan karena ada perubahan bersamaan. Muat ulang daftar." }, 409);
  }
  return c.json({ message: `${actionPlanIds.length} tindak lanjut berhasil dialihkan`, count: actionPlanIds.length });
});

// GET /api/admin/users
app.get("/users", async (c) => {
  const rows = await c.env.DB.prepare(
    `SELECT u.id, u.nama, u.email, u.role, u.departemen, u.is_active,
            u.approval_status, u.created_at,
            (SELECT COUNT(*) FROM action_plans ap
             JOIN findings f ON f.id = ap.finding_id
             WHERE ap.pic_id = u.id AND ap.archived_at IS NULL
               AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL) AS assigned_plan_count
     FROM users u WHERE u.is_deleted = 0 ORDER BY u.created_at DESC`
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

  if (!nama || !email || !password || !role) {
    return c.json({ message: "Nama, email, password, dan role wajib diisi" }, 400);
  }
  if (!isValidEmail(email)) return c.json({ message: "Format email tidak valid" }, 400);
  if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
    return c.json({ message: "Password harus 12-72 byte" }, 400);
  }
  if (!["Admin", "Auditor", "PIC"].includes(role)) {
    return c.json({ message: "Role tidak valid" }, 400);
  }

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);

  const hash = await hashPassword(password);
  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      "INSERT INTO users (id, nama, email, password_hash, role, departemen, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)"
    ).bind(id, nama, email, hash, role, departemen, new Date().toISOString()),
    auditLogStatement(c.env.DB, c.get("user"), "CREATE_USER", `Membuat user ${email} dengan role ${role}`),
  ]);

  return c.json({ id }, 201);
});

// PATCH /api/admin/users/:id - ubah user / nonaktifkan
app.patch("/users/:id", async (c) => {
  const self = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));

  const current = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, is_active, approval_status FROM users WHERE id = ? AND is_deleted = 0"
  ).bind(id).first<{
    id: string;
    nama: string;
    email: string;
    role: string;
    departemen: string | null;
    is_active: number;
    approval_status: "pending" | "approved";
  }>();
  if (!current) return c.json({ message: "User tidak ditemukan" }, 404);

  if (body.approve !== undefined) {
    if (body.approve !== true || Object.keys(body).length !== 1) {
      return c.json({ message: "Permintaan persetujuan tidak valid" }, 400);
    }
    if (current.approval_status !== "pending" || current.is_active === 1) {
      return c.json({ message: "Pendaftaran ini sudah diproses" }, 409);
    }
    const approval = await c.env.DB.batch([
      c.env.DB.prepare(
        `UPDATE users
         SET approval_status = 'approved', is_active = 1, session_version = session_version + 1
         WHERE id = ? AND is_deleted = 0 AND approval_status = 'pending' AND is_active = 0`
      ).bind(id),
      auditLogStatementAfterChange(
        c.env.DB,
        self,
        "APPROVE_REGISTRATION",
        JSON.stringify({ email: current.email, role: current.role })
      ),
    ]);
    if ((approval[0]?.meta.changes ?? 0) === 0) {
      return c.json({ message: "Pendaftaran sudah diproses oleh Admin lain. Muat ulang daftar." }, 409);
    }
    return c.json({ message: "Pendaftaran disetujui dan akun berhasil diaktifkan." });
  }

  if (current.approval_status === "pending" && body.is_active === true) {
    return c.json({ message: "Setujui pendaftaran terlebih dahulu untuk mengaktifkan akun" }, 409);
  }

  if (self.id === id && body.role !== undefined && body.role !== current.role) {
    return c.json({ message: "Anda tidak bisa mengubah role akun sendiri" }, 400);
  }

  // Cegah admin menonaktifkan akun sendiri
  if (self.id === id && body.is_active === false) {
    return c.json({ message: "Anda tidak bisa menonaktifkan akun sendiri" }, 400);
  }

  const updates: string[] = [];
  const binds: unknown[] = [];
  const auditChanges: Record<string, { before: unknown; after: unknown }> = {};

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") {
      return c.json({ message: "Status aktif harus berupa boolean" }, 400);
    }
    updates.push("is_active = ?");
    binds.push(body.is_active ? 1 : 0);
    if (current.is_active !== (body.is_active ? 1 : 0)) {
      auditChanges.is_active = { before: current.is_active === 1, after: body.is_active };
    }
  }
  if (body.role !== undefined) {
    if (!["Admin", "Auditor", "PIC"].includes(body.role)) {
      return c.json({ message: "Role tidak valid" }, 400);
    }
    updates.push("role = ?");
    binds.push(body.role);
    if (current.role !== body.role) {
      auditChanges.role = { before: current.role, after: body.role };
    }
  }
  if (body.nama !== undefined) {
    const nama = String(body.nama).trim();
    if (!nama) return c.json({ message: "Nama tidak boleh kosong" }, 400);
    updates.push("nama = ?");
    binds.push(nama);
    if (current.nama !== nama) {
      auditChanges.nama = { before: current.nama, after: nama };
    }
  }
  if (body.departemen !== undefined) {
    const value = body.departemen ? String(body.departemen).trim() : null;
    updates.push("departemen = ?");
    binds.push(value);
    if (current.departemen !== value) {
      auditChanges.departemen = { before: current.departemen, after: value };
    }
  }
  if (body.password !== undefined) {
    const password = String(body.password);
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return c.json({ message: "Password harus 12-72 byte" }, 400);
    }
    updates.push("password_hash = ?");
    binds.push(await hashPassword(password));
    auditChanges.password = { before: "[redacted]", after: "[changed]" };
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);
  const accessChange = (body.role !== undefined && body.role !== current.role) ||
    (body.is_active === false && current.is_active === 1);
  const removesActiveAdmin = current.role === "Admin" && current.is_active === 1 &&
    ((body.role !== undefined && body.role !== "Admin") || body.is_active === false);
  if (accessChange) {
    const assigned = await c.env.DB.prepare(
      `SELECT COUNT(*) AS n FROM action_plans ap
       JOIN findings f ON f.id = ap.finding_id
       WHERE ap.pic_id = ? AND ap.archived_at IS NULL
         AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL`
    ).bind(id).first<{ n: number }>();
    if ((assigned?.n ?? 0) > 0) {
      return c.json({ message: "Alihkan semua tindak lanjut yang belum diverifikasi ke PIC aktif sebelum mengubah role atau menonaktifkan akun." }, 409);
    }
  }

  if (removesActiveAdmin) {
    const admins = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0"
    ).first<{ n: number }>();
    if ((admins?.n ?? 0) <= 1) {
      return c.json({ message: "Tidak dapat menonaktifkan atau menurunkan role Admin aktif terakhir" }, 409);
    }
  }

  binds.push(id);
  const accessGuard = accessChange
    ? ` AND NOT EXISTS (
         SELECT 1 FROM action_plans ap JOIN findings f ON f.id = ap.finding_id
         WHERE ap.pic_id = users.id AND ap.archived_at IS NULL
           AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL
       )`
    : "";
  const lastAdminGuard = removesActiveAdmin
    ? ` AND (SELECT COUNT(*) FROM users
         WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0) > 1`
    : "";
  if (body.password !== undefined || accessChange) {
    updates.push("session_version = session_version + 1");
    auditChanges.sessions = { before: "active", after: "revoked" };
  }
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET ${updates.join(", ")}
       WHERE id = ? AND is_deleted = 0${accessGuard}${lastAdminGuard}`
    ).bind(...binds),
    auditLogStatementAfterChange(
      c.env.DB,
      self,
      "UPDATE_USER",
      JSON.stringify({ email: current.email, changes: auditChanges })
    ),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Perubahan akun tidak dapat diterapkan. Periksa tugas PIC dan Admin aktif, lalu muat ulang." }, 409);
  }

  return c.json({ message: "User diperbarui" });
});

// DELETE /api/admin/users/:id - revoke access while retaining audit references
app.delete("/users/:id", async (c) => {
  const self = c.get("user");
  const id = c.req.param("id");
  if (self.id === id) {
    return c.json({ message: "Anda tidak bisa menghapus akun sendiri" }, 400);
  }

  const current = await c.env.DB.prepare(
    "SELECT id, email, role, is_active FROM users WHERE id = ? AND is_deleted = 0"
  ).bind(id).first<{ id: string; email: string; role: string; is_active: number }>();
  if (!current) return c.json({ message: "User tidak ditemukan" }, 404);

  const assigned = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.pic_id = ? AND ap.archived_at IS NULL
       AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL`
  ).bind(id).first<{ n: number }>();
  if ((assigned?.n ?? 0) > 0) {
    return c.json({ message: "Alihkan semua tindak lanjut yang belum diverifikasi ke PIC aktif sebelum menghapus akun." }, 409);
  }

  const removesActiveAdmin = current.role === "Admin" && current.is_active === 1;
  if (removesActiveAdmin) {
    const admins = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0"
    ).first<{ n: number }>();
    if ((admins?.n ?? 0) <= 1) {
      return c.json({ message: "Tidak dapat menghapus Admin aktif terakhir" }, 409);
    }
  }

  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE users SET nama = 'Akun Dihapus', email = ?, password_hash = ?,
              departemen = NULL, is_active = 0, is_deleted = 1,
              session_version = session_version + 1
       WHERE id = ? AND is_deleted = 0
         AND (? = 0 OR (SELECT COUNT(*) FROM users
           WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0) > 1)
         AND NOT EXISTS (
           SELECT 1 FROM action_plans ap JOIN findings f ON f.id = ap.finding_id
           WHERE ap.pic_id = users.id AND ap.archived_at IS NULL
             AND ap.status != 'Terverifikasi' AND f.archived_at IS NULL
         )`
    ).bind(`deleted-${crypto.randomUUID()}@deleted.invalid`, crypto.randomUUID(), id, removesActiveAdmin ? 1 : 0),
    auditLogStatementAfterChange(c.env.DB, self, "DELETE_USER", `Menghapus akses dan menyamarkan akun ${id}`),
    c.env.DB.prepare("DELETE FROM login_attempts WHERE email = ? AND changes() = 1").bind(current.email),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Alihkan semua tindak lanjut yang belum diverifikasi ke PIC aktif sebelum menghapus akun." }, 409);
  }

  return c.json({ message: "Akun dihapus dan aksesnya dicabut. Histori temuan tetap dipertahankan." });
});

export default app;
