import { FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";

export default function PasswordReset() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get("token") || "";
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setError(null);
    setMessage(null);
    if (password !== confirmation) {
      setError("Konfirmasi password tidak sama.");
      return;
    }
    setLoading(true);
    try {
      const response = await api<{ message: string }>("/api/auth/password/reset", {
        method: "POST",
        body: JSON.stringify({ token, password }),
      });
      setMessage(response.message);
      setPassword("");
      setConfirmation("");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Password gagal diperbarui.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#08121b] px-5 py-10 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(13,148,136,0.12),transparent_38%),linear-gradient(135deg,#08121b_0%,#0b1722_55%,#0a1e27_100%)]" />
      <section className="relative w-full max-w-md rounded-[1.75rem] border border-white/[0.09] bg-[#101b27]/90 p-7 shadow-[0_28px_90px_rgba(0,0,0,0.38)] sm:p-9">
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-200/75">Pemulihan akses IA-DS</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Atur password baru</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">Gunakan password minimal 12 karakter. Tautan berlaku satu kali selama 60 menit.</p>
        {message && <div role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.08] px-4 py-3 text-sm text-emerald-100">{message}</div>}
        {error && <div role="alert" className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-4 py-3 text-sm text-rose-200">{error}</div>}
        {!token ? (
          <p role="alert" className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-4 py-3 text-sm text-rose-200">
            Tautan reset tidak valid. Minta tautan baru dari halaman lupa password.
          </p>
        ) : !message && (
          <form onSubmit={submit} className="mt-6 space-y-4">
            <div>
              <label htmlFor="new-password" className="mb-2 block text-xs font-semibold text-slate-300">Password baru</label>
              <input
                id="new-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={72}
                required
                value={password}
                onChange={(event) => setPassword(event.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#09131d]/75 px-4 py-3.5 text-sm text-white focus:border-teal-300/70 focus:outline-none"
              />
            </div>
            <div>
              <label htmlFor="confirm-password" className="mb-2 block text-xs font-semibold text-slate-300">Konfirmasi password</label>
              <input
                id="confirm-password"
                type="password"
                autoComplete="new-password"
                minLength={12}
                maxLength={72}
                required
                value={confirmation}
                onChange={(event) => setConfirmation(event.target.value)}
                className="w-full rounded-xl border border-white/10 bg-[#09131d]/75 px-4 py-3.5 text-sm text-white focus:border-teal-300/70 focus:outline-none"
              />
            </div>
            <button type="submit" disabled={loading} className="w-full rounded-xl bg-teal-300 px-4 py-3.5 text-sm font-bold text-[#06201f] transition hover:bg-teal-200 disabled:opacity-60">
              {loading ? "Menyimpan password…" : "Simpan password baru"}
            </button>
          </form>
        )}
        {message ? (
          <Link to="/login" className="mt-5 block text-center text-sm font-semibold text-teal-200 hover:text-white">Kembali ke login</Link>
        ) : (
          <Link to="/forgot-password" className="mt-5 block text-center text-sm font-semibold text-teal-200 hover:text-white">Minta tautan baru</Link>
        )}
      </section>
    </main>
  );
}
