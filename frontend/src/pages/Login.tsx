import { FormEvent, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { Link } from "react-router-dom";
import { api, isApiConfigured, setToken } from "../lib/api";
import AppIcon, { Spinner, type IconName } from "../components/icons";
import type { User } from "../types";

const FEATURES: { icon: IconName; title: string; desc: string }[] = [
  { icon: "shieldCheck", title: "Verifikasi berjenjang", desc: "PIC mengirim tindak lanjut, Auditor memverifikasi, Admin menutup temuan." },
  { icon: "folder", title: "Bukti terpusat", desc: "Seluruh dokumen pendukung tersimpan aman dan mudah ditelusuri." },
  { icon: "history", title: "Jejak audit lengkap", desc: "Setiap perubahan dan diskusi tercatat rapi untuk kebutuhan audit." },
];

function BrandMark() {
  const [logoError, setLogoError] = useState(false);
  return (
    <div className="flex items-center gap-3">
      {logoError ? (
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-teal-400/40 bg-teal-400/10 text-sm font-bold text-teal-300" aria-hidden="true">IA</div>
      ) : (
        <img
          src="/assets/logo.png"
          alt=""
          className="h-11 w-11 shrink-0 object-contain"
          onError={() => setLogoError(true)}
        />
      )}
      <div>
        <div className="text-lg font-bold leading-tight tracking-wide text-white">IA-DS</div>
        <div className="text-xs font-bold uppercase tracking-[0.22em] text-teal-300">Internal Audit</div>
      </div>
    </div>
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
        if (!res.token || !res.user) {
          throw new Error("Respons login dari server tidak valid");
        }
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

  // Navigasi tab mengikuti pola ARIA: panah kiri/kanan berpindah & memfokuskan tab tujuan.
  function onTabsKeyDown(e: ReactKeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
    e.preventDefault();
    const toRegister = !isRegister;
    selectMode(toRegister);
    (toRegister ? registerTabRef : loginTabRef).current?.focus();
  }

  const tabClass = (active: boolean) =>
    `min-h-[44px] rounded-lg text-sm font-bold transition-colors ${
      active ? "bg-teal-400 text-ink" : "text-slate-300 hover:text-white"
    }`;

  return (
    <div className="min-h-screen bg-app lg:grid lg:grid-cols-[54%_46%]">
      {/* Panel brand — hanya desktop; di mobile brand tampil ringkas di atas form */}
      <aside className="relative hidden overflow-x-hidden overflow-y-auto lg:block">
        <img
          src="/assets/bg-factory.jpg"
          alt=""
          className="absolute inset-0 h-full w-full object-cover"
        />
        <div className="absolute inset-0 bg-gradient-to-t from-deep via-deep/80 to-deep/60" />
        <div className="relative z-10 flex min-h-full flex-col justify-between p-10 xl:p-14">
          <div className="flex items-center justify-between gap-4">
            <BrandMark />
            <span className="rounded-full border border-white/20 bg-black/30 px-3 py-1 text-xs font-bold uppercase tracking-[0.18em] text-slate-100">
              Internal Use
            </span>
          </div>

          <div>
            <h1 className="max-w-xl text-4xl font-bold leading-[1.15] text-white xl:text-5xl">
              Kendali tindak lanjut audit dalam satu tempat.
            </h1>
            <p className="mt-4 max-w-lg text-base leading-relaxed text-slate-200">
              Pantau temuan, tindak lanjut PIC, bukti pendukung, dan proses verifikasi secara transparan dan akuntabel.
            </p>

            <ul className="mt-10 space-y-5">
              {FEATURES.map((f) => (
                <li key={f.title} className="flex max-w-lg gap-4">
                  <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-white/15 bg-white/10 text-teal-200 backdrop-blur-sm">
                    <AppIcon name={f.icon} className="h-5 w-5" />
                  </span>
                  <div>
                    <div className="text-sm font-bold text-white">{f.title}</div>
                    <div className="mt-0.5 text-sm leading-relaxed text-slate-300">{f.desc}</div>
                  </div>
                </li>
              ))}
            </ul>

            <p className="mt-12 border-t border-white/10 pt-5 text-xs text-slate-300">
              © {new Date().getFullYear()} Internal Audit — Downstream. Seluruh aktivitas tercatat dalam audit trail sistem.
            </p>
          </div>
        </div>
      </aside>

      {/* Panel form — latar solid, kontras terjaga */}
      <main className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-10">
        <div className="w-full max-w-[420px]">
          <div className="relative overflow-hidden rounded-2xl border border-white/10 lg:hidden">
            <img src="/assets/bg-factory.jpg" alt="" className="absolute inset-0 h-full w-full object-cover" />
            <div className="absolute inset-0 bg-gradient-to-t from-deep via-deep/85 to-deep/60" />
            <div className="relative p-5">
              <BrandMark />
              <p className="mt-4 text-sm leading-relaxed text-slate-200">
                Kendali tindak lanjut audit dalam satu tempat — pantau temuan, action plan, dan verifikasi.
              </p>
            </div>
          </div>

          <h2 className="mt-8 text-[28px] font-bold leading-tight text-white">
            {isRegister ? "Daftar Akun PIC" : "Selamat Datang"}
          </h2>
          <p className="mt-2 text-sm leading-relaxed text-slate-300">
            {isRegister
              ? "Buat akun untuk mengelola tindak lanjut temuan yang ditugaskan kepada Anda."
              : "Masuk untuk melanjutkan ke dashboard audit."}
          </p>

          <div className="mt-7 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/40 p-1" role="tablist" aria-label="Mode formulir" onKeyDown={onTabsKeyDown}>
            <button
              ref={loginTabRef}
              id="login-tab"
              type="button"
              role="tab"
              aria-selected={!isRegister}
              aria-controls="login-form-panel"
              tabIndex={!isRegister ? 0 : -1}
              onClick={() => selectMode(false)}
              className={tabClass(!isRegister)}
            >
              Masuk
            </button>
            <button
              ref={registerTabRef}
              id="register-tab"
              type="button"
              role="tab"
              aria-selected={isRegister}
              aria-controls="login-form-panel"
              tabIndex={isRegister ? 0 : -1}
              onClick={() => selectMode(true)}
              className={tabClass(isRegister)}
            >
              Daftar
            </button>
          </div>

          {!isApiConfigured && (
            <div role="alert" className="mt-4 rounded-xl border border-red-400/40 bg-red-400/10 p-3.5 text-sm leading-relaxed text-red-100">
              Konfigurasi URL backend (<code className="font-semibold">VITE_API_URL</code>) belum diisi. Atur environment variable di Cloudflare Pages sebelum login.
            </div>
          )}
          {error && (
            <div role="alert" className="mt-4 rounded-xl border border-red-400/40 bg-red-400/10 p-3.5 text-sm leading-relaxed text-red-100">
              {error}
            </div>
          )}
          {success && (
            <div role="status" className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3.5 text-sm leading-relaxed text-emerald-100">
              {success}
            </div>
          )}

          <form id="login-form-panel" role="tabpanel" aria-labelledby={isRegister ? "register-tab" : "login-tab"} onSubmit={handleSubmit} className="mt-6 space-y-4">
            {isRegister && (
              <div>
                <label htmlFor="login-nama" className="field-label">Nama Lengkap</label>
                <input
                  id="login-nama"
                  type="text"
                  required
                  maxLength={120}
                  placeholder="Nama sesuai identitas perusahaan"
                  value={nama}
                  onChange={(e) => setNama(e.target.value)}
                  className="field"
                  autoComplete="name"
                />
              </div>
            )}

            <div>
              <label htmlFor="login-email" className="field-label">Email</label>
              <input
                id="login-email"
                type="email"
                required
                placeholder="email@perusahaan.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="field"
                autoComplete="email"
              />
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
                  className="absolute inset-y-0 right-0 flex w-12 items-center justify-center rounded-r-xl text-slate-300 transition-colors hover:text-white"
                >
                  <AppIcon name={showPassword ? "eyeOff" : "eye"} className="h-5 w-5" />
                </button>
              </div>
            </div>

            <button type="submit" disabled={loading} className="btn-primary min-h-[48px] w-full text-base">
              {loading && <Spinner className="h-5 w-5" />}
              {loading ? "Memproses…" : isRegister ? "Daftar sebagai PIC" : "Masuk"}
            </button>

            {!isRegister && (
              <div className="text-center">
                <Link to="/forgot-password" className="inline-flex min-h-[44px] items-center text-sm font-bold text-teal-300 transition-colors hover:text-teal-200 hover:underline">
                  Lupa password?
                </Link>
              </div>
            )}

            {isRegister ? (
              <p className="text-center text-xs leading-relaxed text-slate-400">
                Akun baru memerlukan persetujuan Admin sebelum dapat digunakan.
              </p>
            ) : (
              <p className="flex items-start justify-center gap-1.5 pt-1 text-center text-xs leading-relaxed text-slate-400">
                <AppIcon name="lock" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                Sesi Anda tercatat dalam audit trail sistem.
              </p>
            )}
          </form>

          <div className="mt-10 flex flex-wrap items-center justify-between gap-2 border-t border-white/[0.06] pt-5 text-xs text-slate-400">
            <span>Butuh bantuan masuk? Hubungi Admin TI.</span>
            <span className="tabular-nums">IA-DS v1.0.0 · Edisi 2026 · Dibuat oleh Y7U</span>
          </div>
        </div>
      </main>
    </div>
  );
}
