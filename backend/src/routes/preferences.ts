import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { getUserPreferences, sanitizePreferences, saveUserPreferences } from "../lib/user-preferences";

const app = new Hono<Env>();

// Preferensi UI milik pengguna sendiri (bukan pengaturan global).
app.get("/", async (c) => {
  const user = c.get("user");
  return c.json({ data: await getUserPreferences(c.env.DB, user.id) });
});

app.put("/", async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const patch = sanitizePreferences(body);
  if (!Object.keys(patch).length) return c.json({ message: "Tidak ada preferensi valid untuk disimpan" }, 400);
  const data = await saveUserPreferences(c.env.DB, user.id, patch);
  return c.json({ data, message: "Preferensi tampilan disimpan" });
});

export default app;
