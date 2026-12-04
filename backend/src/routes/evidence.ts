cat > src/routes/evidence.ts << 'EOF'
import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { validateUpload } from "../lib/validation";

const app = new Hono<Env>();

// POST /api/evidence/upload
app.post("/upload", async (c) => {
  const user = c.get("user");
  
  const formData = await c.req.parseBody();
  const file = formData["file"] as File;
  const findingId = formData["finding_id"] as string;
  const actionPlanId = formData["action_plan_id"] as string;

  if (!file || !findingId || !actionPlanId) {
    return c.json({ message: "File, ID Temuan, dan ID Action Plan wajib diisi" }, 400);
  }

  // Validasi ukuran & tipe file
  const err = validateUpload(file.type, file.size);
  if (err) return c.json({ message: err }, 400);

  // Validasi akses
  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE id = ? AND pic_id = ?"
    ).bind(actionPlanId, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const ext = file.name.split('.').pop() || 'bin';
  const r2Key = `evidence/${findingId}/${actionPlanId}/${crypto.randomUUID()}.${ext}`;
  
  // Upload ke Cloudflare R2
  await c.env.EVIDENCE_BUCKET.put(r2Key, file.stream(), {
    httpMetadata: { contentType: file.type },
  });

  // Simpan metadata ke D1
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  
  await c.env.DB.prepare(
    `INSERT INTO evidence_files (id, action_plan_id, finding_id, uploaded_by, r2_key, file_name, content_type, size_bytes, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, actionPlanId, findingId, user.id, r2Key, file.name, file.type, file.size, now).run();

  return c.json({ id, file_name: file.name }, 201);
});

// GET /api/evidence/:id - Download/lihat file
app.get("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");

  const ev = await c.env.DB.prepare("SELECT * FROM evidence_files WHERE id = ?").bind(id).first<any>();
  if (!ev) return c.json({ message: "File tidak ditemukan" }, 404);

  // Validasi akses (PIC hanya bisa akses miliknya)
  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE id = ? AND pic_id = ?"
    ).bind(ev.action_plan_id, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const object = await c.env.EVIDENCE_BUCKET.get(ev.r2_key);
  if (!object) return c.json({ message: "File fisik tidak ditemukan di storage" }, 404);

  return new Response(object.body, {
    headers: {
      "Content-Type": ev.content_type || "application/octet-stream",
      "Content-Disposition": `inline; filename="${ev.file_name}"`,
    },
  });
});

export default app;
EOF
