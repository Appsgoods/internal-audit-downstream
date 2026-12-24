import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, setToken } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { useFocusTrap } from "../lib/focusTrap";
import { emitNotificationsChanged, NOTIF_CHANGED_EVENT, notify } from "../lib/toast";
import AppIcon, { type IconName } from "./icons";
import ErrorBoundary from "./ErrorBoundary";
import type { User } from "../types";
import { useBranding } from "../lib/branding";
import { CANONICAL_ROLE_LABELS, canonicalRole, effectiveRole, isReadOnly } from "../lib/roles";
import { useUserPreferences } from "../lib/userPreferences";
import { useMenuPermissions, type MenuKey } from "../lib/menuPermissions";
import SignatureSetup from "./SignatureSetup";
import { useTheme } from "../lib/theme";

type NotificationItem = {
  id: string;
  finding_id: string | null;
  action_plan_id?: string | null;
  link?: string | null;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
};

const ALL_ROLES = ["Admin", "Auditor", "PIC"];

type NavLeaf = { to: string; label: string; icon: IconName; end?: boolean; search?: string; roles: string[]; menuKey: MenuKey };
type NavSection = { key: string; label: string; icon: IconName; roles: string[]; children: NavLeaf[] };

// Arsitektur informasi mengikuti siklus audit: Perencanaan → Temuan →
// Tindak Lanjut & Verifikasi → Laporan & Arsip → Analitik → Administrasi.
// Semua rute lama tetap ada; hanya posisi/label menu yang dirapikan.
const NAV_TREE: NavSection[] = [
  {
    key: "dashboard", label: "Dashboard", icon: "monitor", roles: ALL_ROLES,
    children: [{ to: "/", label: "Dashboard", icon: "grid", end: true, roles: ALL_ROLES, menuKey: "dashboard" }],
  },
  {
    key: "perencanaan", label: "Perencanaan", icon: "layers", roles: ["Admin", "Auditor"],
    children: [
      { to: "/perencanaan", label: "Perencanaan Audit", icon: "calendar", roles: ["Admin", "Auditor"], menuKey: "planning" },
      { to: "/penugasan", label: "Penugasan Audit", icon: "clipboard", roles: ["Admin", "Auditor"], menuKey: "assignments" },
      { to: "/templates", label: "Template Audit", icon: "fileText", roles: ["Admin", "Auditor"], menuKey: "templates" },
    ],
  },
  {
    key: "temuan", label: "Temuan", icon: "search", roles: ALL_ROLES,
    children: [
      { to: "/findings", label: "Daftar Temuan", icon: "list", end: true, roles: ALL_ROLES, menuKey: "findings" },
      { to: "/findings/import", label: "Import Temuan", icon: "upload", roles: ["Admin", "Auditor"], menuKey: "import" },
    ],
  },
  {
    key: "tindak-lanjut", label: "Tindak Lanjut & Verifikasi", icon: "shieldCheck", roles: ALL_ROLES,
    children: [
      { to: "/tindak-lanjut", label: "Tugas Saya (PIC)", icon: "clock", roles: ["PIC"], menuKey: "findings" },
      { to: "/findings", search: "status=open", label: "Tindak Lanjut (Action Plan)", icon: "check", roles: ALL_ROLES, menuKey: "findings" },
      { to: "/findings", search: "status=Menunggu%20Verifikasi", label: "Menunggu Verifikasi", icon: "eye", roles: ["Admin", "Auditor"], menuKey: "findings" },
      { to: "/tanda-tangan", label: "Tanda Tangan", icon: "penLine", roles: ALL_ROLES, menuKey: "signatures" },
    ],
  },
  {
    key: "laporan", label: "Laporan & Arsip", icon: "archive", roles: ["Admin", "Auditor"],
    children: [
      { to: "/laporan", label: "Laporan Hasil Audit & Arsip", icon: "folder", roles: ["Admin", "Auditor"], menuKey: "reports" },
      { to: "/report-format", label: "Format Laporan Audit", icon: "printer", roles: ["Admin", "Auditor"], menuKey: "reports" },
    ],
  },
  {
    key: "pengaturan", label: "Pengaturan", icon: "sliders", roles: ALL_ROLES,
    children: [
      { to: "/profil-auditor", label: "Profil Auditor", icon: "user", roles: ALL_ROLES, menuKey: "profile" },
      { to: "/admin", label: "Admin", icon: "lock", roles: ["Admin"], menuKey: "admin" },
      { to: "/audit-logs", label: "Jejak Audit", icon: "history", roles: ["Admin", "Auditor"], menuKey: "audit_logs" },
    ],
  },
];
const NAV_LEAVES: NavLeaf[] = NAV_TREE.flatMap((section) => section.children);

// Judul header memakai bahasa yang sama dengan label menu di sidebar.
const PAGE_SUBTITLES: Record<string, string> = {
  "/": "Ringkasan tindak lanjut audit",
  "/findings": "Kelola temuan & action plan",
  "/findings/import": "Import massal dari Excel/CSV",
  "/audit-logs": "Semua aktivitas tercatat",
  "/notifications": "Pusat notifikasi Anda",
  "/admin": "Pengguna, backup & penetapan PIC",
  "/profil-auditor": "Portofolio pemilik aplikasi",
  "/perencanaan": "Audit universe, risiko & PKPT tahunan",
  "/penugasan": "Surat tugas, program & checklist",
  "/templates": "Program, checklist, surat & laporan",
  "/laporan": "Laporan hasil audit, berita acara & arsip dokumen",
  "/report-format": "Format laporan audit resmi A4",
  "/tanda-tangan": "Tanda tangan berurutan, PIN, hash & QR",
};

const PAGE_META: Record<string, string> = {
  "/": "Dashboard",
  "/findings": "Daftar Temuan",
  "/findings/import": "Import Temuan",
  "/audit-logs": "Jejak Audit",
  "/notifications": "Pusat Notifikasi",
  "/admin": "Pengaturan Admin",
  "/profil-auditor": "Profil Auditor",
  "/templates": "Template Audit",
  "/perencanaan": "Perencanaan Audit",
  "/penugasan": "Penugasan Audit",
  "/laporan": "Laporan Hasil Audit & Arsip",
  "/report-format": "Format Laporan Audit",
  "/tanda-tangan": "Tanda Tangan",
};

