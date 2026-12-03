// Header navigasi sederhana
import { Link, useNavigate } from 'react-router-dom';
import { getUser, clearToken, clearUser } from '../lib/api';

export default function Header() {
  const nav = useNavigate();
  const user = getUser();
  const logout = () => { clearToken(); clearUser(); nav('/login'); };

  return (
    <header className="bg-teal-700 text-white px-4 py-3 shadow">
      <div className="max-w-6xl mx-auto flex items-center justify-between">
        <div className="flex items-center gap-4">
          <Link to="/dashboard" className="font-bold text-lg">IA-DS</Link>
          <span className="text-sm text-teal-100 hidden md:inline">
            Internal Audit - Downstream | PT. Citra Borneo Utama Tbk
          </span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="hidden sm:inline">{user?.nama} ({user?.role})</span>
          <Link to="/findings" className="hover:underline">Temuan</Link>
          {user?.role === 'Admin' && <Link to="/admin" className="hover:underline">Admin</Link>}
          <button onClick={logout} className="bg-teal-800 px-3 py-1 rounded hover:bg-teal-900">Keluar</button>
        </div>
      </div>
    </header>
  );
}
