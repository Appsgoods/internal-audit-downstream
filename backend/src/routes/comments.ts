import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auditLogStatement } from "../lib/audit";
import { notifyRolesStatement, notifyUserStatement } from "../lib/notifications";

const app = new Hono<Env>();

app.get("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");

  const finding = await c.env.DB.prepare(
    "SELECT id, judul FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(findingId).first();
  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  if (user.role === "PIC") {
    const access = await c.env.DB.prepare(
      "SELECT id FROM action_plans WHERE finding_id = ? AND pic_id = ? AND archived_at IS NULL LIMIT 1"
    ).bind(findingId, user.id).first();
    if (!access) return c.json({ message: "Akses ditolak" }, 403);
  }

  const picCommentFilter = user.role === "PIC"
    ? "AND (c.action_plan_id IS NULL OR EXISTS (SELECT 1 FROM action_plans ap WHERE ap.id = c.action_plan_id AND ap.pic_id = ? AND ap.archived_at IS NULL))"
    : "";
  const binds = user.role === "PIC" ? [findingId, user.id] : [findingId];
  const rows = await c.env.DB.prepare(
    `SELECT c.*, u.nama, COALESCE(c.user_role, u.role) AS role FROM comments c
     LEFT JOIN users u ON u.id = c.user_id
     WHERE c.finding_id = ? ${picCommentFilter} ORDER BY c.created_at ASC`
  ).bind(...binds).all();

  return c.json({ data: rows.results });
});

app.post("/:findingId", async (c) => {
  const user = c.get("user");
  const findingId = c.req.param("findingId");
  const body = await c.req.json<any>().catch(() => ({}));
  const content = String(body.content || "").trim();
  const actionPlanId = body.action_plan_id ? String(body.action_plan_id) : null;
  let actionPlanPicId: string | null = null;
  let actionPlanTitle: string | null = null;
  
  if (!content) return c.json({ message: "Komentar tidak boleh kosong" }, 400);
  if (content.length > 2000) return c.json({ message: "Komentar maksimal 2.000 karakter" }, 400);

  const finding = await c.env.DB.prepare(
    "SELECT id FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(findingId).first();
  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);

  if (user.role === "PIC" && !actionPlanId) {
    return c.json({ message: "Pilih Action Plan untuk komentar tindak lanjut" }, 400);
  }
  if (actionPlanId) {
    const access = await c.env.DB.prepare(
      `SELECT id, pic_id, tindakan FROM action_plans
       WHERE id = ? AND finding_id = ? AND archived_at IS NULL`
    ).bind(actionPlanId, findingId).first<{ id: string; pic_id: string; tindakan: string }>();
    if (!access) return c.json({ message: "Action Plan tidak ditemukan" }, 404);
    actionPlanPicId = access.pic_id;
    actionPlanTitle = access.tindakan;
    if (user.role === "PIC" && access.pic_id !== user.id) {
      return c.json({ message: "Akses ditolak" }, 403);
    }
  } else if (user.role === "PIC") {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const id = crypto.randomUUID();
  const activityId = crypto.randomUUID();
  const now = new Date().toISOString();
  const statements = [
    c.env.DB.prepare(
      "INSERT INTO comments (id, finding_id, action_plan_id, user_id, user_role, content, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
    ).bind(id, findingId, actionPlanId, user.id, user.role, content, now),
  ];
  if (actionPlanId) {
    statements.push(c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, created_at)
       VALUES (?, ?, ?, ?, 'COMMENT', ?)`
    ).bind(activityId, actionPlanId, user.id, user.role, now));
  }
  statements.push(auditLogStatement(
    c.env.DB,
    user,
    "CREATE_COMMENT",
    actionPlanTitle
      ? `Menambahkan komentar pada tindak lanjut "${actionPlanTitle}" untuk temuan "${finding.judul}"`
      : `Menambahkan komentar pada temuan "${finding.judul}"`
  ));
  if (actionPlanId && actionPlanPicId && user.role === "PIC") {
    statements.push(notifyRolesStatement(c.env.DB, {
      actor: user,
      findingId,
      actionPlanId,
      type: "PIC_COMMENT",
      title: "PIC menambahkan catatan",
      message: "PIC menambahkan catatan pada tindak lanjut.",
      createdAt: now,
      activityId,
    }, ["Admin", "Auditor"]));
  } else if (actionPlanId && actionPlanPicId) {
    statements.push(notifyUserStatement(c.env.DB, {
      recipientId: actionPlanPicId,
      actor: user,
      findingId,
      actionPlanId,
      type: "FOLLOWUP_COMMENT",
      title: "Komentar baru pada tindak lanjut",
      message: "Ada komentar baru pada tindak lanjut.",
      createdAt: now,
      activityId,
    }));
  }
  await c.env.DB.batch(statements);

  return c.json({ id }, 201);
});

export default app;