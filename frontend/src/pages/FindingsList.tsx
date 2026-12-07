import { FormEvent, useEffect, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import type { Finding, User } from "../types";
import FindingDetail from "../components/FindingDetail";

type ListResponse = { data: Finding[]; page: number; total: number; total_pages: number; };
type PIC = { id: string; nama: string; email: string; };
type PT = { id: string; nama: string; };

const FINDING_STATUS: Record<string, { label: string; hint: string; color: string }> = {
  Open: {
    label: "Menunggu PIC",
    hint: "PIC belum memulai tindak lanjut",
    color: "border-blue-400/30 bg-blue-400/10 text-blue-200",
  },
  "In Progress": {
    label: "Sedang dikerjakan",
    hint: "PIC sedang menindaklanjuti temuan",
    color: "border-cyan-400/30 bg-cyan-400/10 text-cyan-200",
  },
  "Menunggu Verifikasi": {
    label: "Menunggu pemeriksaan",
    hint: "Hasil tindak lanjut menunggu auditor",
    color: "border-violet-400/30 bg-violet-400/10 text-violet-200",
  },
  "Perlu Perbaikan": {
    label: "Perlu perbaikan",
    hint: "PIC perlu menindaklanjuti masukan auditor",
    color: "border-amber-400/30 bg-amber-400/10 text-amber-200",
  },
  Closed: {
    label: "Selesai diperiksa",
    hint: "Tindak lanjut sudah diverifikasi",
    color: "border-emerald-400/30 bg-emerald-400/10 text-emerald-200",
  },
};

export default function FindingsList({ user }: { user: User }) {
  const canCreate = user.role === "Admin" || user.role === "Auditor";
  const [searchParams, setSearchParams] = useSearchParams();
  const initialStatus = searchParams.get("status") || "";

  const [items, setItems] = useState<Finding[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [totalFindings, setTotalFindings] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [showArchived, setShowArchived] = useState(false);
  const [restoringId, setRestoringId] = useState<string | null>(null);
  
  // State untuk Pencarian & Filter
  const [q, setQ] = useState("");
  const [status, setStatus] = useState(initialStatus);
  
  const [loading, setLoading] = useState(false);
  const [showForm, setShowForm] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editData, setEditData] = useState<Finding | null>(null);
  const notificationFindingId = searchParams.get("finding");

  useEffect(() => {
    setSelectedId(notificationFindingId);
  }, [notificationFindingId]);

  function closeFindingDetail() {
    setSelectedId(null);
    if (searchParams.has("finding")) {
      const next = new URLSearchParams(searchParams);
      next.delete("finding");
      setSearchParams(next, { replace: true });
    }
  }

  function openFindingDetail(id: string) {
    if (!showArchived) setSelectedId(id);
  }

  async function load(pageNumber = page) {
    setLoading(true);
    setError(null);
    try {
      const params = new URLSearchParams();
      params.set("page", String(pageNumber));
      if (q) params.set("q", q);
      if (status && !showArchived) params.set("status", status);

      const endpoint = showArchived ? "/api/findings/archived" : "/api/findings";
      const res = await api<ListResponse>(`${endpoint}?${params.toString()}`);
      setItems(res.data);
      setTotalFindings(res.total);
      setTotalPages(res.total_pages || 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat daftar temuan");
    } finally { 
      setLoading(false); 
    }
  }

  useEffect(() => { void load(); }, [page, status, showArchived]);

  function handleSearch(e: FormEvent) {
    e.preventDefault();
    if (page !== 1) {
      setPage(1);
      return;
    }
    void load(1);
  }

  async function handleDelete(id: string) {
    if (!confirm("Arsipkan temuan ini? Temuan tidak akan tampil lagi pada daftar aktif.")) return;
    try {
      await api(`/api/findings/${id}`, { method: "DELETE" });
      void load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengarsipkan temuan");
    }
  }

  async function handleRestore(finding: Finding) {
    if (!confirm(`Pulihkan temuan "${finding.judul}" beserta tindak lanjut yang ikut terarsip?`)) return;
    setRestoringId(finding.id);
    setError(null);
    setNotice(null);
    try {
      const response = await api<{ message: string }>(`/api/findings/${finding.id}/restore`, { method: "POST" });
      setNotice(response.message);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memulihkan temuan");
    } finally {
      setRestoringId(null);
    }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      {/* Header */}
      <section className="relative overflow-hidden rounded-3xl border border-teal-300/15 bg-gradient-to-br from-[#0d1f2d] via-[#103744] to-[#0f766e]/70 p-6 shadow-[0_18px_50px_rgba(0,0,0,0.25)] lg:p-8">
        <div className="pointer-events-none absolute -right-10 -top-20 h-64 w-64 rounded-full bg-teal-300/10 blur-3xl" />
        <div className="relative flex flex-col gap-5 md:flex-row md:items-end md:justify-between">
          <div>
            <div className="mb-2 text-[10px] font-bold uppercase tracking-[.22em] text-teal-200">Audit control center</div>
            <h2 className="text-2xl font-black tracking-tight text-white lg:text-3xl">{showArchived ? "Arsip Temuan" : "Daftar Temuan"}</h2>
            <p className="mt-2 max-w-2xl text-sm text-slate-300">
              {showArchived
                ? "Temuan terarsip dapat dipulihkan beserta tindak lanjut yang ikut diarsipkan."
                : "Pantau penanggung jawab, perkembangan, dan hasil pemeriksaan tindak lanjut dalam satu tempat."}
            </p>
            <div className="mt-4 inline-flex items-center gap-2 rounded-full border border-white/10 bg-black/20 px-3 py-1.5 text-xs text-slate-200">
              <span className="h-2 w-2 rounded-full bg-teal-300" />
              {totalFindings} {showArchived ? "temuan terarsip" : "temuan ditemukan"}
            </div>
          </div>
          <div className="flex flex-wrap gap-3">
            {canCreate && (
              <>
                {!showArchived && (
                  <button
                    onClick={() => { setShowForm(!showForm); setEditData(null); }}
                    className="shrink-0 rounded-xl bg-teal-500 px-5 py-3 font-bold text-white transition hover:bg-teal-400"
                  >
                    {showForm ? "Tutup Form" : "+ Tambah Temuan"}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setShowArchived((current) => !current);
                    setPage(1);
                    setStatus("");
                    setNotice(null);
                  }}
                  className="shrink-0 rounded-xl border border-white/15 bg-white/[0.05] px-5 py-3 text-sm font-semibold text-slate-200 transition hover:border-teal-200/30 hover:bg-teal-200/[0.06] hover:text-white"
                >
                  {showArchived ? "Kembali ke temuan aktif" : "Lihat arsip"}
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {/* Form Tambah/Edit */}
      {(showForm || editData) && canCreate && !showArchived && (
        <FindingForm 
          key={editData?.id ?? "new-finding"}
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
          <button onClick={() => void load()} className="font-bold text-red-300 hover:text-white">Coba lagi</button>
        </div>
      )}
      {notice && <div role="status" className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-100">{notice}</div>}
      <form onSubmit={handleSearch} className="glass-panel flex flex-col gap-3 rounded-2xl p-4 md:flex-row">
        <input
          type="text"
          placeholder={showArchived ? "Cari judul temuan atau Nama PT..." : "Cari temuan, Nama PT, nama atau email PIC..."}
          value={q}
          onChange={(e) => setQ(e.target.value)}
          className="flex-1 bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white placeholder-slate-500 focus:outline-none focus:border-teal-400"
        />
        {!showArchived && <select
          value={status}
          onChange={(e) => { setStatus(e.target.value); setPage(1); }}
          className="bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-white focus:outline-none appearance-none"
        >
          <option value="">Semua Status</option>
          <option value="open">Semua yang belum selesai</option>
          <option value="overdue">Lewat tenggat</option>
          <option value="Open">Menunggu PIC</option>
          <option value="In Progress">Sedang dikerjakan</option>
          <option value="Menunggu Verifikasi">Menunggu pemeriksaan</option>
          <option value="Perlu Perbaikan">Perlu perbaikan</option>
          <option value="Closed">Selesai diperiksa</option>
        </select>}
        <button type="submit" className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-8 py-2.5 transition-colors">
          Cari
        </button>
      </form>

      {/* Tabel Data */}
      <div className="glass-panel overflow-hidden rounded-2xl">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[900px] text-left text-sm">
            <thead className="border-b border-white/10 bg-white/[0.06]">
              <tr>
                <th className="p-4 text-[10px] font-bold uppercase tracking-wider text-slate-400">Temuan audit</th>
                <th className="p-4 text-[10px] font-bold uppercase tracking-wider text-slate-400">{showArchived ? "Waktu arsip" : "PIC & email"}</th>
                <th className="p-4 text-[10px] font-bold uppercase tracking-wider text-slate-400">{showArchived ? "Status terakhir" : "Perkembangan"}</th>
                <th className="p-4 text-right text-[10px] font-bold uppercase tracking-wider text-slate-400">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr><td colSpan={4} className="p-10 text-center text-slate-400">Memuat data temuan…</td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={4} className="p-12 text-center text-slate-400">
                  <div className="mb-2 text-2xl">◎</div>
                  {q || status ? "Belum ada temuan yang cocok. Coba ubah kata kunci atau filter." : "Belum ada temuan. Tambahkan temuan audit pertama untuk memulai."}
                </td></tr>
              ) : (
                items.map((f) => (
                  <tr
                    key={f.id}
                    tabIndex={showArchived ? undefined : 0}
                    aria-label={showArchived ? undefined : `Buka detail temuan: ${f.judul}`}
                    onKeyDown={(event) => {
                      if (event.target === event.currentTarget && !showArchived && (event.key === "Enter" || event.key === " ")) {
                        event.preventDefault();
                        openFindingDetail(f.id);
                      }
                    }}
                    className={`group border-b border-white/[0.04] transition-colors hover:bg-white/[0.045] ${showArchived ? "" : "cursor-pointer focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300"}`}
                  >
                    <td onClick={() => openFindingDetail(f.id)} className="max-w-[360px] p-4 align-top">
                      <div className="font-semibold leading-5 text-white">{f.judul}</div>
                      <div className="mt-1 text-xs text-slate-400">
                        {f.nama_pt || "Nama PT belum diisi"} · {f.periode || "Periode tidak diisi"}
                      </div>
                      <span className={`mt-2 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-semibold ${
                        f.prioritas === "Tinggi" ? "border-red-400/25 bg-red-400/10 text-red-200" :
                        f.prioritas === "Rendah" ? "border-emerald-400/25 bg-emerald-400/10 text-emerald-200" :
                        "border-amber-400/25 bg-amber-400/10 text-amber-200"
                      }`}>Prioritas {f.prioritas}</span>
                    </td>
                    <td onClick={() => openFindingDetail(f.id)} className="max-w-[260px] p-4 align-top">
                      {showArchived
                        ? <span className="text-xs text-slate-400">{f.archived_at ? new Date(f.archived_at).toLocaleString("id-ID") : "—"}</span>
                        : (f.pic_summary || "Belum ditugaskan").split("\n").map((pic) => (
                          <div key={pic} className="mb-1 break-all text-xs leading-5 text-slate-300 last:mb-0">{pic}</div>
                        ))}
                    </td>
                    <td onClick={() => openFindingDetail(f.id)} className="p-4 align-top">
                      {(() => {
                        const state = FINDING_STATUS[f.status] ?? {
                          label: f.status,
                          hint: "Buka detail untuk melihat perkembangan",
                          color: "border-white/10 bg-white/5 text-slate-200",
                        };
                        return (
                          <>
                            <span className={`inline-flex rounded-full border px-2.5 py-1 text-[11px] font-bold ${state.color}`}>{state.label}</span>
                            <div className="mt-1.5 max-w-[220px] text-[11px] leading-4 text-slate-400">{state.hint}</div>
                            {f.action_plan_count ? (
                              <div className="mt-2 text-[10px] text-slate-500">
                                {f.verified_action_plan_count || 0} dari {f.action_plan_count} tindak lanjut disetujui
                              </div>
                            ) : null}
                          </>
                        );
                      })()}
                    </td>
                    <td onClick={() => openFindingDetail(f.id)} className="p-4 text-right align-top">
                      <div className="flex justify-end gap-3">
                        {showArchived ? (
                          <button
                            type="button"
                            onClick={(event) => { event.stopPropagation(); void handleRestore(f); }}
                            disabled={restoringId !== null}
                            className="rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-3 py-1.5 text-xs font-bold text-emerald-200 transition hover:bg-emerald-400/20 disabled:opacity-50"
                          >
                            {restoringId === f.id ? "Memulihkan…" : "Pulihkan"}
                          </button>
                        ) : (
                          <>
                            <button onClick={(event) => { event.stopPropagation(); setSelectedId(f.id); }} className="rounded-lg border border-teal-400/20 bg-teal-400/10 px-2.5 py-1.5 text-xs font-bold text-teal-200 transition hover:bg-teal-400/20">Detail</button>
                            {canCreate && (
                              <button onClick={(event) => { event.stopPropagation(); setEditData(f); setShowForm(false); window.scrollTo(0,0); }} className="rounded-lg border border-white/10 px-2.5 py-1.5 text-xs font-bold text-amber-200 transition hover:bg-white/10">Edit</button>
                            )}
                            {user.role === "Admin" && (
                              <button onClick={(event) => { event.stopPropagation(); void handleDelete(f.id); }} className="rounded-lg border border-red-400/20 px-2.5 py-1.5 text-xs font-bold text-red-200 transition hover:bg-red-400/10">Arsip</button>
                            )}
                          </>
                        )}
                      </div>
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
      {selectedId && <FindingDetail findingId={selectedId} user={user} onClose={closeFindingDetail} />}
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
    nilai_temuan: initialData?.nilai_temuan ? String(initialData.nilai_temuan) : "",
    prioritas: initialData?.prioritas || "Sedang",
    pic_id: initialData?.action_plans?.[0]?.pic_id || "",
    target_tanggal: initialData?.action_plans?.[0]?.target_tanggal || "",
  });
  
  const [newPt, setNewPt] = useState("");
  const [isAddingPt, setIsAddingPt] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);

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
    if (savingRef.current) return;
    const nilaiTemuan = Number(form.nilai_temuan || 0);
    if (!Number.isFinite(nilaiTemuan) || nilaiTemuan < 0) {
      setFormError("Nilai temuan harus berupa angka nol atau lebih");
      return;
    }
    savingRef.current = true;
    setSaving(true);
    setFormError(null);
    try {
      if (initialData) {
        await api(`/api/findings/${initialData.id}`, { method: "PATCH", body: JSON.stringify({ ...form, nilai_temuan: nilaiTemuan }) });
      } else {
        await api("/api/findings", { method: "POST", body: JSON.stringify({ ...form, nilai_temuan: nilaiTemuan }) });
      }
      onSaved();
    } catch (e) {
      setFormError(e instanceof Error ? e.message : "Gagal menyimpan temuan");
    } finally {
      savingRef.current = false;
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
              {initialData?.nama_pt && !pts.some((pt) => pt.nama === initialData.nama_pt) && (
                <option value={initialData.nama_pt}>{initialData.nama_pt}</option>
              )}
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
        <label className={labelClass}>Rekomendasi tindak lanjut</label>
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
        <input type="text" inputMode="decimal" value={form.nilai_temuan} onChange={e => setForm({...form, nilai_temuan: e.target.value})} className={inputClass} placeholder="Masukkan nilai (contoh: 1250000)" />
      </div>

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