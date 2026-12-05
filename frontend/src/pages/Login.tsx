import { FormEvent, useState } from "react";
import { api, setToken } from "../lib/api";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [isRegister, setIsRegister] = useState(false);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [nama, setNama] = useState("");
  const [role, setRole] = useState("PIC");
  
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
        await api("/api/auth/register", {
          method: "POST",
          body: JSON.stringify({ nama, email, password, role }),
        });
        setSuccess("Pendaftaran berhasil! Silakan login.");
        setIsRegister(false);
        setPassword("");
      } else {
        const res = await api<{ token: string; user: User }>("/api/auth/login", {
          method: "POST",
          body: JSON.stringify({ email, password }),
        });
        setToken(res.token);
        onLogin(res.user);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Terjadi kesalahan");
    } finally {
      setLoading(false);
    }
  }

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400 transition-all";

  return (
    <div className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden" style={{ backgroundImage: "url('/assets/bg-factory.jpg')", backgroundSize: "cover" }}>
      <div className="absolute inset-0 bg-[#0a111a]/90 z-0"></div>
      <div className="relative z-10 w-full max-w-md animate-fadeIn">
        <div className="glass-panel p-8 rounded-3xl">
          <div className="flex flex-col items-center mb-8">
            <img src="/assets/logo.png" alt="IA-DS" className="w-20 h-20 object-contain mb-2" onError={(e) => { e.currentTarget.style.display = 'none'; }} />
            <h1 className="text-3xl font-black text-white">IA-DS</h1>
          </div>

          {error && <div className="mb-4 bg-red-500/10 border border-red-500/50 text-red-200 p-3 rounded-xl text-sm">{error}</div>}
          {success && <div className="mb-4 bg-emerald-500/10 border border-emerald-500/50 text-emerald-200 p-3 rounded-xl text-sm">{success}</div>}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <>
                <input type="text" required placeholder="Nama Lengkap" value={nama} onChange={(e) => setNama(e.target.value)} className={inputClass} />
                <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputClass} appearance-none`}>
                  <option value="PIC">PIC (Auditee)</option>
                  <option value="Auditor">Internal Auditor</option>
                </select>
              </>
            )}
            <input type="email" required placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} />
            <input type="password" required placeholder="Password" value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} />

            <button type="submit" disabled={loading} className="w-full bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl py-3">
              {loading ? "Memproses..." : (isRegister ? "Daftar Sekarang" : "Masuk")}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button onClick={() => { setIsRegister(!isRegister); setError(null); setSuccess(null); }} className="text-sm text-teal-400 hover:text-teal-300">
              {isRegister ? "Sudah punya akun? Login" : "Belum punya akun? Daftar"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}