import { FormEvent, useState } from "react";
import { api, isApiConfigured, setToken } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import type { User } from "../types";

const FEATURES: { icon: IconName; title: string; desc: string }[] = [
  { icon: "shieldCheck", title: "Verifikasi berjenjang", desc: "PIC mengirim tindak lanjut, Auditor memverifikasi, Admin menutup temuan." },
  { icon: "folder", title: "Bukti terpusat", desc: "Seluruh dokumen pendukung tersimpan aman dan mudah ditelusuri." },
  { icon: "history", title: "Jejak audit lengkap", desc: "Setiap perubahan dan diskusi tercatat rapi untuk kebutuhan audit." },
];

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nama, setNama] = useState("");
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

  const inputClass =
    "w-full rounded-xl border border-white/10 bg-black/30 px-4 py-3 text-white placeholder-slate-400 transition-all focus:border-teal-400 focus:outline-none";

  function switchMode() {
    setIsRegister(!isRegister);
    setError(null);
    setSuccess(null);
  }

  return (
    <div
      className="relative flex min-h-screen items-center justify-center overflow-hidden p-4"
      style={{ backgroundImage: "url('/assets/bg-factory.jpg')", backgroundSize: "cover", backgroundPosition: "center" }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-[#071019]/95 via-[#0a111a]/90 to-[#0d2b2b]/90" />
      <div className="absolute -left-24 top-1/4 h-72 w-72 rounded-full bg-teal-500/20 blur-3xl" />
      <div className="absolute -bottom-24 right-0 h-80 w-80 rounded-full bg-emerald-500/10 blur-3xl" />

      <div className="relative z-10 grid w-full max-w-5xl overflow-hidden rounded-3xl border border-white/10 bg-white/[0.02] shadow-2xl lg:grid-cols-2">
        {/* Branding */}
        <div className="hidden flex-col justify-between gap-10 border-r border-white/10 bg-gradient-to-b from-teal-900/40 via-[#0b1a20]/60 to-[#08131a]/80 p-10 lg:flex">
          <div>
            <div className="flex items-center gap-3">
              <img
                src="/assets/logo.png"
                alt="IA-DS"
                className="h-10 w-10 object-contain"
                onError={(e) => { e.currentTarget.style.display = "none"; }}
              />
              <div>
                <div className="text-lg font-bold leading-tight tracking-wide text-white">IA-DS</div>
                <div className="text-[9px] uppercase tracking-[0.25em] text-teal-300/90">Internal Audit</div>
              </div>
            </div>
            <h1 className="mt-10 text-3xl font-bold leading-tight text-white">
              Kendali tindak lanjut audit dalam satu tempat.
            </h1>
            <p className="mt-3 text-sm leading-relaxed text-slate-200">
              Pantau temuan, tindak lanjut PIC, bukti pendukung, dan proses verifikasi secara transparan dan akuntabel.
            </p>
          </div>

          <ul className="space-y-4">
            {FEATURES.map((f) => (
              <li key={f.title} className="flex gap-3">
                <span className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-xl border border-teal-500/30 bg-teal-500/10 text-teal-300">
                  <AppIcon name={f.icon} className="h-[18px] w-[18px]" />
                </span>
                <div>
                  <div className="text-sm font-bold text-white">{f.title}</div>
                  <div className="text-xs leading-relaxed text-slate-300">{f.desc}</div>
                </div>
              </li>
            ))}
          </ul>

          <div className="text-[11px] text-slate-400">© {new Date().getFullYear()} Internal Audit — Downstream. Seluruh aktivitas tercatat.</div>
        </div>

        {/* Form */}
        <div className="p-7 sm:p-10">
          <div className="mb-6 flex items-center gap-3 lg:hidden">
            <img src="/assets/logo.png" alt="IA-DS" className="h-11 w-11 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
            <div>
              <div className="text-lg font-bold text-white">IA-DS</div>
              <div className="text-[10px] uppercase tracking-[0.2em] text-teal-300/80">Internal Audit</div>
            </div>
          </div>

          <h2 className="text-2xl font-bold text-white">{isRegister ? "Daftar Akun PIC" : "Selamat Datang"}</h2>
          <p className="mt-1 text-sm text-slate-300">
            {isRegister ? "Buat akun untuk mengelola tindak lanjut temuan." : "Masuk untuk melanjutkan ke dashboard audit."}
          </p>

          <div className="mt-6 grid grid-cols-2 gap-1 rounded-xl border border-white/10 bg-black/30 p-1">
            <button
              type="button"
              onClick={() => { if (isRegister) switchMode(); }}
              className={`rounded-lg py-2 text-xs font-bold transition-colors ${!isRegister ? "bg-teal-600 text-white" : "text-slate-300 hover:text-white"}`}
            >
              Masuk
            </button>
            <button
              type="button"
              onClick={() => { if (!isRegister) switchMode(); }}
              className={`rounded-lg py-2 text-xs font-bold transition-colors ${isRegister ? "bg-teal-600 text-white" : "text-slate-300 hover:text-white"}`}
            >
              Daftar
            </button>
          </div>

          {!isApiConfigured && (
            <div role="alert" className="mt-4 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200">
              Konfigurasi URL backend (<code>VITE_API_URL</code>) belum diisi. Atur environment variable di Cloudflare Pages sebelum login.
            </div>
          )}
          {error && <div className="mt-4 rounded-xl border border-red-500/50 bg-red-500/10 p-3 text-sm text-red-200">{error}</div>}
          {success && <div className="mt-4 rounded-xl border border-emerald-500/50 bg-emerald-500/10 p-3 text-sm text-emerald-200">{success}</div>}

          <form onSubmit={handleSubmit} className="mt-4 space-y-3.5">
            {isRegister && (
              <input
                type="text"
                required
                maxLength={120}
                placeholder="Nama Lengkap"
                value={nama}
                onChange={(e) => setNama(e.target.value)}
                className={inputClass}
              />
            )}
            <input
              type="email"
              required
              placeholder="Email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className={inputClass}
              autoComplete="email"
            />
            <input
              type="password"
              required
              minLength={isRegister ? 10 : undefined}
              placeholder={isRegister ? "Password (minimal 10 karakter)" : "Password"}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className={inputClass}
              autoComplete={isRegister ? "new-password" : "current-password"}
            />
            <button
              type="submit"
              disabled={loading}
              className="w-full rounded-xl bg-gradient-to-r from-teal-600 to-emerald-600 py-3 font-bold text-white shadow-[0_0_20px_rgba(20,184,166,0.25)] transition-all hover:from-teal-500 hover:to-emerald-500 disabled:opacity-50"
            >
              {loading ? "Memproses..." : isRegister ? "Daftar sebagai PIC" : "Masuk"}
            </button>
            {isRegister && (
              <p className="text-center text-[11px] text-slate-300">
                Akun baru memerlukan persetujuan Admin sebelum dapat digunakan.
              </p>
            )}
          </form>

          <p className="mt-6 text-center text-[11px] text-slate-400">
            Dengan masuk, seluruh aktivitas Anda tercatat dalam audit trail sistem.
          </p>
        </div>
      </div>
    </div>
  );
}
