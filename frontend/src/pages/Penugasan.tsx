import { FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { useBranding } from "../lib/branding";
import { printDocument } from "../lib/printDocument";
import { isReadOnly } from "../lib/roles";
import type { AuditAssignment, AuditProgram, AuditTemplate, Finding, MasterItem, PkptPlan, User } from "../types";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { Spinner } from "../components/icons";

type AuditorOption = { id: string; nama: string; email: string; role: string };
type PicOption = { id: string; nama: string; departemen?: string | null };

const EMPTY_FORM = {
  nomor_surat: "",
  judul: "",
  area_audit: "",
  auditor_id: "",
  pkpt_id: "",
  template_id: "",
  tanggal_mulai: "",
  tanggal_selesai: "",
  status: "Aktif",
};

/**
 * Penugasan Audit: surat tugas yang dibuat dari template (snapshot teksnya
 * bisa diubah), program audit + checklist dari template, dan temuan yang
 * lahir dari penugasan ini.
 */
export default function Penugasan({ user }: { user: User }) {
  const { branding, logoUrl } = useBranding();
  const [suratPreviewOpen, setSuratPreviewOpen] = useState(false);
  const navigate = useNavigate();
  const canEdit = (user.role === "Admin" || user.role === "Auditor") && !isReadOnly(user);
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [auditors, setAuditors] = useState<AuditorOption[]>([]);
  const [pkptList, setPkptList] = useState<PkptPlan[]>([]);
  const [suratTemplates, setSuratTemplates] = useState<AuditTemplate[]>([]);
  const [programTemplates, setProgramTemplates] = useState<AuditTemplate[]>([]);
  const [areas, setAreas] = useState<MasterItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [additionalAuditorIds, setAdditionalAuditorIds] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<AuditAssignment | null>(null);
  const [deleting, setDeleting] = useState(false);

  const [selected, setSelected] = useState<AuditAssignment | null>(null);
  const [suratText, setSuratText] = useState("");
  const [savingSurat, setSavingSurat] = useState(false);
  const [programs, setPrograms] = useState<AuditProgram[]>([]);
  const [programTemplateId, setProgramTemplateId] = useState("");
  const [programBusy, setProgramBusy] = useState(false);
  const [deleteProgramTarget, setDeleteProgramTarget] = useState<AuditProgram | null>(null);
  const [relatedFindings, setRelatedFindings] = useState<Finding[]>([]);
  const [pics, setPics] = useState<PicOption[]>([]);
  const [newFindingJudul, setNewFindingJudul] = useState("");
  const [newFindingPic, setNewFindingPic] = useState("");
  const [newFindingTarget, setNewFindingTarget] = useState("");
  const [creatingFinding, setCreatingFinding] = useState(false);

  const loadAssignments = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: AuditAssignment[] }>("/api/planning/assignments");
      setAssignments(res.data || []);
      setSelected((prev) => {
        if (!prev) return prev;
        return (res.data || []).find((a) => a.id === prev.id) ?? null;
      });
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat penugasan");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadAssignments();
    api<{ data: AuditorOption[] }>("/api/planning/auditors").then((r) => setAuditors(r.data || [])).catch(() => undefined);
    api<{ data: PkptPlan[] }>("/api/planning/pkpt").then((r) => setPkptList(r.data || [])).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates?kind=surat_tugas").then((r) => setSuratTemplates((r.data || []).filter((t) => t.is_active === 1))).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates").then((r) => setProgramTemplates((r.data || []).filter((t) => t.is_active === 1 && (t.kind === "program_audit" || t.kind === "checklist")))).catch(() => undefined);
    api<{ data: MasterItem[] }>("/api/master/items?kind=area_audit").then((r) => setAreas((r.data || []).filter((a) => a.is_active === 1))).catch(() => undefined);
    api<{ data: PicOption[] }>("/api/findings/pics").then((r) => setPics(r.data || [])).catch(() => undefined);
  }, [loadAssignments]);

  const loadPrograms = useCallback(async (assignmentId: string) => {
    try {
      const res = await api<{ data: AuditProgram[] }>(`/api/planning/assignments/${assignmentId}/programs`);
      setPrograms(res.data || []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat program audit");
    }
  }, []);

  const loadRelatedFindings = useCallback(async (assignmentId: string) => {
    try {
      const res = await api<{ data: Finding[] }>(`/api/findings?assignment_id=${encodeURIComponent(assignmentId)}&page=1`);
      setRelatedFindings(res.data || []);
    } catch {
      setRelatedFindings([]);
    }
  }, []);

  useEffect(() => {
    if (selected) {
      setSuratText(selected.surat_tugas_text || "");
      void loadPrograms(selected.id);
      void loadRelatedFindings(selected.id);
    } else {
      setPrograms([]);
      setRelatedFindings([]);
      setSuratText("");
    }
  }, [selected?.id, loadPrograms, loadRelatedFindings]); // eslint-disable-line react-hooks/exhaustive-deps

  function selectAssignment(a: AuditAssignment) {
    setSelected(a);
    setSuratText(a.surat_tugas_text || "");
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.nomor_surat.trim() || !form.judul.trim() || !form.area_audit.trim() || !form.auditor_id) {
      notify.error("Nomor surat, judul, area audit, dan auditor wajib diisi");
      return;
    }
    setSaving(true);
    try {
      const body = {
        nomor_surat: form.nomor_surat.trim(),
        judul: form.judul.trim(),
        area_audit: form.area_audit.trim(),
        auditor_id: form.auditor_id,
        pkpt_id: form.pkpt_id || null,
        template_id: form.template_id || null,
        tanggal_mulai: form.tanggal_mulai || null,
        tanggal_selesai: form.tanggal_selesai || null,
        status: form.status,
        additional_auditor_ids: additionalAuditorIds,
      };
      if (editingId) {
        const res = await api<{ surat_tugas_text?: string | null }>(`/api/planning/assignments/${editingId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success("Penugasan berhasil diperbarui");
        if (res.surat_tugas_text !== undefined) setSuratText(res.surat_tugas_text || "");
      } else {
        await api("/api/planning/assignments", { method: "POST", body: JSON.stringify(body) });
        notify.success("Penugasan berhasil dibuat" + (form.template_id ? " — surat tugas dibuat dari template" : ""));
      }
      setEditingId(null);
      setForm(EMPTY_FORM);
      setAdditionalAuditorIds([]);
      await loadAssignments();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan penugasan");
    } finally {
      setSaving(false);
    }
  }

  function startEdit(a: AuditAssignment) {
    setEditingId(a.id);
    setForm({
      nomor_surat: a.nomor_surat,
      judul: a.judul,
      area_audit: a.area_audit,
      auditor_id: a.auditor_id,
      pkpt_id: a.pkpt_id || "",
      template_id: a.template_id || "",
      tanggal_mulai: a.tanggal_mulai || "",
      tanggal_selesai: a.tanggal_selesai || "",
      status: a.status,
    });
    setAdditionalAuditorIds((a.team_ids || "").split(",").filter(Boolean));
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  async function saveSurat() {
    if (!selected) return;
    setSavingSurat(true);
    try {
      await api(`/api/planning/assignments/${selected.id}`, {
        method: "PUT",
        body: JSON.stringify({
          nomor_surat: selected.nomor_surat,
          judul: selected.judul,
          area_audit: selected.area_audit,
          auditor_id: selected.auditor_id,
          pkpt_id: selected.pkpt_id || null,
          template_id: selected.template_id || null,
          tanggal_mulai: selected.tanggal_mulai || null,
          tanggal_selesai: selected.tanggal_selesai || null,
          status: selected.status,
          surat_tugas_text: suratText,
        }),
      });
      notify.success("Teks surat tugas berhasil diperbarui");
      await loadAssignments();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan surat tugas");
    } finally {
      setSavingSurat(false);
    }
  }

  async function createProgram() {
    if (!selected || programBusy) return;
    setProgramBusy(true);
    try {
      await api(`/api/planning/assignments/${selected.id}/programs`, {
        method: "POST",
        body: JSON.stringify({ template_id: programTemplateId || undefined }),
      });
      notify.success("Program audit dibuat dari template");
      setProgramTemplateId("");
      await loadPrograms(selected.id);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal membuat program audit");
    } finally {
      setProgramBusy(false);
    }
  }

  async function toggleChecklist(itemId: string, done: boolean) {
    try {
      await api(`/api/planning/checklist-items/${itemId}`, { method: "PUT", body: JSON.stringify({ is_done: done }) });
      if (selected) await loadPrograms(selected.id);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal memperbarui checklist");
    }
  }

  async function confirmDeleteProgram() {
    if (!deleteProgramTarget || !selected) return;
    try {
      await api(`/api/planning/programs/${deleteProgramTarget.id}`, { method: "DELETE" });
      notify.success("Program audit dihapus");
      setDeleteProgramTarget(null);
      await loadPrograms(selected.id);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus program audit");
    }
  }

  async function confirmDeleteAssignment() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/api/planning/assignments/${deleteTarget.id}`, { method: "DELETE" });
      notify.success("Penugasan berhasil dihapus");
      if (selected?.id === deleteTarget.id) setSelected(null);
      setDeleteTarget(null);
      await loadAssignments();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus penugasan");
    } finally {
      setDeleting(false);
    }
  }

  async function createFindingFromAssignment(e: FormEvent) {
    e.preventDefault();
    if (!selected || creatingFinding) return;
    if (!newFindingJudul.trim() || !newFindingPic || !newFindingTarget) {
      notify.error("Judul temuan, PIC, dan target tanggal wajib diisi");
      return;
    }
    setCreatingFinding(true);
    try {
      const created = await api<{ id: string }>("/api/findings", {
        method: "POST",
        body: JSON.stringify({
          judul: newFindingJudul.trim(),
          deskripsi: `Temuan dari penugasan ${selected.nomor_surat} (${selected.judul}). Lengkapi kondisi, kriteria, sebab, akibat, dan rekomendasi pada detail temuan.`,
          action_plan: "Susun dan laksanakan action plan tindak lanjut atas temuan ini",
          pic_id: newFindingPic,
          target_tanggal: newFindingTarget,
          no_laporan: selected.nomor_surat,
          periode: String(new Date().getFullYear()),
          nama_pt: selected.area_audit,
          prioritas: "Sedang",
          tipe_risiko: "Operasional",
          nilai_temuan: 0,
          assignment_id: selected.id,
        }),
      });
      notify.success("Temuan dibuat dari penugasan");
      setNewFindingJudul("");
      await loadRelatedFindings(selected.id);
      navigate(`/findings?open=${encodeURIComponent(created.id)}`);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal membuat temuan");
    } finally {
      setCreatingFinding(false);
    }
  }

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Penugasan audit tersedia untuk Admin, Auditor, dan Manajemen (read-only)." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <datalist id="penugasan-area-options">
        {areas.map((a) => <option key={a.id} value={a.nama} />)}
      </datalist>

      <section className="glass-panel rounded-xl p-5">
        <h2 className="text-slate-900 font-bold">Penugasan Audit &amp; Surat Tugas</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Setiap penugasan dapat dibuat dari PKPT dan template surat tugas. Pilih penugasan untuk melihat surat tugas, program audit &amp; checklist, serta temuan terkait.
        </p>

        {canEdit && (
          <form onSubmit={submit} className="mt-4 grid gap-3 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4 sm:grid-cols-2 lg:grid-cols-4">
            <div>
              <label htmlFor="asg-nomor" className="field-label">Nomor Surat Tugas *</label>
              <input id="asg-nomor" className="field" value={form.nomor_surat} required maxLength={80} onChange={(e) => setForm({ ...form, nomor_surat: e.target.value })} placeholder="ST-001/IA/2026" />
            </div>
            <div className="lg:col-span-2">
              <label htmlFor="asg-judul" className="field-label">Judul Penugasan *</label>
              <input id="asg-judul" className="field" value={form.judul} required maxLength={250} onChange={(e) => setForm({ ...form, judul: e.target.value })} placeholder="Audit persediaan semester I" />
            </div>
            <div>
              <label htmlFor="asg-area" className="field-label">Area Audit *</label>
              <input id="asg-area" className="field" value={form.area_audit} required maxLength={150} list="penugasan-area-options" onChange={(e) => setForm({ ...form, area_audit: e.target.value })} />
            </div>
            <div>
              <label htmlFor="asg-auditor" className="field-label">Auditor *</label>
              <select id="asg-auditor" className="field select-chevron" value={form.auditor_id} required onChange={(e) => setForm({ ...form, auditor_id: e.target.value })}>
                <option value="">Pilih auditor…</option>
                {auditors.map((a) => <option key={a.id} value={a.id}>{a.nama} ({a.role === "Admin" ? "Super Admin" : a.role})</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="asg-team" className="field-label">Anggota Tim Tambahan (opsional)</label>
              <select
                id="asg-team"
                multiple
                className="field h-[74px] py-1"
                value={additionalAuditorIds}
                onChange={(e) => setAdditionalAuditorIds(Array.from(e.target.selectedOptions, (o) => o.value))}
                aria-describedby="asg-team-help"
              >
                {auditors.filter((a) => a.id !== form.auditor_id).map((a) => (
                  <option key={a.id} value={a.id}>{a.nama} ({a.role === "Admin" ? "Super Admin" : a.role})</option>
                ))}
              </select>
              <p id="asg-team-help" className="mt-1 text-[11px] text-slate-500">Ctrl/Cmd + klik untuk memilih beberapa auditor.</p>
            </div>
            <div>
              <label htmlFor="asg-pkpt" className="field-label">Dari PKPT (opsional)</label>
              <select id="asg-pkpt" className="field select-chevron" value={form.pkpt_id} onChange={(e) => setForm({ ...form, pkpt_id: e.target.value })}>
                <option value="">— Tidak terkait —</option>
                {pkptList.map((p) => <option key={p.id} value={p.id}>{p.tahun} — {p.nama}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="asg-template" className="field-label">Template Surat Tugas</label>
              <select id="asg-template" className="field select-chevron" value={form.template_id} onChange={(e) => setForm({ ...form, template_id: e.target.value })}>
                <option value="">— Tanpa template —</option>
                {suratTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
              </select>
            </div>
            <div>
              <label htmlFor="asg-status" className="field-label">Status</label>
              <select id="asg-status" className="field select-chevron" value={form.status} onChange={(e) => setForm({ ...form, status: e.target.value })}>
                <option>Aktif</option>
                <option>Selesai</option>
                <option>Dibatalkan</option>
              </select>
            </div>
            <div>
              <label htmlFor="asg-mulai" className="field-label">Tanggal Mulai</label>
              <input id="asg-mulai" className="field" type="date" value={form.tanggal_mulai} onChange={(e) => setForm({ ...form, tanggal_mulai: e.target.value })} />
            </div>
            <div>
              <label htmlFor="asg-selesai" className="field-label">Tanggal Selesai</label>
              <input id="asg-selesai" className="field" type="date" value={form.tanggal_selesai} onChange={(e) => setForm({ ...form, tanggal_selesai: e.target.value })} />
            </div>
            <div className="flex items-end gap-2">
              <button type="submit" disabled={saving || auditors.length === 0} className="btn-primary px-4">
                {saving ? "Menyimpan…" : editingId ? "Simpan Perubahan" : "Buat Penugasan + Surat Tugas"}
              </button>
              {editingId && (
                <button type="button" className="btn-secondary px-3" onClick={() => { setEditingId(null); setForm(EMPTY_FORM); }}>
                  Batal
                </button>
              )}
            </div>
            {auditors.length === 0 && <p className="text-xs text-amber-800 sm:col-span-2">Belum ada auditor aktif. Minta Super Admin membuat akun Auditor/Admin terlebih dahulu.</p>}
          </form>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 font-medium text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Memuat penugasan…</div>
        ) : assignments.length === 0 ? (
          <EmptyState icon="list" title="Belum ada penugasan audit." desc={canEdit ? "Buat penugasan pertama dari formulir di atas." : "Minta Admin/Auditor membuat penugasan."} />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr><th scope="col" className="th">Nomor Surat</th><th scope="col" className="th">Judul</th><th scope="col" className="th">Area</th><th scope="col" className="th">Auditor</th><th scope="col" className="th">Status</th><th scope="col" className="th text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {assignments.map((a) => (
                  <tr key={a.id} className={`hover:bg-slate-900/5 ${selected?.id === a.id ? "bg-teal-50/70" : ""}`}>
                    <td className="px-4 py-2.5 font-mono text-xs font-bold text-teal-800">{a.nomor_surat}</td>
                    <td className="px-4 py-2.5"><span className="font-medium text-slate-800">{a.judul}</span>{a.pkpt_nama && <span className="block text-xs text-slate-500">PKPT: {a.pkpt_nama}</span>}</td>
                    <td className="px-4 py-2.5 text-slate-600">{a.area_audit}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {a.auditor_nama || "—"}
                      {a.team_nama && <span className="block text-xs text-slate-500">Tim: {a.team_nama}</span>}
                    </td>
                    <td className="px-4 py-2.5"><span className="rounded-full border border-teal-200 bg-teal-50 px-2 py-0.5 text-xs font-bold text-teal-800">{a.status}</span></td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" onClick={() => selectAssignment(a)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]">
                        Detail
                      </button>
                      {canEdit && (
                        <>
                          <button type="button" onClick={() => startEdit(a)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-900/[0.06] lg:min-h-[32px]">
                            Edit
                          </button>
                          <button type="button" onClick={() => setDeleteTarget(a)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]">
                            Hapus
                          </button>
                        </>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {selected && (
        <section className="glass-panel rounded-xl p-5" aria-label={`Detail penugasan ${selected.nomor_surat}`}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="text-slate-900 font-bold">{selected.judul}</h2>
              <p className="text-xs text-slate-500">{selected.nomor_surat} · {selected.area_audit} · Auditor: {selected.auditor_nama || "—"}{selected.tanggal_mulai ? ` · ${selected.tanggal_mulai}${selected.tanggal_selesai ? ` s.d. ${selected.tanggal_selesai}` : ""}` : ""}</p>
            </div>
            <button type="button" className="btn-ghost px-3" onClick={() => setSelected(null)}>Tutup Detail</button>
          </div>

          <div className="mt-5 grid gap-5 lg:grid-cols-2">
            <div>
              <h3 className="text-sm font-bold text-slate-900">Surat Tugas</h3>
              {canEdit ? (
                <>
                  <textarea className="field mt-2 font-mono text-xs leading-relaxed" rows={12} value={suratText} onChange={(e) => setSuratText(e.target.value)} aria-label="Teks surat tugas" />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="btn-primary px-4" disabled={savingSurat} onClick={() => void saveSurat()}>
                      {savingSurat ? "Menyimpan…" : "Simpan Teks Surat Tugas"}
                    </button>
                    <button type="button" className="btn-secondary px-4" disabled={!suratText.trim()} onClick={() => setSuratPreviewOpen(true)}>
                      Cetak Surat Tugas
                    </button>
                  </div>
                </>
              ) : suratText ? (
                <pre className="mt-2 max-h-[420px] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-900/10 bg-slate-900/[0.03] p-4 font-mono text-xs leading-relaxed text-slate-800">{suratText}</pre>
              ) : (
                <p className="mt-2 text-sm italic text-slate-500">Belum ada teks surat tugas. Buat penugasan dengan memilih template surat tugas.</p>
              )}

              <h3 className="mt-6 text-sm font-bold text-slate-900">Temuan dari Penugasan Ini</h3>
              {relatedFindings.length === 0 ? (
                <p className="mt-2 text-sm italic text-slate-500">Belum ada temuan terkait.</p>
              ) : (
                <ul className="mt-2 space-y-1.5">
                  {relatedFindings.map((f) => (
                    <li key={f.id}>
                      <button type="button" className="w-full rounded-lg border border-slate-900/10 bg-surface px-3 py-2 text-left text-sm hover:border-teal-600/40" onClick={() => navigate(`/findings?open=${encodeURIComponent(f.id)}`)}>
                        <span className="font-mono text-xs font-bold text-teal-800">{f.nomor}</span>{" "}
                        <span className="text-slate-800">{f.judul}</span>{" "}
                        <span className="text-xs text-slate-500">· {f.status}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              )}

              {canEdit && (
                <form onSubmit={createFindingFromAssignment} className="mt-3 grid gap-2 rounded-xl border border-dashed border-teal-700/30 bg-teal-50/50 p-3">
                  <p className="text-xs font-bold uppercase tracking-wide text-teal-800">Buat Temuan dari Penugasan</p>
                  <input className="field" value={newFindingJudul} required maxLength={250} onChange={(e) => setNewFindingJudul(e.target.value)} placeholder="Judul temuan (kondisi singkat)" aria-label="Judul temuan baru" />
                  <div className="grid grid-cols-2 gap-2">
                    <select className="field select-chevron" value={newFindingPic} required onChange={(e) => setNewFindingPic(e.target.value)} aria-label="PIC temuan">
                      <option value="">Pilih PIC…</option>
                      {pics.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
                    </select>
                    <input className="field" type="date" value={newFindingTarget} required onChange={(e) => setNewFindingTarget(e.target.value)} aria-label="Target tanggal action plan" />
                  </div>
                  <button type="submit" className="btn-primary justify-self-start px-4" disabled={creatingFinding}>
                    {creatingFinding ? "Membuat…" : "Buat Temuan & Buka Detail"}
                  </button>
                </form>
              )}
            </div>

            <div>
              <h3 className="text-sm font-bold text-slate-900">Program Audit &amp; Checklist</h3>
              {canEdit && (
                <div className="mt-2 flex flex-wrap items-end gap-2">
                  <div className="min-w-[220px] flex-1">
                    <label htmlFor="program-template" className="field-label">Template program/checklist</label>
                    <select id="program-template" className="field select-chevron" value={programTemplateId} onChange={(e) => setProgramTemplateId(e.target.value)}>
                      <option value="">— Kosong (tanpa item) —</option>
                      {programTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
                    </select>
                  </div>
                  <button type="button" className="btn-primary px-4" disabled={programBusy} onClick={() => void createProgram()}>
                    {programBusy ? "Membuat…" : "Buat Program dari Template"}
                  </button>
                </div>
              )}

              {programs.length === 0 ? (
                <p className="mt-3 text-sm italic text-slate-500">Belum ada program audit untuk penugasan ini.</p>
              ) : (
                <div className="mt-3 space-y-4">
                  {programs.map((p) => {
                    const doneCount = p.items.filter((i) => i.is_done === 1).length;
                    return (
                      <div key={p.id} className="rounded-xl border border-slate-900/10 p-4">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <p className="text-sm font-bold text-slate-900">{p.nama}</p>
                          <span className="text-xs font-semibold text-slate-500">{doneCount}/{p.items.length} selesai</span>
                        </div>
                        {p.template_nama && <p className="text-xs text-slate-500">Sumber template: {p.template_nama}</p>}
                        <div className="mt-2 h-2 overflow-hidden rounded-full bg-slate-900/10">
                          <div className="h-full rounded-full bg-teal-600 transition-all" style={{ width: `${p.items.length ? Math.round((doneCount / p.items.length) * 100) : 0}%` }} />
                        </div>
                        <ul className="mt-3 space-y-1.5">
                          {p.items.map((item) => (
                            <li key={item.id}>
                              <label className={`flex items-start gap-2.5 rounded-lg border px-3 py-2 text-sm ${item.is_done === 1 ? "border-emerald-200 bg-emerald-50 text-slate-500" : "border-slate-900/10 bg-surface text-slate-800"} ${canEdit ? "cursor-pointer" : ""}`}>
                                <input
                                  type="checkbox"
                                  className="mt-0.5 h-4 w-4 shrink-0 accent-teal-700"
                                  checked={item.is_done === 1}
                                  disabled={!canEdit}
                                  onChange={(e) => void toggleChecklist(item.id, e.target.checked)}
                                />
                                <span className={item.is_done === 1 ? "line-through" : ""}>{item.item_text}</span>
                              </label>
                            </li>
                          ))}
                        </ul>
                        {canEdit && (
                          <button type="button" className="mt-3 text-sm font-bold text-red-700 hover:underline" onClick={() => setDeleteProgramTarget(p)}>
                            Hapus Program
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </section>
      )}

      {suratPreviewOpen && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Cetak Surat Tugas">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={() => setSuratPreviewOpen(false)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-surface p-6 shadow-pop sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Pratinjau Surat Tugas</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => printDocument({
                    title: "Surat Tugas",
                    companyName: branding.company_name || branding.app_name,
                    subtitle: branding.app_subtitle,
                    logoUrl,
                    content: suratText,
                  })}>Cetak / Simpan PDF</button>
                  <button type="button" className="btn-secondary px-4" onClick={() => setSuratPreviewOpen(false)}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{suratText}</pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Arsipkan Penugasan"
        message={deleteTarget ? `Arsipkan penugasan "${deleteTarget.nomor_surat}: ${deleteTarget.judul}"? Program, checklist, dan tim tetap tersimpan untuk retensi audit.` : ""}
        confirmLabel="Ya, Arsipkan"
        tone="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDeleteAssignment()}
      />
      <ConfirmDialog
        open={deleteProgramTarget !== null}
        title="Hapus Program Audit"
        message={deleteProgramTarget ? `Hapus program "${deleteProgramTarget.nama}" beserta ${deleteProgramTarget.items.length} item checklistnya?` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        onCancel={() => setDeleteProgramTarget(null)}
        onConfirm={() => void confirmDeleteProgram()}
      />
    </div>
  );
}