export default function Layout({ user, onLogout, onUserUpdated, children }: { user: User; onLogout: () => void; onUserUpdated?: (u: User) => void; children: ReactNode; }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [pendingPicCount, setPendingPicCount] = useState(0);
  const [waitingPlanCount, setWaitingPlanCount] = useState(0);
  const [showPassword, setShowPassword] = useState(false);
  const [showProfile, setShowProfile] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const { branding, logoUrl, initials } = useBranding();
  const readOnly = isReadOnly(user);
  const { canMenu } = useMenuPermissions(user);
  const { resolved, setMode } = useTheme();
  const sidebarRef = useRef<HTMLElement>(null);
  useFocusTrap(sidebarOpen, sidebarRef);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(() => {
    try { return localStorage.getItem("ia_ds_sidebar") === "collapsed"; } catch { return false; }
  });
  function toggleSidebarCollapsed() {
    setSidebarCollapsed((prev) => {
      const next = !prev;
      try { localStorage.setItem("ia_ds_sidebar", next ? "collapsed" : "expanded"); } catch { /* abaikan */ }
      void updatePreferences({ collapsed_sidebar: next }).catch(() => undefined);
      return next;
    });
  }
  const [isDesktopLayout, setIsDesktopLayout] = useState(() => typeof window !== "undefined" && window.matchMedia("(min-width: 1024px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 1024px)");
    const onChange = () => setIsDesktopLayout(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>(() => {
    try {
      const raw = localStorage.getItem("ia_ds_sidebar_sections");
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === "object" ? parsed : {};
    } catch {
      return {};
    }
  });
  const collapsedRail = sidebarCollapsed && isDesktopLayout;
  const { preferences, loaded: preferencesLoaded, updatePreferences } = useUserPreferences();
  const [activeDelegationCount, setActiveDelegationCount] = useState(0);
  const accordionSyncedRef = useRef(false);
  const collapsedSyncedRef = useRef(false);
  useEffect(() => {
    if (!preferencesLoaded || collapsedSyncedRef.current) return;
    collapsedSyncedRef.current = true;
    setSidebarCollapsed(preferences.collapsed_sidebar);
  }, [preferencesLoaded, preferences.collapsed_sidebar]);
  useEffect(() => {
    if (!preferencesLoaded || accordionSyncedRef.current) return;
    accordionSyncedRef.current = true;
    const serverState = preferences.sidebar_accordion_state ?? {};
    if (Object.keys(serverState).length) {
      setOpenSections((prev) => ({ ...serverState, ...prev }));
    }
  }, [preferencesLoaded, preferences.sidebar_accordion_state]);
  useEffect(() => {
    let cancelled = false;
    api<{ data: unknown[] }>("/api/delegations/active")
      .then((res) => { if (!cancelled) setActiveDelegationCount(Array.isArray(res.data) ? res.data.length : 0); })
      .catch(() => undefined);
    return () => { cancelled = true; };
  }, []);

  const navAllowed = (item: NavLeaf) =>
    item.roles.includes(user.role) &&
    !(readOnly && item.to === "/findings/import") &&
    canMenu(item.menuKey);
  const mobilePreferred = ["/", "/findings", "/tanda-tangan", "/laporan", "/admin"];
  const mobileNavItems = mobilePreferred
    .map((to) => NAV_LEAVES.find((item) => item.to === to))
    .filter((item): item is NavLeaf => Boolean(item))
    .filter(navAllowed)
    .slice(0, 4);

  function searchMatches(leaf: NavLeaf): boolean {
    if (!leaf.search) return false;
    const current = new URLSearchParams(location.search);
    for (const [key, value] of new URLSearchParams(leaf.search)) {
      if (current.get(key) !== value) return false;
    }
    return true;
  }

  function leafActive(leaf: NavLeaf): boolean {
    // Cocokkan query secara terurai agar %20 dan + (spasi) sama-sama dikenali.
    if (leaf.search) return location.pathname === leaf.to && searchMatches(leaf);
    if (leaf.to === "/") return location.pathname === "/";
    if (leaf.to === "/findings") {
      if (location.pathname.startsWith("/findings/import")) return false;
      // Daftar Temuan tidak ikut aktif saat submenu temuan berfilter sedang dibuka.
      const specificMatch = location.pathname === leaf.to
        && NAV_LEAVES.some((other) => other.to === leaf.to && searchMatches(other));
      return location.pathname.startsWith("/findings") && !specificMatch;
    }
    return location.pathname === leaf.to || location.pathname.startsWith(`${leaf.to}/`);
  }

  function leafHref(leaf: NavLeaf): string {
    return leaf.search ? `${leaf.to}?${leaf.search}` : leaf.to;
  }

  function leafBadge(leaf: NavLeaf) {
    if (leaf.to === "/admin" && pendingPicCount > 0) {
      return <span className="ml-auto rounded-full bg-red-500 px-1.5 py-0.5 text-[10px] font-bold text-white shadow-sm" aria-label={`${pendingPicCount} akun menunggu persetujuan`}>{pendingPicCount > 99 ? "99+" : pendingPicCount}</span>;
    }
    if (leaf.to === "/findings" && !leaf.search && waitingPlanCount > 0) {
      return <span className="ml-auto rounded-full bg-amber-400 px-1.5 py-0.5 text-[10px] font-bold text-amber-950 shadow-sm" aria-label={`${waitingPlanCount} action plan menunggu verifikasi`}>{waitingPlanCount > 99 ? "99+" : waitingPlanCount}</span>;
    }
    return null;
  }

  const leafClass = (active: boolean) =>
    `flex min-h-[44px] items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors duration-150 lg:min-h-[38px] ${
      active
        ? "bg-blue-50 font-semibold text-blue-700 dark:bg-white/[0.09] dark:text-white"
        : "text-slate-600 hover:bg-slate-900/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-white"
    }`;
  const location = useLocation();
  const pageMeta = PAGE_META[location.pathname]
    ?? (location.pathname.startsWith("/laporan/") ? "Laporan Hasil Audit" : location.pathname.startsWith("/verify/") ? "Verifikasi Dokumen" : undefined);
  const meta = pageMeta ?? branding.app_name;
  const userInitials = user.nama.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase();
  const userRoleLabel = isReadOnly(user) ? "Manajemen" : CANONICAL_ROLE_LABELS[canonicalRole(user)];
  // Route editor report (/laporan/:id): chrome aplikasi mengikuti mockup editor -
  // menu sidebar flat, kartu progres report asli, header global tersembunyi di
  // desktop (header editor menjadi header halaman), konten full-bleed.
  const isReportEditor = /^\/laporan\/[^/]+$/.test(location.pathname) && location.pathname !== "/laporan/baru";
  const flatMenu: NavLeaf[] = [
    { to: "/", label: "Dashboard", icon: "grid", end: true, roles: ALL_ROLES, menuKey: "dashboard" },
    { to: "/findings", label: "Temuan", icon: "list", roles: ALL_ROLES, menuKey: "findings" },
    { to: "/laporan", label: "Report", icon: "folder", roles: ["Admin", "Auditor"], menuKey: "reports" },
    { to: "/findings", search: "status=open", label: "Followup", icon: "check", roles: ALL_ROLES, menuKey: "findings" },
    { to: "/profil-auditor", label: "Pengaturan", icon: "sliders", roles: ALL_ROLES, menuKey: "profile" },
  ];
  const railLeaves = isReportEditor ? flatMenu : NAV_LEAVES;
  const [reportProgress, setReportProgress] = useState<{ pct: number; done: number; total: number; status: string } | null>(null);
  useEffect(() => {
    if (!isReportEditor) { setReportProgress(null); return; }
    const id = location.pathname.split("/")[2];
    let active = true;
    api<{ data: { sections?: Array<{ status: string }>; report_status?: string; drafts_total?: number; drafts_complete?: number } }>(`/api/laporan/${encodeURIComponent(id)}/collab`)
      .then((res) => {
        if (!active) return;
        const secs = res.data?.sections ?? [];
        const hasDraftCounts = res.data?.drafts_total !== undefined;
        const done = hasDraftCounts ? (res.data?.drafts_complete ?? 0) : secs.filter((x) => x.status === "approved").length;
        const total = hasDraftCounts ? (res.data?.drafts_total ?? 0) : secs.length;
        setReportProgress({ done, total, pct: total ? Math.round((done / total) * 100) : 0, status: res.data?.report_status ?? "" });
      })
      .catch(() => { if (active) setReportProgress(null); });
    return () => { active = false; };
  }, [isReportEditor, location.pathname]);

  // Judul tab dinamis per rute: "Dashboard | IA - System", dst.
  useEffect(() => {
    document.title = pageMeta ? `${pageMeta} | ${branding.app_name}` : branding.app_name;
    return () => { document.title = branding.app_name; };
  }, [pageMeta, branding.app_name]);

  useEffect(() => { setLogoError(false); }, [logoUrl]);

  // Area kerja selalu memakai permukaan solid/gradien halus dari token tema
  // (tanpa foto latar atau inline background) agar kontras dan Speed Index
  // terjaga; latar kustom Admin tetap dipakai di halaman login.

  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);

  // Lencana antrean: PIC menunggu persetujuan (Admin) & plan menunggu verifikasi.
  useEffect(() => {
    if (user.role !== "Admin" && user.role !== "Auditor") return;
    let active = true;
    async function loadBadges() {
      if (document.visibilityState !== "visible") return;
      try {
        const r = await api<{ plans_waiting?: number }>("/api/dashboard");
        if (active) setWaitingPlanCount(r.plans_waiting || 0);
      } catch { /* abaikan */ }
      if (user.role === "Admin") {
        try {
          const r = await api<{ data: { is_active: number; email?: string }[] }>("/api/admin/users");
          // Akun sistem placeholder "PIC Belum Ditentukan" selalu nonaktif dan
          // bukan pendaftar — jangan dihitung sebagai antrean persetujuan.
          if (active) setPendingPicCount((r.data || []).filter((u) => u.is_active !== 1 && u.email !== "belum-ditentukan@ia-ds.internal").length);
        } catch { /* abaikan */ }
      }
    }
    void loadBadges();
    const timer = window.setInterval(() => { void loadBadges(); }, 60000);
    const onVisible = () => { if (document.visibilityState === "visible") void loadBadges(); };
    function onChanged() { void loadBadges(); }
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    window.addEventListener(NOTIF_CHANGED_EVENT, onChanged);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
      window.removeEventListener(NOTIF_CHANGED_EVENT, onChanged);
    };
  }, [user.role, location.pathname]);
  

  return (
    <div className="app-shell" data-density={preferences.compact_mode ? "compact" : "comfortable"}>
      <a href="#konten-utama" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[130] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-lg focus:bg-teal-700 focus:px-4 focus:text-sm focus:font-semibold focus:text-white">
        Lewati ke konten utama
      </a>

      {/* Sidebar */}
      <aside id="sidebar-drawer" ref={sidebarRef} className={`fixed lg:relative inset-y-0 left-0 z-50 flex w-[232px] flex-col overflow-hidden border-r border-slate-200/80 bg-surface text-slate-600 transition-transform duration-300 dark:border-white/[0.06] dark:bg-deep dark:text-slate-400 print:hidden ${sidebarCollapsed ? "lg:w-[76px]" : "lg:w-[232px]"} ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className={`relative z-10 flex items-center gap-2.5 border-b border-slate-200/80 px-4 py-4 dark:border-white/[0.06] ${sidebarCollapsed ? "lg:justify-center lg:px-2" : ""}`}>
          {logoError ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-sm font-bold text-brand dark:border-white/20 dark:bg-white/10 dark:text-teal-300">
              {initials}
            </div>
          ) : (
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 p-1 dark:border-transparent dark:bg-white/10">
              <img
                src={logoUrl}
                alt={`Logo ${branding.company_name || branding.app_name}`}
                className="h-full w-full object-contain"
                onError={() => setLogoError(true)}
              />
            </span>
          )}
          <div className={`min-w-0 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
            <div className="truncate text-[15px] font-semibold leading-tight text-slate-900 dark:text-white">{branding.app_name}</div>
            <div className="truncate text-[10px] font-medium uppercase tracking-[0.16em] leading-tight text-slate-500 dark:text-white/60">{branding.app_subtitle}</div>
            {activeDelegationCount > 0 && (
              <span className="mt-1 inline-flex rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
                Bertindak sebagai Manager · delegasi {activeDelegationCount} aktif
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={toggleSidebarCollapsed}
            aria-label={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            aria-expanded={!sidebarCollapsed}
            aria-controls="sidebar-drawer"
            title={sidebarCollapsed ? "Perluas sidebar" : "Ciutkan sidebar"}
            className="ml-auto hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.05] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.06] dark:hover:text-white lg:flex"
          >
            <AppIcon name="chevronLeft" className={`h-4 w-4 transition-transform ${sidebarCollapsed ? "rotate-180" : ""}`} />
          </button>
        </div>

        <nav className="relative z-10 flex-1 overflow-y-auto px-2.5 py-3" aria-label="Navigasi utama">
          {collapsedRail ? (
            <div className="space-y-1">
              {[...new Map(railLeaves.filter(navAllowed).map((leaf) => [leafHref(leaf), leaf])).values()].map((leaf) => (
                <Link
                  key={leafHref(leaf)}
                  to={leafHref(leaf)}
                  onClick={() => setSidebarOpen(false)}
                  title={leaf.label}
                  aria-label={leaf.label}
                  className={`flex min-h-[44px] items-center justify-center rounded-lg transition-colors lg:min-h-[42px] ${
                    leafActive(leaf)
                      ? "bg-blue-50 text-blue-700 dark:bg-white/[0.09] dark:text-white"
                      : "text-slate-600 hover:bg-slate-900/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-white"
                  }`}
                >
                  <AppIcon name={leaf.icon} className="h-[18px] w-[18px]" />
                </Link>
              ))}
            </div>
          ) : isReportEditor ? (
            <div className="space-y-1">
              {flatMenu.filter(navAllowed).map((leaf) => (
                <Link key={leafHref(leaf)} to={leafHref(leaf)} onClick={() => setSidebarOpen(false)} className={leafClass(leafActive(leaf))}>
                  <AppIcon name={leaf.icon} className="h-[18px] w-[18px] shrink-0" />
                  <span>{leaf.label}</span>
                  {leafBadge(leaf)}
                </Link>
              ))}
            </div>
          ) : (
            NAV_TREE.map((section) => {
              const children = section.children.filter(navAllowed);
              if (!children.length) return null;
              // Dashboard adalah tautan langsung (satu item); grup lain tetap
              // accordion agar label golongan (mis. Analitik) selalu terlihat.
              if (children.length === 1 && section.key === "dashboard") {
                const leaf = children[0];
                return (
                  <NavLink key={section.key} to={leaf.to} end={leaf.end} onClick={() => setSidebarOpen(false)} className={({ isActive }) => leafClass(isActive)}>
                    <AppIcon name={leaf.icon} className="h-[18px] w-[18px] shrink-0" />
                    <span>{leaf.label}</span>
                    {leafBadge(leaf)}
                  </NavLink>
                );
              }
              // Default tertutup; grup yang memuat route aktif otomatis terbuka.
              const sectionActive = children.some((leaf) => leafActive(leaf));
              const expanded = openSections[section.key] ?? sectionActive;
              const panelId = `sidebar-panel-${section.key}`;
              return (
                <div key={section.key} className="mb-1 last:mb-0">
                  <button
                    type="button"
                    onClick={() => setOpenSections((prev) => {
                      const next = { ...prev, [section.key]: !expanded };
                      try { localStorage.setItem("ia_ds_sidebar_sections", JSON.stringify(next)); } catch { /* abaikan */ }
                      void updatePreferences({ sidebar_accordion_state: next }).catch(() => undefined);
                      return next;
                    })}
                    aria-expanded={expanded}
                    aria-controls={panelId}
                    className="flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 py-1.5 text-[13px] font-medium text-slate-600 transition-colors hover:bg-slate-900/[0.04] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.05] dark:hover:text-white lg:min-h-[40px]"
                  >
                    <AppIcon name={section.icon} className="h-[18px] w-[18px] shrink-0" />
                    <span className="flex-1 text-left">{section.label}</span>
                    <AppIcon name="chevronDown" className={`h-3.5 w-3.5 transition-transform ${expanded ? "" : "-rotate-90"}`} />
                  </button>
                  {/* Panel selalu ada di DOM agar aria-controls selalu valid. */}
                  <div id={panelId} hidden={!expanded} aria-hidden={!expanded} className="ml-4 mt-0.5 space-y-0.5 border-l border-slate-200 pl-2 dark:border-white/[0.06]">
                    {children.map((leaf) => leaf.search ? (
                      <Link key={leafHref(leaf)} to={leafHref(leaf)} onClick={() => setSidebarOpen(false)} className={leafClass(leafActive(leaf))}>
                        <AppIcon name={leaf.icon} className="h-[17px] w-[17px] shrink-0" />
                        <span>{leaf.label}</span>
                        {leafBadge(leaf)}
                      </Link>
                    ) : (
                      <NavLink key={leafHref(leaf)} to={leaf.to} end={leaf.end} onClick={() => setSidebarOpen(false)} className={({ isActive }) => leafClass(isActive)}>
                        <AppIcon name={leaf.icon} className="h-[17px] w-[17px] shrink-0" />
                        <span>{leaf.label}</span>
                        {leafBadge(leaf)}
                      </NavLink>
                    ))}
                  </div>
                </div>
              );
            })
          )}
        </nav>

        <div className={`relative z-10 border-t border-slate-200/80 px-4 py-3 text-[10px] leading-relaxed text-slate-500 dark:border-white/[0.06] dark:text-slate-400 ${sidebarCollapsed ? "lg:hidden" : ""}`}>
          {isReportEditor && (
            <div className="mb-3 rounded-xl border border-slate-200/80 p-3 dark:border-white/[0.08]">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-slate-800 dark:text-white">Progres Report</span>
                <span className="text-xs font-bold" style={{ color: "var(--brand)" }}>{reportProgress ? `${reportProgress.pct}%` : "-"}</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10" role="progressbar" aria-valuenow={reportProgress?.pct ?? 0} aria-valuemin={0} aria-valuemax={100} aria-label="Progres report">
                <span className="block h-full rounded-full" style={{ width: `${reportProgress?.pct ?? 0}%`, backgroundColor: "var(--brand)" }} />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">{reportProgress ? `${reportProgress.done} dari ${reportProgress.total} draft lengkap` : "Progres belum tersedia"}</p>
              <div className="mt-2 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="flex items-center gap-2"><input type="checkbox" readOnly checked={Boolean(reportProgress && reportProgress.total > 0 && reportProgress.done === reportProgress.total)} className="h-3.5 w-3.5" style={{ accentColor: "var(--brand)" }} />Struktur lengkap</span>
                <span className="flex items-center gap-2"><input type="checkbox" readOnly checked={["approved", "final", "distributed"].includes(reportProgress?.status ?? "")} className="h-3.5 w-3.5" style={{ accentColor: "var(--brand)" }} />Siap difinalisasi</span>
              </div>
            </div>
          )}
          <button type="button" onClick={() => setShowProfile(true)} aria-label="Profil saya" className="mb-2 flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-1 py-1 text-left transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.06]">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xs font-bold text-white" style={{ backgroundColor: "var(--brand)" }}>{userInitials}</span>
            <span className="min-w-0">
              <span className="block truncate text-[13px] font-semibold leading-tight text-slate-900 dark:text-white">{user.nama}</span>
              <span className="block truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400">{userRoleLabel}{user.departemen ? ` \u00B7 ${user.departemen}` : ""}</span>
            </span>
          </button>
          <span className="font-medium tracking-wide text-slate-500 dark:text-slate-400">{branding.footer_text}</span>
          <span className="block text-slate-500 dark:text-slate-400">{branding.company_name || branding.app_subtitle}</span>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="app-main-col flex-1 flex flex-col min-w-0 relative z-10">
        <header className={`sticky top-0 z-30 flex min-h-[56px] items-center justify-between gap-3 border-b border-slate-200/80 bg-surface/85 px-4 py-2 backdrop-blur-xl dark:border-white/[0.06] dark:bg-deep/85 print:hidden sm:px-5 lg:px-6 ${isReportEditor ? "lg:hidden" : ""}`}>
          <div className="flex min-w-0 items-center gap-3">
            <button type="button" onClick={() => setSidebarOpen(true)} className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-900/[0.04] text-slate-900 transition-all duration-150 hover:bg-slate-900/[0.09] active:scale-[0.98] dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1] lg:hidden" aria-label="Buka menu" aria-expanded={sidebarOpen} aria-controls="sidebar-drawer"><AppIcon name="menu" className="h-5 w-5" /></button>
            <div className="min-w-0">
              <h1 className="truncate text-[15px] font-semibold leading-tight text-slate-900 dark:text-white">{meta}</h1>
              <p className="hidden truncate text-[11px] leading-tight text-slate-500 dark:text-slate-400 md:block">{PAGE_SUBTITLES[location.pathname] ?? (branding.company_name || branding.app_subtitle)}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            {branding.demo_active && (
              <span className="hidden items-center gap-1 rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-2xs font-semibold text-amber-800 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-200 sm:inline-flex" title="Data demo fiktif aktif">
                Mode Demo
              </span>
            )}
            <CommandPalette user={user} canMenu={canMenu} />
            <NotificationsBell />
            <button
              type="button"
              onClick={() => setMode(resolved === "dark" ? "light" : "dark")}
              aria-label={resolved === "dark" ? "Aktifkan mode terang" : "Aktifkan mode gelap"}
              title={resolved === "dark" ? "Mode terang" : "Mode gelap"}
              className="flex h-10 w-10 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-900/[0.04] text-slate-700 transition-colors hover:bg-slate-900/[0.09] hover:text-slate-900 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
            >
              <AppIcon name={resolved === "dark" ? "sun" : "moon"} className="h-5 w-5" />
            </button>
            <ProfileMenu
              user={user}
              onEditProfile={() => setShowProfile(true)}
              onChangePassword={() => setShowPassword(true)}
              onLogout={onLogout}
            />
          </div>
        </header>

        <main id="konten-utama" tabIndex={-1} className="flex-1 overflow-y-auto outline-none">
          <div key={location.pathname} className={isReportEditor ? "mx-auto w-full max-w-none p-0 pb-24 lg:pb-0" : "mx-auto w-full max-w-[1440px] p-4 pb-24 sm:p-5 lg:p-6"}>
            <ErrorBoundary resetKeys={[location.pathname]}>
              {children}
            </ErrorBoundary>
          </div>
        </main>
      </div>
      
      {/* Bottom navigation (mobile) */}
      {mobileNavItems.length > 0 && (
        <nav aria-label="Navigasi bawah" className="fixed inset-x-0 bottom-0 z-30 flex border-t border-slate-200/80 bg-surface/95 pb-[env(safe-area-inset-bottom)] backdrop-blur-lg dark:border-white/[0.06] dark:bg-deep/95 print:hidden lg:hidden">
          {mobileNavItems.map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              className={({ isActive }) =>
                `flex min-h-[44px] flex-1 flex-col items-center justify-center gap-0.5 py-2 text-[10px] font-medium transition-colors ${isActive ? "text-brand dark:text-blue-300" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`
              }
            >
              <AppIcon name={item.icon} className="h-4 w-4" />
              {item.label}
            </NavLink>
          ))}
        </nav>
      )}

      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 z-40 bg-slate-900/40 backdrop-blur-sm dark:bg-black/60 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {showPassword && <PasswordModal onClose={() => setShowPassword(false)} onChanged={onLogout} />}
      {showProfile && (
        <ProfileModal
          user={user}
          onClose={() => setShowProfile(false)}
          onUpdated={(u) => { onUserUpdated?.(u); setShowProfile(false); }}
        />
      )}
    </div>
  );
}

// Menu profil di kepala halaman (kanan lonceng notifikasi): satu tempat
// bernama Pengaturan berisi Edit Profil, Ganti Password, dan Keluar.
// Menggantikan tumpukan tombol akun di bawah sidebar.
function ProfileMenu({ user, onEditProfile, onChangePassword, onLogout }: {
  user: User;
  onEditProfile: () => void;
  onChangePassword: () => void;
  onLogout: () => void;
}) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const location = useLocation();
  const { mode, setMode, density, setDensity } = useTheme();

  useEffect(() => { setOpen(false); }, [location.pathname]);
  useEffect(() => {
    if (!open) return;
    function onPointerDown(e: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) setOpen(false);
    }
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const initials = user.nama.split(/\s+/).filter(Boolean).map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  const roleLabel = isReadOnly(user) ? "Manajemen" : CANONICAL_ROLE_LABELS[canonicalRole(user)];
  const itemClass = "flex min-h-[44px] w-full items-center gap-2.5 rounded-lg px-3 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-900/[0.06] hover:text-slate-900 dark:text-white dark:hover:bg-white/[0.08] dark:hover:text-white";

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls="profil-menu"
        title="Profil dan pengaturan akun"
        className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-900/10 bg-slate-900/[0.04] py-1 pl-1 pr-2 text-slate-800 transition-colors hover:bg-slate-900/[0.09] dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
      >
        <span className="sr-only">Profil dan pengaturan akun</span>
        <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-xs font-bold text-teal-800 dark:border-teal-700/50 dark:bg-teal-900/30 dark:text-teal-200">{initials}</span>
        <span className="hidden max-w-[150px] text-left leading-tight sm:block">
          <span className="block truncate text-xs font-bold text-slate-900 dark:text-white">{user.nama}</span>
          <span className="block truncate text-[10px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">{roleLabel}{user.departemen ? ` \u00b7 ${user.departemen}` : ""}</span>
        </span>
        <span aria-hidden="true" className={`shrink-0 text-slate-500 transition-transform duration-200 dark:text-slate-400 ${open ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-4 w-4" /></span>
      </button>

      {/* Menu selalu ada di DOM agar aria-controls="profil-menu" valid. */}
      <div
        id="profil-menu"
        role="menu"
        aria-label="Pengaturan akun"
        hidden={!open}
        aria-hidden={!open}
        className="animate-fadeIn absolute right-0 top-full z-50 mt-2 w-72 rounded-xl border border-slate-900/10 bg-surface p-2 shadow-pop dark:border-white/[0.1] dark:bg-surface"
      >
        <div className="flex items-center gap-2.5 border-b border-slate-900/[0.08] px-3 pb-2.5 pt-2 dark:border-white/[0.08]">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-sm font-bold text-teal-800 dark:border-teal-700/50 dark:bg-teal-900/30 dark:text-teal-200">{initials}</span>
          <span className="min-w-0">
            <span className="block truncate text-sm font-bold text-slate-900 dark:text-white">{user.nama}</span>
            <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{user.email}</span>
            <span className="block truncate text-[11px] font-semibold uppercase tracking-wide text-teal-700 dark:text-teal-300">{roleLabel}{user.departemen ? ` \u00b7 ${user.departemen}` : " \u00b7 Departemen belum diatur"}</span>
          </span>
        </div>
        <div className="border-b border-slate-900/[0.08] px-3 pb-2.5 pt-2 dark:border-white/[0.08]">
          <span className="block pb-1 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Tampilan</span>
          <div className="flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-white/[0.06]" role="group" aria-label="Tema aplikasi">
            {([["light", "Terang"], ["dark", "Gelap"], ["system", "Sistem"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={mode === value}
                onClick={() => setMode(value)}
                className={`flex-1 rounded-md px-1.5 py-1 text-2xs font-semibold transition-colors ${mode === value ? "bg-surface text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
          <div className="mt-1.5 flex gap-1 rounded-lg bg-slate-100 p-1 dark:bg-white/[0.06]" role="group" aria-label="Kepadatan tampilan">
            {([["comfortable", "Nyaman"], ["compact", "Padat"]] as const).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={density === value}
                onClick={() => setDensity(value)}
                className={`flex-1 rounded-md px-1.5 py-1 text-2xs font-semibold transition-colors ${density === value ? "bg-surface text-slate-900 shadow-sm dark:bg-white/[0.12] dark:text-white" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="pt-1">
          <span className="block px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Pengaturan</span>
          <button type="button" role="menuitem" className={itemClass} onClick={() => { setOpen(false); onEditProfile(); }}>
            <AppIcon name="user" className="h-4 w-4 shrink-0" /> Edit Profil
          </button>
          <button type="button" role="menuitem" className={itemClass} onClick={() => { setOpen(false); onChangePassword(); }}>
            <AppIcon name="keyRound" className="h-4 w-4 shrink-0" /> Ganti Password
          </button>
          <div className="mx-2 my-1.5 border-t border-slate-900/[0.08] dark:border-white/[0.08]" />
          <button type="button" role="menuitem" className={`${itemClass} !text-red-600 hover:!bg-red-50 hover:!text-red-700 dark:!text-red-300 dark:hover:!bg-red-500/10 dark:hover:!text-red-200`} onClick={onLogout}>
            <AppIcon name="logOut" className="h-4 w-4 shrink-0" /> Keluar
          </button>
        </div>
      </div>
    </div>
  );
}

type PaletteFinding = { id: string; nomor?: string; judul: string; nama_pt?: string; status?: string };
type PaletteItem = { id: string; group: string; label: string; hint: string; icon: IconName; run: () => void };

/**
 * Palet perintah (Ctrl+K): cari temuan berdasarkan kata kunci dan lompat ke
 * halaman/aksi umum. Menggantikan kotak pencarian header lama yang
 * menduplikasi pencarian di halaman Temuan.
 */
function CommandPalette({ user, canMenu }: { user: User; canMenu: (key: import("../lib/menuPermissions").MenuKey) => boolean }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const [findingItems, setFindingItems] = useState<PaletteFinding[]>([]);
  const navigate = useNavigate();
  const panelRef = useRef<HTMLDivElement>(null);
  useFocusTrap(open, panelRef);

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (open) { setQuery(""); setActive(0); setFindingItems([]); }
  }, [open]);

  // Escape menutup palet pada fase tangkap dan berhenti merambat, supaya
  // handler Escape di belakang (detail/modal) tidak ikut terpicu.
  useEffect(() => {
    if (!open) return;
    function onKey(e: KeyboardEvent) {
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    }
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [open]);

  useEffect(() => { setActive(0); }, [query]);

  useEffect(() => {
    if (!open) return;
    const q = query.trim();
    if (q.length < 2) { setFindingItems([]); return; }
    let alive = true;
    const timer = window.setTimeout(() => {
      api<{ data: PaletteFinding[] }>(`/api/findings?q=${encodeURIComponent(q)}&page=1`)
        .then((r) => { if (alive) setFindingItems((r.data || []).slice(0, 8)); })
        .catch(() => { if (alive) setFindingItems([]); });
    }, 250);
    return () => { alive = false; window.clearTimeout(timer); };
  }, [open, query]);

  const staticItems: PaletteItem[] = [
    ...NAV_LEAVES.filter((i) => i.roles.includes(user.role)
      && !(isReadOnly(user) && i.to === "/findings/import")
      && canMenu(i.menuKey)).map((i) => ({
      id: `nav-${i.to}-${i.search ?? ""}`, group: "Navigasi", label: i.label,
      hint: i.search ? `${i.to}?${i.search}` : i.to === "/" ? "Dashboard" : i.to, icon: i.icon,
      run: () => navigate(i.search ? `${i.to}?${i.search}` : i.to),
    })),
    ...(user.role !== "PIC" ? [{
      id: "action-new", group: "Aksi", label: "Temuan Baru", hint: "Buat temuan manual", icon: "plus" as IconName,
      run: () => navigate("/findings?new=1"),
    }] : []),
    { id: "nav-notifications", group: "Navigasi", label: "Pusat Notifikasi", hint: "/notifications", icon: "bell" as IconName, run: () => navigate("/notifications") },
  ];

  const q = query.trim().toLowerCase();
  const navMatches = staticItems.filter((i) => !q || i.label.toLowerCase().includes(q) || i.hint.toLowerCase().includes(q));
  const findingMatches: PaletteItem[] = q.length >= 2
    ? findingItems.map((f) => ({
        id: `finding-${f.id}`, group: "Temuan", label: f.judul,
        hint: [f.nomor, f.nama_pt, f.status].filter(Boolean).join(" \u00b7 ") || "Temuan",
        icon: "fileText" as IconName,
        run: () => navigate(`/findings?open=${encodeURIComponent(f.id)}`),
      }))
    : [];
  const items = [...findingMatches, ...navMatches];
  const groups: { label: string; items: PaletteItem[]; offset: number }[] = [];
  if (findingMatches.length) groups.push({ label: "Temuan", items: findingMatches, offset: 0 });
  if (navMatches.length) groups.push({ label: "Perintah", items: navMatches, offset: findingMatches.length });

  function choose(item: PaletteItem) { setOpen(false); item.run(); }
  function onInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); setOpen(false); }
    else if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => (items.length ? Math.min(a + 1, items.length - 1) : 0)); }
    else if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
    else if (e.key === "Enter") { e.preventDefault(); const it = items[active]; if (it) choose(it); }
  }

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title="Telusuri temuan dan perintah (Ctrl+K)"
        className="flex min-h-[44px] items-center gap-2 rounded-full border border-slate-900/10 bg-slate-900/[0.04] px-3 text-slate-500 transition-colors hover:bg-slate-900/[0.08] hover:text-slate-800 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-slate-400 dark:hover:bg-white/[0.1] dark:hover:text-white"
      >
        <AppIcon name="search" className="h-4 w-4 shrink-0" />
        <span className="sr-only">Telusuri temuan dan perintah (Ctrl+K)</span>
        <span aria-hidden="true" className="hidden text-sm md:inline text-slate-600 dark:text-slate-400">Telusuri…</span>
        <kbd aria-hidden="true" className="hidden rounded-md border border-slate-900/10 bg-surface px-1.5 py-0.5 text-[10px] font-bold text-slate-500 shadow-sm dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-slate-400 dark:shadow-none lg:inline-block">Ctrl K</kbd>
      </button>

      {open && (
        <div className="fixed inset-0 z-[130] flex items-start justify-center px-4 pt-[12vh] print:hidden" role="dialog" aria-modal="true" aria-label="Telusuri temuan dan perintah">
          <div className="absolute inset-0 bg-slate-900/45 backdrop-blur-sm dark:bg-black/60" onClick={() => setOpen(false)} />
          <div ref={panelRef} className="animate-dropIn relative w-full max-w-xl overflow-hidden rounded-3xl border border-slate-900/10 bg-surface shadow-pop dark:border-white/[0.1] dark:bg-surface">
            <div className="flex items-center gap-2 border-b border-slate-900/[0.08] px-4 dark:border-white/[0.08]">
              <AppIcon name="search" className="h-5 w-5 shrink-0 text-slate-400 dark:text-slate-400" />
              <input
                autoFocus
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                onKeyDown={onInputKeyDown}
                placeholder="Cari nomor laporan, judul, PT, atau ketik perintah…"
                aria-label="Cari temuan atau perintah"
                className="min-h-[54px] flex-1 bg-transparent text-sm text-slate-900 placeholder:text-slate-400 focus:outline-none dark:text-white dark:placeholder:text-slate-500"
              />
              <kbd className="rounded-md border border-slate-900/10 bg-slate-900/[0.04] px-1.5 py-0.5 text-[10px] font-bold text-slate-500 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-slate-400">ESC</kbd>
            </div>
            <div className="max-h-[52vh] overflow-y-auto p-2">
              {items.length === 0 ? (
                <p className="px-3 py-6 text-center text-sm text-slate-500 dark:text-slate-400">
                  {q.length >= 2 ? "Tidak ada temuan atau perintah yang cocok." : "Ketik untuk mencari temuan, atau pilih perintah di bawah."}
                </p>
              ) : groups.map((g) => (
                <div key={g.label} className="mb-1 last:mb-0">
                  <p className="px-3 pb-1 pt-2 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{g.label}</p>
                  {g.items.map((item, i) => {
                    const idx = g.offset + i;
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onMouseEnter={() => setActive(idx)}
                        onClick={() => choose(item)}
                        className={`flex min-h-[44px] w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors ${idx === active ? "bg-teal-50 text-teal-900 dark:bg-white/[0.09] dark:text-white" : "text-slate-700 hover:bg-slate-900/[0.04] dark:text-white dark:hover:bg-white/[0.05]"}`}
                      >
                        <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${idx === active ? "bg-teal-600 text-white" : "bg-slate-900/[0.06] text-slate-500 dark:bg-white/[0.08] dark:text-slate-400"}`}>
                          <AppIcon name={item.icon} className="h-4 w-4" />
                        </span>
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-sm font-semibold">{item.label}</span>
                          <span className="block truncate text-xs text-slate-500 dark:text-slate-400">{item.hint}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
            <div className="border-t border-slate-900/[0.08] px-4 py-2 text-[11px] text-slate-500 dark:border-white/[0.08] dark:text-slate-400">↑↓ navigasi · Enter pilih · Esc tutup</div>
          </div>
        </div>
      )}
    </>
  );
}

// Lonceng membuka panel ringkas (bukan halaman layar penuh) yang bisa ditutup
// dengan cara apa pun: klik lonceng lagi, klik area luar, tombol X, atau Esc.
// Daftar lengkap tetap tersedia di halaman Pusat Notifikasi.
function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [marking, setMarking] = useState(false);
  const navigate = useNavigate();

  async function loadList() {
    try {
      const res = await api<{ data: NotificationItem[]; unread: number }>("/api/notifications");
      setItems(res.data || []);
      setUnread(res.unread || 0);
    } catch { /* abaikan */ }
  }

  // Polling hemat kuota gratis: hanya hitung unread (1 query COUNT kecil),
  // tiap 60 detik, dan hanya saat tab terlihat. Daftar lengkap diambil
  // saat lonceng dibuka.
  async function loadCount() {
    if (document.visibilityState !== "visible") return;
    try {
      const res = await api<{ unread: number }>("/api/notifications/unread-count");
      setUnread(res.unread || 0);
    } catch { /* abaikan */ }
  }

  // Badge langsung sinkron setelah tandai-baca dari halaman notifikasi.
  useEffect(() => {
    function onChanged() { void loadCount(); }
    window.addEventListener(NOTIF_CHANGED_EVENT, onChanged);
    return () => window.removeEventListener(NOTIF_CHANGED_EVENT, onChanged);
  }, []);

  useEffect(() => {
    loadCount();
    const timer = window.setInterval(loadCount, 60000);
    function onVisible() {
      if (document.visibilityState === "visible") loadCount();
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!open) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setOpen(false);
    }
    function onChanged() { void loadList(); }
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener(NOTIF_CHANGED_EVENT, onChanged);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener(NOTIF_CHANGED_EVENT, onChanged);
    };
  }, [open]);

  function toggle() {
    const next = !open;
    setOpen(next);
    if (next) loadList();
  }

  // Tandai-baca tanpa menunggu request agar klik selalu terasa langsung.
  function openItem(n: NotificationItem) {
    if (!n.is_read) {
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, is_read: 1 } : x)));
      setUnread((u) => Math.max(0, u - 1));
      api(`/api/notifications/${n.id}/read`, { method: "PATCH" }).then(() => emitNotificationsChanged(), () => emitNotificationsChanged());
    }
    setOpen(false);
    const target = n.link || (n.finding_id ? `/findings?open=${encodeURIComponent(n.finding_id)}` : null);
    if (target) navigate(target);
    else notify.info("Notifikasi ditandai telah dibaca");
  }

  async function markAll() {
    if (unread === 0 || marking) return;
    setMarking(true);
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      emitNotificationsChanged();
      setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnread(0);
    } catch { /* abaikan */ } finally {
      setMarking(false);
    }
  }

  return (
    <div className="relative">
      <button
        type="button"
        onClick={toggle}
        className="relative flex h-10 w-10 items-center justify-center rounded-lg border border-slate-900/10 bg-slate-900/[0.04] text-slate-700 transition-all duration-150 hover:bg-slate-900/[0.09] hover:text-slate-900 active:scale-[0.98] dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white dark:hover:bg-white/[0.1]"
        aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
        title={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
        aria-expanded={open}
        aria-haspopup="menu"
        aria-controls="lonceng-notifikasi-panel"
      >
        <AppIcon name="bell" className={`h-5 w-5 transition-transform duration-200 ${open ? "rotate-12" : ""}`} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full border-2 border-surface bg-red-500 px-0.5 text-2xs font-bold leading-none text-white dark:border-surface">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        /* Klik area luar menutup panel */
        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
      )}
      {/* Panel selalu ada di DOM agar aria-controls="lonceng-notifikasi-panel" valid. */}
      <div
        id="lonceng-notifikasi-panel"
        role="dialog"
        aria-label="Notifikasi terbaru"
        hidden={!open}
        aria-hidden={!open}
        className="animate-dropIn absolute right-0 z-50 mt-2 w-[min(92vw,21rem)] overflow-hidden rounded-xl border border-slate-900/10 bg-surface shadow-pop dark:border-white/[0.1] dark:bg-surface"
      >
        <div className="flex items-center justify-between gap-2 border-b border-slate-900/[0.08] bg-slate-900/[0.03] px-3 py-2 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="flex min-w-0 items-center gap-2">
            <span className="text-sm font-bold text-slate-900 dark:text-white">Notifikasi</span>
            {unread > 0 && (
              <span className="rounded-full bg-teal-100 px-2 py-0.5 text-2xs font-bold text-teal-700 dark:bg-teal-500/20 dark:text-teal-200">
                {unread} baru
              </span>
            )}
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              type="button"
              onClick={markAll}
              disabled={unread === 0 || marking}
              className="rounded-lg px-2 py-1.5 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-50 hover:text-teal-800 disabled:pointer-events-none disabled:text-slate-500 dark:text-teal-300 dark:hover:bg-teal-500/10 dark:hover:text-teal-200 dark:disabled:text-slate-500"
            >
              {marking ? "Menandai…" : "Tandai semua"}
            </button>
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Tutup notifikasi"
              className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.07] hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/[0.08] dark:hover:text-white"
            >
              <AppIcon name="x" className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="max-h-[46vh] overflow-y-auto">
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-1.5 px-5 py-7 text-center">
              <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/[0.04] text-slate-500 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-slate-400">
                <AppIcon name="bell" className="h-5 w-5" />
              </span>
              <p className="text-sm font-semibold text-slate-600 dark:text-white">Belum ada notifikasi</p>
              <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Pemberitahuan temuan dan action plan akan muncul di sini.</p>
            </div>
          ) : (
            <div className="divide-y divide-slate-900/[0.08] dark:divide-white/[0.08]">
              {items.slice(0, 12).map((n) => (
                <button
                  key={n.id}
                  type="button"
                  onClick={() => openItem(n)}
                  className={`flex w-full cursor-pointer px-3 py-2 text-left transition-colors hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.05] ${
                    n.is_read ? "" : "bg-teal-50 shadow-unread dark:bg-teal-500/10"
                  }`}
                >
                  <span className="min-w-0 flex-1">
                    <span className="flex items-start gap-2">
                      <span className="flex-1 text-sm font-bold leading-snug text-slate-800 dark:text-white">{n.title}</span>
                      {!n.is_read && <span aria-label="Belum dibaca" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-500" />}
                    </span>
                    <span className="mt-0.5 block break-words text-sm leading-snug text-slate-500 line-clamp-2 dark:text-slate-400">{n.message}</span>
                    <span className="mt-1 flex items-center gap-1 text-2xs text-slate-500 dark:text-slate-400" title={fmtDateTime(n.created_at)}>
                      <AppIcon name="clock" className="h-3 w-3" />
                      {waktuRelatif(n.created_at)}
                    </span>
                  </span>
                </button>
              ))}
            </div>
          )}
        </div>

        <div className="border-t border-slate-900/[0.08] p-2 dark:border-white/[0.08]">
          <Link
            to="/notifications"
            onClick={() => setOpen(false)}
            className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-sm font-bold text-teal-700 transition-colors hover:bg-slate-900/[0.05] hover:text-teal-800 dark:text-teal-300 dark:hover:bg-white/[0.06] dark:hover:text-teal-200"
          >
            Lihat semua notifikasi
            <AppIcon name="arrowRight" className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </div>
  );
}

