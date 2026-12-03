// Setup Admin pertama — hanya jalan sekali saat DB kosong
import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { api } from '../lib/api';

export default function Setup() {
  const nav = useNavigate();
  const [nama, setNama] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setLoading(true);
    try {
      await api('/api/auth/setup', { method: 'POST', body: JSON.stringify({ nama, email, password }) });
      alert('Admin berhasil dibuat. Silakan login.');
      nav('/login');
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="card w-full max-w-sm">
        <h1 className="text-xl font-bold mb-1">Setup Admin Pertama</h1>
        <p className="text-sm text-slate-500 mb-4">Hanya bisa dijalankan saat database kosong.</p>
        <form onSubmit={submit} className="space-y-3">
          <div><label className="label">Nama</label>
            <input className="input" value={nama} onChange={e => setNama(e.target.value)} required /></div>
          <div><label className="label">Email</label>
            <input type="email" className="input" value={email} onChange={e => setEmail(e.target.value)} required /></div>
          <div><label className="label">Password (min 8 karakter)</label>
            <input type="password" className="input" value={password} onChange={e => setPassword(e.target.value)} required /></div>
          {err && <div className="text-sm text-red-600">{err}</div>}
          <button type="submit" disabled={loading} className="btn-primary w-full disabled:opacity-50">
            {loading ? 'Memproses...' : 'Buat Admin'}
          </button>
        </form>
      </div>
    </div>
  );
}
