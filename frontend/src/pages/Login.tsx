import { FormEvent, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import { api, isApiConfigured, setToken } from "../lib/api";
import { DEFAULT_LOGIN_BACKGROUND_URL, useBranding } from "../lib/branding";
import AppIcon, { Spinner } from "../components/icons";
import type { User } from "../types";

function BrandMark({ compact = false }: { compact?: boolean }) {
  const { branding, logoUrl, initials } = useBranding();
  const [logoError, setLogoError] = useState(false);
  useEffect(() => { setLogoError(false); }, [logoUrl]);
  return (
    <div className="flex items-center gap-3">
      {logoError ? (
        <div className={`${compact ? "h-9 w-9 text-xs" : "h-11 w-11 text-sm"} flex shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 font-bold text-slate-600`} aria-hidden="true">
          {initials}
        </div>
      ) : (
        <img src={logoUrl} alt="" onError={() => setLogoError(true)} className={`${compact ? "h-9 w-9" : "h-11 w-11"} shrink-0 object-contain`} />
      )}
      <div className="min-w-0">
        <div className={`${compact ? "text-sm" : "text-base"} truncate font-semibold leading-tight text-slate-900`}>{branding.app_name}</div>
        <div className="truncate text-[11px] font-medium uppercase tracking-[0.16em] text-slate-500">{branding.app_subtitle}</div>
      </div>
    </div>
  );
}

/** Judul login with the highlighted phrase in the brand color. */
function renderLoginTitle(title: string, highlight: string): ReactNode {
  const needle = highlight.trim();
  if (!needle || !title.includes(needle)) return title;
  const idx = title.indexOf(needle);
  return (
    <>
      {title.slice(0, idx)}
      <span className="text-brand">{needle}</span>
      {title.slice(idx + needle.length)}
    </>
  );
}

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nama, setNama] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const { branding, loginBackgroundUrl, hasCustomLoginBackground } = useBranding();
  const [bgError, setBgError] = useState(false);
  useEffect(() => { setBgError(false); }, [loginBackgroundUrl]);
  const loginBg = bgError ? DEFAULT_LOGIN_BACKGROUND_URL : loginBackgroundUrl;

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      if (isRegister) {
        const res = await api<{ message?: string }>("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ nama, email, password }),
        });
        setSuccess(res.message || "Pendaftaran berhasil. Akun Anda menunggu persetujuan Admin sebelum dapat login.");
        setIsRegister(false);
        setPassword("");
        setShowPassword(false);
      } else {
        const res = await api<{ token?: string; user?: User }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        if (!res.token || !res.user) throw new Error("Respons login dari server tidak valid");
        setToken(res.token);
        onLogin(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  const loginTabRef = useRef<HTMLButtonElement>(null);
  const registerTabRef = useRef<HTMLButtonElement>(null);

  function switchMode() {
    setIsRegister(!isRegister);
    setError(null);
    setSuccess(null);
    setShowPassword(false);
  }

  function selectMode(register: boolean) {
    if (register === isRegister) return;
    switchMode();
  }

  function onTabsKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const toRegister = !isRegister;
    selectMode(toRegister);
    (toRegister ? registerTabRef : loginTabRef).current?.focus();
  }

  const tabClass = (active: boolean) =>
    `min-h-[38px] rounded-md text-sm font-semibold transition-all duration-150 ${
      active ? "bg-surface text-slate-900 shadow-sm" : "text-slate-600 hover:text-slate-900"
    }`;

  return (
    <div className="app-mesh relative flex min-h-screen flex-col items-center justify-center overflow-hidden px-4 py-10 sm:px-6">
      {/* Latar kustom dari Admin (bila ada) tetap dipakai, tapi lembut agar form tetap terbaca. */}
      {hasCustomLoginBackground && (
        <>
          <img src={loginBg} alt="" className="pointer-events-none absolute inset-0 h-full w-full object-cover" onError={() => setBgError(true)} />
          <div className="pointer-events-none absolute inset-0 bg-app/92" />
        </>
      )}

      <main className="relative z-10 w-full max-w-[430px]">
        <div className="mb-7 flex justify-center">
          <BrandMark />
        </div>

        <div className="rounded-2xl border border-slate-200/80 bg-surface p-6 shadow-card sm:p-8">
          <h1 className="text-xl font-semibold tracking-tight text-slate-900">
            {isRegister ? "Daftar Akun PIC" : "Selamat datang"}
          </h1>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-500">
            {isRegister
              ? "Buat akun untuk mengelola tindak lanjut temuan yang ditugaskan kepada Anda."
              : renderLoginTitle(branding.login_title, branding.login_title_highlight)}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1" role="tablist" aria-label="Mode formulir" onKeyDown={onTabsKeyDown}>
            <button ref={loginTabRef} id="login-tab" type="button" role="tab" aria-selected={!isRegister} aria-controls="login-form-panel" tabIndex={!isRegister ? 0 : -1} onClick={() => selectMode(false)} className={tabClass(!isRegister)}>
              Masuk
            </button>
            <button ref={registerTabRef} id="register-tab" type="button" role="tab" aria-selected={isRegister} aria-controls="login-form-panel" tabIndex={isRegister ? 0 : -1} onClick={() => selectMode(true)} className={tabClass(isRegister)}>
              Daftar
            </button>
          </div>

          {!isApiConfigured && (
            <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-relaxed text-red-800">
              Konfigurasi URL backend (<code className="font-semibold">VITE_API_URL</code>) belum diisi. Atur environment variable di Cloudflare Pages sebelum login.
            </div>
          )}
          {error && (
            <div role="alert" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm leading-relaxed text-red-800">
              {error}
            </div>
          )}
          {success && (
            <div role="status" className="mt-4 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm leading-relaxed text-emerald-800">
              {success}
            </div>
          )}
          {branding.demo_active && (
            <div role="alert" className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm leading-relaxed text-amber-900">
              <strong>Mode Demo Portofolio aktif.</strong> Data yang tampil adalah contoh fiktif untuk keperluan demo.
            </div>
          )}

          <form id="login-form-panel" role="tabpanel" aria-labelledby={isRegister ? "register-tab" : "login-tab"} onSubmit={handleSubmit} className="mt-5 space-y-4">
            {isRegister && (
              <div>
                <label htmlFor="login-nama" className="field-label">Nama Lengkap</label>
                <input id="login-nama" type="text" required maxLength={120} placeholder="Nama sesuai identitas perusahaan" value={nama} onChange={(e) => setNama(e.target.value)} className="field" autoComplete="name" />
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="field-label">Email</label>
              <input id="login-email" type="email" required placeholder="email@perusahaan.com" value={email} onChange={(e) => setEmail(e.target.value)} className="field" autoComplete="email" />
            </div>

            <div>
              <label htmlFor="login-password" className="field-label">
                Password{isRegister ? " (minimal 10 karakter)" : ""}
              </label>
              <div className="relative">
                <input
                  id="login-password"
                  type={showPassword ? "text" : "password"}
                  required
                  minLength={isRegister ? 10 : undefined}
                  placeholder={isRegister ? "Minimal 10 karakter" : "Masukkan password Anda"}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="field pr-12"
                  autoComplete={isRegister ? "new-password" : "current-password"}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  aria-label={showPassword ? "Sembunyikan password" : "Tampilkan password"}
                  aria-pressed={showPassword}
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-lg text-slate-500 transition-colors hover:text-slate-800"
                >
                  <AppIcon name={showPassword ? "eyeOff" : "eye"} className="h-4 w-4" />
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className="btn-primary min-h-[42px] w-full text-sm">
              {loading && <Spinner className="h-4 w-4" />}
              {loading ? "Memproses…" : isRegister ? "Daftar sebagai PIC" : "Masuk"}
            </button>

            {isRegister ? (
              <p className="text-center text-xs leading-relaxed text-slate-500">
                Akun baru memerlukan persetujuan Admin sebelum dapat digunakan.
              </p>
            ) : (
              <p className="flex items-start justify-center gap-1.5 pt-1 text-center text-xs leading-relaxed text-slate-500">
                <AppIcon name="lock" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Sesi Anda tercatat dalam audit trail sistem.
              </p>
            )}
          </form>
        </div>

        <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
          <span>Butuh bantuan masuk? Hubungi Admin TI.</span>
          <span className="tabular-nums">{branding.footer_text}</span>
        </div>
      </main>
    </div>
  );
}
