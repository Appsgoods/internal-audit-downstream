import type { AuditActor } from "./audit";

type NotificationInput = {
  recipientId: string;
  actor: AuditActor;
  findingId: string;
  actionPlanId: string;
  type: string;
  title: string;
  message: string;
  createdAt: string;
  activityId?: string;
};

export function notifyUserStatement(db: D1Database, input: NotificationInput): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO notifications
       (id, recipient_user_id, actor_user_id, finding_id, action_plan_id, type, title, message, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?
     WHERE ? != ? AND EXISTS (
       SELECT 1 FROM users
       WHERE id = ? AND is_active = 1 AND is_deleted = 0
     ) AND (? IS NULL OR EXISTS (
       SELECT 1 FROM action_plan_activities WHERE id = ?
     ))`
  ).bind(
    crypto.randomUUID(),
    input.recipientId,
    input.actor.id,
    input.findingId,
    input.actionPlanId,
    input.type,
    input.title,
    input.message,
    input.createdAt,
    input.recipientId,
    input.actor.id,
    input.recipientId,
    input.activityId ?? null,
    input.activityId ?? null
  );
}

export function notifyRolesStatement(
  db: D1Database,
  input: Omit<NotificationInput, "recipientId">,
  roles: Array<"Admin" | "Auditor">
): D1PreparedStatement {
  const placeholders = roles.map(() => "?").join(", ");
  return db.prepare(
    `INSERT INTO notifications
       (id, recipient_user_id, actor_user_id, finding_id, action_plan_id, type, title, message, created_at)
     SELECT lower(hex(randomblob(16))), u.id, ?, ?, ?, ?, ?, ?, ?
     FROM users u
     WHERE u.role IN (${placeholders}) AND u.is_active = 1 AND u.is_deleted = 0 AND u.id != ?
       AND (? IS NULL OR EXISTS (
         SELECT 1 FROM action_plan_activities WHERE id = ?
       ))`
  ).bind(
    input.actor.id,
    input.findingId,
    input.actionPlanId,
    input.type,
    input.title,
    input.message,
    input.createdAt,
    ...roles,
    input.actor.id,
    input.activityId ?? null,
    input.activityId ?? null
  );
}
