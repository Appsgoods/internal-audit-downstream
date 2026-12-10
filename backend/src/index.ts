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
import actionPlanRoutes from "./routes/action-plans";
import monthlyCutoffRoutes from "./routes/monthly-cutoffs";
import adminBackupRoutes from "./routes/admin-backup";
import notificationRoutes from "./routes/notifications";
import { generatePreviousMonthCutoff } from "./lib/monthly-cutoffs";

export const app = new Hono<Env>();

app.use(
  "*",
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://internal-audit-downstream.pages.dev",
      "https://audit-fix.internal-audit-downstream.pages.dev",
      "https://i-audit-downstream.pages.dev",
      "https://codespace-friendly-engine-xr.internal-audit-downstream.pages.dev",
      "https://friendly-engine-xr5g9jj75757fjvp-5173.app.github.dev",
    ],
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  })
);

app.get("/health", async (c) => {
  try {
    const readiness = await c.env.DB.prepare("SELECT 1 AS ready").first<{ ready: number }>();
    if (readiness?.ready !== 1) throw new Error("D1 readiness query returned no result");
    return c.json({ status: "ok", app: "IA-DS" });
  } catch (error) {
    console.error("Health check could not reach D1:", error);
    return c.json({ status: "unavailable", app: "IA-DS" }, 503);
  }
});

// 1. Rute Publik (Login/Register)
app.route("/api/auth", authRoutes);

// 2. Pasang "Satpam" (Middleware Auth) untuk semua rute di bawah ini
app.use("/api/findings/*", auth);
app.use("/api/dashboard/*", auth);
app.use("/api/admin/*", auth, allow("Admin"));
app.use("/api/master/*", auth);
app.use("/api/audit-logs/*", auth);
app.use("/api/comments/*", auth);  // <--- TAMBAHAN UNTUK KOMENTAR
app.use("/api/evidence/*", auth);  // <--- TAMBAHAN UNTUK UPLOAD BUKTI
app.use("/api/action-plans/*", auth);
app.use("/api/monthly-cutoffs/*", auth);
app.use("/api/notifications/*", auth);

// 3. Daftarkan Rute
app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/admin/backup", adminBackupRoutes);
app.route("/api/master", masterRoutes);
app.route("/api/audit-logs", auditLogRoutes);
app.route("/api/comments", commentsRoutes); // <--- Daftar Rute Komentar
app.route("/api/evidence", evidenceRoutes); // <--- Daftar Rute Bukti
app.route("/api/action-plans", actionPlanRoutes);
app.route("/api/monthly-cutoffs", monthlyCutoffRoutes);
app.route("/api/notifications", notificationRoutes);

app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server. Silakan coba lagi." }, 500);
});

export default {
  fetch: app.fetch,
  scheduled(controller: ScheduledController, env: Env["Bindings"], ctx: ExecutionContext) {
    ctx.waitUntil(generatePreviousMonthCutoff(env.DB, new Date(controller.scheduledTime)));
  },
};