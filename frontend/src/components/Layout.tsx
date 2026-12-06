import { useEffect, useState, type ReactNode } from "react";
import { NavLink, useLocation, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import type { User } from "../types";

// ... (NAV_ITEMS dan PAGE_META sama seperti sebelumnya)
const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: "▦", end: true, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings", label: "Temuan", icon: "☷", end: false, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/guide", label: "Panduan", icon: "?", end: false, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/audit-logs", label: "Audit Log", icon: "≣", end: false, roles: ["Admin", "Auditor"] },
  { to: "/admin", label: "Admin", icon: "◎", end: false, roles: ["Admin"] },
  { to: "/admin/backup", label: "Backup & Storage", icon: "⇩", end: false, roles: ["Admin"] },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Executive Dashboard", subtitle: "Ringkasan kondisi tindak lanjut audit" },
  "/findings": { title: "Daftar Temuan", subtitle: "Kelola temuan audit dan action plan" },
  "/guide": { title: "Panduan Penggunaan", subtitle: "Langkah praktis untuk PIC dan auditor" },
  "/audit-logs": { title: "Audit Trail", subtitle: "Rekam jejak seluruh aktivitas sistem" },
  "/admin": { title: "Admin Settings", subtitle: "Kelola user dan pengaturan sistem" },
  "/admin/backup": { title: "Backup & Storage", subtitle: "Unduh salinan database dan file bukti" },
};

type UserNotification = {
  id: string;
  finding_id: string | null;
  finding_title: string | null;
  type: string;
  title: string;
  message: string;
  created_at: string;
  read_at: string | null;
};

