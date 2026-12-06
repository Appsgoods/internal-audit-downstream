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

app.use(
  "*",
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://internal-audit-downstream.pages.dev",
      "https://friendly-engine-xr5g9jj75757fjvp-5173.app.github.dev",
    ],
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  })
);

app.get("/health", (c) => c.json({ status: "ok", app: "IA-DS" }));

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

// 3. Daftarkan Rute
app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/master", masterRoutes);
app.route("/api/audit-logs", auditLogRoutes);
app.route("/api/comments", commentsRoutes); // <--- Daftar Rute Komentar
app.route("/api/evidence", evidenceRoutes); // <--- Daftar Rute Bukti

app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));

app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server: " + err.message }, 500);
});

export default app;