import { useEffect, useState, type ReactNode, type FormEvent } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { api, setToken } from "../lib/api";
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

// ... (NAV_ITEMS dan PAGE_META sama seperti sebelumnya)
const NAV_ITEMS: { to: string; label: string; icon: IconName; end: boolean; roles: string[] }[] = [
  { to: "/", label: "Dashboard", icon: "grid", end: true, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings", label: "Temuan", icon: "list", end: false, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings/import", label: "Import Temuan", icon: "upload", end: false, roles: ["Admin", "Auditor"] },
  { to: "/audit-logs", label: "Audit Log", icon: "fileText", end: false, roles: ["Admin", "Auditor"] },
  { to: "/admin", label: "Admin", icon: "sliders", end: false, roles: ["Admin"] },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Executive Dashboard", subtitle: "Ringkasan kondisi tindak lanjut audit" },
  "/findings": { title: "Daftar Temuan", subtitle: "Kelola temuan audit dan action plan" },
  "/findings/import": { title: "Import Temuan", subtitle: "Import massal temuan dari Excel / CSV" },
  "/audit-logs": { title: "Audit Trail", subtitle: "Rekam jejak seluruh aktivitas sistem" },
  "/admin": { title: "Admin Settings", subtitle: "Kelola user dan pengaturan sistem" },
};

