import { FormEvent, useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Finding, User } from "../types";
import FindingDetail from "../components/FindingDetail";

type ListResponse = {
  data: Finding[];
  page: number;
  limit: number;
  total: number;
  total_pages: number;
};

type PIC = { id: string; nama: string; departemen?: string | null };

export default function FindingsList({ user }: { user: User }) {
  const canCreate = user.role === "Admin" || user.role === "Auditor";
  const [searchParams] = useSearchParams();

  const initialStatus = searchParams.get("status") || "";

  const [items, setItems] = useState<Finding[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  const [prioritas, setPrioritas] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showForm, setShowForm] = useState(false);

  // State untuk membuka Drawer Detail
  const [selectedId, setSelectedId] = useState<string | null>(null);

  async function load() {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(page));
      if (q) params.set("q", q);
      if (status) params.set("status", status);
      if (prioritas) params.set("prioritas", prioritas);
      const res = await api<ListResponse>(`/api/findings?${params.toString()}`);
      setItems(res.data);
      setTotalPages(res.total_pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, status, prioritas]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    load();
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4">
        <h2 className="text-xl font-black text-white tracking-wide">Daftar Temuan</h2>
        {canCreate && (
          <button
            onClick={() => setShowForm((v) => !v)}
            className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-5 py-2.5 shadow-[0_0_15px_rgba(20,184,166,0.3)] transition-all"
          >
            {showForm ? "Tutup Form" : "+ Tambah Temuan"}
          </button>
        )}
      </div>

      {showForm && canCreate && (
        <CreateFindingForm
          onCreated={() => {
            setShowForm(false);
            setPage(1);
            load();
          }}
        />
      )}

      {/* Filter Bar Kaca */}
      <form
        onSubmit={handleSearch}
        className="glass-panel p-4 rounded-2xl grid md:grid-cols-4 gap-3"
      >
        <input
          placeholder="Cari judul temuan…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400 transition-all"
        />
        <select
          value={status}
          onChange={(e) => {
            setStatus(e.target.value);
            setPage(1);
          }}
          className="bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:border-teal-400 transition-all appearance-none"
        >
          <option value="">Semua status</option>
          <option value="open">Belum Closed (Open/Proses)</option>
          <option value="overdue">Overdue</option>
          <option value="Open">Open</option>
          <option value="In Progress">In Progress</option>
          <option value="Menunggu Verifikasi">Menunggu Verifikasi</option>
          <option value="Perlu Perbaikan">Perlu Perbaikan</option>
          <option value="Closed">Closed</option>
        </select>
        <select
          value={prioritas}
          onChange={(e) => {
            setPrioritas(e.target.value);
            setPage(1);
          }}
          className="bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white focus:outline-none focus:border-teal-400 transition-all appearance-none"
        >
          <option value="">Semua prioritas</option>
          <option value="Tinggi">Tinggi</option>
          <option value="Sedang">Sedang</option>
          <option value="Rendah">Rendah</option>
        </select>
        <button type="submit" className="bg-white/10 hover:bg-white/20 border border-white/10 text-white font-bold rounded-xl px-4 py-2.5 transition-all">
          Cari Data
        </button>
      </form>

      {error && (
        <div className="p-4 bg-red-500/10 border border-red-500/30 text-red-200 rounded-xl flex items-center justify-between backdrop-blur-md">
          <span>{error}</span>
          <button onClick={load} className="underline font-bold hover:text-white">Coba lagi</button>
        </div>
      )}

      {loading ? (
        <div className="p-10 text-center text-slate-400 font-medium">Memuat data…</div>
      ) : items.length === 0 ? (
        <div className="glass-panel p-10 rounded-2xl text-center text-slate-400 font-medium">
          Belum ada temuan, silakan tambah temuan baru.
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-white/5 border-b border-white/10">
                <tr>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Nomor</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Judul</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Prioritas</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Status</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Dibuat</th>
                  <th className="p-4 text-xs uppercase tracking-wider text-slate-400 font-bold">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {items.map((f) => (
                  <tr key={f.id} className="hover:bg-white/5 transition-colors">
                    <td className="p-4 whitespace-nowrap font-mono text-teal-400 font-semibold">{f.nomor}</td>
                    <td className="p-4 text-slate-200 font-medium">{f.judul}</td>
                    <td className="p-4">
                      <span className={`px-2.5 py-1 rounded-full text-[10px] font-bold border ${
                        f.prioritas === 'Tinggi' ? 'bg-red-500/20 text-red-300 border-red-500/30' :
                        f.prioritas === 'Sedang' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' :
                        'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
                      }`}>
                        {f.prioritas}
                      </span>
                    </td>
                    <td className="p-4">
                      <span className="bg-white/10 text-slate-300 px-2.5 py-1 rounded-full text-[10px] font-bold border border-white/10">
                        {f.status}
                      </span>
                    </td>
                    <td className="p-4 whitespace-nowrap text-slate-400">
                      {new Date(f.created_at).toLocaleDateString("id-ID")}
                    </td>
                    <td className="p-4">
                      <button
                        onClick={() => setSelectedId(f.id)}
                        className="bg-teal-600/20 text-teal-300 hover:bg-teal-600/40 border border-teal-500/30 px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
                      >
                        Buka Detail
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          
          {/* Pagination */}
          <div className="flex items-center justify-between p-4 border-t border-white/10 bg-black/20">
            <button
              disabled={page <= 1}
              onClick={() => setPage((p) => Math.max(1, p - 1))}
              className="px-4 py-2 border border-white/10 rounded-xl text-slate-300 disabled:opacity-30 hover:bg-white/10 transition-all font-semibold text-xs uppercase tracking-wider"
            >
              Sebelumnya
            </button>
            <div className="text-sm text-slate-400 font-medium">
              Halaman <strong className="text-white">{page}</strong> dari {totalPages}
            </div>
            <button
              disabled={page >= totalPages}
              onClick={() => setPage((p) => p + 1)}
              className="px-4 py-2 border border-white/10 rounded-xl text-slate-300 disabled:opacity-30 hover:bg-white/10 transition-all font-semibold text-xs uppercase tracking-wider"
            >
              Berikutnya
            </button>
          </div>
        </div>
      )}

      {/* Render Drawer Detail */}
      {selectedId && (
        <FindingDetail
          findingId={selectedId}
          user={user}
          onClose={() => setSelectedId(null)}
        />
      )}
    </div>
  );
}

/* ---- Form Tambah Temuan (Kaca) ---- */
function CreateFindingForm({ onCreated }: { onCreated: () => void }) {
  const [pics, setPics] = useState<PIC[]>([]);
  const [judul, setJudul] = useState("");
  const [deskripsi, setDeskripsi] = useState("");
  const [picId, setPicId] = useState("");
  const [target, setTarget] = useState("");
  const [prioritas, setPrioritas] = useState("Sedang");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: PIC[] }>("/api/findings/pics")
      .then((r) => setPics(r.data))
      .catch(() => setPics([]));
  }, []);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);
    try {
      await api("/api/findings", {
        method: "POST",
        body: JSON.stringify({
          judul,
          deskripsi,
          pic_id: picId,
          target_tanggal: target,
          prioritas,
        }),
      });
      onCreated();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menyimpan");
    } finally {
      setLoading(false);
    }
  }

  return (
    <form onSubmit={submit} className="glass-panel p-6 rounded-2xl space-y-4 animate-fadeIn border-teal-500/30">
      <h3 className="text-white font-bold mb-2">Buat Temuan Baru</h3>
      {error && (
        <div className="p-3 bg-red-500/20 text-red-200 rounded-xl text-sm border border-red-500/30">{error}</div>
      )}
      
      <div className="grid md:grid-cols-2 gap-4">
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-300 mb-1">Judul Temuan</label>
          <input
            required
            placeholder="Contoh: Pengelolaan Kas Kecil Tidak Tertib"
            value={judul}
            onChange={(e) => setJudul(e.target.value)}
            className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none transition-all"
          />
        </div>
        
        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-300 mb-1">Deskripsi / Temuan</label>
          <textarea
            required
            placeholder="Jelaskan detail temuan audit..."
            value={deskripsi}
            onChange={(e) => setDeskripsi(e.target.value)}
            className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none transition-all"
            rows={3}
          />
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">PIC (Penanggung Jawab)</label>
          <select
            required
            value={picId}
            onChange={(e) => setPicId(e.target.value)}
            className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-teal-400 focus:outline-none transition-all appearance-none"
          >
            <option value="">Pilih PIC…</option>
            {pics.map((p) => (
              <option key={p.id} value={p.id}>
                {p.nama}
                {p.departemen ? ` — ${p.departemen}` : ""}
              </option>
            ))}
          </select>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-300 mb-1">Target Tanggal</label>
          <input
            required
            type="date"
            value={target}
            onChange={(e) => setTarget(e.target.value)}
            className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-teal-400 focus:outline-none transition-all"
            style={{ colorScheme: "dark" }}
          />
        </div>

        <div className="md:col-span-2">
          <label className="block text-xs font-bold text-slate-300 mb-1">Prioritas</label>
          <select
            value={prioritas}
            onChange={(e) => setPrioritas(e.target.value)}
            className="w-full bg-black/30 border border-white/10 rounded-xl px-4 py-3 text-white focus:border-teal-400 focus:outline-none transition-all appearance-none"
          >
            <option value="Tinggi">Tinggi</option>
            <option value="Sedang">Sedang</option>
            <option value="Rendah">Rendah</option>
          </select>
        </div>
      </div>

      <button
        type="submit"
        disabled={loading}
        className="w-full bg-gradient-to-r from-teal-600 to-emerald-600 hover:from-teal-500 hover:to-emerald-500 text-white font-bold rounded-xl py-3 mt-4 transition-all shadow-[0_0_15px_rgba(20,184,166,0.4)] disabled:opacity-50"
      >
        {loading ? "Menyimpan…" : "Simpan Temuan"}
      </button>
    </form>
  );
}