export default function Layout({ user, onLogout, children }: { user: User; onLogout: () => void; children: ReactNode; }) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [notifications, setNotifications] = useState<UserNotification[]>([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [notificationError, setNotificationError] = useState<string | null>(null);
  const location = useLocation();
  const navigate = useNavigate();
  const meta = PAGE_META[location.pathname] ?? { title: "IA-DS", subtitle: "" };
  
  const initials = user.nama.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();

  async function loadNotifications() {
    try {
      const response = await api<{ data: UserNotification[]; unread_count: number }>("/api/notifications");
      setNotifications(response.data);
      setUnreadCount(response.unread_count);
      setNotificationError(null);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : "Notifikasi gagal dimuat");
    }
  }

  useEffect(() => {
    void loadNotifications();
    const intervalId = window.setInterval(() => {
      if (!document.hidden) void loadNotifications();
    }, 60_000);
    return () => window.clearInterval(intervalId);
  }, []);

  async function openNotification(notification: UserNotification) {
    try {
      if (!notification.read_at) {
        await api(`/api/notifications/${notification.id}/read`, { method: "PATCH" });
        setNotifications((current) => current.map((item) =>
          item.id === notification.id ? { ...item, read_at: new Date().toISOString() } : item
        ));
        setUnreadCount((current) => Math.max(0, current - 1));
      }
      setNotificationsOpen(false);
      if (notification.finding_id) navigate(`/findings?finding=${encodeURIComponent(notification.finding_id)}`);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : "Notifikasi gagal dibuka");
    }
  }

  async function markAllNotificationsRead() {
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      setNotifications((current) => current.map((item) => ({ ...item, read_at: item.read_at || new Date().toISOString() })));
      setUnreadCount(0);
      setNotificationError(null);
    } catch (error) {
      setNotificationError(error instanceof Error ? error.message : "Notifikasi gagal diperbarui");
    }
  }

  return (
    <div 
      className="h-screen flex overflow-hidden bg-[#0a111a]"
      style={{
        backgroundImage: "url('/assets/bg-factory.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center",
        backgroundAttachment: "fixed"
      }}
    >
      {/* Overlay Gelap Global */}
      <div className="absolute inset-0 bg-[#0a111a]/92 z-0 pointer-events-none"></div>

      {/* Sidebar Kaca */}
      <aside className={`fixed lg:relative inset-y-0 left-0 z-50 w-72 glass-panel border-r border-white/10 flex flex-col transition-transform duration-300 ${sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"}`}>
        <div className="flex items-center gap-3 border-b border-white/5 px-5 py-4">
          {logoFailed ? (
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-teal-400/20 bg-teal-400/10 text-sm font-black text-teal-300">IA</div>
          ) : (
            <img
              src="/assets/cbu-logo.png"
              alt="Citra Borneo Utama"
              className="h-10 w-10 shrink-0 object-contain"
              onError={() => setLogoFailed(true)}
            />
          )}
          <div className="min-w-0">
            <div className="text-lg font-black tracking-wide text-white">IA-DS</div>
            <div className="mt-0.5 text-[9px] font-bold uppercase tracking-[0.24em] text-teal-400">Downstream</div>
          </div>
        </div>

        <nav className="mt-2 flex-1 space-y-2 overflow-y-auto p-4">
          {NAV_ITEMS.filter((i) => i.roles.includes(user.role)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-4 px-4 py-3.5 rounded-xl text-sm font-semibold transition-all duration-300 ${
                  isActive
                    ? "bg-gradient-to-r from-teal-500/20 to-transparent text-teal-300 border-l-4 border-teal-400 shadow-[inset_0_0_20px_rgba(20,184,166,0.1)]"
                    : "text-slate-400 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              <span className="text-xl opacity-80">{item.icon}</span>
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
              <div className="text-teal-400 text-[10px] uppercase tracking-widest font-bold truncate">{user.role}</div>
            </div>
          </div>
          <button onClick={onLogout} className="w-full text-xs py-2.5 rounded-xl border border-red-500/30 text-red-400 hover:bg-red-500/20 transition-all font-bold tracking-wide">
            LOGOUT
          </button>
        </div>
      </aside>

      {/* Main Content Area */}
      <div className="flex-1 flex flex-col min-w-0 relative z-10">
        <header className="h-20 border-b border-white/10 bg-white/5 backdrop-blur-md flex items-center justify-between px-6 lg:px-10 sticky top-0 z-30">
          <div className="flex items-center gap-4">
            <button onClick={() => setSidebarOpen(true)} className="lg:hidden text-white text-2xl">☰</button>
            <div>
              <h1 className="text-xl lg:text-2xl font-black text-white tracking-wide">{meta.title}</h1>
              <p className="text-xs text-teal-100/60 font-medium mt-0.5">{meta.subtitle}</p>
            </div>
          </div>
          <div className="relative">
            <button
              type="button"
              onClick={() => {
                setNotificationsOpen((open) => !open);
                if (!notificationsOpen) void loadNotifications();
              }}
              aria-expanded={notificationsOpen}
              aria-label={`Notifikasi, ${unreadCount} belum dibaca`}
              className="relative rounded-xl border border-white/10 bg-black/20 px-3 py-2 text-sm font-semibold text-slate-100 hover:bg-white/10"
            >
              <span aria-hidden="true">🔔</span>
              <span className="ml-2 hidden sm:inline">Notifikasi</span>
              {unreadCount > 0 && (
                <span className="absolute -right-2 -top-2 min-w-5 rounded-full bg-rose-500 px-1.5 py-0.5 text-[10px] font-black text-white">
                  {unreadCount > 99 ? "99+" : unreadCount}
                </span>
              )}
            </button>
            {notificationsOpen && (
              <div className="absolute right-0 top-12 z-50 w-[min(92vw,24rem)] overflow-hidden rounded-2xl border border-white/10 bg-[#10202c] shadow-2xl">
                <div className="flex items-center justify-between border-b border-white/10 px-4 py-3">
                  <h2 className="text-sm font-bold text-white">Notifikasi</h2>
                  <button
                    type="button"
                    onClick={() => void markAllNotificationsRead()}
                    disabled={unreadCount === 0}
                    className="text-xs font-semibold text-teal-300 disabled:text-slate-500"
                  >
                    Tandai semua dibaca
                  </button>
                </div>
                {notificationError && <p role="alert" className="px-4 py-2 text-xs text-rose-200">{notificationError}</p>}
                <div className="max-h-[70vh] overflow-y-auto">
                  {notifications.length === 0 ? (
                    <p className="px-4 py-8 text-center text-sm text-slate-400">Belum ada notifikasi.</p>
                  ) : notifications.map((notification) => (
                    <button
                      type="button"
                      key={notification.id}
                      onClick={() => void openNotification(notification)}
                      className={`block w-full border-b border-white/5 px-4 py-3 text-left hover:bg-white/5 ${notification.read_at ? "opacity-70" : "bg-teal-400/[0.05]"}`}
                    >
                      <span className="flex items-start gap-2">
                        {!notification.read_at && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-teal-300" />}
                        <span className="min-w-0">
                          <span className="block text-[10px] font-semibold uppercase tracking-[0.12em] text-teal-200/75">{notification.title}</span>
                          <span className="mt-1 block text-sm font-semibold leading-5 text-slate-100">
                            {notification.finding_title || "Temuan tidak tersedia"}
                          </span>
                          <time className="mt-1 block text-[10px] text-slate-500">{new Date(notification.created_at).toLocaleString("id-ID")}</time>
                        </span>
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-8">
          {children}
        </main>
      </div>
      
      {/* Mobile Backdrop */}
      {sidebarOpen && (
        <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 lg:hidden" onClick={() => setSidebarOpen(false)} />
      )}
    </div>
  );
}