export default function Layout({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode; }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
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
    <div
      className="h-screen flex overflow-hidden bg-[#0a111a] bg-cover bg-center"
      style={{
        backgroundImage: "url('/assets/bg-factory.jpg')",
      }}
    >
      {/* Overlay Gelap Global */}
      <div className="absolute inset-0 bg-[#0a111a]/85 z-0 pointer-events-none"></div>

      {/* Sidebar Kaca */}
      <aside className={`fixed lg:relative inset-y-0 left-0 z-50 w-72 glass-panel border-r border-white/10 flex flex-col transition-transform duration-300 ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className="px-5 py-4 flex items-center gap-3 border-b border-white/5">
          {logoError ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-teal-500/10 border border-teal-500/30 text-sm font-bold text-teal-300">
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
          <div className="min-w-0">
            <div className="text-white font-bold text-lg leading-tight tracking-wide">IA-DS</div>
            <div className="text-teal-300 text-[9px] uppercase tracking-[0.25em] font-bold leading-tight">Downstream</div>
          </div>
        </div>

        <nav className="flex-1 p-4 space-y-2 overflow-y-auto mt-4">
          {NAV_ITEMS.filter((i) => i.roles.includes(user.role)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-4 py-2.5 rounded-xl text-sm font-semibold transition-all duration-200 ${
                  isActive
                    ? "bg-gradient-to-r from-teal-500/20 to-transparent text-teal-300 border-l-4 border-teal-400 shadow-[inset_0_0_20px_rgba(20,184,166,0.1)]"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              <AppIcon name={item.icon} className="h-5 w-5 shrink-0 opacity-80" />
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="p-5 border-t border-white/10 bg-black/20">
          <div className="flex items-center gap-4 mb-5">
            <div className="w-11 h-11 rounded-full bg-teal-900 border-2 border-teal-500 flex items-center justify-center text-white font-bold text-sm shadow-[0_0_10px_rgba(20,184,166,0.4)]">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-white text-sm font-bold truncate">{user.nama}</div>
              <div className="text-teal-400 text-[11px] uppercase tracking-widest font-bold truncate">{user.role}</div>
            </div>
          </div>
          <button onClick={() => setShowPassword(true)} className="w-full mb-2 text-xs py-2.5 rounded-xl border border-white/10 text-slate-200 hover:bg-white/10 transition-all font-bold tracking-wide">
            GANTI PASSWORD
          </button>
          <button onClick={onLogout} className="w-full text-xs py-2.5 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500/20 transition-all font-bold tracking-wide">
            LOGOUT
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <header className="h-20 border-b border-white/10 bg-[#0d1f2d]/70 backdrop-blur-md flex items-center justify-between px-6 lg:px-10 sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden flex h-10 w-10 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-white" aria-label="Buka menu"><AppIcon name="menu" className="h-5 w-5" /></button>
            <div>
              <h1 className="text-xl lg:text-2xl font-bold text-white tracking-wide">{meta.title}</h1>
              <p className="text-xs text-teal-100/85 font-medium mt-0.5">{meta.subtitle}</p>
            </div>
          </div>
          <NotificationsBell />
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-8">
          <div key={location.pathname} className="animate-fadeIn">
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

function NotificationsBell() {
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState<Notification[]>([]);
  const [unread, setUnread] = useState(0);
  const navigate = useNavigate();

  async function load() {
    try {
      const res = await api<{ data: Notification[]; unread: number }>("/api/notifications");
      setItems(res.data || []);
      setUnread(res.unread || 0);
    } catch { /* abaikan */ }
  }

  useEffect(() => {
    load();
    const timer = window.setInterval(load, 15000);
    return () => window.clearInterval(timer);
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
      <button onClick={() => { setOpen(!open); if (!open) load(); }} className="relative w-11 h-11 rounded-xl bg-white/5 border border-white/10 text-slate-200 hover:bg-white/10 transition-colors flex items-center justify-center" aria-label="Notifikasi">
        <AppIcon name="bell" className="h-5 w-5" />
        {unread > 0 && (
          <span className="absolute -top-1 -right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-red-500 text-white text-[11px] font-bold flex items-center justify-center">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
      </button>
      {open && (
        <>
          <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
          <div className="absolute right-0 mt-2 w-[min(88vw,20rem)] max-h-[70vh] overflow-y-auto rounded-xl border border-white/10 bg-[#0d1f2d] shadow-2xl z-50">
            <div className="flex items-center justify-between px-4 py-3 border-b border-white/10">
              <span className="text-sm font-bold text-white">Notifikasi</span>
              <button onClick={markAll} className="text-[11px] text-teal-300 hover:text-teal-200 font-semibold">Tandai semua</button>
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
                    <div className="text-xs font-bold text-slate-100">{n.title}</div>
                    <div className="text-[11px] text-slate-300 mt-0.5 break-words">{n.message}</div>
                    <div className="text-[10px] text-slate-600 mt-1">{new Date(n.created_at).toLocaleString("id-ID")}</div>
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

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-400 focus:outline-none focus:border-teal-400 transition-all";

  return (
    <div className="fixed inset-0 z-[120] flex items-center justify-center p-4">
      <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!saving) onClose(); }} />
      <form onSubmit={submit} className="relative w-full max-w-md glass-panel rounded-2xl p-6 space-y-4">
        <h3 className="text-white font-bold text-lg">Ganti Password</h3>
        {error && <div className="bg-red-500/10 border border-red-500/40 text-red-200 p-3 rounded-xl text-sm">{error}</div>}
        <div>
          <label className="block text-xs font-bold text-slate-200 mb-1">Password Saat Ini</label>
          <input required type="password" value={current} onChange={(e) => setCurrent(e.target.value)} className={inputClass} />
        </div>
        <div>
          <label className="block text-xs font-bold text-slate-200 mb-1">Password Baru (min. 10 karakter)</label>
          <input required type="password" minLength={10} value={next} onChange={(e) => setNext(e.target.value)} className={inputClass} />
        </div>
        <div className="flex gap-3 pt-2">
          <button type="submit" disabled={saving} className="flex-1 bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl py-3 disabled:opacity-50">
            {saving ? "Menyimpan..." : "Simpan"}
          </button>
          <button type="button" disabled={saving} onClick={onClose} className="px-6 bg-white/10 hover:bg-white/20 rounded-xl text-white font-bold disabled:opacity-50">Tutup</button>
        </div>
      </form>
    </div>
  );
}
