import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { isReadOnly } from "../lib/roles";
import type { AuditUniverseItem, MasterItem, PkptPlan, User } from "../types";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { Spinner } from "../components/icons";

const PKPT_STATUSES = ["Direncanakan", "Berlangsung", "Selesai", "Ditunda"];

type DeleteTarget =
  | { type: "universe"; item: AuditUniverseItem }
  | { type: "pkpt"; item: PkptPlan }
  | null;

/**
 * Perencanaan Audit: Audit Universe (peta area & risiko) dan PKPT
 * (rencana audit tahunan). Area audit diambil dari Master Data bila ada
 * (datalist), tetapi tetap bisa diketik bebas agar tidak terkunci.
 */
export default function Perencanaan({ user }: { user: User }) {
  const canEdit = (user.role === "Admin" || user.role === "Auditor") && !isReadOnly(user);
  const [universe, setUniverse] = useState<AuditUniverseItem[]>([]);
  const [pkpt, setPkpt] = useState<PkptPlan[]>([]);
  const [areas, setAreas] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<DeleteTarget>(null);
  const [deleting, setDeleting] = useState(false);

  const [uniForm, setUniForm] = useState({ nama: "", area_audit: "", tingkat_risiko: "Sedang", prioritas: "", deskripsi: "", is_active: true });
  const [uniEditingId, setUniEditingId] = useState<string | null>(null);
  const [pkptForm, setPkptForm] = useState({
    tahun: String(new Date().getFullYear()),
    nama: "",
    area_audit: "",
    tujuan: "",
    ruang_lingkup: "",
    jadwal_mulai: "",
    jadwal_selesai: "",
    penanggung_jawab: "",
    status: "Direncanakan",
    universe_id: "",
  });
  const [pkptEditingId, setPkptEditingId] = useState<string | null>(null);
  const [savingUni, setSavingUni] = useState(false);
  const [savingPkpt, setSavingPkpt] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [uniRes, pkptRes, areaRes] = await Promise.all([
        api<{ data: AuditUniverseItem[] }>("/api/planning/universe"),
        api<{ data: PkptPlan[] }>("/api/planning/pkpt"),
        api<{ data: MasterItem[] }>("/api/master/items?kind=area_audit").catch(() => ({ data: [] as MasterItem[] })),
      ]);
      setUniverse(uniRes.data || []);
      setPkpt(pkptRes.data || []);
      setAreas((areaRes.data || []).filter((a) => a.is_active === 1));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat data perencanaan");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function submitUniverse(e: FormEvent) {
    e.preventDefault();
    setSavingUni(true);
    try {
      const body = { ...uniForm, prioritas: uniForm.prioritas.trim() || undefined, deskripsi: uniForm.deskripsi.trim() || undefined };
      if (uniEditingId) {
        await api(`/api/planning/universe/${uniEditingId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success("Objek audit universe diperbarui");
      } else {
        await api("/api/planning/universe", { method: "POST", body: JSON.stringify(body) });
        notify.success("Objek audit universe ditambahkan");
      }
      setUniEditingId(null);
      setUniForm({ nama: "", area_audit: "", tingkat_risiko: "Sedang", prioritas: "", deskripsi: "", is_active: true });
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan audit universe");
    } finally {
      setSavingUni(false);
    }
  }

  async function submitPkpt(e: FormEvent) {
    e.preventDefault();
    setSavingPkpt(true);
    try {
      const body = {
        ...pkptForm,
        tahun: Number(pkptForm.tahun),
        tujuan: pkptForm.tujuan.trim() || undefined,
        ruang_lingkup: pkptForm.ruang_lingkup.trim() || undefined,
        jadwal_mulai: pkptForm.jadwal_mulai || undefined,
        jadwal_selesai: pkptForm.jadwal_selesai || undefined,
        penanggung_jawab: pkptForm.penanggung_jawab.trim() || undefined,
      };
      if (pkptEditingId) {
        await api(`/api/planning/pkpt/${pkptEditingId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success("Rencana PKPT diperbarui");
      } else {
        await api("/api/planning/pkpt", { method: "POST", body: JSON.stringify(body) });
        notify.success("Rencana PKPT ditambahkan");
      }
      setPkptEditingId(null);
      setPkptForm({ tahun: String(new Date().getFullYear()), nama: "", area_audit: "", tujuan: "", ruang_lingkup: "", jadwal_mulai: "", jadwal_selesai: "", penanggung_jawab: "", status: "Direncanakan", universe_id: "" });
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan rencana PKPT");
    } finally {
      setSavingPkpt(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      if (deleteTarget.type === "universe") {
        await api(`/api/planning/universe/${deleteTarget.item.id}`, { method: "DELETE" });
      } else {
        await api(`/api/planning/pkpt/${deleteTarget.item.id}`, { method: "DELETE" });
      }
      notify.success("Data perencanaan berhasil dihapus");
      setDeleteTarget(null);
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus data perencanaan");
    } finally {
      setDeleting(false);
    }
  }

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Perencanaan audit tersedia untuk Admin, Auditor, dan Manajemen (read-only)." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <datalist id="area-audit-options">
        {areas.map((a) => <option key={a.id} value={a.nama} />)}
      </datalist>

      <section className="glass-panel rounded-xl p-5" aria-label="Audit universe">
        <h2 className="text-slate-900 font-bold">Audit Universe &amp; Risk Assessment</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Peta seluruh area yang bisa diaudit beserta tingkat risikonya — dasar penyusunan PKPT tahunan.
        </p>

        {canEdit && (
          <form onSubmit={submitUniverse} className="mt-4 grid gap-3 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="uni-nama" className="field-label">Nama Objek Audit *</label>
              <input id="uni-nama" className="field" value={uniForm.nama} required maxLength={200} onChange={(e) => setUniForm({ ...uniForm, nama: e.target.value })} placeholder="Contoh: Piutang usaha cabang" />
            </div>
            <div>
              <label htmlFor="uni-area" className="field-label">Area Audit *</label>
              <input id="uni-area" className="field" value={uniForm.area_audit} required maxLength={150} list="area-audit-options" onChange={(e) => setUniForm({ ...uniForm, area_audit: e.target.value })} placeholder="Pilih dari Master Data atau ketik baru" />
            </div>
            <div>
              <label htmlFor="uni-risiko" className="field-label">Tingkat Risiko</label>
              <select id="uni-risiko" className="field select-chevron" value={uniForm.tingkat_risiko} onChange={(e) => setUniForm({ ...uniForm, tingkat_risiko: e.target.value })}>
                <option>Tinggi</option>
                <option>Sedang</option>
                <option>Rendah</option>
              </select>
            </div>
            <div>
              <label htmlFor="uni-prioritas" className="field-label">Prioritas</label>
              <input id="uni-prioritas" className="field" value={uniForm.prioritas} maxLength={60} onChange={(e) => setUniForm({ ...uniForm, prioritas: e.target.value })} placeholder="Contoh: Prioritas 1" />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="uni-deskripsi" className="field-label">Deskripsi Risiko</label>
              <input id="uni-deskripsi" className="field" value={uniForm.deskripsi} maxLength={1000} onChange={(e) => setUniForm({ ...uniForm, deskripsi: e.target.value })} placeholder="Risiko utama pada area ini (opsional)" />
            </div>
            <div className="flex items-end gap-2">
              <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={uniForm.is_active} onChange={(e) => setUniForm({ ...uniForm, is_active: e.target.checked })} />
                Aktif
              </label>
              <button type="submit" disabled={savingUni} className="btn-primary px-4">
                {savingUni ? "Menyimpan…" : uniEditingId ? "Simpan" : "Tambah Objek"}
              </button>
              {uniEditingId && (
                <button type="button" className="btn-secondary px-3" onClick={() => { setUniEditingId(null); setUniForm({ nama: "", area_audit: "", tingkat_risiko: "Sedang", prioritas: "", deskripsi: "", is_active: true }); }}>
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 font-medium text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Memuat audit universe…</div>
        ) : universe.length === 0 ? (
          <EmptyState icon="layers" title="Audit universe masih kosong." desc={canEdit ? "Tambah objek audit pertama dari formulir di atas." : "Minta Admin/Auditor mengisi audit universe."} />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr><th scope="col" className="th">Objek Audit</th><th scope="col" className="th">Area</th><th scope="col" className="th">Risiko</th><th scope="col" className="th">Prioritas</th><th scope="col" className="th">Status</th>{canEdit && <th scope="col" className="th text-right">Aksi</th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {universe.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-900/5">
                    <td className="px-4 py-2.5"><span className="font-medium text-slate-800">{u.nama}</span>{u.deskripsi && <span className="block max-w-[320px] truncate text-xs text-slate-500" title={u.deskripsi}>{u.deskripsi}</span>}</td>
                    <td className="px-4 py-2.5 text-slate-600">{u.area_audit}</td>
                    <td className="px-4 py-2.5 text-slate-700">{u.tingkat_risiko}</td>
                    <td className="px-4 py-2.5 text-slate-600">{u.prioritas || "—"}</td>
                    <td className="px-4 py-2.5">{u.is_active === 1 ? <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800">Aktif</span> : <span className="rounded-full border border-slate-300 bg-slate-100 px-2 py-0.5 text-xs font-bold text-slate-600">Nonaktif</span>}</td>
                    {canEdit && (
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-900/[0.06] lg:min-h-[32px]" onClick={() => { setUniEditingId(u.id); setUniForm({ nama: u.nama, area_audit: u.area_audit, tingkat_risiko: u.tingkat_risiko, prioritas: u.prioritas || "", deskripsi: u.deskripsi || "", is_active: u.is_active === 1 }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                          Edit
                        </button>
                        <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]" onClick={() => setDeleteTarget({ type: "universe", item: u })}>
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="glass-panel rounded-xl p-5" aria-label="PKPT tahunan">
        <h2 className="text-slate-900 font-bold">PKPT — Perencanaan Audit Tahunan</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Rencana audit per tahun berdasarkan audit universe. Dari sini penugasan audit dibuat di menu Penugasan.
        </p>

        {canEdit && (
          <form onSubmit={submitPkpt} className="mt-4 grid gap-3 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="pkpt-tahun" className="field-label">Tahun *</label>
              <input id="pkpt-tahun" className="field" type="number" min={2000} max={2100} value={pkptForm.tahun} required onChange={(e) => setPkptForm({ ...pkptForm, tahun: e.target.value })} />
            </div>
            <div>
              <label htmlFor="pkpt-nama" className="field-label">Nama Rencana *</label>
              <input id="pkpt-nama" className="field" value={pkptForm.nama} required maxLength={200} onChange={(e) => setPkptForm({ ...pkptForm, nama: e.target.value })} placeholder="Contoh: Audit persediaan semester I" />
            </div>
            <div>
              <label htmlFor="pkpt-area" className="field-label">Area Audit *</label>
              <input id="pkpt-area" className="field" value={pkptForm.area_audit} required maxLength={150} list="area-audit-options" onChange={(e) => setPkptForm({ ...pkptForm, area_audit: e.target.value })} />
            </div>
            <div>
              <label htmlFor="pkpt-status" className="field-label">Status</label>
              <select id="pkpt-status" className="field select-chevron" value={pkptForm.status} onChange={(e) => setPkptForm({ ...pkptForm, status: e.target.value })}>
                {PKPT_STATUSES.map((s) => <option key={s}>{s}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pkpt-mulai" className="field-label">Jadwal Mulai</label>
              <input id="pkpt-mulai" className="field" type="date" value={pkptForm.jadwal_mulai} onChange={(e) => setPkptForm({ ...pkptForm, jadwal_mulai: e.target.value })} />
            </div>
            <div>
              <label htmlFor="pkpt-selesai" className="field-label">Jadwal Selesai</label>
              <input id="pkpt-selesai" className="field" type="date" value={pkptForm.jadwal_selesai} onChange={(e) => setPkptForm({ ...pkptForm, jadwal_selesai: e.target.value })} />
            </div>
            <div>
              <label htmlFor="pkpt-universe" className="field-label">Objek Audit Universe</label>
              <select id="pkpt-universe" className="field select-chevron" value={pkptForm.universe_id} onChange={(e) => {
                const nextId = e.target.value;
                const picked = universe.find((u) => u.id === nextId);
                setPkptForm({ ...pkptForm, universe_id: nextId, area_audit: picked ? picked.area_audit : pkptForm.area_audit });
              }}>
                <option value="">— Tidak terkait —</option>
                {universe.map((u) => <option key={u.id} value={u.id}>{u.nama} ({u.area_audit})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="pkpt-pj" className="field-label">Penanggung Jawab</label>
              <input id="pkpt-pj" className="field" value={pkptForm.penanggung_jawab} maxLength={120} onChange={(e) => setPkptForm({ ...pkptForm, penanggung_jawab: e.target.value })} placeholder="Nama penanggung jawab" />
            </div>
            <div>
              <label htmlFor="pkpt-tujuan" className="field-label">Tujuan</label>
              <input id="pkpt-tujuan" className="field" value={pkptForm.tujuan} maxLength={1000} onChange={(e) => setPkptForm({ ...pkptForm, tujuan: e.target.value })} />
            </div>
            <div className="sm:col-span-2 lg:col-span-3">
              <label htmlFor="pkpt-ruang" className="field-label">Ruang Lingkup</label>
              <input id="pkpt-ruang" className="field" value={pkptForm.ruang_lingkup} maxLength={1000} onChange={(e) => setPkptForm({ ...pkptForm, ruang_lingkup: e.target.value })} />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" disabled={savingPkpt} className="btn-primary px-4">
                {savingPkpt ? "Menyimpan…" : pkptEditingId ? "Simpan" : "Tambah Rencana"}
              </button>
              {pkptEditingId && (
                <button type="button" className="btn-secondary px-3" onClick={() => { setPkptEditingId(null); setPkptForm({ tahun: String(new Date().getFullYear()), nama: "", area_audit: "", tujuan: "", ruang_lingkup: "", jadwal_mulai: "", jadwal_selesai: "", penanggung_jawab: "", status: "Direncanakan", universe_id: "" }); }}>
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 font-medium text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Memuat PKPT…</div>
        ) : pkpt.length === 0 ? (
          <EmptyState icon="layers" title="Belum ada rencana PKPT." desc={canEdit ? "Tambah rencana audit tahunan pertama dari formulir di atas." : "Minta Admin/Auditor menyusun PKPT."} />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr><th scope="col" className="th">Tahun</th><th scope="col" className="th">Rencana</th><th scope="col" className="th">Area</th><th scope="col" className="th">Jadwal</th><th scope="col" className="th">Penanggung Jawab</th><th scope="col" className="th">Status</th>{canEdit && <th scope="col" className="th text-right">Aksi</th>}</tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {pkpt.map((p) => (
                  <tr key={p.id} className="hover:bg-slate-900/5">
                    <td className="px-4 py-2.5 font-bold tabular-nums text-slate-800">{p.tahun}</td>
                    <td className="px-4 py-2.5"><span className="font-medium text-slate-800">{p.nama}</span>{p.universe_nama && <span className="block text-xs text-slate-500">Universe: {p.universe_nama}</span>}{p.tujuan && <span className="block max-w-[300px] truncate text-xs text-slate-500" title={p.tujuan}>{p.tujuan}</span>}</td>
                    <td className="px-4 py-2.5 text-slate-600">{p.area_audit}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{p.jadwal_mulai || "—"}{p.jadwal_selesai ? ` s.d. ${p.jadwal_selesai}` : ""}</td>
                    <td className="px-4 py-2.5 text-slate-600">{p.penanggung_jawab || "—"}</td>
                    <td className="px-4 py-2.5"><span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800">{p.status}</span></td>
                    {canEdit && (
                      <td className="px-4 py-2.5 text-right">
                        <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-900/[0.06] lg:min-h-[32px]" onClick={() => { setPkptEditingId(p.id); setPkptForm({ tahun: String(p.tahun), nama: p.nama, area_audit: p.area_audit, tujuan: p.tujuan || "", ruang_lingkup: p.ruang_lingkup || "", jadwal_mulai: p.jadwal_mulai || "", jadwal_selesai: p.jadwal_selesai || "", penanggung_jawab: p.penanggung_jawab || "", status: p.status, universe_id: p.universe_id || "" }); window.scrollTo({ top: 0, behavior: "smooth" }); }}>
                          Edit
                        </button>
                        <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]" onClick={() => setDeleteTarget({ type: "pkpt", item: p })}>
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hapus Data Perencanaan"
        message={deleteTarget ? `Hapus "${deleteTarget.type === "universe" ? deleteTarget.item.nama : deleteTarget.item.nama}" secara permanen?` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
