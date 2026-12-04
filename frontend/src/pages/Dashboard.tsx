// Dashboard — tampilan beda untuk Admin/Auditor vs PIC
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/Header';
import StorageBar from '../components/StorageBar';
import { api, getUser } from '../lib/api';

type Stats = {
  total: number; open: number; in_progress: number;
  menunggu_verifikasi: number; perlu_perbaikan: number; closed: number;
};

export default function Dashboard() {
  const user = getUser();
  const [stats, setStats] = useState<Stats | null>(null);
  const [err, setErr] = useState('');

  const load = () => {
    api<Stats>('/api/dashboard').then(setStats).catch(e => setErr(e.message));
  };
  useEffect(load, []);

  const cards = stats ? [
    { label: 'Total Temuan', val: stats.total, color: 'bg-slate-100' },
    { label: 'Open', val: stats.open, color: 'bg-blue-50' },
    { label: 'In Progress', val: stats.in_progress, color: 'bg-yellow-50' },
    { label: 'Menunggu Verifikasi', val: stats.menunggu_verifikasi, color: 'bg-orange-50' },
    { label: 'Perlu Perbaikan', val: stats.perlu_perbaikan, color: 'bg-red-50' },
    { label: 'Closed', val: stats.closed, color: 'bg-green-50' },
  ] : [];

  return (
    <div>
      <Header />
      <main className="max-w-6xl mx-auto p-4 space-y-4">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-bold">Dashboard</h1>
          <div className="text-sm text-slate-600">Selamat datang, {user?.nama} ({user?.role})</div>
        </div>

        {err && <div className="card text-red-600 font-bold">Error: {err}</div>}

        <div className="grid grid-cols-2 md:grid-cols-3 gap-3">
          {cards.map(c => (
            <div key={c.label} className={`card ${c.color}`}>
              <div className="text-sm text-slate-600">{c.label}</div>
              <div className="text-3xl font-bold">{c.val}</div>
            </div>
          ))}
        </div>

        {(user?.role === 'Admin' || user?.role === 'Auditor') && (
          <div className="grid md:grid-cols-2 gap-3">
            <StorageBar />
            <div className="card">
              <div className="text-sm font-medium mb-2">Aksi Cepat</div>
              <div className="flex flex-wrap gap-2">
                <Link to="/findings/new" className="btn-primary">+ Buat Temuan</Link>
                <Link to="/findings" className="btn-secondary">Lihat Semua Temuan</Link>
                {user?.role === 'Admin' && <Link to="/admin" className="btn-secondary">Kelola User</Link>}
              </div>
            </div>
          </div>
        )}

        {user?.role === 'PIC' && (
          <div className="card">
            <div className="text-sm text-slate-600">
              Anda hanya bisa melihat dan mengerjakan temuan milik Anda.
            </div>
            <Link to="/findings" className="btn-primary inline-block mt-2">Lihat Temuan Saya</Link>
          </div>
        )}
      </main>
    </div>
  );
}
