import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { hashPassword } from "../lib/password";
import { isValidEmail } from "../lib/validation";

const app = new Hono<Env>();

// GET /api/admin/users
app.get("/users", async (c) => {
  const rows = await c.env.DB.prepare(
    "SELECT id, nama, email, role, departemen, is_active, created_at FROM users ORDER BY created_at DESC"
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
  if (password.length < 6) return c.json({ message: "Password minimal 6 karakter" }, 400);
  if (!["Admin", "Auditor", "PIC"].includes(role)) {
    return c.json({ message: "Role tidak valid" }, 400);
  }

  const exists = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(email).first();
  if (exists) return c.json({ message: "Email sudah terdaftar" }, 409);

  const hash = await hashPassword(password);
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    "INSERT INTO users (id, nama, email, password_hash, role, departemen, is_active, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, ?)"
  ).bind(id, nama, email, hash, role, departemen, new Date().toISOString()).run();

  return c.json({ id }, 201);
});

// PATCH /api/admin/users/:id - ubah user / nonaktifkan
app.patch("/users/:id", async (c) => {
  const self = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));

  // Cegah admin menonaktifkan akun sendiri
  if (self.id === id && body.is_active === false) {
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
    updates.push("nama = ?");
    binds.push(nama);
  }
  if (body.departemen !== undefined) {
    updates.push("departemen = ?");
    binds.push(body.departemen ? String(body.departemen).trim() : null);
  }
  if (body.password !== undefined) {
    if (String(body.password).length < 6) {
      return c.json({ message: "Password minimal 6 karakter" }, 400);
    }
    updates.push("password_hash = ?");
    binds.push(await hashPassword(String(body.password)));
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);

  binds.push(id);
  await c.env.DB.prepare(
    `UPDATE users SET ${updates.join(", ")} WHERE id = ?`
  ).bind(...binds).run();

  return c.json({ message: "User diperbarui" });
});

export default app;
