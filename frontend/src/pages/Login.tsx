import { FormEvent, useState } from "react";
import { Link } from "react-router-dom";
import { api, setToken } from "../lib/api";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [mode, setMode] = useState<"login" | "register">("login");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [nama, setNama] = useState("");
  const [departemen, setDepartemen] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [registrationMessage, setRegistrationMessage] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setLoading(true);
    
    try {
      const res = await api<{ token: string; user: User }>("/api/auth/login", {
        method: "POST",
        body: JSON.stringify({ email, password }),
      });
      setToken(res.token);
      onLogin(res.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  async function handleRegister(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setRegistrationMessage(null);
    if (password !== confirmPassword) {
      setError("Konfirmasi password tidak sama.");
      return;
    }
    setLoading(true);
    try {
      const response = await api<{ message: string }>("/api/auth/register", {
        method: "POST",
        body: JSON.stringify({ nama, email, password, departemen }),
      });
      setRegistrationMessage(response.message);
      setNama("");
      setPassword("");
      setConfirmPassword("");
      setDepartemen("");
      setMode("login");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pendaftaran gagal");
    } finally {
      setLoading(false);
    }
  }

  function switchMode(nextMode: "login" | "register") {
    setMode(nextMode);
    setError(null);
    setRegistrationMessage(null);
  }

  const inputClass = "w-full rounded-xl border border-white/10 bg-[#09131d]/75 px-4 py-3.5 text-sm text-white placeholder:text-slate-500 transition focus:border-teal-300/70 focus:bg-[#0b1722] focus:outline-none";

  return (
    <main className="relative isolate min-h-screen overflow-hidden bg-[#08121b] text-white">
      <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_68%_45%,rgba(13,148,136,0.12),transparent_38%),linear-gradient(135deg,#08121b_0%,#0b1722_55%,#0a1e27_100%)]" />
      <div className="pointer-events-none absolute -right-36 -top-40 h-[30rem] w-[30rem] rounded-full border border-teal-200/[0.06]" />
      <div className="pointer-events-none absolute -right-20 -top-24 h-[22rem] w-[22rem] rounded-full border border-teal-200/[0.05]" />

      <div className="relative mx-auto grid min-h-screen w-full max-w-[1440px] grid-cols-1 lg:grid-cols-[1.08fr_0.92fr]">
        <section className="relative hidden min-h-screen overflow-hidden border-r border-white/[0.06] lg:flex lg:flex-col lg:justify-between lg:p-12 xl:p-16">
          <div className="absolute inset-0 bg-[url('/assets/bg-factory.jpg')] bg-cover bg-center opacity-[0.18]" />
          <div className="absolute inset-0 bg-gradient-to-br from-[#08121b]/25 via-[#08121b]/75 to-[#08121b]" />
          <div className="absolute inset-0 bg-[linear-gradient(rgba(148,163,184,0.035)_1px,transparent_1px),linear-gradient(90deg,rgba(148,163,184,0.035)_1px,transparent_1px)] bg-[size:56px_56px] [mask-image:linear-gradient(to_bottom,black,transparent_90%)]" />

          <div className="relative flex items-center gap-3">
            <img src="/assets/cbu-logo.png" alt="Citra Borneo Utama" className="h-14 w-14 rounded-full bg-white/90 p-1 object-contain shadow-lg shadow-black/10" />
            <div>
              <div className="text-lg font-bold tracking-[0.08em] text-white">INTERNAL AUDIT</div>
              <div className="text-[10px] font-semibold uppercase tracking-[0.3em] text-emerald-200">DOWNSTREAM</div>
            </div>
          </div>

          <div className="relative max-w-2xl pb-12">
            <div className="mb-5 inline-flex items-center gap-2 rounded-full border border-teal-200/15 bg-teal-200/[0.06] px-3 py-1.5 text-[10px] font-semibold uppercase tracking-[0.2em] text-teal-100/80">
              <span className="h-1.5 w-1.5 rounded-full bg-amber-300 shadow-[0_0_12px_rgba(252,211,77,0.7)]" />
              IA-DS · AUDIT INTELLIGENCE WORKSPACE
            </div>
            <h2 className="max-w-xl text-4xl font-semibold leading-[1.12] tracking-tight text-white xl:text-5xl">
              Driving Accountability.
              <span className="mt-2 block text-emerald-200 italic">Strengthening Oversight.</span>
            </h2>
            <p className="mt-6 max-w-lg text-sm leading-7 text-slate-300/75">
              An integrated platform for managing audit findings and monitoring corrective actions.
            </p>
            <div className="mt-8 h-[2px] w-full max-w-lg bg-gradient-to-r from-amber-400 via-emerald-300/70 to-transparent" />
            <div className="mt-7 grid max-w-lg grid-cols-3 divide-x divide-amber-300/35 text-center text-[11px] font-medium text-slate-200/85">
              <span className="px-2">Audit<br />Transparency</span>
              <span className="px-2">Action<br />Tracking</span>
              <span className="px-2">Accountability</span>
            </div>
          </div>

          <div className="relative flex items-center justify-between border-t border-white/[0.08] pt-5 text-[10px] uppercase tracking-[0.18em] text-slate-500">
            <span>Secure internal access</span>
            <span>V.1 Y7U</span>
          </div>
        </section>

        <section className="flex min-h-screen items-center justify-center px-5 py-10 sm:px-8 lg:px-12">
          <div className="w-full max-w-[430px] animate-fadeIn">
            <div className="mb-8 flex items-center gap-3 lg:hidden">
              <img src="/assets/cbu-logo.png" alt="Citra Borneo Utama" className="h-11 w-11 rounded-full bg-white/90 p-1 object-contain" />
              <div>
                <div className="font-bold tracking-[0.12em] text-white">IA-DS</div>
                <div className="text-[9px] font-semibold uppercase tracking-[0.22em] text-teal-200/70">Downstream</div>
              </div>
            </div>

            <div className="rounded-[1.75rem] border border-white/[0.09] bg-[#101b27]/90 p-6 shadow-[0_28px_90px_rgba(0,0,0,0.38)] backdrop-blur-xl sm:p-9">
              <div className="mb-8">
                <p className="text-[10px] font-semibold uppercase tracking-[0.22em] text-teal-200/75">Ruang kerja internal</p>
                <h1 className="mt-3 text-3xl font-semibold tracking-tight text-white">
                  {mode === "login" ? "Selamat datang kembali" : "Daftar akun"}
                </h1>
                <p className="mt-2 text-sm leading-6 text-slate-400">
                  {mode === "login"
                    ? "Masuk untuk melanjutkan pemantauan audit Anda."
                    : "Akun baru akan aktif setelah disetujui Admin."}
                </p>
              </div>

              {registrationMessage && (
                <div role="status" className="mb-5 rounded-xl border border-emerald-400/20 bg-emerald-400/[0.08] px-4 py-3 text-sm leading-5 text-emerald-100">
                  {registrationMessage}
                </div>
              )}
              {error && (
                <div role="alert" className="mb-5 rounded-xl border border-rose-400/20 bg-rose-400/[0.08] px-4 py-3 text-sm leading-5 text-rose-200">
                  {error}
                </div>
              )}

              <form onSubmit={mode === "login" ? handleSubmit : handleRegister} className="space-y-5">
                {mode === "register" && (
                  <>
                    <div>
                      <label htmlFor="register-name" className="mb-2 block text-xs font-semibold text-slate-300">Nama lengkap</label>
                      <input
                        id="register-name"
                        type="text"
                        autoComplete="name"
                        maxLength={160}
                        required
                        value={nama}
                        onChange={(e) => setNama(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                    <div>
                      <label htmlFor="register-department" className="mb-2 block text-xs font-semibold text-slate-300">Departemen (opsional)</label>
                      <input
                        id="register-department"
                        type="text"
                        autoComplete="organization-title"
                        maxLength={200}
                        value={departemen}
                        onChange={(e) => setDepartemen(e.target.value)}
                        className={inputClass}
                      />
                    </div>
                  </>
                )}
                <div>
                  <label htmlFor="login-email" className="mb-2 block text-xs font-semibold text-slate-300">Email</label>
                  <input
                    id="login-email"
                    type="email"
                    autoComplete={mode === "login" ? "username" : "email"}
                    required
                    placeholder="nama@perusahaan.co.id"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    className={inputClass}
                  />
                </div>

                <div>
                  <div className="mb-2 flex items-center justify-between">
                    <label htmlFor="login-password" className="text-xs font-semibold text-slate-300">Kata sandi</label>
                    <span className="text-[10px] font-medium uppercase tracking-[0.12em] text-slate-500">
                      {mode === "login" ? "Akses terproteksi" : "Minimal 12 karakter"}
                    </span>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete={mode === "login" ? "current-password" : "new-password"}
                      minLength={mode === "register" ? 12 : undefined}
                      required
                      placeholder="Masukkan kata sandi"
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      className={`${inputClass} pr-20`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((visible) => !visible)}
                      aria-label={showPassword ? "Sembunyikan kata sandi" : "Tampilkan kata sandi"}
                      className="absolute inset-y-0 right-3 my-auto h-9 rounded-lg px-2 text-xs font-semibold text-slate-400 transition hover:bg-white/[0.05] hover:text-teal-100"
                    >
                      {showPassword ? "Sembunyikan" : "Tampilkan"}
                    </button>
                  </div>
                </div>
                {mode === "register" && (
                  <div>
                    <label htmlFor="register-confirm-password" className="mb-2 block text-xs font-semibold text-slate-300">Konfirmasi password</label>
                    <input
                      id="register-confirm-password"
                      type={showPassword ? "text" : "password"}
                      autoComplete="new-password"
                      minLength={12}
                      required
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      className={inputClass}
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={loading}
                  className="group flex w-full items-center justify-center gap-2 rounded-xl border border-teal-200/20 bg-teal-300 px-4 py-3.5 text-sm font-bold text-[#06201f] shadow-[0_8px_24px_rgba(20,184,166,0.12)] transition hover:bg-teal-200 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-200 disabled:cursor-wait disabled:opacity-70"
                >
                  {loading ? (
                    <>
                      <span className="h-4 w-4 animate-spin rounded-full border-2 border-[#06201f]/30 border-t-[#06201f]" />
                      Memverifikasi akses…
                    </>
                  ) : (
                    <>
                      {mode === "login" ? "Masuk ke workspace" : "Kirim pendaftaran"}
                      <span aria-hidden="true" className="transition-transform group-hover:translate-x-0.5">→</span>
                    </>
                  )}
                </button>
              </form>
              <p className="mt-5 text-center text-xs text-slate-400">
                {mode === "login" ? "Belum memiliki akun?" : "Sudah memiliki akun?"}{" "}
                <button
                  type="button"
                  onClick={() => switchMode(mode === "login" ? "register" : "login")}
                  className="font-semibold text-teal-200 hover:text-white"
                >
                  {mode === "login" ? "Daftar di sini" : "Masuk"}
                </button>
              </p>
              {mode === "login" && (
                <p className="mt-3 text-center text-xs">
                  <Link to="/forgot-password" className="font-semibold text-teal-200 hover:text-white">
                    Lupa password?
                  </Link>
                </p>
              )}
              <p className="mt-7 border-t border-white/[0.07] pt-5 text-center text-[10px] font-medium tracking-[0.16em] text-slate-500">
                V.1 Y7U IA-Downstream
              </p>
            </div>

            <p className="mt-5 text-center text-[11px] text-slate-500">Akses hanya untuk pengguna internal yang terdaftar.</p>
          </div>
        </section>
      </div>
      </main>
  );
}