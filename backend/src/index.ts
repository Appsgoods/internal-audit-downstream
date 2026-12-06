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

app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/master", masterRoutes);
app.route("/api/audit-logs", auditLogRoutes);
app.route("/api/comments", commentsRoutes);
app.route("/api/evidence", evidenceRoutes);

app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));
app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server. Silakan coba kembali." }, 500);
});


async function generateMonthlyCutoff(db: D1Database, period: string) {
  const [year, month] = period.split("-").map(Number);
  const periodStart = `${period}-01`;
  const periodEnd = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
  // Asia/Jakarta is UTC+7; freeze at the final instant of the reporting month.
  const cutoffEnd = new Date(Date.parse(`${periodEnd}T00:00:00.000Z`) + 24 * 60 * 60 * 1000 + 7 * 60 * 60 * 1000 - 1).toISOString();
  const now = new Date().toISOString();
  const existing = await db.prepare("SELECT id, generation_status FROM monthly_cutoffs WHERE period = ?")
    .bind(period).first<{ id: string; generation_status: string }>();
  if (existing?.generation_status === "Selesai") return;
  const cutoffId = existing?.id || crypto.randomUUID();

  // Simpan header lebih dahulu agar kegagalan proses dapat dicoba ulang pada cron berikutnya.
  await db.prepare(`INSERT OR IGNORE INTO monthly_cutoffs
    (id, period, period_start, period_end, generation_status)
    VALUES (?, ?, ?, ?, 'Berjalan')`).bind(cutoffId, period, periodStart, periodEnd).run();

  await db.batch([
    db.prepare("DELETE FROM monthly_cutoff_items WHERE monthly_cutoff_id = ?").bind(cutoffId),
    db.prepare(`INSERT INTO monthly_cutoff_items
      (id, monthly_cutoff_id, action_plan_id, finding_id, pic_id, followup_flag,
       status_at_cutoff, is_on_progress, latest_pic_activity_at, verified_at)
      SELECT lower(hex(randomblob(16))), ?, ap.id, ap.finding_id, ap.pic_id,
        CASE WHEN COALESCE((
          SELECT CASE
            WHEN a.activity_type = 'PIC_SUBMIT' AND a.detail LIKE '%menjadi Jalan%' THEN 'Jalan'
            WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
            WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
          END
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), ap.status) = 'Belum Jalan' THEN 'Belum' ELSE 'Sudah' END,
        COALESCE((
          SELECT CASE
            WHEN a.activity_type = 'PIC_SUBMIT' AND a.detail LIKE '%menjadi Jalan%' THEN 'Jalan'
            WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
            WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
          END
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), ap.status),
        CASE WHEN COALESCE((
          SELECT CASE
            WHEN a.activity_type = 'PIC_SUBMIT' AND a.detail LIKE '%menjadi Jalan%' THEN 'Jalan'
            WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
            WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
            WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
          END
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), ap.status) IN ('Jalan','Selesai','Perlu Perbaikan') THEN 1 ELSE 0 END,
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
          cutoffId, cutoffEnd, cutoffEnd, cutoffEnd, cutoffEnd, cutoffEnd,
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
    const dateParts = new Intl.DateTimeFormat("en-US", {
      timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit",
    }).formatToParts(new Date(controller.scheduledTime));
    const part = (type: string) => dateParts.find((item) => item.type === type)?.value || "";
    const year = Number(part("year"));
    const month = Number(part("month"));
    const day = part("day");
    if (!year || !month) return;
    if (day === "01") {
      const date = new Date(Date.UTC(year, month - 2, 1));
      const period = `${date.getUTCFullYear()}-${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
      ctx.waitUntil(generateMonthlyCutoff(env.DB, period));
      return;
    }
    // Jika snapshot gagal di tanggal 1 dan masih berstatus Berjalan, coba ulang harian.
    const pending = await env.DB.prepare("SELECT period FROM monthly_cutoffs WHERE generation_status = 'Berjalan' ORDER BY period DESC LIMIT 1")
      .first<{ period: string }>();
    if (pending?.period) ctx.waitUntil(generateMonthlyCutoff(env.DB, pending.period));
  },
};

export default worker;
