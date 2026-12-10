import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./middleware/auth";
import { auth, allow } from "./middleware/auth";
import authRoutes from "./routes/auth";
import findingsRoutes from "./routes/findings";
import adminRoutes from "./routes/admin";
import dashboardRoutes from "./routes/dashboard";
import masterRoutes from "./routes/master";
import auditLogRoutes from "./routes/audit-logs";
import commentsRoutes from "./routes/comments";
import evidenceRoutes from "./routes/evidence";
import notificationRoutes from "./routes/notifications";

const app = new Hono<Env>();

app.use("*", cors({
  origin: (origin, c) => {
    if (!origin) return "";
    const configured = (c.env.ALLOWED_ORIGINS || "").split(",").map((item: string) => item.trim()).filter(Boolean);
    const builtIn = [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://friendly-engine-xr5g9jj75757fjvp-5173.app.github.dev",
      "https://internal-audit-downstream.pages.dev",
      "https://i-audit-downstream.pages.dev",
    ];
    if (builtIn.includes(origin) || configured.includes(origin)) return origin;
    return "";
  },
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));

app.get("/health", async (c) => {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET.length < 32) {
    return c.json({ status: "degraded", app: "IA-DS", configuration: "JWT_SECRET missing or too short" }, 503);
  }
  try {
    await c.env.DB.prepare("SELECT 1 AS ok").first();
    return c.json({ status: "ok", app: "IA-DS", database: "connected" });
  } catch {
    return c.json({ status: "degraded", app: "IA-DS", database: "unavailable" }, 503);
  }
});
app.route("/api/auth", authRoutes);

// Lindungi endpoint root dan seluruh subpath; beberapa router memakai GET "/" tanpa segmen tambahan.
app.use("/api/findings", auth);
app.use("/api/findings/*", auth);
app.use("/api/dashboard", auth);
app.use("/api/dashboard/*", auth);
app.use("/api/admin", auth, allow("Admin"));
app.use("/api/admin/*", auth, allow("Admin"));
app.use("/api/master/*", auth);
app.use("/api/audit-logs", auth);
app.use("/api/audit-logs/*", auth);
app.use("/api/comments/*", auth);
app.use("/api/evidence/*", auth);
app.use("/api/notifications", auth);
app.use("/api/notifications/*", auth);

app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/master", masterRoutes);
app.route("/api/audit-logs", auditLogRoutes);
app.route("/api/comments", commentsRoutes);
app.route("/api/evidence", evidenceRoutes);
app.route("/api/notifications", notificationRoutes);

app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));
app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server. Silakan coba kembali." }, 500);
});


import { getCutoffWindow, getJakartaDateParts, previousPeriod } from "./lib/cutoff";
export { getCutoffWindow, getJakartaDateParts, previousPeriod };

