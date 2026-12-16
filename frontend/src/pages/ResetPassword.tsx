import { FormEvent, useState } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { Spinner } from "../components/icons";

export default function ResetPassword() {
  const location = useLocation();
  const isResetMode = location.pathname.startsWith("/reset-password");
  const [searchParams] = useSearchParams();
  const [email, setEmail] = useState("");
  const [token, setToken] = useState(() => searchParams.get("token") || "");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  async function submitForgot(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setLoading(true);
    try {
      const res = await api<{ message?: string }>("/api/auth/forgot-password", {
        method: "POST",
        body: JSON.stringify({ email: email.trim().toLowerCase() }),
      });
      setSuccess(res.message || "Jika email terdaftar dan akun aktif, token reset telah dibuat. Minta tautan resminya kepada Admin TI (Super Admin).");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  async function submitReset(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    if (newPassword.length < 10) { setError("Password baru minimal 10 karakter."); return; }
    if (newPassword !== confirmPassword) { setError("Konfirmasi password tidak sama dengan password baru."); return; }
    setLoading(true);
    try {
      const res = await api<{ message?: string }>("/api/auth/reset-password", {
        method: "POST",
        body: JSON.stringify({ token: token.trim(), new_password: newPassword }),
      });
      setSuccess(res.message || "Password berhasil diatur ulang. Silakan login dengan password baru.");
      setNewPassword("");
      setConfirmPassword("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="bg-app flex min-h-screen items-center justify-center p-4">
      <div className="glass-panel w-full max-w-md rounded-3xl p-7 sm:p-8">
        <div className="mb-6 flex items-center gap-3">
          <img src="/assets/logo.png" alt="" className="h-11 w-11 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
          <div>
            <div className="text-lg font-bold leading-tight text-white">IA-DS</div>
            <div className="text-xs font-bold uppercase tracking-[0.22em] text-teal-300">Internal Audit</div>
          </div>
        </div>

        <h1 className="text-2xl font-bold text-white">{isResetMode ? "Atur Ulang Password" : "Lupa Password"}</h1>
        <p className="mt-2 text-sm leading-relaxed text-slate-400">
          {isResetMode
            ? "Masukkan password baru Anda. Tautan ini hanya berlaku satu kali dan berakhir dalam 1 jam."
            : "Masukkan email akun Anda. Bila akun aktif ditemukan, token reset akan dibuat — tautan resminya diberikan Super Admin melalui Pengaturan Admin."}
        </p>

        {error && <div role="alert" className="mt-4 rounded-xl border border-red-400/40 bg-red-400/10 p-3.5 text-sm leading-relaxed text-red-100">{error}</div>}
        {success && (
          <div role="status" className="mt-4 rounded-xl border border-emerald-400/40 bg-emerald-400/10 p-3.5 text-sm leading-relaxed text-emerald-100">
            {success}
            <div className="mt-3">
              <Link to="/login" className="inline-flex min-h-[44px] items-center font-bold text-teal-200 hover:underline">Kembali ke halaman masuk</Link>
            </div>
          </div>
        )}

        {!success && (isResetMode ? (
          <form onSubmit={submitReset} className="mt-5 space-y-4">
            <div>
              <label htmlFor="reset-token" className="field-label">Token Reset</label>
              <input id="reset-token" required value={token} onChange={(e) => setToken(e.target.value)} className="field font-mono text-xs" autoComplete="off" placeholder="Token dari tautan reset" />
            </div>
            <div>
              <label htmlFor="reset-new" className="field-label">Password Baru (minimal 10 karakter)</label>
              <input id="reset-new" required type="password" minLength={10} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="field" autoComplete="new-password" placeholder="Minimal 10 karakter" />
            </div>
            <div>
              <label htmlFor="reset-confirm" className="field-label">Konfirmasi Password Baru</label>
              <input id="reset-confirm" required type="password" minLength={10} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="field" autoComplete="new-password" placeholder="Ulangi password baru" />
            </div>
            <button type="submit" disabled={loading} className="btn-primary min-h-[48px] w-full text-base">
              {loading && <Spinner className="h-5 w-5" />}
              {loading ? "Memproses…" : "Simpan Password Baru"}
            </button>
          </form>
        ) : (
          <form onSubmit={submitForgot} className="mt-5 space-y-4">
            <div>
              <label htmlFor="forgot-email" className="field-label">Email Akun</label>
              <input id="forgot-email" required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="field" autoComplete="email" placeholder="email@perusahaan.com" />
            </div>
            <button type="submit" disabled={loading} className="btn-primary min-h-[48px] w-full text-base">
              {loading && <Spinner className="h-5 w-5" />}
              {loading ? "Memproses…" : "Buat Token Reset"}
            </button>
          </form>
        ))}

        <p className="mt-6 flex items-center justify-between border-t border-white/[0.06] pt-4 text-xs text-slate-400">
          <Link to="/login" className="inline-flex min-h-[44px] items-center gap-1 font-bold text-teal-300 hover:underline">
            <AppIcon name="arrowRight" className="h-4 w-4 rotate-180" /> Kembali masuk
          </Link>
          <span className="tabular-nums">IA-DS v1.0.0 · Dibuat oleh Y7U</span>
        </p>
      </div>
    </div>
  );
}
