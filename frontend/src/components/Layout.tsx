import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, setToken } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { useFocusTrap } from "../lib/focusTrap";
import { notify } from "../lib/toast";
import AppIcon, { type IconName } from "./icons";
import type { User } from "../types";

type Notification = {
  id: string;
  finding_id: string | null;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
};

const NAV_GROUPS = ["Ringkasan", "Sistem"] as const;
type NavGroup = (typeof NAV_GROUPS)[number];

const NAV_ITEMS: { to: string; label: string; icon: IconName; end: boolean; group: NavGroup; roles: string[] }[] = [
  { to: "/", label: "Dashboard", icon: "grid", end: true, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings", label: "Temuan", icon: "list", end: false, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/cutoff", label: "Cut-off Bulanan", icon: "history", end: false, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/action-plans", label: "Action Plan", icon: "check", end: false, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings/import", label: "Import Temuan", icon: "upload", end: false, group: "Sistem", roles: ["Admin", "Auditor"] },
  { to: "/reports", label: "Laporan", icon: "folder", end: false, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/audit-logs", label: "Audit Log", icon: "fileText", end: false, group: "Sistem", roles: ["Admin", "Auditor"] },
  { to: "/admin", label: "Admin", icon: "sliders", end: false, group: "Sistem", roles: ["Admin"] },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Executive Dashboard", subtitle: "Ringkasan kondisi tindak lanjut audit" },
  "/findings": { title: "Daftar Temuan", subtitle: "Kelola temuan audit dan action plan" },
  "/cutoff": { title: "Riwayat Cut-off Bulanan", subtitle: "Seluruh snapshot cut-off dan sumber datanya" },
  "/action-plans": { title: "Monitoring Action Plan", subtitle: "Seluruh tindak lanjut lintas temuan" },
  "/reports": { title: "Laporan", subtitle: "Unduh laporan temuan, action plan, dan cut-off" },
  "/findings/import": { title: "Import Temuan", subtitle: "Import massal temuan dari Excel / CSV" },
  "/audit-logs": { title: "Audit Trail", subtitle: "Rekam jejak seluruh aktivitas sistem" },
  "/admin": { title: "Admin Settings", subtitle: "Kelola user dan pengaturan sistem" },
};

export default function Layout({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode; }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const location = useLocation();
  const meta = PAGE_META[location.pathname] ?? { title: "IA-DS", subtitle: "" };

  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);
  
  const initials = user.nama.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="app-shell">
      <a href="#konten-utama" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[130] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-xl focus:bg-teal-400 focus:px-4 focus:text-sm focus:font-bold focus:text-ink">
        Lewati ke konten utama
      </a>

      {/* Sidebar */}
      <aside className={`fixed lg:relative inset-y-0 left-0 z-50 w-[264px] ${collapsed ? "lg:w-[76px]" : "lg:w-[264px]"} bg-surface border-r border-white/[0.06] flex flex-col transition-[width,transform] duration-300 print:hidden ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className={`py-4 flex items-center gap-3 border-b border-white/[0.06] ${collapsed ? "lg:flex-col lg:px-2" : "px-5"}`}>
          {logoError ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-400/10 border border-teal-400/30 text-sm font-bold text-teal-300">
              IA
            </div>
          ) : (
            <img
              src="/assets/logo.png"
              alt="Logo"
              className="h-10 w-10 shrink-0 object-contain"
              onError={() => setLogoError(true)}
            />
          )}
          <div className={`min-w-0 ${collapsed ? "lg:hidden" : ""}`}>
            <div className="text-white font-bold text-lg leading-tight tracking-wide">IA-DS</div>
            <div className="text-xs uppercase tracking-[0.22em] font-bold leading-tight text-teal-300">Downstream</div>
          </div>
          <button
            type="button"
            onClick={() => setCollapsed((v) => !v)}
            aria-label={collapsed ? "Lebarkan sidebar" : "Lipat sidebar"}
            aria-expanded={!collapsed}
            title={collapsed ? "Lebarkan sidebar" : "Lipat sidebar"}
            className={`${collapsed ? "" : "ml-auto "}hidden h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] text-slate-300 transition-colors hover:text-white lg:inline-flex`}
          >
            <AppIcon name="arrowRight" className={`h-4 w-4 transition-transform duration-200 ${collapsed ? "" : "rotate-180"}`} />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navigasi utama">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((i) => i.group === group && i.roles.includes(user.role));
            if (items.length === 0) return null;
            return (
              <div key={group} className="mb-5 last:mb-0">
                <div className={`px-2.5 pb-2 text-xs font-bold uppercase tracking-[0.18em] text-slate-400 ${collapsed ? "lg:hidden" : ""}`}>
                  {group}
                </div>
                <div className="space-y-1">
                  {items.map((item) => (
                    <NavLink
                      key={item.to}
                      to={item.to}
                      end={item.end}
                      onClick={() => setSidebarOpen(false)}
                      className={({ isActive }) =>
                        `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-colors ${
                          isActive
                            ? "bg-teal-400/10 text-teal-100 shadow-[inset_2px_0_0_#2dd4bf]"
                            : "text-slate-300 hover:bg-white/[0.05] hover:text-white"
                        }${collapsed ? " lg:justify-center lg:px-0" : ""}`
                      }
                    >
                      <AppIcon name={item.icon} className="h-5 w-5 shrink-0" />
                      <span className={collapsed ? "lg:hidden" : ""}>{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-white/[0.06] bg-black/20 p-4">
          <div className={`mb-4 flex items-center gap-3 px-1 ${collapsed ? "lg:justify-center lg:px-0" : ""}`}>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-teal-400/40 bg-teal-400/10 text-sm font-bold text-teal-200">
              {initials}
            </div>
            <div className={`min-w-0 flex-1 ${collapsed ? "lg:hidden" : ""}`}>
              <div className="truncate text-sm font-bold text-white">{user.nama}</div>
              <div className="truncate text-xs font-semibold uppercase tracking-widest text-teal-300">{user.role}{user.departemen ? ` · ${user.departemen}` : ""}</div>
            </div>
          </div>
          <button onClick={() => setShowPassword(true)} className="btn-secondary mb-2 w-full" title="Ganti Password">
            <AppIcon name="keyRound" className="h-4 w-4" />
            <span className={collapsed ? "lg:hidden" : ""}>Ganti Password</span>
          </button>
          <button
            onClick={onLogout}
            title="Keluar"
            className="btn-secondary w-full !border-red-400/30 !text-red-300 hover:!bg-red-400/10"
          >
            <AppIcon name="logOut" className="h-4 w-4" />
            <span className={collapsed ? "lg:hidden" : ""}>Keluar</span>
          </button>
          <p className={`pt-3 text-center text-xs text-slate-400 ${collapsed ? "lg:hidden" : ""}`}>IA-DS v1.0.0 · Edisi 2026</p>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="app-main-col flex-1 flex flex-col min-w-0 relative z-10">
        <header className="sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-white/[0.06] bg-surface/95 px-4 py-2 print:hidden sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-white lg:hidden" aria-label="Buka menu"><AppIcon name="menu" className="h-5 w-5" /></button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-white lg:text-xl">{meta.title}</h1>
              <p className="truncate text-[13px] text-slate-400">{meta.subtitle}</p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
            <GlobalSearch />
            {(user.role === "Admin" || user.role === "Auditor") && (
              <Link
                to="/findings?new=1"
                className="btn-primary hidden xl:inline-flex"
              >
                <AppIcon name="plus" className="h-4 w-4" />
                Temuan Baru
              </Link>
            )}
            <Link to="/findings" className="flex h-11 w-11 items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-slate-200 transition-colors hover:bg-white/10 md:hidden" aria-label="Cari temuan">
              <AppIcon name="search" className="h-5 w-5" />
            </Link>
            <NotificationsBell />
          </div>
        </header>

        <main id="konten-utama" tabIndex={-1} className="flex-1 overflow-y-auto outline-none">
          <div key={location.pathname} className="animate-fadeIn mx-auto w-full max-w-[1440px] p-4 sm:p-6 lg:p-8">
            {children}
          </div>
        </main>
      </div>
      
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {showPassword && <PasswordModal onClose={() => setShowPassword(false)} onChanged={onLogout} />}
    </div>
  );
}

function GlobalSearch() {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();

  // Pintasan keyboard profesional: Ctrl/Cmd+K memfokuskan pencarian global dari halaman mana pun.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        inputRef.current?.focus();
        inputRef.current?.select();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  function submit(e: FormEvent) {
    e.preventDefault();
    const q = query.trim();
    navigate(q ? `/findings?q=${encodeURIComponent(q)}` : "/findings");
  }

  return (
    <form onSubmit={submit} className="relative hidden md:block" role="search">
      <label htmlFor="global-search" className="sr-only">Cari temuan</label>
      <AppIcon name="search" className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
      <input
        ref={inputRef}
        id="global-search"
        type="search"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Cari no. laporan atau judul…"
        className="h-11 w-48 rounded-xl border border-white/10 bg-white/[0.04] pl-10 pr-16 text-sm text-white placeholder:text-slate-400 focus:border-teal-300 focus:outline-none lg:w-64"
      />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-md border border-white/15 bg-white/[0.06] px-1.5 py-0.5 text-xs font-semibold text-slate-300 lg:block" aria-hidden="true">Ctrl K</kbd>
    </form>
  );
}

function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();

  async function loadList() {
    try {
      const res = await api<{ data: Notification[]; unread: number }>("/api/notifications");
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
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  async function markAll() {
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      setUnread(0);
      setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
    } catch { /* abaikan */ }
  }

  return (
    <div className="relative">
      <button onClick={() => { setOpen(!open); if (!open) loadList(); }} className="relative w-11 h-11 rounded-xl bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 transition-colors flex items-center justify-center" aria-label="Notifikasi" aria-expanded={open} aria-haspopup="true">
        <AppIcon name="bell" className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-xs font-bold flex items-center justify-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-[min(88vw,20rem)] max-h-[70vh] overflow-y-auto rounded-xl border border-white/10 bg-surface shadow-pop z-50">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <span className="text-sm font-bold text-white">Notifikasi</span>
              <button onClick={markAll} className="text-xs text-teal-300 hover:text-teal-200 font-semibold">Tandai semua</button>
            </div>
            {items.length === 0 ? (
              <div className="p-6 text-center text-xs text-slate-400">Belum ada notifikasi.</div>
            ) : (
              <div className="divide-y divide-white/5">
                {items.map((n) => (
                  <button
                    key={n.id}
                    onClick={async () => {
                      try {
                        await api(`/api/notifications/${n.id}/read`, { method: "PATCH" });
                      } catch { /* ignore */ }
                      setItems((prev) => prev.map((x) => x.id === n.id ? { ...x, is_read: 1 } : x));
                      setUnread((u) => Math.max(0, u - (n.is_read ? 0 : 1)));
                      setOpen(false);
                      if (n.finding_id) navigate(`/findings?open=${encodeURIComponent(n.finding_id)}`);
                    }}
                    className={`block w-full text-left px-4 py-3 hover:bg-white/5 ${n.is_read ? "" : "bg-teal-500/5"}`}
                  >
                    <div className="text-sm font-bold text-slate-100">{n.title}</div>
                    <div className="text-sm text-slate-300 mt-0.5 break-words leading-snug">{n.message}</div>
                    <div className="text-xs text-slate-400 mt-1" title={fmtDateTime(n.created_at)}>{waktuRelatif(n.created_at)}</div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      )}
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
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!saving) onClose(); }} />
      <div className="flex min-h-full items-center justify-center p-4">
      <form ref={modalRef} onSubmit={submit} className="relative w-full max-w-md rounded-2xl border border-white/10 bg-surface p-6 shadow-pop space-y-4">
        <h3 className="text-white font-bold text-lg">Ganti Password</h3>
        {error && <div role="alert" className="bg-red-400/10 border border-red-400/40 text-red-100 p-3 rounded-xl text-sm">{error}</div>}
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
