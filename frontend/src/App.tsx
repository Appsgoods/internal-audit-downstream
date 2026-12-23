import { lazy, Suspense, useEffect, useState } from "react";
import { Navigate, Route, Routes, useLocation } from "react-router-dom";
import Layout from "./components/Layout";
import ToastHost from "./components/ToastHost";
import Login from "./pages/Login";
import { api, getToken, setToken } from "./lib/api";
import type { User } from "./types";
import { DisplaySettingsProvider } from "./lib/displaySettings";
import { UserPreferencesProvider } from "./lib/userPreferences";
import { canAuditContent } from "./lib/roles";
import { BrandingProvider, useBranding } from "./lib/branding";
import { ThemeProvider } from "./lib/theme";
import { notify } from "./lib/toast";

// Semua halaman selain Login dimuat terpisah per rute (code splitting) agar
// bundle awal cepat: Dashboard dan halaman berat (Admin, Report, Tanda Tangan,
// Import dengan SheetJS) tidak ikut di muat awal.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const FindingsList = lazy(() => import("./pages/FindingsList"));
const FindingsImport = lazy(() => import("./pages/FindingsImport"));
const AdminSettings = lazy(() => import("./pages/AdminSettings"));
const AuditLogs = lazy(() => import("./pages/AuditLogs"));
const Notifications = lazy(() => import("./pages/Notifications"));
const ResetPassword = lazy(() => import("./pages/ResetPassword"));
const SetupWizard = lazy(() => import("./pages/SetupWizard"));
const AuditorProfile = lazy(() => import("./pages/AuditorProfile"));
const Templates = lazy(() => import("./pages/Templates"));
const Perencanaan = lazy(() => import("./pages/Perencanaan"));
const Penugasan = lazy(() => import("./pages/Penugasan"));
const Laporan = lazy(() => import("./pages/Laporan"));
const LaporanDetail = lazy(() => import("./pages/LaporanDetail"));
const LaporanBaru = lazy(() => import("./pages/LaporanBaru"));
const PicWorklist = lazy(() => import("./pages/PicWorklist"));
const Analytics = lazy(() => import("./pages/Analytics"));
const TandaTangan = lazy(() => import("./pages/TandaTangan"));
const VerifyDocument = lazy(() => import("./pages/VerifyDocument"));
const ReportFormat = lazy(() => import("./pages/ReportFormat"));

function PageFallback() {
  return (
    <div className="space-y-4" aria-busy="true" aria-label="Memuat halaman">
      <div className="h-10 w-56 rounded-lg bg-slate-200/70 dark:bg-white/[0.08]" />
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[0, 1, 2, 3].map((i) => <div key={i} className="h-28 rounded-2xl border border-slate-200 bg-surface dark:border-white/[0.08] dark:bg-white/[0.04]" />)}
      </div>
      <div className="h-64 rounded-2xl border border-slate-200 bg-surface dark:border-white/[0.08] dark:bg-white/[0.04]" />
    </div>
  );
}

export default function App() {
  // Branding dibaca publik dan dibutuhkan halaman login, jadi provider
  // membungkus seluruh aplikasi (belum login maupun sudah login).
  return (
    <BrandingProvider>
      <ThemeProvider>
        <AppShell />
      </ThemeProvider>
    </BrandingProvider>
  );
}

