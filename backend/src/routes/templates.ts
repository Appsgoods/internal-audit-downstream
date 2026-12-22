import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { sanitizeTemplateSigners } from "../lib/signatures";
import { demoCreatorCondition, isDemoActor } from "../lib/demo-scope";

const app = new Hono<Env>();
const writeRoles = allow("Admin", "Auditor");

// Template bersifat global (dipakai lintas modul). Akun demo hanya membaca
// template dunianya; semua mutasi dari akun demo ditolak agar data asli aman.
app.use("*", async (c, next) => {
  if (isDemoActor(c.get("user")) && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    return c.json({ message: "Akun demo tidak dapat mengubah template global" }, 403);
  }
  await next();
});

export const TEMPLATE_KINDS = ["program_audit", "checklist", "surat_tugas", "berita_acara", "laporan"] as const;
export const TEMPLATE_KIND_LABELS: Record<(typeof TEMPLATE_KINDS)[number], string> = {
  program_audit: "Program Audit",
  checklist: "Checklist Prosedur",
  surat_tugas: "Surat Tugas",
  berita_acara: "Berita Acara",
  laporan: "Laporan Hasil Audit",
};

function isTemplateKind(value: unknown): value is (typeof TEMPLATE_KINDS)[number] {
  return typeof value === "string" && (TEMPLATE_KINDS as readonly string[]).includes(value);
}

function sanitizeTemplate(body: Record<string, unknown>) {
  const errors: string[] = [];
  const nama = typeof body.nama === "string" ? body.nama.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim() : "";
  if (!nama || nama.length > 200) errors.push("Nama template wajib diisi (maksimal 200 karakter)");
  const konten = typeof body.konten === "string" ? body.konten.slice(0, 50000) : "";
  if (!konten.trim()) errors.push("Isi template wajib diisi");
  const deskripsiRaw = typeof body.deskripsi === "string" ? body.deskripsi.trim() : "";
  const deskripsi = deskripsiRaw ? deskripsiRaw.slice(0, 500) : null;
  let isActive = true;
  if (body.is_active !== undefined) {
    if (body.is_active === true || body.is_active === 1) isActive = true;
    else if (body.is_active === false || body.is_active === 0) isActive = false;
    else errors.push("Status aktif harus boolean");
  }
  let sortOrder = 0;
  if (body.sort_order !== undefined) {
    const n = Number(body.sort_order);
    if (!Number.isInteger(n) || n < 0 || n > 9999) errors.push("Urutan harus bilangan 0–9999");
    else sortOrder = n;
  }
  // Slot penandatangan (urutan + jabatan) untuk template dokumen.
  const hasSigners = body.signers !== undefined || body.signers_json !== undefined;
  const signers = sanitizeTemplateSigners(body.signers ?? body.signers_json);
  return { nama, konten, deskripsi, is_active: isActive, sort_order: sortOrder, signers, hasSigners, errors };
}

// Semua pengguna login boleh membaca template; perubahan hanya Admin/Auditor
// (akun Manajemen read-only otomatis tertolak di middleware auth).
app.get("/", async (c) => {
  const kind = c.req.query("kind") || "";
  if (kind && !isTemplateKind(kind)) return c.json({ message: "Jenis template tidak valid" }, 400);
  const scope = demoCreatorCondition("created_by", c.get("user"));
  const rows = kind
    ? await c.env.DB.prepare(`SELECT * FROM audit_templates WHERE kind = ? AND ${scope} ORDER BY sort_order ASC, nama ASC`).bind(kind).all()
    : await c.env.DB.prepare(`SELECT * FROM audit_templates WHERE ${scope} ORDER BY kind ASC, sort_order ASC, nama ASC`).all();
  return c.json({ data: rows.results });
});

app.post("/", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const kind = String(body.kind || "");
  if (!isTemplateKind(kind)) return c.json({ message: "Jenis template tidak valid" }, 400);
  const clean = sanitizeTemplate(body);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  await c.env.DB.prepare(
    `INSERT INTO audit_templates (id, kind, nama, deskripsi, konten, is_active, sort_order, signers_json, created_by, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(id, kind, clean.nama, clean.deskripsi, clean.konten, clean.is_active ? 1 : 0, clean.sort_order,
    clean.signers.length ? JSON.stringify(clean.signers) : null, user.id, now, now).run();
  await writeLog(c.env.DB, user, "TEMPLATE_CREATE", `Membuat template ${TEMPLATE_KIND_LABELS[kind]}: ${clean.nama}`);
  return c.json({ id }, 201);
});

app.put("/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const existing = await c.env.DB.prepare("SELECT * FROM audit_templates WHERE id = ?")
    .bind(id).first<{ kind: string; nama: string; signers_json: string | null }>();
  if (!existing) return c.json({ message: "Template tidak ditemukan" }, 404);
  const kind = isTemplateKind(body.kind) ? body.kind : existing.kind;
  const clean = sanitizeTemplate(body);
  if (clean.errors.length) return c.json({ message: clean.errors.join("; ") }, 400);
  const signersJson = clean.hasSigners
    ? (clean.signers.length ? JSON.stringify(clean.signers) : null)
    : (existing.signers_json ?? null);
  await c.env.DB.prepare(
    "UPDATE audit_templates SET kind = ?, nama = ?, deskripsi = ?, konten = ?, is_active = ?, sort_order = ?, signers_json = ?, updated_at = ? WHERE id = ?"
  ).bind(kind, clean.nama, clean.deskripsi, clean.konten, clean.is_active ? 1 : 0, clean.sort_order, signersJson, new Date().toISOString(), id).run();
  await writeLog(c.env.DB, user, "TEMPLATE_UPDATE", `Mengubah template ${existing.nama} → ${clean.nama}`);
  return c.json({ id, message: "Template berhasil diperbarui" });
});

app.delete("/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT * FROM audit_templates WHERE id = ?")
    .bind(id).first<{ nama: string }>();
  if (!existing) return c.json({ message: "Template tidak ditemukan" }, 404);
  try {
    await c.env.DB.prepare("DELETE FROM audit_templates WHERE id = ?").bind(id).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("FOREIGN KEY")) {
      return c.json({ message: "Template sedang dipakai penugasan/program audit. Nonaktifkan saja lewat status aktif." }, 409);
    }
    throw error;
  }
  await writeLog(c.env.DB, user, "TEMPLATE_DELETE", `Menghapus template: ${existing.nama}`);
  return c.json({ message: "Template berhasil dihapus" });
});

export default app;
