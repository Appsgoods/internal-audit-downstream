import { useState, type ReactNode } from "react";
import { NavLink, useLocation } from "react-router-dom";
import type { User } from "../types";

const NAV_ITEMS = [
  { to: "/", label: "Dashboard", icon: "▦", end: true, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/findings", label: "Temuan", icon: "☷", end: false, roles: ["Admin", "Auditor", "PIC"] },
  { to: "/admin", label: "Admin", icon: "◎", end: false, roles: ["Admin"] },
];

const PAGE_META: Record<string, { title: string; subtitle: string }> = {
  "/": { title: "Executive Dashboard", subtitle: "Ringkasan kondisi tindak lanjut audit" },
  "/findings": { title: "Daftar Temuan", subtitle: "Kelola temuan audit dan action plan" },
  "/admin": { title: "Admin Settings", subtitle: "Kelola user dan pengaturan sistem" },
};

export default function Layout({
  user,
  onLogout,
  children,
}: {
  user: User;
  onLogout: () => void;
  children: ReactNode;
}) {
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const location = useLocation();
  const meta = PAGE_META[location.pathname] ?? { title: "IA-DS", subtitle: "" };
  const initials = user.nama.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  const today = new Date().toLocaleDateString("id-ID", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

  return (
    <div className="h-screen flex overflow-hidden bg-[#f3f6f9]">
      {sidebarOpen && (
        <div
          className="fixed inset-0 bg-black/50 z-40 lg:hidden"
          onClick={() => setSidebarOpen(false)}
        />
      )}

      <aside
        className={`fixed lg:static inset-y-0 left-0 z-50 w-64 bg-[#0d1f2d] text-slate-200 flex flex-col transition-transform duration-200 ${
          sidebarOpen ? "translate-x-0" : "-translate-x-full lg:translate-x-0"
        }`}
      >
        <div className="px-5 py-5 border-b border-white/10 flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-400 to-teal-700 flex items-center justify-center font-black text-white text-sm">
            IA
          </div>
          <div className="min-w-0">
            <div className="text-white font-bold leading-tight">IA-DS</div>
            <div className="text-[10px] text-teal-300 uppercase tracking-widest">
              Internal Audit
            </div>
          </div>
        </div>

        <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
          {NAV_ITEMS.filter((i) => i.roles.includes(user.role)).map((item) => (
            <NavLink
              key={item.to}
              to={item.to}
              end={item.end}
              onClick={() => setSidebarOpen(false)}
              className={({ isActive }) =>
                `flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-semibold transition ${
                  isActive
                    ? "bg-teal-500/15 text-teal-300 shadow-[inset_3px_0_0_#2dd4bf]"
                    : "text-slate-300 hover:bg-white/5 hover:text-white"
                }`
              }
            >
              <span className="w-5 text-center text-lg">{item.icon}</span>
              {item.label}
            </NavLink>
          ))}
        </nav>

        <div className="p-4 border-t border-white/10">
          <div className="flex items-center gap-3 mb-3">
            <div className="w-9 h-9 rounded-full bg-[#244155] border-2 border-teal-400 flex items-center justify-center text-white font-bold text-sm flex-shrink-0">
              {initials}
            </div>
            <div className="min-w-0 flex-1">
              <div className="text-white text-sm font-semibold truncate">{user.nama}</div>
              <div className="text-teal-300 text-[10px] uppercase tracking-wider truncate">
                {user.role}
              </div>
            </div>
          </div>
          <button
            onClick={onLogout}
            className="w-full text-xs py-2 rounded-lg border border-red-900/50 text-red-300 hover:bg-red-950/30 transition font-semibold"
          >
            Keluar
          </button>
        </div>
      </aside>

      <div className="flex-1 flex flex-col min-w-0">
        <header className="h-16 bg-white border-b border-slate-200 flex items-center justify-between px-4 lg:px-6 flex-shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              onClick={() => setSidebarOpen(true)}
              className="lg:hidden text-slate-600 hover:text-slate-900 text-xl px-1"
              aria-label="Menu"
            >
              ☰
            </button>
            <div className="min-w-0">
              <h1 className="text-base lg:text-lg font-bold text-slate-900 truncate">
                {meta.title}
              </h1>
              <p className="text-[11px] text-slate-500 truncate">{meta.subtitle}</p>
            </div>
          </div>
          <div className="text-[11px] text-slate-500 hidden sm:block whitespace-nowrap">
            {today}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto p-4 lg:p-6">{children}</main>
      </div>
    </div>
  );
}
