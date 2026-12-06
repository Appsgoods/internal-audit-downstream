import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

app.get("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");

  // Cek apakah findingId valid
  if (!findingId) return c.json({ data: [] });

  try {
    if (user.role === "PIC") {
      const access = await c.env.DB.prepare(
        "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? LIMIT 1"
      ).bind(findingId, user.id).first();
      if (!access) return c.json({ message: "Akses ditolak" }, 403);
    }

    // Query komentar
    const rows = await c.env.DB.prepare(
      `SELECT c.*, u.nama, u.role FROM comments c
       LEFT JOIN users u ON u.id = c.user_id
       WHERE c.finding_id = ? ORDER BY c.created_at ASC`
    ).bind(findingId).all();

    return c.json({ data: rows.results || [] });
  } catch (error) {
    console.error("DB Error on GET comments:", error);
    return c.json({ data: [] }); // Jangan crash seluruh halaman jika komentar error
  }
});

app.post("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const body = await c.req.json<any>().catch(() => ({}));
  const content = String(body.content || "").trim();
  
  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);

  try {
    if (user.role === "PIC") {
      const access = await c.env.DB.prepare(
        "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? LIMIT 1"
      ).bind(findingId, user.id).first();
      if (!access) return c.json({ message: "Akses ditolak" }, 403);
    }

    const id = crypto.randomUUID();
    const now = new Date().toISOString();

    await c.env.DB.prepare(
      "INSERT INTO comments (id, finding_id, action_plan_id, user_id, content, created_at) VALUES (?, ?, NULL, ?, ?, ?)"
    ).bind(id, findingId, user.id, content, now).run();

    return c.json({ id }, 201);
  } catch (error: any) {
    console.error("DB Error on POST comment:", error);
    return c.json({ message: "Gagal menyimpan komentar ke database: " + error.message }, 500);
  }
});

export default app;