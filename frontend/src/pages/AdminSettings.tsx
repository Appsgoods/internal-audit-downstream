// Admin Settings: kelola user (list, tambah, nonaktifkan)
import { useEffect, useState } from 'react';
import Header from '../components/Header';
import { api, getUser } from '../lib/api';

type U = { id: string; nama: string; email: string; role: string;
  departemen: string | null; is_active: number; created_at: string };

export default function AdminSettings() {
  const me = getUser();
  const [list, setList] = useState<U[]>([]);
  const [err, setErr] = useState('');
  const [showForm, setShowForm] = useState(false);
  const [form, setForm] = useState({ nama: '', email: '', password: '', role: 'PIC', departemen: '' });

  const load = () => api<any>('/api/admin/users').then(r => setList(r.data)).catch(e => setErr(e.message));
  useEffect(load, []);

  const addUser = async (e: React.FormEvent) => {
    e.preventDefault(); setErr('');
    try {
      await api('/api/admin/users', { method: 'POST', body: JSON.stringify(form) });
      setForm({ nama: '', email: '', password: '', role: 'PIC', departemen: '' });
      setShowForm(false); load();
    } catch (e: any) { setErr(e.message); }
  };

  const toggleActive = async (u: U) => {
    if (u.id === me?.id) return alert('Tidak bisa menonaktifkan akun sendiri');
    if (!confirm(`Yakin ${u.is_active ? 'nonaktifkan' : 'aktifkan'} ${u.nama}?`)) return;
    try {
      await api(`/api/admin/users/${u.id}`, {
        method: 'PATCH', body: JSON.stringify({ is_active: u.is_active ? 0 : 1 }),
      });
      load();
    } catch (e: any) { alert(e.message); }
  };

  return (
    <div>
      <Header />
      <main className="max-w-4xl mx-auto p-4 space-y-3">
        <div className="flex items-center justify-between flex-wrap gap-2">
          <h1 className="text-2xl font-bold">Kelola User</h1>
          <button onClick={() => setShowForm(!showForm)} className="btn-primary">
            {showForm ? 'Tutup Form' : '+ Tambah User'}
          </button>
        </div>

        {err && <div className="card text-red-600">{err}</div>}

        {showForm && (
          <form onSubmit={addUser} className="card space-y-2">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <div><label className="label">Nama</label>
                <input className="input" value={form.nama} onChange={e => setForm({ ...form, nama: e.target.value })} required /></div>
              <div><label className="label">Email</label>
                <input type="email" className="input" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} required /></div>
              <div><label className="label">Password (min 8)</label>
                <input type="password" className="input" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} required /></div>
              <div><label className="label">Role</label>
                <select className="input" value={form.role} onChange={e => setForm({ ...form, role: e.target.value })}>
                  <option>PIC</option><option>Auditor</option><option>Admin</option>
                </select></div>
              <div className="sm:col-span-2"><label className="label">Departemen (opsional)</label>
                <input className="input" value={form.departemen} onChange={e => setForm({ ...form, departemen: e.target.value })} /></div>
            </div>
            <button type="submit" className="btn-primary">Simpan User</button>
          </form>
        )}

        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-left border-b">
                <th className="p-2">Nama</th>
                <th className="p-2">Email</th>
                <th className="p-2">Role</th>
                <th className="p-2">Status</th>
                <th className="p-2">Aksi</th>
              </tr>
            </thead>
            <tbody>
              {list.map(u => (
                <tr key={u.id} className="border-b">
                  <td className="p-2">{u.nama}</td>
                  <td className="p-2">{u.email}</td>
                  <td className="p-2">{u.role}</td>
                  <td className="p-2">
                    <span className={`text-xs px-2 py-1 rounded ${u.is_active ? 'bg-green-100 text-green-700' : 'bg-red-100 text-red-700'}`}>
                      {u.is_active ? 'Aktif' : 'Nonaktif'}
                    </span>
                  </td>
                  <td className="p-2">
                    <button onClick={() => toggleActive(u)}
                      className={`text-xs px-2 py-1 rounded ${u.is_active ? 'bg-red-600 text-white' : 'bg-green-600 text-white'}`}>
                      {u.is_active ? 'Nonaktifkan' : 'Aktifkan'}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </main>
    </div>
  );
}
