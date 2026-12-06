import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { hashPassword } from "../lib/password";
import { isValidEmail } from "../lib/validation";
import { auditLogStatement } from "../lib/audit";

const app = new Hono<Env>();

// GET /api/admin/users
app.get("/users", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, is_active, created_at FROM users WHERE is_deleted = 0 ORDER BY created_at DESC"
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
    "SELECT id, nama, email, role, departemen, is_active FROM users WHERE id = ? AND is_deleted = 0"
  ).bind(id).first<{ id: string; nama: string; email: string; role: string; departemen: string | null; is_active: number }>();
  if (!current) return c.json({ message: "User tidak ditemukan" }, 404);

  if (self.id === id && body.role !== undefined && body.role !== current.role) {
    return c.json({ message: "Anda tidak bisa mengubah role akun sendiri" }, 400);
  }

  // Cegah admin menonaktifkan akun sendiri
  if (self.id === id && body.is_active === false) {
    return c.json({ message: "Anda tidak bisa menonaktifkan akun sendiri" }, 400);
  }

  const updates: string[] = [];
  const binds: unknown[] = [];
  const changed: string[] = [];

  if (body.is_active !== undefined) {
    if (typeof body.is_active !== "boolean") {
      return c.json({ message: "Status aktif harus berupa boolean" }, 400);
    }
    updates.push("is_active = ?");
    binds.push(body.is_active ? 1 : 0);
    if (current.is_active !== (body.is_active ? 1 : 0)) changed.push("is_active");
  }
  if (body.role !== undefined) {
    if (!["Admin", "Auditor", "PIC"].includes(body.role)) {
      return c.json({ message: "Role tidak valid" }, 400);
    }
    updates.push("role = ?");
    binds.push(body.role);
    if (current.role !== body.role) changed.push("role");
  }
  if (body.nama !== undefined) {
    const nama = String(body.nama).trim();
    if (!nama) return c.json({ message: "Nama tidak boleh kosong" }, 400);
    updates.push("nama = ?");
    binds.push(nama);
    if (current.nama !== nama) changed.push("nama");
  }
  if (body.departemen !== undefined) {
    const value = body.departemen ? String(body.departemen).trim() : null;
    updates.push("departemen = ?");
    binds.push(value);
    if (current.departemen !== value) changed.push("departemen");
  }
  if (body.password !== undefined) {
    const password = String(body.password);
    if (password.length < 12 || new TextEncoder().encode(password).length > 72) {
      return c.json({ message: "Password harus 12-72 byte" }, 400);
    }
    updates.push("password_hash = ?");
    binds.push(await hashPassword(password));
    changed.push("password");
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);
  if (current.role === "Admin" &&
      ((body.role !== undefined && body.role !== "Admin") || body.is_active === false)) {
    const admins = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0"
    ).first<{ n: number }>();
    if ((admins?.n ?? 0) <= 1) {
      return c.json({ message: "Tidak dapat menonaktifkan atau menurunkan role Admin aktif terakhir" }, 409);
    }
  }

  binds.push(id);
  await c.env.DB.batch([
    c.env.DB.prepare(`UPDATE users SET ${updates.join(", ")} WHERE id = ?`).bind(...binds),
    auditLogStatement(c.env.DB, self, "UPDATE_USER", `Memperbarui user ${current.email}: ${changed.join(", ")}`),
  ]);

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

  if (current.role === "Admin" && current.is_active === 1) {
    const admins = await c.env.DB.prepare(
      "SELECT COUNT(*) AS n FROM users WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0"
    ).first<{ n: number }>();
    if ((admins?.n ?? 0) <= 1) {
      return c.json({ message: "Tidak dapat menghapus Admin aktif terakhir" }, 409);
    }
  }

  await c.env.DB.batch([
    c.env.DB.prepare(
      "UPDATE users SET nama = 'Akun Dihapus', email = ?, password_hash = ?, departemen = NULL, is_active = 0, is_deleted = 1 WHERE id = ? AND is_deleted = 0"
    ).bind(`deleted-${crypto.randomUUID()}@deleted.invalid`, crypto.randomUUID(), id),
    c.env.DB.prepare("DELETE FROM login_attempts WHERE email = ?").bind(current.email),
    auditLogStatement(c.env.DB, self, "DELETE_USER", `Menghapus akses dan menyamarkan akun ${id}`),
  ]);

  return c.json({ message: "Akun dihapus dan aksesnya dicabut. Histori temuan tetap dipertahankan." });
});

export default app;
