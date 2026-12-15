import { useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import ToastHost from "./components/ToastHost";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import FindingsList from "./pages/FindingsList";
import FindingsImport from "./pages/FindingsImport";
import UiPreview from "./pages/UiPreview";
import AdminSettings from "./pages/AdminSettings";
import { api, getToken, setToken } from "./lib/api";
import type { User } from "./types";
import AuditLogs from "./pages/AuditLogs";

export default function App() {
  const location = useLocation();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      setLoading(false);
      return;
    }
    api<{ data: User }>("/api/auth/me")
      .then((res) => setUser(res.data))
      .catch(() => {
        setToken(null);
        setUser(null);
      })
      .finally(() => setLoading(false));
  }, []);

  function handleLogout() {
    setToken(null);
    setUser(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-[#0a111a] flex flex-col items-center justify-center gap-4 text-slate-100">
        {logoError ? (
          <div className="h-16 w-16 rounded-2xl border border-teal-500/40 bg-teal-500/10 flex items-center justify-center text-xl font-black text-teal-300 animate-pulse">
            IA
          </div>
        ) : (
          <img
            src="/assets/logo.png"
            alt="IA-DS"
            className="h-20 w-20 object-contain animate-pulse"
            onError={() => setLogoError(true)}
          />
        )}
        <div className="text-center">
          <div className="text-sm font-black tracking-widest text-white">IA-DS</div>
          <div className="mt-0.5 text-[10px] font-bold uppercase tracking-[0.25em] text-teal-300">Downstream</div>
          <span className="mt-3 block text-sm font-medium text-slate-200">Memuat aplikasi…</span>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <>
        <Routes>
          <Route path="/login" element={<Login onLogin={setUser} />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <ToastHost />
      </>
    );
  }

  // Prototipe UI baru (Clean Light Enterprise) — full-screen tanpa Layout lama,
  // hanya untuk evaluasi; UI lama tetap menjadi tampilan utama.
  if (location.pathname === "/ui-preview") {
    return (
      <>
        <UiPreview user={user} />
        <ToastHost />
      </>
    );
  }

  return (
    <Layout user={user} onLogout={handleLogout}>
      <Routes>
        <Route path="/" element={<Dashboard user={user} />} />
        <Route path="/findings" element={<FindingsList user={user} />} />
        {user.role !== "PIC" && (
          <Route path="/findings/import" element={<FindingsImport user={user} />} />
        )}
        {user.role === "Admin" && (
          <Route path="/admin" element={<AdminSettings user={user} />} />
        )}
        {user.role !== "PIC" && (
          <Route path="/audit-logs" element={<AuditLogs />} />
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <ToastHost />
    </Layout>
  );
}
