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
  const [error, setError] = useState<string | null>(null);
  
  // State untuk Pencarian & Filter
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Finding | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      
      const res = await api<ListResponse>(`/api/findings?${params.toString()}`);
      setItems(res.data);
      setTotalPages(res.total_pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar temuan");
    } finally { 
      setLoading(false); 
    }
  }

  useEffect(() => { load(); }, [page, status]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1); // Reset ke halaman 1 setiap kali mencari
    load();
  }

  async function handleDelete(id: string) {
    if (!confirm("Yakin ingin menghapus temuan ini? Data akan diarsipkan.")) return;
    try {
      await api(`/api/findings/${id}`, { method: "DELETE" });
      load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengarsipkan temuan");
    }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <div className="flex justify-between items-center">
        <h2 className="text-xl font-black text-white tracking-wide">Daftar Temuan</h2>
        {canCreate && (
          <button 
            onClick={() => { setShowForm(!showForm); setEditData(null); }} 
            className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-5 py-2.5 shadow-[0_0_15px_rgba(20,184,166,0.3)] transition-all"
          >
            {showForm ? "Tutup Form" : "+ Tambah Temuan"}
          </button>
        )}
      </div>

      {/* Form Tambah/Edit */}
      {(showForm || editData) && canCreate && (
        <FindingForm 
          initialData={editData} 
          canManagePt={user.role === "Admin"}
          onSaved={() => { setShowForm(false); setEditData(null); load(); }} 
          onCancel={() => { setShowForm(false); setEditData(null); }}
        />
      )}

      {/* Search & Filter Bar */}
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 flex items-center justify-between gap-4 text-sm text-red-200">
          <span>{error}</span>
          <button onClick={load} className="font-bold text-red-300 hover:text-white">Coba lagi</button>
        </div>
      )}
      <form onSubmit={handleSearch} className="glass-panel p-4 rounded-2xl flex flex-col md:flex-row gap-3">
        <input
          type="text"
          placeholder="Cari No. Laporan, Judul, atau Nama PT..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="flex-1 bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400"
        />
        <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white focus:outline-none appearance-none"
        >
          <option value="">Semua Status</option>
          <option value="open">Belum Closed</option>
          <option value="overdue">Overdue</option>
          <option value="Open">Open</option>
          <option value="In Progress">In Progress</option>
          <option value="Menunggu Verifikasi">Menunggu Verifikasi</option>
          <option value="Perlu Perbaikan">Perlu Perbaikan</option>
          <option value="Closed">Closed</option>
        </select>
        <button type="submit" className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-8 py-2.5 transition-colors">
          Cari
        </button>
      </form>

      {/* Tabel Data */}
      <div className="glass-panel rounded-2xl overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm text-left">
            <thead className="bg-white/5 border-b border-white/10">
              <tr>
                <th className="p-4 text-xs uppercase text-slate-400 font-bold">No. Laporan</th>
                <th className="p-4 text-xs uppercase text-slate-400 font-bold">Judul / PT</th>
                <th className="p-4 text-xs uppercase text-slate-400 font-bold">Status</th>
                <th className="p-4 text-xs uppercase text-slate-400 font-bold text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr><td colSpan={4} className="p-10 text-center text-slate-400">Memuat data...</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={4} className="p-10 text-center text-slate-400">Tidak ada temuan yang ditemukan.</td></tr>
              ) : (
                items.map((f) => (
                  <tr key={f.id} className="hover:bg-white/5 transition-colors">
                    <td className="p-4 font-mono text-teal-400">
                      {f.no_laporan}<br/>
                      <span className="text-[10px] text-slate-500">{f.periode}</span>
                    </td>
                    <td className="p-4 text-slate-200 font-medium">
                      {f.judul}<br/>
                      <span className="text-xs text-slate-400">{f.nama_pt}</span>
                    </td>
                    <td className="p-4">
                      <span className={`px-2 py-1 rounded border text-[10px] font-bold ${
                        f.status === 'Closed' ? 'bg-emerald-500/20 text-emerald-300 border-emerald-500/30' :
                        f.status === 'Open' ? 'bg-blue-500/20 text-blue-300 border-blue-500/30' :
                        'bg-white/10 text-slate-300 border-white/10'
                      }`}>
                        {f.status}
                      </span>
                    </td>
                    <td className="p-4 text-right space-x-3">
                      <button onClick={() => setSelectedId(f.id)} className="text-teal-400 hover:text-teal-300 font-bold text-xs">Detail</button>
                      {canCreate && (
                        <>
                          <button onClick={() => { setEditData(f); setShowForm(false); window.scrollTo(0,0); }} className="text-amber-400 hover:text-amber-300 font-bold text-xs">Edit</button>
                          <button onClick={() => handleDelete(f.id)} className="text-red-400 hover:text-red-300 font-bold text-xs">Hapus</button>
                        </>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        
        {/* Pagination */}
        <div className="flex items-center justify-between p-4 border-t border-white/10 bg-black/20">
          <button
            disabled={page <= 1}
            onClick={() => setPage((p) => Math.max(1, p - 1))}
            className="px-4 py-2 border border-white/10 rounded-xl text-slate-300 disabled:opacity-30 hover:bg-white/10 transition-all font-semibold text-xs uppercase"
          >
            Sebelumnya
          </button>
          <div className="text-sm text-slate-400 font-medium">
            Halaman <strong className="text-white">{page}</strong> dari {totalPages}
          </div>
          <button
            disabled={page >= totalPages}
            onClick={() => setPage((p) => p + 1)}
            className="px-4 py-2 border border-white/10 rounded-xl text-slate-300 disabled:opacity-30 hover:bg-white/10 transition-all font-semibold text-xs uppercase"
          >
            Berikutnya
          </button>
        </div>
      </div>

      {/* Drawer Detail */}
      {selectedId && <FindingDetail findingId={selectedId} user={user} onClose={() => setSelectedId(null)} />}
    </div>
  );
}

/* ---- KOMPONEN FORM LENGKAP ---- */
function FindingForm({ initialData, canManagePt, onSaved, onCancel }: { initialData: Finding | null, canManagePt: boolean, onSaved: () => void, onCancel: () => void }) {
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
    status: initialData?.status || "Open", // <--- Field Status
    pic_id: initialData?.action_plans?.[0]?.pic_id || "",
    target_tanggal: initialData?.action_plans?.[0]?.target_tanggal || "",
  });
  
  const [newPt, setNewPt] = useState("");
  const [isAddingPt, setIsAddingPt] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    Promise.all([
      api<{ data: PIC[] }>("/api/findings/pics"),
      api<{ data: PT[] }>("/api/master/pt"),
    ])
      .then(([picResponse, ptResponse]) => {
        setPics(picResponse.data);
        setPts(ptResponse.data);
      })
      .catch((e) => setFormError(e instanceof Error ? e.message : "Gagal memuat data PIC dan PT"));
  }, []);

  async function handleAddPt() {
    if (!newPt.trim()) return;
    setFormError(null);
    try {
      await api("/api/master/pt", { method: "POST", body: JSON.stringify({ nama: newPt }) });
      const r = await api<{ data: PT[] }>("/api/master/pt");
      setPts(r.data);
      setForm((current) => ({ ...current, nama_pt: newPt.trim() }));
      setNewPt("");
      setIsAddingPt(false);
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Gagal menambah PT");
    }
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    setFormError(null);
    try {
      if (initialData) {
        await api(`/api/findings/${initialData.id}`, { method: "PATCH", body: JSON.stringify(form) });
      } else {
        await api("/api/findings", { method: "POST", body: JSON.stringify(form) });
      }
      onSaved();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Gagal menyimpan temuan");
    } finally {
      setSaving(false);
    }
  }

  const inputClass = "w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none transition-all";
  const labelClass = "block text-xs font-bold text-slate-300 mb-1";

  return (
    <form onSubmit={submit} className="glass-panel p-6 rounded-2xl grid md:grid-cols-2 gap-4 animate-fadeIn border-teal-500/30">
      <div className="md:col-span-2">
        <h3 className="text-white font-bold text-lg">{initialData ? "Edit Temuan" : "Tambah Temuan Baru"}</h3>
      </div>
      {formError && <div role="alert" className="md:col-span-2 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-200">{formError}</div>}
      
      <div>
        <label className={labelClass}>No. Laporan Audit</label>
        <input required value={form.no_laporan} onChange={e => setForm({...form, no_laporan: e.target.value})} className={inputClass} placeholder="Contoh: 001/IA/2026" />
      </div>
      <div>
        <label className={labelClass}>Audit Periode</label>
        <input required value={form.periode} onChange={e => setForm({...form, periode: e.target.value})} className={inputClass} placeholder="Contoh: Q1 2026" />
      </div>
      
      <div className="md:col-span-2">
        <label className={labelClass}>Nama PT</label>
        {!isAddingPt ? (
          <div className="flex gap-2">
            <select required value={form.nama_pt} onChange={e => setForm({...form, nama_pt: e.target.value})} className={`${inputClass} appearance-none`}>
              <option value="">Pilih PT...</option>
              {pts.map(p => <option key={p.id} value={p.nama}>{p.nama}</option>)}
            </select>
            {canManagePt && <button type="button" onClick={() => setIsAddingPt(true)} className="bg-white/10 hover:bg-white/20 px-4 rounded-xl text-white text-sm font-bold transition-colors whitespace-nowrap">+ PT Baru</button>}
          </div>
        ) : (
          <div className="flex gap-2">
            <input value={newPt} onChange={e => setNewPt(e.target.value)} className={inputClass} placeholder="Ketik Nama PT Baru" />
            <button type="button" onClick={handleAddPt} className="bg-teal-600 hover:bg-teal-500 px-4 rounded-xl text-white text-sm font-bold transition-colors">Simpan</button>
            <button type="button" onClick={() => setIsAddingPt(false)} className="bg-red-500/20 hover:bg-red-500/40 px-4 rounded-xl text-red-300 text-sm font-bold transition-colors">Batal</button>
          </div>
        )}
      </div>

      <div className="md:col-span-2">
        <label className={labelClass}>Judul Temuan</label>
        <input required value={form.judul} onChange={e => setForm({...form, judul: e.target.value})} className={inputClass} placeholder="Judul singkat temuan" />
      </div>
      
      <div className="md:col-span-2">
        <label className={labelClass}>Deskripsi / Temuan</label>
        <textarea required rows={3} value={form.deskripsi} onChange={e => setForm({...form, deskripsi: e.target.value})} className={inputClass} placeholder="Jelaskan detail temuan..." />
      </div>
      
      <div className="md:col-span-2">
        <label className={labelClass}>Action Plan / Rekomendasi</label>
        <textarea required rows={3} value={form.action_plan} onChange={e => setForm({...form, action_plan: e.target.value})} className={inputClass} placeholder="Rekomendasi tindakan perbaikan..." />
      </div>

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

      {initialData && (
        <div>
          <label className={labelClass}>Status Temuan</label>
          <select value={form.status} onChange={e => setForm({...form, status: e.target.value})} className={`${inputClass} appearance-none text-teal-300 font-bold`}>
            <option value="Open">Open</option>
            <option value="In Progress">In Progress</option>
            <option value="Menunggu Verifikasi">Menunggu Verifikasi</option>
            <option value="Perlu Perbaikan">Perlu Perbaikan</option>
            <option value="Closed">Closed</option>
          </select>
        </div>
      )}

      <div>
        <label className={labelClass}>Prioritas</label>
        <select value={form.prioritas} onChange={e => setForm({...form, prioritas: e.target.value as "Tinggi" | "Sedang" | "Rendah"})} className={`${inputClass} appearance-none`}>
          <option value="Tinggi">Tinggi</option>
          <option value="Sedang">Sedang</option>
          <option value="Rendah">Rendah</option>
        </select>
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
          <div>
            <label className={labelClass}>Target Tanggal</label>
            <input type="date" required value={form.target_tanggal} onChange={e => setForm({...form, target_tanggal: e.target.value})} className={inputClass} style={{colorScheme: "dark"}} />
          </div>
        </>
      )}

      <div className="md:col-span-2 flex gap-3 mt-4">
        <button type="submit" disabled={saving} className="flex-1 bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-bold rounded-xl py-3 shadow-[0_0_15px_rgba(20,184,166,0.3)] transition-all disabled:opacity-50">
          {saving ? "Menyimpan..." : "Simpan Data"}
        </button>
        {initialData && (
          <button type="button" onClick={onCancel} className="bg-white/10 hover:bg-white/20 px-8 rounded-xl text-white font-bold transition-all">
            Batal
          </button>
        )}
      </div>
    </form>
  );
}