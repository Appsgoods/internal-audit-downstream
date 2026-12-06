export type AuditActor = {
  id: string;
  nama: string;
  role: string;
};

export function auditLogStatement(
  db: D1Database,
  user: AuditActor,
  action: string,
  details: string
): D1PreparedStatement {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  return db.prepare(
    "INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, user.id || "SYSTEM", user.nama || "SYSTEM", user.role || "SYSTEM", action, details, now);
}

export function auditLogStatementAfterChange(
  db: D1Database,
  user: AuditActor,
  action: string,
  details: string
): D1PreparedStatement {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  return db.prepare(
    `INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at)
     SELECT ?, ?, ?, ?, ?, ?, ? WHERE changes() = 1`
  ).bind(id, user.id || "SYSTEM", user.nama || "SYSTEM", user.role || "SYSTEM", action, details, now);
}

export async function writeLog(db: D1Database, user: AuditActor, action: string, details: string) {
  await auditLogStatement(db, user, action, details).run();
}