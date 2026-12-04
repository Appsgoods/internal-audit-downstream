import { FormEvent, useState } from "react";
import { api, setToken } from "../lib/api";
import type { User } from "../types";

export default function Login({ onLogin }: { onLogin: (u: User) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError(err instanceof Error ? err.message : "Gagal login");
    } finally {
      setLoading(false);
    }
  }

  return (
    <div 
      className="min-h-screen flex items-center justify-center p-4 relative overflow-hidden"
      style={{
        backgroundImage: "url('/assets/bg-factory.jpg')",
        backgroundSize: "cover",
        backgroundPosition: "center"
      }}
    >
      {/* Overlay Gelap Sinematik */}
      <div className="absolute inset-0 bg-gradient-to-br from-[#0a111a]/95 via-[#0a111a]/80 to-transparent z-0"></div>

      {/* Form Login Kaca */}
      <div className="relative z-10 w-full max-w-md animate-fadeIn">
        <div className="glass-panel p-8 md:p-10 rounded-3xl">
          
          <div className="flex flex-col items-center mb-10">
            <div className="w-24 h-24 mb-4 relative">
              <div className="absolute inset-0 bg-teal-500 blur-2xl opacity-40 rounded-full"></div>
              <img 
                src="/assets/logo.png" 
                alt="IA-DS Logo" 
                className="w-full h-full object-contain relative z-10 drop-shadow-2xl" 
              />
            </div>
            <h1 className="text-3xl font-black text-white tracking-tight">IA-DS</h1>
            <p className="text-teal-400 font-semibold text-sm mt-1 uppercase tracking-widest">Internal Audit Downstream</p>
          </div>

          {error && (
            <div className="mb-6 bg-red-500/10 border border-red-500/50 text-red-200 p-3 rounded-xl text-sm text-center backdrop-blur-md">
              {error}
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-5">
            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">Email Perusahaan</label>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400 transition-all"
                placeholder="admin@citraborneoutama.co.id"
              />
            </div>
            <div>
              <label className="block text-xs font-bold text-slate-300 uppercase tracking-wider mb-2">Password</label>
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400 focus:ring-1 focus:ring-teal-400 transition-all"
                placeholder="••••••••"
              />
            </div>
            <button
              type="submit"
              disabled={loading}
              className="w-full mt-2 bg-gradient-to-r from-teal-500 to-emerald-600 hover:from-teal-400 hover:to-emerald-500 text-white font-bold rounded-xl py-3.5 shadow-[0_0_20px_rgba(20,184,166,0.3)] hover:shadow-[0_0_30px_rgba(20,184,166,0.5)] transition-all duration-300 disabled:opacity-50"
            >
              {loading ? "Mengautentikasi..." : "Masuk ke Sistem"}
            </button>
          </form>
          
          <div className="mt-8 text-center text-xs text-slate-500">
            &copy; 2026 PT. Citra Borneo Utama Tbk.<br/>All Rights Reserved.
          </div>
        </div>
      </div>
    </div>
  );
}
