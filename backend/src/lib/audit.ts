export async function writeLog(db: D1Database, user: any, action: string, details: string) {
  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await db.prepare(
    "INSERT INTO audit_logs (id, user_id, user_nama, user_role, action, details, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)"
  ).bind(id, user.id || "SYSTEM", user.nama || "SYSTEM", user.role || "SYSTEM", action, details, now).run();
}