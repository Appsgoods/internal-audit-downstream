import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./middleware/auth";
import { auth, allow } from "./middleware/auth";
import authRoutes from "./routes/auth";
import findingsRoutes from "./routes/findings";
import findingsImportRoutes from "./routes/findings-import";
import adminRoutes from "./routes/admin";
import dashboardRoutes from "./routes/dashboard";
import masterRoutes from "./routes/master";
import auditLogRoutes from "./routes/audit-logs";
import commentsRoutes from "./routes/comments";
import evidenceRoutes from "./routes/evidence";
import notificationRoutes from "./routes/notifications";
import settingsRoutes from "./routes/settings";
import savedViewsRoutes from "./routes/saved-views";
import brandingRoutes from "./routes/branding";
import setupRoutes from "./routes/setup";
import templatesRoutes from "./routes/templates";
import planningRoutes from "./routes/planning";
import analyticsRoutes from "./routes/analytics";
import reportsRoutes from "./routes/reports";
import signaturesRoutes from "./routes/signatures";
import verifyRoutes from "./routes/verify";
import reportFormatRoutes from "./routes/report-format";
import preferencesRoutes from "./routes/preferences";
import delegationsRoutes from "./routes/delegations";
import laporanRoutes from "./routes/laporan";
import reportImportRoutes from "./routes/report-import";

const app = new Hono<Env>();

app.use("*", cors({
  origin: (origin, c) => {
    if (!origin) return "";
    const configured = (c.env.ALLOWED_ORIGINS || "").split(",").map((item: string) => item.trim()).filter(Boolean);
    const builtIn = [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://internal-audit-downstream.pages.dev",
      "https://i-audit-downstream.pages.dev",
    ];
    if (builtIn.includes(origin) || configured.includes(origin)) return origin;
    return "";
  },
  allowHeaders: ["Content-Type", "Authorization"],
  // PUT wajib ada: endpoint pengaturan tampilan global (/api/settings/display)
  // memakai PUT — tanpa ini browser memblokir preflight dan edit Admin tidak
  // pernah tersimpan untuk Auditor & PIC.
  allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));

// Observabilitas hemat kuota: setiap respons membawa X-Request-Id, tetapi
// log JSON hanya ditulis untuk error server atau request lambat (>1 detik),
// bukan setiap request.
app.use("*", async (c, next) => {
  const requestId = c.req.header("x-request-id") || crypto.randomUUID();
  c.header("X-Request-Id", requestId);
  const start = Date.now();
  await next();
  const ms = Date.now() - start;
  if (c.res.status >= 500 || ms > 1000) {
    console.log(JSON.stringify({
      ts: new Date().toISOString(),
      level: c.res.status >= 500 ? "error" : "warn",
      msg: "http_request",
      request_id: requestId,
      method: c.req.method,
      path: new URL(c.req.url).pathname,
      status: c.res.status,
      ms,
    }));
  }
});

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
// Branding (white-label): baca teks/gambar bersifat publik agar halaman login
// bisa menampilkannya sebelum masuk; mutasi (PUT/POST/DELETE) di dalam router
// mewajibkan login Super Admin.
app.route("/api/branding", brandingRoutes);
// Setup Wizard pertama (publik, tertutup permanen sesudah setup selesai).
app.route("/api/setup", setupRoutes);
// Verifikasi publik dokumen bertanda tangan (token QR) — tanpa data isi dokumen.
app.route("/api/verify", verifyRoutes);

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
app.use("/api/settings", auth);
app.use("/api/settings/*", auth);
app.use("/api/saved-views", auth);
app.use("/api/saved-views/*", auth);
app.use("/api/templates", auth);
app.use("/api/templates/*", auth);
app.use("/api/planning", auth);
app.use("/api/planning/*", auth);
app.use("/api/analytics", auth);
app.use("/api/analytics/*", auth);
app.use("/api/reports", auth);
app.use("/api/reports/*", auth);
app.use("/api/signatures", auth);
app.use("/api/signatures/*", auth);
app.use("/api/report-format", auth);
app.use("/api/report-format/*", auth);
app.use("/api/preferences", auth);
app.use("/api/preferences/*", auth);
app.use("/api/delegations", auth);
app.use("/api/delegations/*", auth);
app.use("/api/laporan", auth);
app.use("/api/laporan/*", auth);
app.use("/api/report-import", auth);
app.use("/api/report-import/*", auth);
// Import massal temuan: hanya Auditor dan Super Admin (role "Admin" pada model role yang ada).
app.use("/api/findings/import", auth, allow("Auditor", "Admin"));

app.route("/api/findings/import", findingsImportRoutes);
app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/master", masterRoutes);
app.route("/api/audit-logs", auditLogRoutes);
app.route("/api/comments", commentsRoutes);
app.route("/api/evidence", evidenceRoutes);
app.route("/api/notifications", notificationRoutes);
app.route("/api/settings", settingsRoutes);
app.route("/api/saved-views", savedViewsRoutes);
app.route("/api/templates", templatesRoutes);
app.route("/api/planning", planningRoutes);
app.route("/api/analytics", analyticsRoutes);
app.route("/api/reports", reportsRoutes);
app.route("/api/signatures", signaturesRoutes);
app.route("/api/report-format", reportFormatRoutes);
app.route("/api/preferences", preferencesRoutes);
app.route("/api/delegations", delegationsRoutes);
app.route("/api/laporan", laporanRoutes);
app.route("/api/report-import", reportImportRoutes);

app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));
app.onError((err, c) => {
  console.error(JSON.stringify({
    ts: new Date().toISOString(),
    level: "error",
    msg: "unhandled_error",
    request_id: c.req.header("x-request-id") || null,
    method: c.req.method,
    path: new URL(c.req.url).pathname,
    error: err instanceof Error ? err.message : String(err),
    stack: err instanceof Error ? (err.stack || "").split("\n").slice(0, 4).join(" | ") : undefined,
  }));
  return c.json({ message: "Terjadi kesalahan pada server. Silakan coba kembali." }, 500);
});


