import { Hono } from "hono";
import { cors } from "hono/cors";
import type { Env } from "./middleware/auth";
import { auth, allow } from "./middleware/auth";
import authRoutes from "./routes/auth";
import findingsRoutes from "./routes/findings";
import adminRoutes from "./routes/admin";
import dashboardRoutes from "./routes/dashboard";

const app = new Hono<Env>();

// CORS - ganti dengan origin frontend yang sebenarnya
app.use(
  "*",
  cors({
    origin: (origin) => origin,
    allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allowHeaders: ["Content-Type", "Authorization"],
    credentials: true,
  })
);

// Health check (termasuk tes D1)
app.get("/health", async (c) => {
  try {
    await c.env.DB.prepare("SELECT 1").first();
    return c.json({ ok: true, db: "ok" });
  } catch (e) {
    return c.json({ ok: false, db: "error", message: String(e) }, 500);
  }
});

// Auth publik (login)
app.route("/api/auth", authRoutes);

// Middleware proteksi
app.use("/api/findings/*", auth);
app.use("/api/dashboard/*", auth);
app.use("/api/admin/*", auth, allow("Admin"));

// Routes
app.route("/api/findings", findingsRoutes);
app.route("/api/dashboard", dashboardRoutes);
app.route("/api/admin", adminRoutes);

// 404
app.notFound((c) => c.json({ message: "Endpoint tidak ditemukan" }, 404));

// Error handler
app.onError((err, c) => {
  console.error("Unhandled error:", err);
  return c.json({ message: "Terjadi kesalahan pada server" }, 500);
});

export default app;
