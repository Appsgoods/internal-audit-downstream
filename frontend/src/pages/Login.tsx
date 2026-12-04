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

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400 transition-all";

  return (
    <div 
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      style={{ backgroundImage: "url('/assets/bg-factory.jpg')", backgroundSize: "cover", backgroundPosition: "center" }}
    >
      <div className="absolute inset-0 bg-gradient-to-br from-[#0a111a]/95 via-[#0a111a]/80 to-transparent z-0"></div>

      <div className="relative z-10 w-full max-w-md animate-fadeIn">
        <div className="glass-panel p-8 md:p-10 rounded-3xl">
          
          <div className="flex flex-col items-center mb-8">
            <div className="w-24 h-24 mb-4 relative">
              <div className="absolute inset-0 bg-teal-500 blur-2xl opacity-40 rounded-full"></div>
              <img 
  src="/assets/logo.png" 
  alt="Logo" 
  className="w-24 h-24 object-contain"
  onError={(e) => {
    // Jika gambar gagal load, tampilkan teks IA-DS sebagai gantinya
    e.currentTarget.style.display = 'none';
    e.currentTarget.parentElement!.innerHTML = '<div class="text-4xl font-black text-teal-400">IA</div>';
  }}
/>
            </div>
            <h1 className="text-3xl font-black text-white tracking-tight">IA-DS</h1>
            <p className="text-teal-400 font-semibold text-sm mt-1 uppercase tracking-widest">Internal Audit Downstream</p>
          </div>

          {error && <div className="mb-4 bg-red-500/10 border border-red-500/50 text-red-200 p-3 rounded-xl text-sm text-center">{error}</div>}
          {success && <div className="mb-4 bg-emerald-500/10 border border-emerald-500/50 text-emerald-200 p-3 rounded-xl text-sm text-center">{success}</div>}

          <form onSubmit={handleSubmit} className="space-y-4">
            {isRegister && (
              <>
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Nama Lengkap</label>
                  <input type="text" required value={nama} onChange={(e) => setNama(e.target.value)} className={inputClass} placeholder="Nama Anda" />
                </div>
                <div>
                  <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Daftar Sebagai</label>
                  <select value={role} onChange={(e) => setRole(e.target.value)} className={`${inputClass} appearance-none`}>
                    <option value="PIC">PIC (Auditee)</option>
                    <option value="Auditor">Internal Auditor</option>
                  </select>
                </div>
              </>
            )}

            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Email Perusahaan</label>
              <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className={inputClass} placeholder="email@citraborneoutama.co.id" />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-1">Password</label>
              <input type="password" required value={password} onChange={(e) => setPassword(e.target.value)} className={inputClass} placeholder="••••••••" />
            </div>

            <button type="submit" disabled={loading} className="w-full mt-2 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-white font-bold rounded-xl py-3.5 shadow-[0_0_20px_rgba(20,184,166,0.3)] transition-all">
              {loading ? "Memproses..." : (isRegister ? "Daftar Sekarang" : "Masuk ke Sistem")}
            </button>
          </form>

          <div className="mt-6 text-center">
            <button 
              onClick={() => { setIsRegister(!isRegister); setError(null); }} 
              className="text-sm text-teal-400 hover:text-teal-300 transition-colors"
            >
              {isRegister ? "Sudah punya akun? Login di sini" : "Belum punya akun? Daftar di sini"}
            </button>
          </div>
          
          <div className="mt-8 text-center text-xs text-slate-500 border-t border-white/10 pt-4">
            &copy; 2026 PT. Citra Borneo Utama Tbk.
          </div>
        </div>
      </div>
    </div>
  );
}
