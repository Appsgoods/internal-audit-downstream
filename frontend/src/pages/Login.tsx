// Halaman login dengan error Bahasa Indonesia
import { useState, useEffect } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api, setToken, setUser } from '../lib/api';

export default function Login() {
  const nav = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);
  const [needsSetup, setNeedsSetup] = useState(false);

  useEffect(() => {
    api('/api/auth/setup-status').then((r: any) => setNeedsSetup(r.needsSetup)).catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(''); setLoading(true);
    try {
      const r: any = await api('/api/auth/login', {
        method: 'POST', body: JSON.stringify({ email, password }),
      });
      
      // SIMPAN TOKEN KE MEMORI BROWSER SETELAH LOGIN
      setToken(r.token); 
      setUser(r.user); 
      
      nav('/dashboard');
    } catch (e: any) {
      setErr(e.message);
    } finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-bold mb-1">Internal Audit - Downstream</h1>
        <p className="text-sm text-slate-500 mb-4">PT. Citra Borneo Utama Tbk</p>
        {needsSetup && (
          <div className="mb-3 p-2 bg-yellow-50 border border-yellow-300 text-yellow-800 text-sm rounded">
            Belum ada akun Admin. <Link to="/setup" className="underline font-medium">Setup dulu</Link>.
          </div>
        )}
        <form onSubmit={submit} className="space-y-3">
          <div>
            <label className="label">Email</label>
            <input type="email" className="input" value={email} onChange={e => setEmail(e.target.value)} required />
          </div>
          <div>
            <label className="label">Password</label>
            <input type="password" className="input" value={password} onChange={e => setPassword(e.target.value)} required />
          </div>
          {err && <div className="text-sm text-red-600">{err}</div>}
          <button type="submit" disabled={loading} className="btn-primary w-full disabled:opacity-50">
            {loading ? 'Memproses...' : 'Masuk'}
          </button>
        </form>
      </div>
    </div>
  );
}