function AppShell() {
  const location = useLocation();
  const { branding, logoUrl, initials } = useBranding();
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [setupNeeded, setSetupNeeded] = useState(false);
  const [logoError, setLogoError] = useState(false);

  useEffect(() => { setLogoError(false); }, [logoUrl]);

  // Judul tab halaman non-aplikasi (login/setup/verifikasi). Halaman di dalam
  // Layout memakai judul per rute ("Dashboard | <app_name>", dst.).
  useEffect(() => {
    if (user) return;
    document.title = branding.company_name.trim()
      ? `${branding.app_name} | ${branding.company_name}`
      : branding.app_name;
  }, [user, branding.app_name, branding.company_name]);

  useEffect(() => {
    const token = getToken();
    if (!token) {
      // Deploy pertama yang masih kosong: tampilkan Setup Wizard sebelum
      // login. Bila status gagal dimuat, anggap setup selesai agar login
      // tidak pernah terblokir oleh kegagalan endpoint publik ini.
      api<{ data: { completed?: boolean } }>("/api/setup/status")
        .then((res) => setSetupNeeded(res.data?.completed !== true))
        .catch(() => setSetupNeeded(false))
        .finally(() => setLoading(false));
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

  // Edit akun oleh Admin (nama/email/role/departemen, ganti password, atau
  // nonaktifkan akun) harus langsung tercermin di sesi PIC/Auditor yang sedang
  // login — tanpa menunggu login ulang. Profil dimuat ulang berkala (60 detik)
  // dan setiap tab kembali fokus; bila sesi ditolak server (password diganti /
  // akun dinonaktifkan Admin), pengguna diarahkan login kembali.
  const userId = user?.id;
  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function refreshProfile() {
      try {
        const res = await api<{ data: User }>("/api/auth/me");
        if (active && res.data) {
          setUser((prev) =>
            prev && JSON.stringify(prev) === JSON.stringify(res.data) ? prev : res.data
          );
        }
      } catch (e) {
        const message = e instanceof Error ? e.message : "";
        const sessionRejected =
          /401|Silakan login|Sesi|Token tidak valid|Akun tidak aktif/i.test(message);
        if (active && sessionRejected) {
          setToken(null);
          setUser(null);
          notify.info("Sesi Anda telah diperbarui. Silakan login kembali.");
        }
        // Galat jaringan/sementara diabaikan — sesi tetap berlaku.
      }
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshProfile();
    }, 60000);
    const onFocus = () => { void refreshProfile(); };
    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") void refreshProfile();
    };
    window.addEventListener("focus", onFocus);
    document.addEventListener("visibilitychange", onVisibilityChange);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
      document.removeEventListener("visibilitychange", onVisibilityChange);
    };
  }, [userId, location.pathname]);

  // Denyut kehadiran (status online): kirim tiap 5 menit, saat tab kembali
  // terlihat, dan saat berpindah halaman. Menghemat rows write D1; pengguna
  // terdeteksi offline setelah 6 menit tanpa denyut.
  useEffect(() => {
    if (!userId) return;
    let active = true;
    async function heartbeat() {
      if (document.visibilityState !== "visible") return;
      try {
        await api("/api/auth/presence", { method: "POST", body: JSON.stringify({}) });
      } catch {
        /* abaikan — penanda online bersifat informatif */
      }
    }
    if (active) void heartbeat();
    const timer = window.setInterval(() => { void heartbeat(); }, 5 * 60 * 1000);
    const onVisible = () => { if (document.visibilityState === "visible") void heartbeat(); };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [userId, location.pathname]);

  function handleLogout() {
    setToken(null);
    setUser(null);
  }

  if (loading) {
    return (
      <div className="min-h-screen bg-app flex flex-col items-center justify-center gap-4 text-slate-800 dark:text-white">
        {logoError ? (
          <div className="h-16 w-16 rounded-xl border border-blue-200 bg-blue-50 flex items-center justify-center text-xl font-semibold text-blue-700 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200">
            {initials}
          </div>
        ) : (
          <img
            src={logoUrl}
            alt={branding.app_name}
            className="h-20 w-20 object-contain"
            onError={() => setLogoError(true)}
          />
        )}
        <div className="text-center">
          <div className="text-sm font-semibold tracking-widest text-slate-900 dark:text-white">{branding.app_name}</div>
          <div className="mt-0.5 text-xs font-semibold uppercase tracking-[0.25em] text-slate-500 dark:text-slate-400">{branding.app_subtitle}</div>
          <span className="mt-3 block text-sm font-medium text-slate-700 dark:text-slate-400">Memuat aplikasi…</span>
        </div>
      </div>
    );
  }

  if (!user && setupNeeded) {
    return (
      <>
        <Suspense fallback={<PageFallback />}>
          <SetupWizard onDone={setUser} />
        </Suspense>
        <ToastHost />
      </>
    );
  }

  if (!user) {
    return (
      <>
        <Suspense fallback={<PageFallback />}>
          <Routes>
            <Route path="/login" element={<Login onLogin={setUser} />} />
            <Route path="/reset-password" element={<ResetPassword />} />
            <Route path="/verify/:token" element={<VerifyDocument />} />
            <Route path="*" element={<Navigate to="/login" replace />} />
          </Routes>
        </Suspense>
        <ToastHost />
      </>
    );
  }

  return (
    <>
      <DisplaySettingsProvider>
      <UserPreferencesProvider>
      <Layout user={user} onLogout={handleLogout} onUserUpdated={setUser}>
        <Suspense fallback={<PageFallback />}>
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
          <Route path="/notifications" element={<Notifications />} />
          <Route path="/profil-auditor" element={<AuditorProfile user={user} />} />
          <Route path="/templates" element={<Templates user={user} />} />
          <Route path="/perencanaan" element={<Perencanaan user={user} />} />
          <Route path="/penugasan" element={<Penugasan user={user} />} />
          <Route path="/laporan" element={<Laporan user={user} />} />
          <Route path="/laporan/baru" element={canAuditContent(user) ? <LaporanBaru user={user} /> : <Navigate to="/laporan" replace />} />
          <Route path="/laporan/:id" element={<LaporanDetail user={user} />} />
          <Route path="/tindak-lanjut" element={user.role === "PIC" ? <PicWorklist user={user} /> : <Navigate to="/" replace />} />
          <Route path="/report-format" element={<ReportFormat user={user} />} />
          <Route path="/analytics" element={<Analytics user={user} />} />
          <Route path="/tanda-tangan" element={<TandaTangan user={user} />} />
          <Route path="/verify/:token" element={<VerifyDocument />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
        </Suspense>
      </Layout>
      </UserPreferencesProvider>
      </DisplaySettingsProvider>
      <ToastHost />
    </>
  );
}
