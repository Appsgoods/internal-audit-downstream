// Form buat temuan cepat: Judul, Deskripsi, PIC, Target Tanggal wajib
import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import Header from '../components/Header';
import { api } from '../lib/api';

export default function FindingNew() {
  const nav = useNavigate();
  const [pics, setPics] = useState<{ id: string; nama: string }[]>([]);
  const [form, setForm] = useState({
    judul: '', deskripsi: '', pic_id: '', target_tanggal: '',
    prioritas: 'Sedang', tindakan: '', jenis: 'Korektif',
  });
  const [err, setErr] = useState(''); const [loading, setLoading] = useState(false);

  useEffect(() => {
    api<any>('/api/findings/meta/pics').then(r => setPics(r.data)).catch(() => {});
  }, []);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(''); setLoading(true);
    try {
      const r: any = await api('/api/findings', { method: 'POST', body: JSON.stringify(form) });
      nav(`/findings/${r.id}`);
    } catch (e: any) { setErr(e.message); }
    finally { setLoading(false); }
  };

  return (
    <div>
      <Header />
      <main className="max-w-2xl mx-auto p-4">
        <h1 className="text-2xl font-bold mb-3">Buat Temuan Baru</h1>
        <form onSubmit={submit} className="card space-y-3">
          <div>
            <label className="label">Judul *</label>
            <input className="input" value={form.judul}
              onChange={e => setForm({ ...form, judul: e.target.value })} required />
          </div>
          <div>
            <label className="label">Deskripsi *</label>
            <textarea className="input" rows={3} value={form.deskripsi}
              onChange={e => setForm({ ...form, deskripsi: e.target.value })} required />
          </div>
          <div>
            <label className="label">PIC *</label>
            <select className="input" value={form.pic_id}
              onChange={e => setForm({ ...form, pic_id: e.target.value })} required>
              <option value="">— Pilih PIC —</option>
              {pics.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
          </div>
          <div>
            <label className="label">Target Tanggal *</label>
            <input type="date" className="input" value={form.target_tanggal}
              onChange={e => setForm({ ...form, target_tanggal: e.target.value })} required />
          </div>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <label className="label">Prioritas</label>
              <select className="input" value={form.prioritas}
                onChange={e => setForm({ ...form, prioritas: e.target.value })}>
                <option>Sedang</option><option>Tinggi</option><option>Rendah</option>
              </select>
            </div>
            <div>
              <label className="label">Jenis Action</label>
              <select className="input" value={form.jenis}
                onChange={e => setForm({ ...form, jenis: e.target.value })}>
                <option>Korektif</option><option>Preventif</option>
              </select>
            </div>
          </div>
          <div>
            <label className="label">Tindakan (opsional)</label>
            <input className="input" value={form.tindakan} placeholder="Kosongkan = otomatis dari judul"
              onChange={e => setForm({ ...form, tindakan: e.target.value })} />
          </div>
          {err && <div className="text-sm text-red-600">{err}</div>}
          <div className="flex gap-2">
            <button type="submit" disabled={loading} className="btn-primary disabled:opacity-50">
              {loading ? 'Menyimpan...' : 'Simpan'}
            </button>
            <button type="button" onClick={() => nav(-1)} className="btn-secondary">Batal</button>
          </div>
        </form>
      </main>
    </div>
  );
}