import { getCutoffWindow, getJakartaDateParts, periodsToBackfill, previousPeriod } from "./lib/cutoff";
import { recomputeDashboardStats } from "./lib/dashboard-stats";
import { archiveAuditLogs, pruneLoginAttempts } from "./lib/retention";
import { buildBackupSnapshot } from "./lib/backup";
export { getCutoffWindow, getJakartaDateParts, previousPeriod };

async function createDeadlineNotifications(db: D1Database, nowIso: string) {
  const j = getJakartaDateParts(new Date(nowIso));
  const today = `${j.year}-${String(j.month).padStart(2,"0")}-${j.day}`;
  const soon = new Date(Date.parse(`${today}T00:00:00.000Z`) + 7 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
  const rows = await db.prepare(`
    SELECT ap.id, ap.finding_id, ap.pic_id, ap.target_tanggal, f.judul, f.nomor
    FROM action_plans ap
    JOIN findings f ON f.id = ap.finding_id
    WHERE ap.archived_at IS NULL AND f.archived_at IS NULL AND f.is_demo = 0
      AND ap.status != 'Terverifikasi'
      AND (ap.target_tanggal < ? OR ap.target_tanggal <= ?)
  `).bind(today, soon).all<{ id: string; finding_id: string; pic_id: string; target_tanggal: string; judul: string; nomor: string }>();

  // Eskalasi overdue: selain PIC yang bersangkutan, Admin & Auditor aktif juga diberi
  // tahu agar keterlambatan tidak hanya terlihat oleh PIC. Dedupe tetap per hari per pengguna.
  const reviewerRows = await db.prepare(
    "SELECT id FROM users WHERE is_active = 1 AND is_demo = 0 AND role IN ('Admin', 'Auditor')"
  ).all<{ id: string }>();
  const reviewerIds = (reviewerRows.results ?? []).map((r) => r.id);

  for (const row of rows.results ?? []) {
    const isOverdue = row.target_tanggal < today;
    const type = isOverdue ? "OVERDUE" : "DUE_SOON";
    const title = isOverdue ? "Action Plan overdue" : "Action Plan mendekati jatuh tempo";
    const message = `${row.judul} (${row.nomor}) target ${row.target_tanggal}.`;
    const recipients = isOverdue ? [row.pic_id, ...reviewerIds.filter((id) => id !== row.pic_id)] : [row.pic_id];
    for (const recipientId of recipients) {
      const existing = await db.prepare(`
        SELECT id FROM notifications
        WHERE user_id = ? AND action_plan_id = ? AND type = ? AND substr(datetime(created_at, '+7 hours'), 1, 10) = ?
        LIMIT 1
      `).bind(recipientId, row.id, type, today).first();
      if (existing) continue;
      await db.prepare(
        `INSERT INTO notifications (id, user_id, finding_id, action_plan_id, type, title, message, is_read, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?)`
      ).bind(crypto.randomUUID(), recipientId, row.finding_id, row.id, type, title, message, nowIso).run();
    }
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
              WHEN a.activity_type = 'PIC_PROGRESS' THEN 'Jalan'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','PIC_PROGRESS','AUDITOR_VERIFY','AUDITOR_RETURN')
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
              WHEN a.activity_type = 'PIC_PROGRESS' THEN 'Jalan'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','PIC_PROGRESS','AUDITOR_VERIFY','AUDITOR_RETURN')
          ORDER BY a.created_at DESC LIMIT 1
        ), CASE WHEN ap.updated_at <= ? THEN ap.status ELSE 'Belum Jalan' END, 'Belum Jalan'),
        CASE WHEN COALESCE((
          SELECT COALESCE(
            a.status_after,
            CASE
              WHEN a.activity_type = 'AUDITOR_VERIFY' THEN 'Terverifikasi'
              WHEN a.activity_type = 'AUDITOR_RETURN' THEN 'Perlu Perbaikan'
              WHEN a.activity_type = 'PIC_SUBMIT' THEN 'Selesai'
              WHEN a.activity_type = 'PIC_PROGRESS' THEN 'Jalan'
            END
          )
          FROM action_plan_activities a WHERE a.action_plan_id = ap.id AND a.created_at <= ?
            AND a.activity_type IN ('PIC_SUBMIT','PIC_PROGRESS','AUDITOR_VERIFY','AUDITOR_RETURN')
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
        AND (f.archived_at IS NULL OR f.archived_at > ?)
        AND f.is_demo = 0
        AND ap.pic_id IN (SELECT id FROM users WHERE is_demo = 0)`).bind(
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

    const targetPeriod = previousPeriod(year, month);
    const existing = await env.DB.prepare(
      "SELECT period, generation_status FROM monthly_cutoffs WHERE period <= ? ORDER BY period ASC"
    ).bind(targetPeriod).all<{ period: string; generation_status: string }>();
    // Backfill semua periode yang hilang/belum Selesai sampai bulan
    // sebelumnya, secara kronologis. generateMonthlyCutoff idempotent
    // (periode Selesai dilewati; periode Berjalan digenerate ulang dari
    // awal), jadi kegagalan pada satu periode tidak menghalangi periode
    // berikutnya dan akan dicoba lagi pada run cron berikutnya.
    const periods = periodsToBackfill(existing.results ?? [], targetPeriod);
    ctx.waitUntil((async () => {
      for (const period of periods) {
        try {
          await generateMonthlyCutoff(env.DB, period);
        } catch (error) {
          console.error(`Backfill cut-off periode ${period} gagal:`, error);
        }
      }
    })());

    // Notifikasi jatuh tempo/overdue (dedupe harian per action plan + type).
    ctx.waitUntil(createDeadlineNotifications(env.DB, scheduledAt.toISOString()));

    // Backup D1 bulanan ke R2 (snapshot JSON yang sama dengan unduhan Admin,
    // tanpa hash kata sandi/tanda tangan pribadi). Tanggal 1 tiap bulan.
    if (day === "01") {
      ctx.waitUntil((async () => {
        try {
          const snapshot = await buildBackupSnapshot(env.DB);
          const key = `backups/d1/${year}-${String(month).padStart(2, "0")}.json`;
          await env.EVIDENCE_BUCKET.put(key, JSON.stringify(snapshot), {
            httpMetadata: { contentType: "application/json" },
          });
        } catch (error) {
          console.error("Backup D1 bulanan ke R2 gagal:", error);
        }
      })());
    }

    // Perawatan ringan harian: rekonsiliasi ringkasan dashboard, pangkas
    // percobaan login lama, dan arsipkan log audit lama ke R2 sebelum dihapus.
    ctx.waitUntil((async () => {
      try {
        await recomputeDashboardStats(env.DB);
      } catch (error) {
        console.error("Rekonsiliasi dashboard_stats gagal:", error);
      }
      try {
        await pruneLoginAttempts(env.DB);
      } catch (error) {
        console.error("Pembersihan login_attempts gagal:", error);
      }
      try {
        await archiveAuditLogs(env.DB, env.EVIDENCE_BUCKET);
      } catch (error) {
        console.error("Arsip log audit gagal:", error);
      }
    })());


  },
};

export default worker;
