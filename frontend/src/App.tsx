import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import Login from "./pages/Login";
import ForgotPassword from "./pages/ForgotPassword";
import PasswordReset from "./pages/PasswordReset";
import Dashboard from "./pages/Dashboard";
import FindingsList from "./pages/FindingsList";
import AdminSettings from "./pages/AdminSettings";
import { api, getToken, setToken } from "./lib/api";
import type { User } from "./types";
import AuditLogs from "./pages/AuditLogs";
import BackupStorage from "./pages/BackupStorage";
import Guide from "./pages/Guide";

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);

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
      <div className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#08121b] px-5 text-white">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(13,148,136,0.12),transparent_38%),linear-gradient(135deg,#08121b_0%,#0b1722_55%,#0a1e27_100%)]" />
        <div role="status" aria-live="polite" className="relative flex w-full max-w-sm items-center gap-5 rounded-2xl border border-white/[0.08] bg-[#101b27]/85 p-6 shadow-[0_24px_70px_rgba(0,0,0,0.3)] backdrop-blur-xl">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border border-teal-200/15 bg-teal-200/[0.06]">
            <span aria-hidden="true" className="h-5 w-5 animate-spin rounded-full border-2 border-teal-100/20 border-t-teal-200" />
          </div>
          <div>
            <p className="text-[9px] font-semibold uppercase tracking-[0.2em] text-teal-200/70">IA-DS · Internal Audit</p>
            <p className="mt-1.5 text-sm font-semibold text-slate-100">Memverifikasi sesi Anda</p>
            <p className="mt-1 text-xs text-slate-400">Menyiapkan ruang kerja audit.</p>
          </div>
        </div>
      </div>
    );
  }

  if (!user) {
    return (
      <Routes>
        <Route path="/login" element={<Login onLogin={setUser} />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/reset-password" element={<PasswordReset />} />
        <Route path="*" element={<Navigate to="/login" replace />} />
      </Routes>
    );
  }

  return (
    <Layout user={user} onLogout={handleLogout}>
      <Routes>
        <Route path="/" element={<Dashboard user={user} />} />
        <Route path="/findings" element={<FindingsList user={user} />} />
        <Route path="/guide" element={<Guide user={user} />} />
        {user.role === "Admin" && (
          <>
            <Route path="/admin" element={<AdminSettings user={user} />} />
            <Route path="/admin/backup" element={<BackupStorage />} />
          </>
        )}
        {(user.role === "Admin" || user.role === "Auditor") && (
          <Route path="/audit-logs" element={<AuditLogs />} />
        )}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </Layout>
  );
}
