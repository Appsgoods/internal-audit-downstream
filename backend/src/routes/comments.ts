cat > src/routes/comments.ts << 'EOF'
import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

// GET /api/comments/:findingId
app.get("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");

  // Validasi akses: PIC hanya boleh lihat temuan miliknya
  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? LIMIT 1"
    ).bind(findingId, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const rows = await c.env.DB.prepare(
    `SELECT c.*, u.nama, u.role FROM comments c
     JOIN users u ON u.id = c.user_id
     WHERE c.finding_id = ? ORDER BY c.created_at ASC`
  ).bind(findingId).all();

  return c.json({ data: rows.results });
});

// POST /api/comments/:findingId
app.post("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const body = await c.req.json<any>().catch(() => ({}));
  const content = String(body.content || "").trim();
  const actionPlanId = body.action_plan_id || null;

  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);

  // Validasi akses
  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? LIMIT 1"
    ).bind(findingId, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const id = crypto.randomUUID();
  const now = new Date().toISOString();

  await c.env.DB.prepare(
    "INSERT INTO comments (id, finding_id, action_plan_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?, ?)"
  ).bind(id, findingId, actionPlanId, user.id, content, now).run();

  return c.json({ id }, 201);
});

export default app;
EOF
