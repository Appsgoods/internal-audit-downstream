// Daftar temuan dengan search, filter, dan pagination
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import Header from '../components/Header';
import { api, getUser } from '../lib/api';

type Item = {
  id: string; nomor: string; judul: string; prioritas: string;
  status: string; created_at: string;
  pic_list: { id: string; nama: string; target: string }[];
};

const STATUS_OPTS = ['', 'Open', 'In Progress', 'Menunggu Verifikasi', 'Perlu Perbaikan', 'Closed'];
const PRIO_OPTS = ['', 'Tinggi', 'Sedang', 'Rendah'];

const prioColor = (p: string) =>
  p === 'Tinggi' ? 'bg-red-100 text-red-700' :
  p === 'Sedang' ? 'bg-yellow-100 text-yellow-800' :
  'bg-green-100 text-green-700';

export default function FindingsList() {
  const user = getUser();
  const [items, setItems] = useState<Item[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(0);
  const [total, setTotal] = useState(0);
  const [search, setSearch] = useState('');
  const [status, setStatus] = useState('');
  const [prioritas, setPrioritas] = useState('');
  const [err, setErr] = useState('');
  const [loading, setLoading] = useState(false);

  const load = () => {
    setLoading(true); setErr('');
    const p = new URLSearchParams({
      page: String(page), limit: '20',
      ...(search ? { search } : {}),
      ...(status ? { status } : {}),
      ...(prioritas ? { prioritas } : {}),
    });
    api<any>(`/api/findings?${p}`).then(r => {
      setItems(r.data); setTotal(r.pagination.total);
      setTotalPages(r.pagination.totalPages);
    }).catch(e => setErr(e.message))
      .finally(() => setLoading(false));
  };

  useEffect(load, [page, status, prioritas]);

  const applySearch = (e: React.FormEvent) => { e.preventDefault(); setPage(1); load(); };

  return (
    <div>
      <Header />
      <main className="max-w-6xl mx-auto p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-bold">Daftar Temuan</h1>
          {['Admin', 'Auditor'].includes(user?.role) && (
            <Link to="/findings/new" className="btn-primary">+ Buat Temuan</Link>
          )}
        </div>

        <div className="card">
          <form onSubmit={applySearch} className="grid grid-cols-1 sm:grid-cols-4 gap-2">
            <input className="input" placeholder="Cari judul / nomor..." value={search}
              onChange={e => setSearch(e.target.value)} />
            <select className="input" value={status} onChange={e => { setStatus(e.target.value); setPage(1); }}>
              {STATUS_OPTS.map(s => <option key={s} value={s}>{s || 'Semua Status'}</option>)}
            </select>
            <select className="input" value={prioritas} onChange={e => { setPrioritas(e.target.value); setPage(1); }}>
              {PRIO_OPTS.map(s => <option key={s} value={s}>{s || 'Semua Prioritas'}</option>)}
            </select>
            <button type="submit" className="btn-primary">Cari</button>
          </form>
        </div>

        {err && <div className="card text-red-600">{err}</div>}
        {loading && <div className="card text-slate-500">Memuat...</div>}

        {!loading && items.length === 0 && (
          <div className="card text-center py-10">
            <div className="text-slate-500 mb-2">Belum ada temuan, silakan tambah temuan baru</div>
            {['Admin', 'Auditor'].includes(user?.role) && (
              <Link to="/findings/new" className="btn-primary inline-block">+ Buat Temuan</Link>
            )}
          </div>
        )}

        {!loading && items.length > 0 && (
          <>
            <div className="text-sm text-slate-500">Total: {total}</div>
            <div className="space-y-2">
              {items.map(it => (
                <Link key={it.id} to={`/findings/${it.id}`} className="card block hover:bg-slate-50">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex-1">
                      <div className="text-xs text-slate-500">{it.nomor}</div>
                      <div className="font-medium">{it.judul}</div>
                      <div className="text-xs text-slate-600 mt-1">
                        PIC: {it.pic_list.map(p => p.nama).join(', ') || '-'} •
                        Target: {it.pic_list[0]?.target || '-'}
                      </div>
                    </div>
                    <div className="flex flex-col items-end gap-1">
                      <span className={`text-xs px-2 py-1 rounded ${prioColor(it.prioritas)}`}>{it.prioritas}</span>
                      <span className="text-xs px-2 py-1 rounded bg-slate-100">{it.status}</span>
                    </div>
                  </div>
                </Link>
              ))}
            </div>
            {totalPages > 1 && (
              <div className="flex items-center justify-center gap-2 pt-2">
                <button disabled={page <= 1} onClick={() => setPage(p => p - 1)}
                  className="btn-secondary disabled:opacity-50">Sebelumnya</button>
                <span className="text-sm">Halaman {page} dari {totalPages}</span>
                <button disabled={page >= totalPages} onClick={() => setPage(p => p + 1)}
                  className="btn-secondary disabled:opacity-50">Berikutnya</button>
              </div>
            )}
          </>
        )}
      </main>
    </div>
  );
}
