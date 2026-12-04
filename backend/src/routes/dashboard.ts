import { Hono } from "hono";
import type { Env } from "../middleware/auth";

const app = new Hono<Env>();

// Helper: bind hanya jika ada parameter (hindari error D1)
function runQuery(db: D1Database, sql: string, binds: unknown[]) {
  const stmt = db.prepare(sql);
  return binds.length > 0 ? stmt.bind(...binds) : stmt;
}

// GET /api/dashboard — ringkasan per role
app.get("/", async (c) => {
  const user = c.get("user");

  // Bab 5: dashboard PIC hanya menghitung temuan miliknya
  const scopeFinding =
    user.role === "PIC"
      ? "AND EXISTS (SELECT 1 FROM action_plans ap WHERE ap.finding_id = f.id AND ap.pic_id = ? AND ap.archived_at IS NULL)"
      : "";
  const bindFinding: unknown[] = user.role === "PIC" ? [user.id] : [];

  const counts = await runQuery(
    c.env.DB,
    `SELECT f.status, COUNT(*) AS n
     FROM findings f
     WHERE f.archived_at IS NULL ${scopeFinding}
     GROUP BY f.status`,
    bindFinding
  ).all<{ status: string; n: number }>();

  const findings: Record<string, number> = {
    Open: 0,
    "In Progress": 0,
    "Menunggu Verifikasi": 0,
    "Perlu Perbaikan": 0,
    Closed: 0,
  };
  for (const r of counts.results ?? []) findings[r.status] = r.n;

  // Ringkasan action plan (untuk Auditor & PIC)
  const planQuery =
    user.role === "PIC"
      ? "SELECT status, COUNT(*) AS n FROM action_plans WHERE archived_at IS NULL AND pic_id = ? GROUP BY status"
      : "SELECT status, COUNT(*) AS n FROM action_plans WHERE archived_at IS NULL GROUP BY status";
  const planBinds: unknown[] = user.role === "PIC" ? [user.id] : [];

  const planRows = await runQuery(c.env.DB, planQuery, planBinds).all<{
    status: string;
    n: number;
  }>();

  const action_plans: Record<string, number> = {
    "Belum Jalan": 0,
    Jalan: 0,
    Selesai: 0,
    Terverifikasi: 0,
    "Perlu Perbaikan": 0,
  };
  for (const r of planRows.results ?? []) action_plans[r.status] = r.n;

  // Total temuan terlihat oleh user ini
  const totalRow = await runQuery(
    c.env.DB,
    `SELECT COUNT(*) AS n FROM findings f WHERE f.archived_at IS NULL ${scopeFinding}`,
    bindFinding
  ).first<{ n: number }>();

  return c.json({
    role: user.role,
    total_findings: totalRow?.n ?? 0,
    findings,
    action_plans,
  });
});

export default app;