function ProfileModal({ user, onClose, onUpdated }: { user: User; onClose: () => void; onUpdated: (u: User) => void }) {
  const [nama, setNama] = useState(user.nama);
  const [departemen, setDepartemen] = useState(user.departemen || "");
  const [jabatan, setJabatan] = useState(user.jabatan || "");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modalRef = useRef<HTMLDivElement>(null);

  useFocusTrap(true, modalRef);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saving, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    const trimmedNama = nama.trim();
    if (!trimmedNama) { setError("Nama lengkap wajib diisi"); return; }
    setSaving(true);
    try {
      const res = await api<{ data: User }>("/api/auth/me", {
        method: "PATCH",
        body: JSON.stringify({ nama: trimmedNama, departemen: departemen.trim(), jabatan: jabatan.trim() }),
      });
      notify.success("Profil berhasil diperbarui");
      if (res.data) onUpdated(res.data); else onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal memperbarui profil");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] overflow-y-auto print:hidden" role="dialog" aria-modal="true" aria-label="Edit Profil">
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm dark:bg-black/60" onClick={() => { if (!saving) onClose(); }} />
      <div className="flex min-h-full items-center justify-center p-4">
        <div ref={modalRef} className="relative w-full max-w-2xl rounded-xl border border-slate-900/10 bg-surface p-5 shadow-pop dark:border-white/[0.1] dark:bg-surface">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">Edit Profil</h3>
          <p className="text-xs text-slate-500 dark:text-slate-400">Email dan role Anda ditetapkan oleh Admin. Nama yang tampil di seluruh aplikasi mengikuti isian ini.</p>
          <form onSubmit={submit} className="mt-3 space-y-4">
            {error && <div role="alert" className="bg-red-50 border border-red-200 text-red-900 p-3 rounded-xl text-sm dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">{error}</div>}
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <label htmlFor="profile-nama" className="field-label">Nama Lengkap</label>
                <input id="profile-nama" required value={nama} onChange={(e) => setNama(e.target.value)} className="field" autoComplete="name" placeholder="Nama lengkap Anda" />
              </div>
              <div>
                <label htmlFor="profile-dept" className="field-label">Departemen (opsional)</label>
                <input id="profile-dept" value={departemen} onChange={(e) => setDepartemen(e.target.value)} className="field" autoComplete="organization" placeholder="Contoh: Produksi, Keuangan" />
              </div>
              <div className="sm:col-span-2">
                <label htmlFor="profile-jabatan" className="field-label">Jabatan (opsional, tampil di report &amp; tanda tangan)</label>
                <input id="profile-jabatan" value={jabatan} onChange={(e) => setJabatan(e.target.value)} className="field" autoComplete="organization-title" placeholder="Contoh: Manager Operasional, Auditor" />
              </div>
            </div>
            <div className="flex gap-3 pt-1">
              <button type="submit" disabled={saving} className="btn-primary flex-1">
                {saving ? "Menyimpan…" : "Simpan Profil"}
              </button>
              <button type="button" disabled={saving} onClick={onClose} className="btn-secondary px-6">Tutup</button>
            </div>
          </form>
          <div className="mt-5">
            <SignatureSetup />
          </div>
        </div>
      </div>
    </div>
  );
}

function PasswordModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const modalRef = useRef<HTMLFormElement>(null);

  useFocusTrap(true, modalRef);

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !saving) onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [saving, onClose]);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (next.length < 10) { setError("Password baru minimal 10 karakter"); return; }
    setSaving(true);
    try {
      await api("/api/auth/password", {
        method: "PATCH",
        body: JSON.stringify({ current_password: current, new_password: next }),
      });
      setToken(null);
      notify.success("Password berhasil diubah. Silakan login kembali.");
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Gagal mengubah password");
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="fixed inset-0 z-[120] overflow-y-auto print:hidden" role="dialog" aria-modal="true" aria-label="Ganti Password">
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm dark:bg-black/60" onClick={() => { if (!saving) onClose(); }} />
      <div className="flex min-h-full items-center justify-center p-4">
      <form ref={modalRef} onSubmit={submit} className="relative w-full max-w-md rounded-xl border border-slate-900/10 bg-surface p-5 shadow-pop space-y-4 dark:border-white/[0.1] dark:bg-surface">
        <h3 className="text-base font-bold text-slate-900 dark:text-white">Ganti Password</h3>
        {error && <div role="alert" className="bg-red-50 border border-red-200 text-red-900 p-3 rounded-xl text-sm dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">{error}</div>}
        <div>
          <label htmlFor="pw-current" className="field-label">Password Saat Ini</label>
          <input id="pw-current" required type="password" value={current} onChange={(e) => setCurrent(e.target.value)} className="field" autoComplete="current-password" />
        </div>
        <div>
          <label htmlFor="pw-next" className="field-label">Password Baru (min. 10 karakter)</label>
          <input id="pw-next" required type="password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} className="field" autoComplete="new-password" />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={saving} className="btn-primary flex-1">
            {saving ? "Menyimpan…" : "Simpan"}
          </button>
          <button type="button" disabled={saving} onClick={onClose} className="btn-secondary px-6">Tutup</button>
        </div>
      </form>
      </div>
    </div>
  );
}
