import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { hashPassword } from "../lib/password";
import { createToken } from "../lib/jwt";
import { isValidEmail } from "../lib/validation";
import { mergeBranding, sanitizeBrandingPatch, saveBrandingSettings } from "../lib/branding";
import { INDUSTRY_PACKS, isIndustryPackId, seedMasterPack, type IndustryPackId } from "../lib/master-items";
import { getDemoMode } from "../lib/demo";
import { CACHE_KEYS, cacheDelete } from "../lib/cache";

const app = new Hono<Env>();

type SetupState = { completed: boolean; completed_at?: string; industry_pack?: string };

async function getSetupState(db: D1Database): Promise<SetupState> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'setup'")
    .first<{ value: string }>();
  if (!row) return { completed: false };
  try {
    const parsed = JSON.parse(row.value) as Partial<SetupState>;
    return { completed: parsed.completed === true, completed_at: parsed.completed_at, industry_pack: parsed.industry_pack };
  } catch {
    return { completed: false };
  }
}

export async function getSetupStatus(db: D1Database) {
  const [setup, adminRow, demo] = await Promise.all([
    getSetupState(db),
    db.prepare("SELECT id FROM users WHERE role = 'Admin' AND is_active = 1 LIMIT 1").first<{ id: string }>(),
    getDemoMode(db),
  ]);
  const hasAdmin = Boolean(adminRow);
  // Instalasi lama (bootstrap env) dianggap selesai setup bila sudah ada
  // Super Admin — wizard hanya untuk deploy pertama yang benar-benar kosong.
  return { completed: setup.completed || hasAdmin, has_admin: hasAdmin, industry_pack: setup.industry_pack ?? null, demo_active: demo.active };
}

// Status setup bersifat publik: frontend memeriksanya sebelum login untuk
// memutuskan menampilkan Setup Wizard atau halaman login biasa.
app.get("/status", async (c) => {
  return c.json({ data: await getSetupStatus(c.env.DB) });
});

// Setup pertama: profil perusahaan + akun Super Admin pertama + paket
// industri awal. Hanya bisa dijalankan sekali — sesudah ada Super Admin
// (lewat wizard ini atau bootstrap), endpoint tertutup permanen (409).
app.post("/initialize", async (c) => {
  if (!c.env.JWT_SECRET || c.env.JWT_SECRET.length < 32) {
    return c.json({ message: "Konfigurasi keamanan server belum lengkap" }, 503);
  }
  const current = await getSetupStatus(c.env.DB);
  if (current.completed) {
    return c.json({ message: "Aplikasi sudah di-setup. Gunakan akun Super Admin yang ada untuk masuk." }, 409);
  }

  const body = await c.req.json<any>().catch(() => ({}));
  const adminInput = (body?.admin ?? {}) as Record<string, unknown>;
  const namaAdmin = String(adminInput.nama || "").trim();
  const emailAdmin = String(adminInput.email || "").trim().toLowerCase();
  const passwordAdmin = String(adminInput.password || "");
  if (!namaAdmin || namaAdmin.length > 120) return c.json({ message: "Nama Super Admin wajib diisi (maksimal 120 karakter)" }, 400);
  if (!isValidEmail(emailAdmin)) return c.json({ message: "Format email Super Admin tidak valid" }, 400);
  if (passwordAdmin.length < 10) return c.json({ message: "Password Super Admin minimal 10 karakter" }, 400);

  const packId: IndustryPackId = isIndustryPackId(body?.industry_pack) ? body.industry_pack : "umum";
  const patchInput = {
    company_name: body?.company_name ?? "",
    app_name: String(body?.app_name || "").trim() || "IA-DS",
    app_subtitle: body?.app_subtitle ?? "",
    footer_text: body?.footer_text ?? "",
  };
  const { patch, errors } = sanitizeBrandingPatch(patchInput);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);

  const existing = await c.env.DB.prepare("SELECT id FROM users WHERE email = ?").bind(emailAdmin).first();
  if (existing) return c.json({ message: "Email sudah terdaftar" }, 409);

  // Periksa ulang status tepat sebelum menulis agar dua setup bersamaan
  // tidak menghasilkan dua Super Admin pertama.
  const recheck = await getSetupStatus(c.env.DB);
  if (recheck.completed) {
    return c.json({ message: "Aplikasi sudah di-setup. Gunakan akun Super Admin yang ada untuk masuk." }, 409);
  }

  const now = new Date().toISOString();
  const adminId = crypto.randomUUID();
  const hash = await hashPassword(passwordAdmin);
  await c.env.DB.prepare(
    "INSERT INTO users (id, nama, email, password_hash, role, departemen, is_active, created_at) VALUES (?, ?, ?, ?, 'Admin', NULL, 1, ?)"
  ).bind(adminId, namaAdmin, emailAdmin, hash, now).run();

  const branding = mergeBranding({ ...patch });
  await saveBrandingSettings(c.env.DB, adminId, branding);
  await cacheDelete(c, CACHE_KEYS.branding);
  const seeded = await seedMasterPack(c.env.DB, packId);
  await c.env.DB.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('setup', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify({ completed: true, completed_at: now, industry_pack: packId }), adminId, now).run();

  const actor = { id: adminId, nama: namaAdmin, role: "Admin" };
  await writeLog(c.env.DB, actor, "SETUP_COMPLETED",
    `Setup wizard selesai: profil perusahaan disimpan, Super Admin ${emailAdmin} dibuat, paket industri ${INDUSTRY_PACKS[packId].label} (${seeded} item master awal)`);

  const token = await createToken(adminId, c.env.JWT_SECRET, 1);
  return c.json({
    token,
    user: { id: adminId, nama: namaAdmin, email: emailAdmin, role: "Admin", departemen: null },
    industry_pack: packId,
    seeded_items: seeded,
    message: "Setup selesai. Selamat datang kembali, Super Admin.",
  }, 201);
});

export default app;