async function createDeadlineNotifications(db: D1Database, nowIso: string) {
  const j = getJakartaDateParts(new Date(nowIso));
  const today = `${j.year}-${String(j.month).padStart(2,"0")}-${j.day}`;
  const soon = new Date(Date.parse(`${today}T00:00:00.000Z`) + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = await db.prepare(`
    SELECT ap.id, ap.finding_id, ap.pic_id, ap.target_tanggal, f.judul, f.nomor
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE ap.archived_at IS NULL AND f.archived_at IS NULL
      AND ap.status != 'Terverifikasi'
      AND (ap.target_tanggal < ? OR ap.target_tanggal <= ?)
  `).bind(today, soon).all<{ id: string; finding_id: string; pic_id: string; target_tanggal: string; judul: string; nomor: string }>();

  for (const row of rows.results ?? []) {
    const isOverdue = row.target_tanggal < today;
    const type = isOverdue ? "OVERDUE" : "DUE_SOON";
    const title = isOverdue ? "Action Plan overdue" : "Action Plan mendekati jatuh tempo";
    const message = `${row.judul} (${row.nomor}) target ${row.target_tanggal}.`;
    const existing = await db.prepare(`
      SELECT id FROM notifications
      WHERE user_id = ? AND action_plan_id = ? AND type = ? AND substr(datetime(created_at, '+7 hours'), 1, 10) = ?
      LIMIT 1
    `).bind(row.pic_id, row.id, type, today).first();
    if (existing) continue;
    await db.prepare(
      `INSERT INTO notifications (id, user_id, finding_id, action_plan_id, type, title, message, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).bind(crypto.randomUUID(), row.pic_id, row.finding_id, row.id, type, title, message, nowIso).run();
  }
}

async function generateMonthlyCutoff(db: D1Database, period: string) {
  const { periodStart, periodEnd, cutoffEnd } = getCutoffWindow(period);
  const now = new Date().toISOString();
  const existing = await db.prepare("SELECT id, generation_status FROM monthly_cutoffs WHERE period = ?")
    .bind(period).first<{ id: string; generation_status: string }>();
  if (existing?.generation_status === "Selesai") return;
  const cutoffId = existing?.id || crypto.randomUUID();

  await db.prepare(`INSERT OR IGNORE INTO monthly_cutoffs
    (id, period, period_start, period_end, generation_status)
    VALUES (?, ?, ?, ?, 'Berjalan')`).bind(cutoffId, period, periodStart, periodEnd).run();

  // Status historis diambil dari aktivitas <= cutoff. status_after (baru) diprioritaskan;
  // untuk data lama tanpa status_after, dipetakan dari activity_type.
  await db.batch([
    db.prepare("DELETE FROM monthly_cutoff_items WHERE monthly_cutoff_id = ?").bind(cutoffId),
    db.prepare(`INSERT INTO monthly_cutoff_items
      (id, monthly_cutoff_id, action_plan_id, finding_id, pic_id, followup_flag,
       status_at_cutoff, is_on_progress, latest_pic_activity_at, verified_at)
      SELECT lower(hex(randomblob(16))), ?, ap.id, ap.finding_id, ap.pic_id,
        CASE WHEN COALESCE((
          SELECT COALESCE(
            a.status_after,
            CASE
              WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
              WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
              WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), CASE WHEN ap.updated_at <= ? THEN ap.status ELSE 'Belum Jalan' END, 'Belum Jalan') = 'Belum Jalan'
        THEN 'Belum' ELSE 'Sudah' END,
        COALESCE((
          SELECT COALESCE(
            a.status_after,
            CASE
              WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
              WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
              WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), CASE WHEN ap.updated_at <= ? THEN ap.status ELSE 'Belum Jalan' END, 'Belum Jalan'),
        CASE WHEN COALESCE((
          SELECT COALESCE(
            a.status_after,
            CASE
              WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
              WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
              WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), CASE WHEN ap.updated_at <= ? THEN ap.status ELSE 'Belum Jalan' END, 'Belum Jalan')
        IN ('Jalan','Selesai','Perlu Perbaikan') THEN 1 ELSE 0 END,
        (SELECT MAX(a.created_at) FROM action_plan_activities a
          WHERE a.action_plan_id = ap.id AND a.actor_role = 'PIC' AND a.created_at <= ?),
        (SELECT MAX(a.created_at) FROM action_plan_activities a
          WHERE a.action_plan_id = ap.id AND a.activity_type = 'AUDITOR_VERIFY' AND a.created_at <= ?)
      FROM action_plans ap
      JOIN findings f ON f.id = ap.finding_id
      WHERE ap.created_at <= ?
        AND (ap.archived_at IS NULL OR ap.archived_at > ?)
        AND f.created_at <= ?
        AND (f.archived_at IS NULL OR f.archived_at > ?)`).bind(
          cutoffId,
          cutoffEnd, cutoffEnd,
          cutoffEnd, cutoffEnd,
          cutoffEnd, cutoffEnd,
          cutoffEnd, cutoffEnd,
          cutoffEnd, cutoffEnd, cutoffEnd, cutoffEnd
        ),
  ]);

  const counts = await db.prepare(`SELECT COUNT(*) AS total,
    SUM(CASE WHEN followup_flag = 'Sudah' THEN 1 ELSE 0 END) AS followed,
    SUM(CASE WHEN followup_flag = 'Belum' THEN 1 ELSE 0 END) AS not_followed,
    SUM(CASE WHEN is_on_progress = 1 THEN 1 ELSE 0 END) AS on_progress,
    SUM(CASE WHEN status_at_cutoff = 'Terverifikasi' THEN 1 ELSE 0 END) AS verified,
    COUNT(DISTINCT finding_id) AS findings
    FROM monthly_cutoff_items WHERE monthly_cutoff_id = ?`)
    .bind(cutoffId).first<{ total: number; followed: number | null; not_followed: number | null; on_progress: number | null; verified: number | null; findings: number }>();
  await db.prepare(`UPDATE monthly_cutoffs SET cutoff_at = ?, total_action_plans = ?,
    followed_up_count = ?, not_followed_up_count = ?, on_progress_count = ?,
    verified_in_period_count = ?, total_findings = ?, generated_at = ?,
    generation_status = 'Selesai' WHERE id = ?`)
    .bind(cutoffEnd, counts?.total ?? 0, counts?.followed ?? 0, counts?.not_followed ?? 0,
      counts?.on_progress ?? 0, counts?.verified ?? 0, counts?.findings ?? 0, now, cutoffId).run();
}

const worker = {
  fetch: app.fetch,
  async scheduled(controller: ScheduledController, env: Env["Bindings"], ctx: ExecutionContext) {
    const scheduledAt = new Date(controller.scheduledTime);
    const { year, month, day } = getJakartaDateParts(scheduledAt);
    if (!year || !month) return;

    // Cron berjalan 00:00 WIB. Pada tanggal 1 WIB, snapshot-kan periode bulan sebelumnya.
    // Idempotent: jika snapshot sudah "Selesai" tidak akan ditimpa.
    if (day === "01") {
      ctx.waitUntil(generateMonthlyCutoff(env.DB, previousPeriod(year, month)));
    } else {
      // Pengaman: jika tanggal 1 terlewat, pastikan periode sebelumnya tetap tersnapshot.
      const prev = previousPeriod(year, month);
      const prevRow = await env.DB.prepare("SELECT generation_status FROM monthly_cutoffs WHERE period = ?")
        .bind(prev).first<{ generation_status: string }>();
      if (!prevRow || prevRow.generation_status !== "Selesai") {
        ctx.waitUntil(generateMonthlyCutoff(env.DB, prev));
      }
    }

    // Retry otomatis bila ada snapshot berstatus Berjalan (gagal/terputus sebelumnya).
    const pending = await env.DB.prepare(
      "SELECT period FROM monthly_cutoffs WHERE generation_status = 'Berjalan' ORDER BY period DESC LIMIT 1"
    ).first<{ period: string }>();
    if (pending?.period && !(day === "01" && pending.period === previousPeriod(year, month))) {
      ctx.waitUntil(generateMonthlyCutoff(env.DB, pending.period));
    }

    // Notifikasi jatuh tempo/overdue (dedupe harian per action plan + type).
    ctx.waitUntil(createDeadlineNotifications(env.DB, scheduledAt.toISOString()));
  },
};

export default worker;
