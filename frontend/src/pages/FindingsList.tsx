import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Finding, User } from "../types";
import FindingDetail from "../components/FindingDetail";

type ListResponse = { data: Finding[]; page: number; total_pages: number; };
type PIC = { id: string; nama: string; };
type PT = { id: string; nama: string; };

export default function FindingsList({ user }: { user: User }) {
  const canCreate = user.role === "Admin" || user.role === "Auditor";
  const [searchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") || "";

  const [items, setItems] = useState<Finding[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Finding | null>(null);

  async function load() {
    setLoading(true);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      const res = await api<ListResponse>(`/api/findings?${params.toString()}`);
      setItems(res.data);
      setTotalPages(res.total_pages || 1);
    } catch (e) { console.error(e); } finally { setLoading(false); }
  }

  useEffect(() => { load(); }, [page, status]);

  async function handleDelete(id: string) {
    if (!confirm("Yakin ingin menghapus temuan ini? Data akan diarsipkan.")) return;
    try {
      await api(`/api/findings/${id}`, { method: "DELETE" });
      load();
    } catch (e) { alert("Gagal menghapus"); }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-black text-white">Daftar Temuan</h2>
        {canCreate && (
          <button onClick={() => { setShowForm(!showForm); setEditData(null); }} className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-5 py-2.5">
            {showForm ? "Tutup Form" : "+ Tambah Temuan"}
          </button>
        )}
      </div>

      {(showForm || editData) && canCreate && (
        <FindingForm 
          initialData={editData} 
          onSaved={() => { setShowForm(false); setEditData(null); load(); }} 
          onCancel={() => { setShowForm(false); setEditData(null); }}
        />
      )}

      <div className="glass-panel rounded-2xl overflow-hidden">
        <table className="w-full text-sm text-left">
          <thead className="bg-white/5 border-b border-white/10">
            <tr>
              <th className="p-4 text-slate-400">No. Laporan</th>
              <th className="p-4 text-slate-400">Judul / PT</th>
              <th className="p-4 text-slate-400">Status</th>
              <th className="p-4 text-slate-400 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-white/5">
            {items.map((f) => (
              <tr key={f.id} className="hover:bg-white/5">
                <td className="p-4 font-mono text-teal-400">{f.no_laporan}<br/><span className="text-[10px] text-slate-500">{f.periode}</span></td>
                <td className="p-4 text-slate-200 font-medium">{f.judul}<br/><span className="text-xs text-slate-400">{f.nama_pt}</span></td>
                <td className="p-4"><span className="bg-white/10 text-slate-300 px-2 py-1 rounded border border-white/10 text-[10px]">{f.status}</span></td>
                <td className="p-4 text-right space-x-2">
                  <button onClick={() => setSelectedId(f.id)} className="text-teal-400 hover:text-teal-300 font-bold text-xs">Detail</button>
                  {canCreate && (
                    <>
                      <button onClick={() => { setEditData(f); setShowForm(false); window.scrollTo(0,0); }} className="text-amber-400 hover:text-amber-300 font-bold text-xs">Edit</button>
                      <button onClick={() => handleDelete(f.id)} className="text-red-400 hover:text-red-300 font-bold text-xs">Hapus</button>
                    </>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {selectedId && <FindingDetail findingId={selectedId} user={user} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

function FindingForm({ initialData, onSaved, onCancel }: { initialData: Finding | null, onSaved: () => void, onCancel: () => void }) {
  const [pics, setPics] = useState<PIC[]>([]);
  const [pts, setPts] = useState<PT[]>([]);
  const [form, setForm] = useState({
    no_laporan: initialData?.no_laporan || "",
    periode: initialData?.periode || "",
    nama_pt: initialData?.nama_pt || "",
    judul: initialData?.judul || "",
    deskripsi: initialData?.deskripsi || "",
    action_plan: initialData?.action_plan || "",
    tipe_risiko: initialData?.tipe_risiko || "Risiko Operasional",
    nilai_temuan: initialData?.nilai_temuan || 0,
    prioritas: initialData?.prioritas || "Sedang",
    pic_id: initialData?.action_plans?.[0]?.pic_id || "",
    target_tanggal: initialData?.action_plans?.[0]?.target_tanggal || "",
  });
  const [newPt, setNewPt] = useState("");
  const [isAddingPt, setIsAddingPt] = useState(false);

  useEffect(() => {
    api<{ data: PIC[] }>("/api/findings/pics").then((r) => setPics(r.data));
    api<{ data: PT[] }>("/api/master/pt").then((r) => setPts(r.data));
  }, []);

  async function handleAddPt() {
    if (!newPt) return;
    try {
      await api("/api/master/pt", { method: "POST", body: JSON.stringify({ nama: newPt }) });
      const r = await api<{ data: PT[] }>("/api/master/pt");
      setPts(r.data);
      setForm({ ...form, nama_pt: newPt });
      setNewPt("");
      setIsAddingPt(false);
    } catch (e) { alert("Gagal menambah PT"); }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    try {
      if (initialData) {
        await api(`/api/findings/${initialData.id}`, { method: "PATCH", body: JSON.stringify(form) });
      } else {
        await api("/api/findings", { method: "POST", body: JSON.stringify(form) });
      }
      onSaved();
    } catch (e) { alert(e instanceof Error ? e.message : "Gagal menyimpan"); }
  }

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none";
  const labelClass = "block text-xs font-bold text-slate-300 mb-1";

  return (
    <form onSubmit={submit} className="glass-panel p-6 rounded-2xl grid md:grid-cols-2 gap-4 animate-fadeIn border-teal-500/30">
      <div className="md:col-span-2"><h3 className="text-white font-bold">{initialData ? "Edit Temuan" : "Tambah Temuan Baru"}</h3></div>
      
      <div><label className={labelClass}>No. Laporan Audit</label><input required value={form.no_laporan} onChange={e => setForm({...form, no_laporan: e.target.value})} className={inputClass} placeholder="Contoh: 001/IA/2026" /></div>
      <div><label className={labelClass}>Audit Periode</label><input required value={form.periode} onChange={e => setForm({...form, periode: e.target.value})} className={inputClass} placeholder="Contoh: Q1 2026" /></div>
      
      <div className="md:col-span-2">
        <label className={labelClass}>Nama PT</label>
        {!isAddingPt ? (
          <div className="flex gap-2">
            <select required value={form.nama_pt} onChange={e => setForm({...form, nama_pt: e.target.value})} className={`${inputClass} appearance-none`}>
              <option value="">Pilih PT...</option>
              {pts.map(p => <option key={p.id} value={p.nama}>{p.nama}</option>)}
            </select>
            <button type="button" onClick={() => setIsAddingPt(true)} className="bg-white/10 px-4 rounded-xl text-white text-sm">+ PT Baru</button>
          </div>
        ) : (
          <div className="flex gap-2">
            <input value={newPt} onChange={e => setNewPt(e.target.value)} className={inputClass} placeholder="Ketik Nama PT Baru" />
            <button type="button" onClick={handleAddPt} className="bg-teal-600 px-4 rounded-xl text-white text-sm font-bold">Simpan</button>
            <button type="button" onClick={() => setIsAddingPt(false)} className="bg-red-500/20 px-4 rounded-xl text-red-300 text-sm">Batal</button>
          </div>
        )}
      </div>

      <div className="md:col-span-2"><label className={labelClass}>Judul Temuan</label><input required value={form.judul} onChange={e => setForm({...form, judul: e.target.value})} className={inputClass} /></div>
      <div className="md:col-span-2"><label className={labelClass}>Deskripsi / Temuan</label><textarea required rows={3} value={form.deskripsi} onChange={e => setForm({...form, deskripsi: e.target.value})} className={inputClass} /></div>
      <div className="md:col-span-2"><label className={labelClass}>Action Plan / Rekomendasi</label><textarea required rows={3} value={form.action_plan} onChange={e => setForm({...form, action_plan: e.target.value})} className={inputClass} /></div>

      <div>
        <label className={labelClass}>Tipe Risiko</label>
        <select value={form.tipe_risiko} onChange={e => setForm({...form, tipe_risiko: e.target.value})} className={`${inputClass} appearance-none`}>
          <option>Risiko Kepatuhan</option><option>Risiko Keuangan</option><option>Risiko Legal</option><option>Risiko Operasional</option>
        </select>
      </div>
      <div>
        <label className={labelClass}>Nilai Temuan (Rp) - Opsional</label>
        <input type="number" value={form.nilai_temuan} onChange={e => setForm({...form, nilai_temuan: Number(e.target.value)})} className={inputClass} placeholder="0" />
      </div>

      {!initialData && (
        <>
          <div>
            <label className={labelClass}>PIC (Penanggung Jawab)</label>
            <select required value={form.pic_id} onChange={e => setForm({...form, pic_id: e.target.value})} className={`${inputClass} appearance-none`}>
              <option value="">Pilih PIC...</option>
              {pics.map(p => <option key={p.id} value={p.id}>{p.nama}</option>)}
            </select>
          </div>
          <div><label className={labelClass}>Target Tanggal</label><input type="date" required value={form.target_tanggal} onChange={e => setForm({...form, target_tanggal: e.target.value})} className={inputClass} style={{colorScheme: "dark"}} /></div>
        </>
      )}

      <div className="md:col-span-2 flex gap-3 mt-4">
        <button type="submit" className="flex-1 bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl py-3">Simpan Data</button>
        {initialData && <button type="button" onClick={onCancel} className="bg-white/10 px-6 rounded-xl text-white">Batal</button>}
      </div>
    </form>
  );
}