import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

app.get("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const requestedPage = Number(c.req.query("page") || 1);
  const query = (c.req.query("q") || "").trim();
  if (!Number.isSafeInteger(requestedPage) || requestedPage < 1) {
    return c.json({ message: "Halaman tidak valid" }, 400);
  }
  if (query.length > 200) return c.json({ message: "Pencarian maksimal 200 karakter" }, 400);

  const filter = query
    ? "WHERE user_nama LIKE ? OR user_role LIKE ? OR action LIKE ? OR details LIKE ?"
    : "";
  const search = query ? [`%${query}%`, `%${query}%`, `%${query}%`, `%${query}%`] : [];
  const totalRow = await c.env.DB.prepare(
    `SELECT COUNT(*) AS n FROM audit_logs ${filter}`
  ).bind(...search).first<{ n: number }>();
  const total = totalRow?.n ?? 0;
  const pageSize = 20;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const page = Math.min(requestedPage, totalPages);
  const rows = await c.env.DB.prepare(
    `SELECT * FROM audit_logs ${filter}
     ORDER BY created_at DESC, id DESC
     LIMIT ? OFFSET ?`
  ).bind(...search, pageSize, (page - 1) * pageSize).all();
  return c.json({ data: rows.results ?? [], page, total, total_pages: totalPages });
});

export default app;