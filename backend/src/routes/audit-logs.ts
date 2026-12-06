import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

app.get("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const rows = await c.env.DB.prepare("SELECT * FROM audit_logs ORDER BY created_at DESC LIMIT 200").all();
  return c.json({ data: rows.results });
});

export default app;