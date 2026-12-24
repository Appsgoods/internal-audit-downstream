import type { IconName } from "../components/icons";
import type { MenuKey } from "./menuPermissions";

// Menu ringkas Staff Internal Audit: 8 menu inti tanpa menu administratif
// (Admin, Jejak Audit, Format Laporan Audit, Template Audit, Analitik).
// Route administratif tetap tersedia di App dan dijaga di masing-masing halaman.
export type StaffNavLeaf = {
  to: string;
  label: string;
  icon: IconName;
  end?: boolean;
  search?: string;
  roles: string[];
  menuKey: MenuKey;
};

const STAFF_ROLES = ["Admin", "Auditor", "PIC"];

export const STAFF_NAV: StaffNavLeaf[] = [
  { to: "/", label: "Dashboard", icon: "grid", end: true, roles: STAFF_ROLES, menuKey: "dashboard" },
  { to: "/findings", label: "Temuan", icon: "list", end: true, roles: STAFF_ROLES, menuKey: "findings" },
  { to: "/findings/import", label: "Import Temuan", icon: "upload", roles: STAFF_ROLES, menuKey: "import" },
  { to: "/penugasan", label: "Penugasan Audit", icon: "clipboard", roles: STAFF_ROLES, menuKey: "assignments" },
  { to: "/tanda-tangan", label: "Tanda Tangan", icon: "penLine", roles: STAFF_ROLES, menuKey: "signatures" },
  { to: "/laporan", label: "Laporan", icon: "folder", roles: STAFF_ROLES, menuKey: "reports" },
  { to: "/findings", search: "status=open", label: "Tindak Lanjut", icon: "check", roles: STAFF_ROLES, menuKey: "findings" },
  { to: "/profil-auditor", label: "Pengaturan", icon: "sliders", roles: STAFF_ROLES, menuKey: "profile" },
];
