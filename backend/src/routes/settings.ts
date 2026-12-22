import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import {
  MENU_KEYS,
  MENU_LABELS,
  PERMISSION_ROLES,
  getMenuPermissions,
  permissionRoleFor,
  sanitizeMenuMatrix,
  saveMenuPermissions,
} from "../lib/menu-permissions";
import { getWorkflowRules, saveWorkflowRules, sanitizeWorkflowRules } from "../lib/workflow-rules";

const app = new Hono<Env>();

const DASHBOARD_SECTION_KEYS = ["banner", "kpi", "worklist", "cutoff", "analysis"] as const;
const FINDINGS_COLUMN_KEYS = ["prioritas", "nilai", "diskusi"] as const;

type DisplaySettings = {
  dashboard_sections: Record<(typeof DASHBOARD_SECTION_KEYS)[number], boolean>;
  findings_columns: Record<(typeof FINDINGS_COLUMN_KEYS)[number], boolean>;
};

const DEFAULTS: DisplaySettings = {
  dashboard_sections: { banner: true, kpi: true, worklist: true, cutoff: true, analysis: true },
  findings_columns: { prioritas: true, nilai: true, diskusi: true },
};

function sanitizeGroup(input: unknown, keys: readonly string[]): Record<string, boolean> {
  const out: Record<string, boolean> = {};
  if (!input || typeof input !== "object") return out;
  for (const key of keys) {
    const value = (input as Record<string, unknown>)[key];
    if (typeof value === "boolean") out[key] = value;
  }
  return out;
}

async function getDisplaySettings(db: D1Database): Promise<DisplaySettings> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'display'")
    .first<{ value: string }>();
  if (!row) return structuredClone(DEFAULTS);
  try {
    const parsed = JSON.parse(row.value) as Partial<DisplaySettings>;
    return {
      dashboard_sections: { ...DEFAULTS.dashboard_sections, ...sanitizeGroup(parsed.dashboard_sections, DASHBOARD_SECTION_KEYS) },
      findings_columns: { ...DEFAULTS.findings_columns, ...sanitizeGroup(parsed.findings_columns, FINDINGS_COLUMN_KEYS) },
    };
  } catch {
    return structuredClone(DEFAULTS);
  }
}

// Semua pengguna login membaca pengaturan tampilan global yang ditetapkan Super Admin.
app.get("/display", async (c) => {
  return c.json({ data: await getDisplaySettings(c.env.DB) });
});

// Hanya Super Admin yang dapat mengubah tampilan global (Dashboard & kolom Temuan).
app.put("/display", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat mengubah tampilan aplikasi" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const sections = sanitizeGroup(body?.dashboard_sections, DASHBOARD_SECTION_KEYS);
  const columns = sanitizeGroup(body?.findings_columns, FINDINGS_COLUMN_KEYS);
  if (!Object.keys(sections).length && !Object.keys(columns).length) {
    return c.json({ message: "Tidak ada pengaturan valid untuk disimpan" }, 400);
  }
  const current = await getDisplaySettings(c.env.DB);
  const next: DisplaySettings = {
    dashboard_sections: { ...current.dashboard_sections, ...sections },
    findings_columns: { ...current.findings_columns, ...columns },
  };
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('display', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(next), user.id, now).run();
  const changed = [
    Object.keys(sections).length ? "seksi Dashboard" : "",
    Object.keys(columns).length ? "kolom Temuan" : "",
  ].filter(Boolean).join(" dan ");
  await writeLog(c.env.DB, user, "DISPLAY_SETTINGS_UPDATED", `Super Admin mengubah tampilan global (${changed}) untuk semua pengguna`);
  return c.json({ data: next, message: "Pengaturan tampilan berhasil disimpan untuk semua pengguna" });
});

// --- Izin per menu & aturan alur kerja (dapat diedit Admin) ---

app.get("/menu-permissions", async (c) => {
  const user = c.get("user");
  return c.json({
    data: await getMenuPermissions(c.env.DB),
    role_key: permissionRoleFor(user.role, user.access_mode ?? "normal"),
    roles: PERMISSION_ROLES,
    menus: MENU_KEYS.map((key) => ({ key, label: MENU_LABELS[key] })),
  });
});

