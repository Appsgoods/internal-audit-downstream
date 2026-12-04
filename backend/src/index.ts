import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./middleware/auth";
import { auth, allow } from "./middleware/auth";
import authRoutes from "./routes/auth";
import findingsRoutes from "./routes/findings";
import adminRoutes from "./routes/admin";
import dashboardRoutes from "./routes/dashboard";
import commentsRoutes from "./routes/comments";
import evidenceRoutes from "./routes/evidence";

const app = new Hono<Env>();

// CORS: ganti origin dengan URL Cloudflare Pages setelah deploy frontend
app.use(
  "*",
  cors({
    origin: [
      "http://localhost:5173",
      "http://localhost:4173",
      "https://friendly-engine-xr5g9jj75757fjvp-5173.app.github.dev",
      "https://internal-audit-downstream.pages.dev",
    ],
    allowHeaders: ["Content-Type", "Authorization"],
    allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  })
);

// Health check ringan + pastikan D1 bisa diakses
app.get("/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1 AS ok").first();
    return c.json({ status: "ok", app: "IA-DS", db: "ok" });
  } catch (e) {
    return c.json({ status: "error", app: "IA-DS", db: String(e) }, 500);
  }
});

// Route publik (login)
app.route("/api/auth", authRoutes);

// Middleware proteksi: pakai auth() dari middleware, bukan duplikasi
app.use("/api/findings/*", auth);
app.use("/api/dashboard/*", auth);
app.use("/api/admin/*", auth, allow("Admin"));

// Route terproteksi
app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);
app.route("/api/comments", commentsRoutes); // Tambahkan ini (proteksi auth otomatis)
app.route("/api/evidence", evidenceRoutes); // Tambahkan ini

// 404
app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));

// Error handler global
app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server" }, 500);
});

export default app;
