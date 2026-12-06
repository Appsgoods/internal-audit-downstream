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
  origin: (origin) => {
    if (!origin) return "";
    if (origin === "http://localhost:5173" || origin === "http://localhost:4173" ||
        origin === "https://friendly-engine-xr5g9jj75757fjvp-5173.app.github.dev" ||
        origin === "https://internal-audit-downstream.pages.dev" ||
        /^https:\/\/[a-z0-9-]+\.pages\.dev$/.test(origin)) return origin;
    return "";
  },
  allowHeaders: ["Content-Type", "Authorization"],
  allowMethods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
  credentials: true,
}));

app.get("/health", (c) => c.json({ status: "ok", app: "IA-DS" }));
app.route("/api/auth", authRoutes);

app.use("/api/findings/*", auth);
app.use("/api/dashboard/*", auth);
app.use("/api/admin/*", auth, allow("Admin"));
app.use("/api/master/*", auth);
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

export default app;