app.put("/menu-permissions", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat mengubah izin menu" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const matrix = sanitizeMenuMatrix(body);
  await saveMenuPermissions(c.env.DB, matrix, user.id);
  await writeLog(c.env.DB, user, "MENU_PERMISSIONS_UPDATED", "Super Admin mengubah izin akses per menu");
  return c.json({ data: matrix, message: "Izin menu berhasil disimpan" });
});

app.get("/workflow-rules", async (c) => {
  return c.json({ data: await getWorkflowRules(c.env.DB) });
});

app.put("/workflow-rules", async (c) => {
  const user = c.get("user");
  if (user.role !== "Admin") return c.json({ message: "Hanya Super Admin yang dapat mengubah aturan alur kerja" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const rules = sanitizeWorkflowRules(body);
  await saveWorkflowRules(c.env.DB, rules, user.id);
  await writeLog(c.env.DB, user, "WORKFLOW_RULES_UPDATED",
    `Super Admin mengubah aturan alur: auditor verifikasi=${rules.auditor_can_verify}, tutup=${rules.auditor_can_close}, buka kembali=${rules.auditor_can_reopen}`);
  return c.json({ data: rules, message: "Aturan alur kerja berhasil disimpan" });
});

// --- Profil Auditor (portofolio pemilik aplikasi) ---
// Ditampilkan di halaman Profil Auditor untuk demo/HR. Semua pengguna login
// boleh membaca; Super Admin dan akun Auditor (bukan Manajemen read-only,
// bukan akun demo) boleh mengisi/mengubahnya.

type AuditorProfile = {
  nama: string;
  jabatan: string;
  ringkasan: string;
  skills: string[];
  pengalaman: string[];
  sertifikasi: string[];
};

const AUDITOR_PROFILE_DEFAULTS: AuditorProfile = {
  nama: "",
  jabatan: "",
  ringkasan: "",
  skills: [],
  pengalaman: [],
  sertifikasi: [],
};

function sanitizeProfileList(input: unknown, maxItems: number, maxLen: number): string[] {
  const raw: unknown[] = Array.isArray(input)
    ? input
    : typeof input === "string"
      ? input.split(/\r?\n/)
      : [];
  const out: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") continue;
    const cleaned = item.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
    if (cleaned) out.push(cleaned.slice(0, maxLen));
    if (out.length >= maxItems) break;
  }
  return out;
}

function sanitizeAuditorProfile(input: unknown): AuditorProfile {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const text = (value: unknown, max: number): string =>
    typeof value === "string" ? value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, max) : "";
  return {
    nama: text(body.nama, 120),
    jabatan: text(body.jabatan, 120),
    ringkasan: text(body.ringkasan, 1000),
    skills: sanitizeProfileList(body.skills, 30, 80),
    pengalaman: sanitizeProfileList(body.pengalaman, 30, 300),
    sertifikasi: sanitizeProfileList(body.sertifikasi, 30, 160),
  };
}

async function getAuditorProfile(db: D1Database): Promise<AuditorProfile> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'auditor_profile'")
    .first<{ value: string }>();
  if (!row) return structuredClone(AUDITOR_PROFILE_DEFAULTS);
  try {
    return sanitizeAuditorProfile(JSON.parse(row.value));
  } catch {
    return structuredClone(AUDITOR_PROFILE_DEFAULTS);
  }
}

app.get("/auditor-profile", async (c) => {
  return c.json({ data: await getAuditorProfile(c.env.DB) });
});

app.put("/auditor-profile", async (c) => {
  const user = c.get("user");
  const canEdit = user.role === "Admin" || (user.role === "Auditor" && (user.access_mode ?? "normal") === "normal");
  if (!canEdit) {
    return c.json({ message: "Hanya Super Admin atau akun Auditor yang dapat mengubah profil auditor" }, 403);
  }
  if (user.is_demo === 1) {
    return c.json({ message: "Akun demo tidak dapat mengubah profil auditor global" }, 403);
  }
  const body = await c.req.json<any>().catch(() => ({}));
  const next = sanitizeAuditorProfile(body);
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('auditor_profile', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(next), user.id, now).run();
  const actorLabel = user.role === "Admin" ? "Super Admin" : `Auditor (${user.nama || user.email})`;
  await writeLog(c.env.DB, user, "AUDITOR_PROFILE_UPDATED", `${actorLabel} mengubah profil auditor (portofolio)`);
  return c.json({ data: next, message: "Profil auditor berhasil disimpan" });
});

export default app;
