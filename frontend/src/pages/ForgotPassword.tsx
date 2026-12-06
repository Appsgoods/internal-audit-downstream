import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";

export default function ForgotPassword() {
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setLoading(true);
    setMessage(null);
    setError(null);
    try {
      const response = await api<{ message: string }>("/api/auth/password/forgot", {
        method: "POST",
        body: JSON.stringify({ email }),
      });
      setMessage(response.message);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Permintaan reset password gagal.");
    } finally {
      setLoading(false);
    }
  }

  return (
    <main className="relative flex min-h-screen items-center justify-center overflow-hidden bg-[#08121b] px-5 py-10 text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_50%_45%,rgba(13,148,136,0.12),transparent_38%),linear-gradient(135deg,#08121b_0%,#0b1722_55%,#0a1e27_100%)]" />
      <section className="relative w-full max-w-md rounded-[1.75rem] border border-white/[0.09] bg-[#101b27]/90 p-7 shadow-[0_28px_90px_rgba(0,0,0,0.38)] sm:p-9">
        <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-200/75">Pemulihan akses IA-DS</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight">Lupa password?</h1>
        <p className="mt-2 text-sm leading-6 text-slate-400">
          Masukkan email akun. Jika akun aktif terdaftar, kami akan mengirim tautan reset ke email tersebut.
        </p>
        {message && <div role="status" className="mt-5 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.08] px-4 py-3 text-sm text-emerald-100">{message}</div>}
        {error && <div role="alert" className="mt-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-4 py-3 text-sm text-rose-200">{error}</div>}
        <form onSubmit={submit} className="mt-6 space-y-4">
          <label htmlFor="reset-email" className="block text-xs font-semibold text-slate-300">Email akun</label>
          <input
            id="reset-email"
            type="email"
            autoComplete="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="nama@perusahaan.co.id"
            className="w-full rounded-xl border border-white/10 bg-[#09131d]/75 px-4 py-3.5 text-sm text-white placeholder:text-slate-500 focus:border-teal-300/70 focus:outline-none"
          />
          <button
            type="submit"
            disabled={loading}
            className="w-full rounded-xl bg-teal-300 px-4 py-3.5 text-sm font-bold text-[#06201f] transition hover:bg-teal-200 disabled:opacity-60"
          >
            {loading ? "Mengirim permintaan…" : "Kirim tautan reset"}
          </button>
        </form>
        <Link to="/login" className="mt-5 block text-center text-sm font-semibold text-teal-200 hover:text-white">
          Kembali ke login
        </Link>
      </section>
    </main>
  );
}
