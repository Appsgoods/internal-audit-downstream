import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import Layout from "./components/Layout";
import ToastHost from "./components/ToastHost";
import Login from "./pages/Login";
import Dashboard from "./pages/Dashboard";
import FindingsList from "./pages/FindingsList";
import AdminSettings from "./pages/AdminSettings";
import { api, getToken, setToken } from "./lib/api";
import type { User } from "./types";
import AuditLogs from "./pages/AuditLogs";
import Notifications from "./pages/Notifications";
import { DisplaySettingsProvider } from "./lib/displaySettings";
import ResetPassword from "./pages/ResetPassword";

// Halaman import memuat SheetJS (xlsx) yang besar — dimuat terpisah hanya saat dibutuhkan.
const FindingsImport = lazy(() => import("./pages/FindingsImport"));

function ImportFallback() {
  return (
    <div className="space-y-6" aria-label="Memuat halaman import">
      <div className="h-32 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.04]" />
      <div className="h-64 animate-pulse rounded-2xl border border-white/[0.06] bg-white/[0.04]" />
    </div>
  );
}

export default function App() {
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
      <div className="min-h-screen bg-app flex flex-col items-center justify-center gap-4 text-slate-100">
        {logoError ? (
          <div className="h-16 w-16 rounded-2xl border border-teal-500/40 bg-teal-500/10 flex items-center justify-center text-xl font-bold text-teal-300 animate-pulse">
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
          <div className="text-sm font-bold tracking-widest text-white">IA-DS</div>
          <div className="mt-0.5 text-xs font-bold uppercase tracking-[0.25em] text-teal-300">Downstream</div>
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
          <Route path="/forgot-password" element={<ResetPassword />} />
          <Route path="/reset-password" element={<ResetPassword />} />
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <ToastHost />
      </>
    );
  }

  return (
    <>
      <DisplaySettingsProvider>
      <Layout user={user} onLogout={handleLogout}>
        <Routes>
          <Route path="/" element={<Dashboard user={user} />} />
          <Route path="/findings" element={<FindingsList user={user} />} />
          {user.role !== "PIC" && (
            <Route
              path="/findings/import"
              element={
                <Suspense fallback={<ImportFallback />}>
                  <FindingsImport user={user} />
                </Suspense>
              }
            />
          )}
          {user.role === "Admin" && (
            <Route path="/admin" element={<AdminSettings user={user} />} />
          )}
          {user.role !== "PIC" && (
            <Route path="/audit-logs" element={<AuditLogs user={user} />} />
          )}
          <Route path="/notifications" element={<Notifications />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </Layout>
      </DisplaySettingsProvider>
      <ToastHost />
    </>
  );
}
