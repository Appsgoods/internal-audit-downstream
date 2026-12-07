import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { auditLogStatement } from "../lib/audit";
import { syncFindingStatusStatement } from "../lib/finding-status";
import { notifyRolesStatement, notifyUserStatement } from "../lib/notifications";
import { isValidDate } from "../lib/validation";

const app = new Hono<Env>();

const statuses = ["Belum Jalan", "Jalan", "Selesai", "Terverifikasi", "Perlu Perbaikan"] as const;
type ActionPlanStatus = typeof statuses[number];
type ActionPlanRole = Env["Variables"]["user"]["role"];
// The existing D1 check constraint still uses this legacy value; clients see one unified category.
const LEGACY_PLAN_TYPE = "Korektif";

export function canTransitionActionPlan(
  role: ActionPlanRole,
  current: ActionPlanStatus,
  next: ActionPlanStatus
): boolean {
  if (role === "PIC") {
    return (
      (current === "Belum Jalan" && next === "Jalan") ||
      (current === "Jalan" && next === "Selesai") ||
      (current === "Perlu Perbaikan" && (next === "Jalan" || next === "Selesai"))
    );
  }

  return current === "Selesai" && (next === "Terverifikasi" || next === "Perlu Perbaikan");
}

app.post("/", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Akses ditolak" }, 403);

  const body = await c.req.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
  const findingId = typeof body.finding_id === "string" ? body.finding_id : "";
  const tindakan = typeof body.tindakan === "string" ? body.tindakan.trim() : "";
  const picId = typeof body.pic_id === "string" ? body.pic_id : "";
  const targetTanggal = typeof body.target_tanggal === "string" ? body.target_tanggal : "";

  if (!findingId || !tindakan || !picId || !targetTanggal) {
    return c.json({ message: "Temuan, tindakan, PIC, dan target tanggal wajib diisi" }, 400);
  }
  if (tindakan.length > 5000) return c.json({ message: "Tindakan maksimal 5.000 karakter" }, 400);
  if (body.jenis !== undefined && !["Korektif", "Preventif", "Tindak Lanjut"].includes(String(body.jenis))) {
    return c.json({ message: "Jenis tindak lanjut tidak valid" }, 400);
  }
  if (!isValidDate(targetTanggal)) return c.json({ message: "Target tanggal tidak valid" }, 400);

  const finding = await c.env.DB.prepare(
    "SELECT id, status, judul FROM findings WHERE id = ? AND archived_at IS NULL"
  ).bind(findingId).first<{ id: string; status: string; judul: string }>();
  if (!finding) return c.json({ message: "Temuan tidak ditemukan" }, 404);
  if (finding.status === "Closed") return c.json({ message: "Temuan yang sudah ditutup tidak menerima Action Plan baru" }, 409);

  const pic = await c.env.DB.prepare(
    "SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1"
  ).bind(picId).first();
  if (!pic) return c.json({ message: "PIC tidak ditemukan atau tidak aktif" }, 400);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  const activityId = crypto.randomUUID();
  await c.env.DB.batch([
    c.env.DB.prepare(
      `INSERT INTO action_plans
       (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, 'Belum Jalan', ?, ?)`
    ).bind(id, findingId, tindakan, LEGACY_PLAN_TYPE, picId, targetTanggal, now, now),
    syncFindingStatusStatement(c.env.DB, findingId, now),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
       VALUES (?, ?, ?, ?, 'CREATED', ?, ?)`
    ).bind(activityId, id, user.id, user.role, JSON.stringify({ status: "Belum Jalan" }), now),
    auditLogStatement(c.env.DB, user, "CREATE_ACTION_PLAN", `Membuat tindak lanjut untuk temuan "${finding.judul}"`),
    notifyUserStatement(c.env.DB, {
      recipientId: picId,
      actor: user,
      findingId,
      actionPlanId: id,
      type: "ACTION_ASSIGNED",
      title: "Tindak lanjut baru ditugaskan",
      message: `Anda mendapat tindak lanjut baru: ${tindakan}`,
      createdAt: now,
      activityId,
    }),
  ]);

  return c.json({ id }, 201);
});

app.patch("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<Record<string, unknown>>().catch((): Record<string, unknown> => ({}));
  const existing = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.tindakan, ap.pic_id, ap.target_tanggal,
            ap.status, ap.updated_at, f.judul AS finding_title
     FROM action_plans ap JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(id).first<{
    id: string;
    finding_id: string;
    tindakan: string;
    pic_id: string;
    target_tanggal: string;
    status: ActionPlanStatus;
    updated_at: string | null;
    finding_title: string;
  }>();
  if (!existing) return c.json({ message: "Action Plan tidak ditemukan" }, 404);
  if (user.role === "PIC" && existing.pic_id !== user.id) {
    return c.json({ message: "Akses ditolak" }, 403);
  }

  const updates: string[] = [];
  const binds: unknown[] = [];
  const changedFields: string[] = [];
  const auditChanges: Record<string, { before: unknown; after: unknown }> = {};
  let reassignedPicId: string | null = null;

  if (user.role !== "PIC") {
    if (body.tindakan !== undefined) {
      if (typeof body.tindakan !== "string" || !body.tindakan.trim() || body.tindakan.trim().length > 5000) {
        return c.json({ message: "Tindakan wajib diisi dan maksimal 5.000 karakter" }, 400);
      }
      if (body.tindakan.trim() !== existing.tindakan) {
        updates.push("tindakan = ?");
        binds.push(body.tindakan.trim());
        changedFields.push("tindakan");
        auditChanges.tindakan = { before: existing.tindakan, after: body.tindakan.trim() };
      }
    }
    if (body.jenis !== undefined && !["Korektif", "Preventif", "Tindak Lanjut"].includes(String(body.jenis))) {
      return c.json({ message: "Jenis tindak lanjut tidak valid" }, 400);
    }
    if (body.pic_id !== undefined) {
      if (typeof body.pic_id !== "string" || !body.pic_id) return c.json({ message: "PIC tidak valid" }, 400);
      if (body.pic_id !== existing.pic_id) {
        const pic = await c.env.DB.prepare(
          "SELECT id FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1"
        ).bind(body.pic_id).first();
        if (!pic) return c.json({ message: "PIC tidak ditemukan atau tidak aktif" }, 400);
        updates.push("pic_id = ?");
        binds.push(body.pic_id);
        changedFields.push("pic_id");
        reassignedPicId = body.pic_id;
        auditChanges.pic_id = { before: existing.pic_id, after: body.pic_id };
      }
    }
    if (body.target_tanggal !== undefined) {
      if (typeof body.target_tanggal !== "string" || !isValidDate(body.target_tanggal)) {
        return c.json({ message: "Target tanggal tidak valid" }, 400);
      }
      if (body.target_tanggal !== existing.target_tanggal) {
        updates.push("target_tanggal = ?");
        binds.push(body.target_tanggal);
        changedFields.push("target_tanggal");
        auditChanges.target_tanggal = { before: existing.target_tanggal, after: body.target_tanggal };
      }
    }
  } else if (["tindakan", "jenis", "pic_id", "target_tanggal"].some((field) => body[field] !== undefined)) {
    return c.json({ message: "PIC hanya dapat memperbarui status Action Plan miliknya" }, 403);
  }

  const statusValue = body.status;
  let nextStatus: ActionPlanStatus | undefined;
  let note: string | undefined;
  if (statusValue !== undefined) {
    if (typeof statusValue !== "string" || !statuses.includes(statusValue as ActionPlanStatus)) {
      return c.json({ message: "Status Action Plan tidak valid" }, 400);
    }
    nextStatus = statusValue as ActionPlanStatus;
    if (!canTransitionActionPlan(user.role, existing.status, nextStatus)) {
      return c.json({ message: "Perubahan status Action Plan tidak diizinkan" }, 409);
    }
    if (nextStatus === "Selesai") {
      const evidence = await c.env.DB.prepare(
        "SELECT COUNT(*) AS n FROM evidence_files WHERE action_plan_id = ?"
      ).bind(id).first<{ n: number }>();
      if ((evidence?.n ?? 0) === 0) {
        return c.json({ message: "Unggah minimal satu file evidence sebelum mengirim tindak lanjut ke auditor" }, 409);
      }
    }

    if (body.verification_note !== undefined) {
      if (typeof body.verification_note !== "string" || body.verification_note.trim().length > 2000) {
        return c.json({ message: "Catatan maksimal 2.000 karakter" }, 400);
      }
      note = body.verification_note.trim();
    }
    if (nextStatus === "Perlu Perbaikan" && !note) {
      return c.json({ message: "Catatan wajib diisi saat meminta perbaikan" }, 400);
    }

    updates.push("status = ?");
    binds.push(nextStatus);
    if (nextStatus === "Terverifikasi") {
      updates.push("verified_by = ?", "verified_at = ?", "verification_note = ?");
      binds.push(user.id, new Date().toISOString(), note || null);
    } else {
      updates.push("verified_by = NULL", "verified_at = NULL", "verification_note = ?");
      binds.push(note || null);
    }
  } else if (body.verification_note !== undefined) {
    return c.json({ message: "Catatan hanya dapat diubah saat memperbarui status" }, 400);
  }

  if (updates.length === 0) return c.json({ message: "Tidak ada data untuk diubah" }, 400);
  if (existing.status === "Terverifikasi" && !nextStatus) {
    return c.json({ message: "Action Plan yang sudah terverifikasi tidak dapat diedit" }, 409);
  }

  const now = new Date().toISOString();
  updates.push("updated_at = ?");
  binds.push(now, id, existing.status, existing.updated_at || "");

  const activityId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const activityType = nextStatus ? "STATUS_CHANGE" : "PLAN_EDIT";
  const detail = nextStatus
    ? JSON.stringify({ from: existing.status, to: nextStatus, note: note || null })
    : JSON.stringify({ changes: auditChanges });
  const reassignmentGuard = reassignedPicId
    ? " AND EXISTS (SELECT 1 FROM users WHERE id = ? AND role = 'PIC' AND is_active = 1 AND is_deleted = 0)"
    : "";
  const evidenceGuard = nextStatus === "Selesai"
    ? " AND EXISTS (SELECT 1 FROM evidence_files WHERE action_plan_id = action_plans.id)"
    : "";
  const notifications = [];
  if (nextStatus === "Selesai" && user.role === "PIC") {
    notifications.push(notifyRolesStatement(c.env.DB, {
      actor: user,
      findingId: existing.finding_id,
      actionPlanId: id,
      type: "VERIFICATION_REQUESTED",
      title: "Tindak lanjut menunggu verifikasi",
      message: "PIC mengirim tindak lanjut untuk diperiksa.",
      createdAt: now,
      activityId,
    }, ["Admin", "Auditor"]));
  } else if (nextStatus === "Terverifikasi" || nextStatus === "Perlu Perbaikan") {
    notifications.push(notifyUserStatement(c.env.DB, {
      recipientId: existing.pic_id,
      actor: user,
      findingId: existing.finding_id,
      actionPlanId: id,
      type: nextStatus === "Terverifikasi" ? "FOLLOWUP_VERIFIED" : "REPAIR_REQUESTED",
      title: nextStatus === "Terverifikasi" ? "Tindak lanjut diverifikasi" : "Perlu perbaikan",
      message: nextStatus === "Terverifikasi"
        ? "Tindak lanjut telah disetujui auditor."
        : "Auditor meminta perbaikan pada tindak lanjut.",
      createdAt: now,
      activityId,
    }));
  } else if (changedFields.includes("pic_id")) {
    if (reassignedPicId) {
      notifications.push(notifyUserStatement(c.env.DB, {
        recipientId: reassignedPicId,
        actor: user,
        findingId: existing.finding_id,
        actionPlanId: id,
        type: "ACTION_REASSIGNED",
        title: "Tindak lanjut dialihkan kepada Anda",
        message: "Tindak lanjut kini menjadi tanggung jawab Anda.",
        createdAt: now,
        activityId,
      }));
    }
  }
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE action_plans SET ${updates.join(", ")}
       WHERE id = ? AND archived_at IS NULL
         AND EXISTS (SELECT 1 FROM findings WHERE id = action_plans.finding_id AND archived_at IS NULL)
         AND status = ? AND COALESCE(updated_at, '') = ?${reassignmentGuard}${evidenceGuard}`
    ).bind(...binds, ...(reassignedPicId ? [reassignedPicId] : [])),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
       SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`
    ).bind(activityId, id, user.id, user.role, activityType, detail, now),
    c.env.DB.prepare(
      `INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at)
       SELECT ?, ?, ?, ?, 'UPDATE_ACTION_PLAN', ?, ?
       WHERE EXISTS (SELECT 1 FROM action_plan_activities WHERE id = ?)`
    ).bind(
      auditId,
      user.id,
      user.nama,
      user.role,
      `Memperbarui tindak lanjut "${existing.tindakan}" pada temuan "${existing.finding_title}": ${activityType}`,
      now,
      activityId
    ),
    syncFindingStatusStatement(c.env.DB, existing.finding_id, now),
    ...notifications,
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Action Plan berubah bersamaan; muat ulang lalu coba lagi" }, 409);
  }

  return c.json({ message: "Action Plan berhasil diperbarui" });
});

app.delete("/:id", async (c) => {
  const user = c.get("user");
  if (user.role === "PIC") return c.json({ message: "Hanya Admin atau Auditor yang dapat membatalkan tindak lanjut" }, 403);

  const id = c.req.param("id");
  const existing = await c.env.DB.prepare(
    `SELECT ap.id, ap.finding_id, ap.tindakan, f.judul AS finding_title,
            CASE WHEN ap.status = 'Belum Jalan'
              AND NOT EXISTS (SELECT 1 FROM evidence_files ef WHERE ef.action_plan_id = ap.id)
              AND NOT EXISTS (SELECT 1 FROM comments cm WHERE cm.action_plan_id = ap.id)
              AND NOT EXISTS (
                SELECT 1 FROM action_plan_activities apa
                WHERE apa.action_plan_id = ap.id AND apa.activity_type != 'CREATED'
              )
              THEN 1 ELSE 0 END AS can_archive
     FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(id).first<{ id: string; finding_id: string; tindakan: string; finding_title: string; can_archive: number }>();
  if (!existing) return c.json({ message: "Tindak lanjut tidak ditemukan" }, 404);
  if (existing.can_archive !== 1) {
    return c.json({
      message: "Hanya tindak lanjut yang belum dimulai dan belum memiliki aktivitas, bukti, atau komentar yang dapat dibatalkan.",
    }, 409);
  }

  const now = new Date().toISOString();
  const activityId = crypto.randomUUID();
  const auditId = crypto.randomUUID();
  const results = await c.env.DB.batch([
    c.env.DB.prepare(
      `UPDATE action_plans SET archived_at = ?, updated_at = ?
       WHERE id = ? AND archived_at IS NULL AND status = 'Belum Jalan'
         AND NOT EXISTS (SELECT 1 FROM evidence_files ef WHERE ef.action_plan_id = action_plans.id)
         AND NOT EXISTS (SELECT 1 FROM comments cm WHERE cm.action_plan_id = action_plans.id)
         AND NOT EXISTS (
           SELECT 1 FROM action_plan_activities apa
           WHERE apa.action_plan_id = action_plans.id AND apa.activity_type != 'CREATED'
         )`
    ).bind(now, now, id),
    c.env.DB.prepare(
      `INSERT INTO action_plan_activities
       (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, created_at)
       SELECT ?, ?, ?, ?, 'ARCHIVED', ?, ? WHERE changes() = 1`
    ).bind(activityId, id, user.id, user.role, JSON.stringify({ reason: "Dibatalkan sebelum mulai" }), now),
    c.env.DB.prepare(
      `INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at)
       SELECT ?, ?, ?, ?, 'ARCHIVE_ACTION_PLAN', ?, ?
       WHERE EXISTS (SELECT 1 FROM action_plan_activities WHERE id = ?)`
    ).bind(
      auditId,
      user.id,
      user.nama,
      user.role,
      `Membatalkan tindak lanjut "${existing.tindakan}" pada temuan "${existing.finding_title}"`,
      now,
      activityId
    ),
    syncFindingStatusStatement(c.env.DB, existing.finding_id, now),
  ]);
  if ((results[0]?.meta.changes ?? 0) === 0) {
    return c.json({ message: "Tindak lanjut berubah bersamaan; muat ulang lalu coba lagi." }, 409);
  }

  return c.json({ message: "Tindak lanjut dibatalkan. Histori audit tetap tersimpan." });
});

app.get("/:id/activities", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const plan = await c.env.DB.prepare(
    `SELECT ap.id, ap.pic_id FROM action_plans ap
     JOIN findings f ON f.id = ap.finding_id
     WHERE ap.id = ? AND ap.archived_at IS NULL AND f.archived_at IS NULL`
  ).bind(id).first<{ id: string; pic_id: string }>();
  if (!plan) return c.json({ message: "Action Plan tidak ditemukan" }, 404);
  if (user.role === "PIC" && plan.pic_id !== user.id) return c.json({ message: "Akses ditolak" }, 403);

  const rows = await c.env.DB.prepare(
    `SELECT apa.id, apa.actor_role, apa.activity_type, apa.detail, apa.created_at, u.nama AS actor_nama
     FROM action_plan_activities apa
     JOIN users u ON u.id = apa.actor_user_id
     WHERE apa.action_plan_id = ? ORDER BY apa.created_at ASC`
  ).bind(id).all();
  return c.json({ data: rows.results ?? [] });
});

export default app;
