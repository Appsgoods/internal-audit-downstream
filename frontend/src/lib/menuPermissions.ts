import { useEffect, useState } from "react";
import { api } from "./api";
import type { User } from "../types";

export type MenuKey =
  | "dashboard" | "findings" | "import" | "audit_logs" | "planning" | "assignments"
  | "templates" | "reports" | "analytics" | "signatures" | "profile" | "admin";

export type PermissionRole = "Auditor" | "PIC" | "Manajemen";
export type MenuMatrix = Record<PermissionRole, Record<MenuKey, boolean>>;

export const MENU_LABELS: Record<MenuKey, string> = {
  dashboard: "Dashboard",
  findings: "Temuan",
  import: "Import Temuan",
  audit_logs: "Jejak Audit",
  planning: "Perencanaan Audit",
  assignments: "Penugasan Audit",
  templates: "Template Audit",
  reports: "Laporan Hasil Audit & Arsip",
  analytics: "Analitik Red Flag",
  signatures: "Tanda Tangan",
  profile: "Profil Auditor",
  admin: "Pengaturan Admin",
};

/** Rute menu di sidebar → kunci izin. */
export const MENU_BY_PATH: Record<string, MenuKey> = {
  "/": "dashboard",
  "/findings": "findings",
  "/findings/import": "import",
  "/audit-logs": "audit_logs",
  "/perencanaan": "planning",
  "/penugasan": "assignments",
  "/templates": "templates",
  "/laporan": "reports",
  "/report-format": "reports",
  "/analytics": "analytics",
  "/tanda-tangan": "signatures",
  "/profil-auditor": "profile",
  "/admin": "admin",
};

export function permissionRoleFor(user: Pick<User, "role" | "access_mode">): PermissionRole | null {
  if (user.role === "Admin") return null;
  if (user.role === "PIC") return "PIC";
  return user.access_mode === "readonly" ? "Manajemen" : "Auditor";
}

// Cermin DEFAULT_MENU_PERMISSIONS di backend: dipakai saat matriks belum
// termuat agar peran terbatas (PIC/Manajemen) tidak sempat melihat menu
// yang bukan haknya, dan agar kegagalan muat tidak membuka akses.
const BASE: Record<MenuKey, boolean> = {
  dashboard: true, findings: true, import: true, audit_logs: true, planning: true,
  assignments: true, templates: true, reports: true, analytics: true, signatures: true,
  profile: true, admin: false,
};

export const DEFAULT_MENU_MATRIX: MenuMatrix = {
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

/** Izin menu efektif pengguna ini (Admin selalu penuh). Segarkan 60 detik. */
export function useMenuPermissions(user: User): { canMenu: (key: MenuKey) => boolean; loaded: boolean } {
  const [matrix, setMatrix] = useState<MenuMatrix | null>(null);
  const roleKey = permissionRoleFor(user);

  useEffect(() => {
    if (!roleKey) return;
    let active = true;
    async function load() {
      try {
        const res = await api<{ data: MenuMatrix }>("/api/settings/menu-permissions");
        if (active && res.data) setMatrix(res.data);
      } catch {
        /* gagal muat -> semua menu sesuai peran tetap tampil */
      }
    }
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load();
    }, 60000);
    const onFocus = () => { void load(); };
    window.addEventListener("focus", onFocus);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [roleKey]);

  function canMenu(key: MenuKey): boolean {
    if (!roleKey) return true;
    const source = matrix ?? DEFAULT_MENU_MATRIX;
    return source[roleKey]?.[key] === true;
  }
  return { canMenu, loaded: matrix !== null || !roleKey };
}
