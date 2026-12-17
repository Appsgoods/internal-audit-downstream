import { useEffect, useRef, useState, type ReactNode, type FormEvent } from "react";
import { Link, NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, setToken } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { useFocusTrap } from "../lib/focusTrap";
import { notify } from "../lib/toast";
import AppIcon, { type IconName } from "./icons";
import type { User } from "../types";

type NotificationItem = {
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
  { to: "/findings", label: "Temuan", icon: "list", end: true, group: "Ringkasan", roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings/import", label: "Import Temuan", icon: "upload", end: false, group: "Sistem", roles: ["Admin", "Auditor"] },
  { to: "/audit-logs", label: "Jejak Audit", icon: "fileText", end: false, group: "Sistem", roles: ["Admin", "Auditor"] },
  { to: "/admin", label: "Admin", icon: "sliders", end: false, group: "Sistem", roles: ["Admin"] },
];

// Judul header memakai bahasa yang sama dengan label menu di sidebar.
const PAGE_META: Record<string, string> = {
  "/": "Dashboard",
  "/findings": "Daftar Temuan",
  "/findings/import": "Import Temuan",
  "/audit-logs": "Jejak Audit",
  "/notifications": "Pusat Notifikasi",
  "/admin": "Pengaturan Admin",
};

export default function Layout({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode; }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [showPassword, setShowPassword] = useState(false);
  const [logoError, setLogoError] = useState(false);
  const location = useLocation();
  const meta = PAGE_META[location.pathname] ?? "IA-DS";

  useEffect(() => {
    if (!sidebarOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape") setSidebarOpen(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [sidebarOpen]);
  
  const initials = user.nama.split(/\s+/).filter(Boolean).map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  return (
    <div className="app-shell">
      <a href="#konten-utama" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[130] focus:inline-flex focus:min-h-[44px] focus:items-center focus:rounded-xl focus:bg-teal-400 focus:px-4 focus:text-sm focus:font-bold focus:text-ink">
        Lewati ke konten utama
      </a>

      {/* Sidebar */}
      <aside className={`fixed lg:relative inset-y-0 left-0 z-50 w-[264px] bg-surface border-r border-slate-900/[0.08] flex flex-col transition-transform duration-300 print:hidden ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className="py-4 px-5 flex items-center gap-3 border-b border-slate-900/[0.08]">
          {logoError ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-400/10 border border-teal-400/30 text-sm font-bold text-teal-700">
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
          <div className={`min-w-0`}>
            <div className="text-slate-900 font-bold text-lg leading-tight tracking-wide">IA-DS</div>
            <div className="text-xs uppercase tracking-[0.22em] font-bold leading-tight text-teal-700">Downstream</div>
          </div>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 py-4" aria-label="Navigasi utama">
          {NAV_GROUPS.map((group) => {
            const items = NAV_ITEMS.filter((i) => i.group === group && i.roles.includes(user.role));
            if (items.length === 0) return null;
            return (
              <div key={group} className="mb-5 last:mb-0">
                <div className={`px-2.5 pb-2 text-xs font-bold uppercase tracking-[0.18em] text-slate-500`}>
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
                        `flex min-h-[44px] items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-semibold transition-all duration-200 ${
                          isActive
                            ? "bg-teal-400/10 text-teal-900 shadow-[inset_2px_0_0_#2dd4bf]"
                            : "text-slate-600 hover:bg-slate-900/[0.06] hover:text-slate-900 hover:translate-x-0.5"
                        }`
                      }
                    >
                      <AppIcon name={item.icon} className="h-5 w-5 shrink-0" />
                      <span>{item.label}</span>
                    </NavLink>
                  ))}
                </div>
              </div>
            );
          })}
        </nav>

        <div className="border-t border-slate-900/[0.08] bg-slate-900/[0.04] p-4">
          <div className={`mb-4 flex items-center gap-3 px-1`}>
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-teal-400/40 bg-teal-400/10 text-sm font-bold text-teal-800">
              {initials}
            </div>
            <div className={`min-w-0 flex-1`}>
              <div className="truncate text-sm font-bold text-slate-900">{user.nama}</div>
              <div className="truncate text-xs font-semibold uppercase tracking-widest text-teal-700">{user.role === "Admin" ? "Super Admin" : user.role}{user.departemen ? ` · ${user.departemen}` : ""}</div>
            </div>
          </div>
          <button onClick={() => setShowPassword(true)} className="btn-secondary mb-2 w-full" title="Ganti Password">
            <AppIcon name="keyRound" className="h-4 w-4" />
            <span>Ganti Password</span>
          </button>
          <button
            onClick={onLogout}
            title="Keluar"
            className="btn-secondary w-full !border-red-400/30 !text-red-700 hover:!bg-red-400/10"
          >
            <AppIcon name="logOut" className="h-4 w-4" />
            <span>Keluar</span>
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="app-main-col flex-1 flex flex-col min-w-0 relative z-10">
        <header className="sticky top-0 z-30 flex min-h-[68px] items-center justify-between gap-3 border-b border-slate-900/[0.08] bg-surface/95 px-4 py-2 backdrop-blur-md print:hidden sm:px-6 lg:px-8">
          <div className="flex min-w-0 items-center gap-3">
            <button onClick={() => setSidebarOpen(true)} className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-900/[0.04] text-slate-900 transition-all duration-150 hover:bg-slate-900/[0.09] active:scale-[0.98] lg:hidden" aria-label="Buka menu"><AppIcon name="menu" className="h-5 w-5" /></button>
            <div className="min-w-0">
              <h1 className="truncate text-lg font-bold text-slate-900 lg:text-xl">{meta}</h1>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2 sm:gap-3">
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
        <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}

      {showPassword && <PasswordModal onClose={() => setShowPassword(false)} onChanged={onLogout} />}
    </div>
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
      api(`/api/notifications/${n.id}/read`, { method: "PATCH" }).catch(() => { /* best-effort */ });
    }
    setOpen(false);
    if (n.finding_id) navigate(`/findings?open=${encodeURIComponent(n.finding_id)}`);
    else notify.info("Notifikasi ditandai telah dibaca");
  }

  async function markAll() {
    if (unread === 0 || marking) return;
    setMarking(true);
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnread(0);
    } catch { /* abaikan */ } finally {
      setMarking(false);
    }
  }

  return (
    <div className="relative">
      <button
        onClick={toggle}
        className="relative flex h-11 w-11 items-center justify-center rounded-xl border border-slate-900/10 bg-slate-900/[0.04] text-slate-700 transition-all duration-150 hover:bg-slate-900/[0.09] hover:text-slate-900 active:scale-[0.98]"
        aria-label={unread > 0 ? `Notifikasi, ${unread} belum dibaca` : "Notifikasi"}
        aria-expanded={open}
        aria-haspopup="true"
        aria-controls="lonceng-notifikasi-panel"
      >
        <AppIcon name="bell" className={`h-5 w-5 transition-transform duration-200 ${open ? "rotate-12" : ""}`} />
        {unread > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[17px] min-w-[17px] items-center justify-center rounded-full border-2 border-surface bg-red-500 px-0.5 text-[10px] font-bold leading-none text-[#FFFFFF]">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>

      {open && (
        <>
          {/* Klik area luar menutup panel */}
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} aria-hidden="true" />
          <div
            id="lonceng-notifikasi-panel"
            role="dialog"
            aria-label="Notifikasi terbaru"
            className="absolute right-0 z-50 mt-2 w-[min(92vw,21rem)] overflow-hidden rounded-2xl border border-slate-900/10 bg-surface shadow-pop animate-dropIn"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-900/[0.08] bg-slate-900/[0.03] px-3.5 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <span className="text-sm font-bold text-slate-900">Notifikasi</span>
                {unread > 0 && (
                  <span className="rounded-full bg-teal-400/15 px-2 py-0.5 text-[11px] font-bold text-teal-700">
                    {unread} baru
                  </span>
                )}
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  onClick={markAll}
                  disabled={unread === 0 || marking}
                  className="rounded-lg px-2 py-1.5 text-xs font-semibold text-teal-700 transition-colors hover:bg-teal-400/10 hover:text-teal-800 disabled:pointer-events-none disabled:text-slate-500"
                >
                  {marking ? "Menandai…" : "Tandai semua"}
                </button>
                <button
                  onClick={() => setOpen(false)}
                  aria-label="Tutup notifikasi"
                  className="flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 transition-colors hover:bg-slate-900/[0.07] hover:text-slate-900"
                >
                  <AppIcon name="x" className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="max-h-[46vh] overflow-y-auto">
              {items.length === 0 ? (
                <div className="flex flex-col items-center gap-1.5 px-5 py-7 text-center">
                  <span className="flex h-10 w-10 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/[0.04] text-slate-500">
                    <AppIcon name="bell" className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-semibold text-slate-600">Belum ada notifikasi</p>
                  <p className="text-xs leading-relaxed text-slate-500">Pemberitahuan temuan dan action plan akan muncul di sini.</p>
                </div>
              ) : (
                <div className="divide-y divide-slate-900/[0.08]">
                  {items.slice(0, 12).map((n) => (
                    <button
                      key={n.id}
                      type="button"
                      onClick={() => openItem(n)}
                      className={`flex w-full cursor-pointer px-3.5 py-2.5 text-left transition-colors hover:bg-slate-900/[0.05] ${
                        n.is_read ? "" : "bg-teal-500/[0.06] shadow-[inset_2px_0_0_#2dd4bf]"
                      }`}
                    >
                      <span className="min-w-0 flex-1">
                        <span className="flex items-start gap-2">
                          <span className="flex-1 text-[13px] font-bold leading-snug text-slate-800">{n.title}</span>
                          {!n.is_read && <span aria-label="Belum dibaca" className="mt-1.5 h-1.5 w-1.5 shrink-0 rounded-full bg-teal-400" />}
                        </span>
                        <span className="mt-0.5 block break-words text-[13px] leading-snug text-slate-500 line-clamp-2">{n.message}</span>
                        <span className="mt-1 flex items-center gap-1 text-[11px] text-slate-500" title={fmtDateTime(n.created_at)}>
                          <AppIcon name="clock" className="h-3 w-3" />
                          {waktuRelatif(n.created_at)}
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              )}
            </div>

            <div className="border-t border-slate-900/[0.08] p-2">
              <Link
                to="/notifications"
                onClick={() => setOpen(false)}
                className="flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg text-sm font-bold text-teal-700 transition-colors hover:bg-slate-900/[0.05] hover:text-teal-800"
              >
                Lihat semua notifikasi
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </Link>
            </div>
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
      <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm" onClick={() => { if (!saving) onClose(); }} />
      <div className="flex min-h-full items-center justify-center p-4">
      <form ref={modalRef} onSubmit={submit} className="relative w-full max-w-md rounded-2xl border border-slate-900/10 bg-surface p-6 shadow-pop space-y-4">
        <h3 className="text-slate-900 font-bold text-lg">Ganti Password</h3>
        {error && <div role="alert" className="bg-red-400/10 border border-red-400/40 text-red-900 p-3 rounded-xl text-sm">{error}</div>}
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
