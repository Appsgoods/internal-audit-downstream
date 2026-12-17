// Izin akses per menu yang diatur Super Admin. Disimpan di app_settings
// (key 'menu_permissions') dan ditegakkan dua lapis: server menolak akses
// ke kelompok API menu yang dinonaktifkan (middleware auth), dan sidebar
// menyembunyikan menunya. Admin (pemilik) selalu akses penuh.

export const MENU_KEYS = [
  "dashboard", "findings", "import", "audit_logs", "planning", "assignments",
  "templates", "reports", "analytics", "signatures", "profile", "admin",
] as const;

export type MenuKey = (typeof MENU_KEYS)[number];

export const MENU_LABELS: Record<MenuKey, string> = {
  dashboard: "Dashboard",
  findings: "Temuan",
  import: "Import Temuan",
  audit_logs: "Jejak Audit",
  planning: "Perencanaan Audit",
  assignments: "Penugasan Audit",
  templates: "Template Audit",
  reports: "Laporan Hasil Audit",
  analytics: "Analytics Red Flag",
  signatures: "Tanda Tangan",
  profile: "Profil Auditor",
  admin: "Pengaturan Admin",
};

export type PermissionRole = "Auditor" | "PIC" | "Manajemen";

export const PERMISSION_ROLES: PermissionRole[] = ["Auditor", "PIC", "Manajemen"];

export type MenuMatrix = Record<PermissionRole, Record<MenuKey, boolean>>;

const BASE: Record<MenuKey, boolean> = {
  dashboard: true, findings: true, import: true, audit_logs: true, planning: true,
  assignments: true, templates: true, reports: true, analytics: true, signatures: true,
  profile: true, admin: false,
};

export const DEFAULT_MENU_PERMISSIONS: MenuMatrix = {
  Auditor: { ...BASE },
  PIC: {
    ...BASE,
    import: false, audit_logs: false, planning: false, assignments: false,
    templates: false, reports: false, analytics: false, admin: false,
  },
  Manajemen: {
    ...BASE,
    import: false, audit_logs: false, templates: false, admin: false,
  },
};

function coerceBool(value: unknown, fallback: boolean): boolean {
  return typeof value === "boolean" ? value : fallback;
}

export function sanitizeMenuMatrix(input: unknown): MenuMatrix {
  const out = structuredClone(DEFAULT_MENU_PERMISSIONS);
  if (!input || typeof input !== "object") return out;
  const body = input as Record<string, unknown>;
  for (const role of PERMISSION_ROLES) {
    const group = body[role];
    if (!group || typeof group !== "object") continue;
    for (const key of MENU_KEYS) {
      out[role][key] = coerceBool((group as Record<string, unknown>)[key], out[role][key]);
    }
  }
  return out;
}

export async function getMenuPermissions(db: D1Database): Promise<MenuMatrix> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'menu_permissions'")
    .first<{ value: string }>();
  if (!row) return structuredClone(DEFAULT_MENU_PERMISSIONS);
  try {
    return sanitizeMenuMatrix(JSON.parse(row.value));
  } catch {
    return structuredClone(DEFAULT_MENU_PERMISSIONS);
  }
}

export async function saveMenuPermissions(db: D1Database, matrix: MenuMatrix, updatedBy: string): Promise<void> {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES ('menu_permissions', ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(JSON.stringify(matrix), updatedBy, new Date().toISOString()).run();
}

/** Kunci menu yang menaungi jalur API, atau null bila selalu boleh. */
export function menuKeyForPath(path: string): MenuKey | null {
  if (path.startsWith("/api/admin")) return "admin";
  if (path.startsWith("/api/findings/import")) return "import";
  if (path.startsWith("/api/findings")) return "findings";
  if (path.startsWith("/api/dashboard")) return "dashboard";
  if (path.startsWith("/api/audit-logs")) return "audit_logs";
  if (path.startsWith("/api/planning")) return "planning";
  if (path.startsWith("/api/templates")) return "templates";
  if (path.startsWith("/api/reports") || path.startsWith("/api/report-format")) return "reports";
  if (path.startsWith("/api/analytics")) return "analytics";
  if (path.startsWith("/api/signatures")) return "signatures";
  if (path.startsWith("/api/master")) return null; // dipakai lintas menu (form temuan, perencanaan)
  if (path.startsWith("/api/branding") || path.startsWith("/api/settings") || path.startsWith("/api/saved-views")) return null;
  return null;
}

export function permissionRoleFor(role: string, accessMode: string): PermissionRole | null {
  if (role === "Admin") return null;
  if (role === "PIC") return "PIC";
  return accessMode === "readonly" ? "Manajemen" : "Auditor";
}

export async function isMenuAllowed(
  db: D1Database,
  role: string,
  accessMode: string,
  path: string
): Promise<boolean> {
  const roleKey = permissionRoleFor(role, accessMode);
  if (!roleKey) return true;
  const menuKey = menuKeyForPath(path);
  if (!menuKey) return true;
  if (menuKey === "admin") return false; // hanya Admin (sudah dibatasi allow("Admin"))
  const matrix = await getMenuPermissions(db);
  return matrix[roleKey][menuKey] !== false;
}
