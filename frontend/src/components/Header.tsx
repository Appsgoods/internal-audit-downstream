import { NavLink } from "react-router-dom";
import type { User } from "../types";

export default function Header({
  user,
  onLogout,
}: {
  user: User;
  onLogout: () => void;
}) {
  const linkClass = ({ isActive }: { isActive: boolean }) =>
    isActive ? "font-semibold text-slate-900" : "text-slate-600 hover:text-slate-900";

  return (
    <header className="bg-white border-b px-4 py-3 flex flex-wrap items-center gap-3">
      <div className="font-bold">IA-DS</div>
      <nav className="flex gap-3 text-sm">
        <NavLink to="/" end className={linkClass}>
          Dashboard
        </NavLink>
        <NavLink to="/findings" className={linkClass}>
          Temuan
        </NavLink>
        {user.role === "Admin" && (
          <NavLink to="/admin" className={linkClass}>
            Admin
          </NavLink>
        )}
      </nav>
      <div className="ml-auto flex items-center gap-3 text-sm">
        <span className="text-slate-600">
          {user.nama} ({user.role})
        </span>
        <button onClick={onLogout} className="text-red-600 hover:underline">
          Keluar
        </button>
      </div>
    </header>
  );
}
