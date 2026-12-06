import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auditLogStatement } from "../lib/audit";

const app = new Hono<Env>();

app.get("/pt", async (c) => {
  const rows = await c.env.DB.prepare("SELECT * FROM master_pt ORDER BY nama ASC").all();
  return c.json({ data: rows.results });
});

app.post("/pt", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang dapat mengubah master data" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  if (!nama) return c.json({ message: "Nama PT wajib diisi" }, 400);
  if (nama.length > 200) return c.json({ message: "Nama PT maksimal 200 karakter" }, 400);
  
  const exists = await c.env.DB.prepare("SELECT id FROM master_pt WHERE nama = ?").bind(nama).first();
  if (exists) return c.json({ message: "Nama PT sudah terdaftar" }, 409);

  const id = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare("INSERT INTO master_pt (id, nama, created_at) VALUES (?, ?, ?)")
      .bind(id, nama, new Date().toISOString()),
    auditLogStatement(c.env.DB, user, "MASTER_PT_ADD", `Menambah PT: ${nama}`),
  ]);
  return c.json({ id }, 201);
});

app.delete("/pt/:id", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Admin yang dapat mengubah master data" }, 403);

  const id = c.req.param("id");
  const pt = await c.env.DB.prepare("SELECT nama FROM master_pt WHERE id = ?")
    .bind(id).first<{ nama: string }>();
  if (!pt) return c.json({ message: "Nama PT tidak ditemukan" }, 404);

  await c.env.DB.batch([
    c.env.DB.prepare("DELETE FROM master_pt WHERE id = ?").bind(id),
    auditLogStatement(c.env.DB, user, "MASTER_PT_DELETE", `Menghapus PT dari master: ${pt.nama}`),
  ]);
  return c.json({ message: "Nama PT dihapus dari master. Histori temuan tidak berubah." });
});

export default app;
