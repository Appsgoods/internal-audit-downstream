import { FormEvent, useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { isReadOnly } from "../lib/roles";
import type { AuditTemplate, User } from "../types";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { Spinner } from "../components/icons";

const KINDS = [
  { kind: "program_audit", label: "Program Audit" },
  { kind: "checklist", label: "Checklist Prosedur" },
  { kind: "surat_tugas", label: "Surat Tugas" },
  { kind: "berita_acara", label: "Berita Acara" },
  { kind: "laporan", label: "Laporan Hasil Audit" },
] as const;

const EMPTY_FORM = { kind: "program_audit", nama: "", deskripsi: "", konten: "", is_active: true, sort_order: "0" };

/**
 * Template Manager: semua dokumen awal aplikasi (program audit, checklist,
 * surat tugas, berita acara, laporan) adalah data yang bisa diubah,
 * ditambah, dan dihapus Super Admin/Auditor. Placeholder {{kunci}} diisi
 * otomatis saat surat tugas dibuat dari penugasan.
 */
export default function Templates({ user }: { user: User }) {
  const canEdit = (user.role === "Admin" || user.role === "Auditor") && !isReadOnly(user);
  const [kindTab, setKindTab] = useState<string>("semua");
  const [templates, setTemplates] = useState<AuditTemplate[]>([]);
  const [loading, setLoading] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  // Slot penandatangan template (urutan sesuai array) untuk dokumen
  // tanda tangan: jabatan bisa diedit Admin, urutan diatur naik/turun.
  const [signers, setSigners] = useState<string[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [preview, setPreview] = useState<AuditTemplate | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<AuditTemplate | null>(null);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const path = kindTab === "semua" ? "/api/templates" : `/api/templates?kind=${encodeURIComponent(kindTab)}`;
      const res = await api<{ data: AuditTemplate[] }>(path);
      setTemplates(res.data || []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat template");
    } finally {
      setLoading(false);
    }
  }, [kindTab]);

  useEffect(() => { void load(); }, [load]);

  function kindLabel(kind: string) {
    return KINDS.find((k) => k.kind === kind)?.label ?? kind;
  }

  function startEdit(t: AuditTemplate) {
    setEditingId(t.id);
    setForm({
      kind: t.kind,
      nama: t.nama,
      deskripsi: t.deskripsi || "",
      konten: t.konten,
      is_active: t.is_active === 1,
      sort_order: String(t.sort_order ?? 0),
    });
    try {
      const slots = JSON.parse(t.signers_json || "[]") as Array<{ jabatan?: string }>;
      setSigners(slots.map((slot) => slot.jabatan || "").filter(Boolean));
    } catch {
      setSigners([]);
    }
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(EMPTY_FORM);
    setSigners([]);
  }

  function moveSigner(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= signers.length) return;
    const next = [...signers];
    [next[index], next[target]] = [next[target], next[index]];
    setSigners(next);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!form.nama.trim() || !form.konten.trim()) {
      notify.error("Nama dan isi template wajib diisi");
      return;
    }
    setSaving(true);
    try {
      const body = {
        kind: form.kind,
        nama: form.nama.trim(),
        deskripsi: form.deskripsi.trim() || undefined,
        konten: form.konten,
        is_active: form.is_active,
        sort_order: Number(form.sort_order) || 0,
        signers: signers.map((jabatan) => ({ jabatan })).filter((s) => s.jabatan.trim()),
      };
      if (editingId) {
        await api(`/api/templates/${editingId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success("Template berhasil diperbarui");
      } else {
        await api("/api/templates", { method: "POST", body: JSON.stringify(body) });
        notify.success("Template berhasil ditambahkan");
      }
      cancelEdit();
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan template");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleting) return;
    setDeleting(true);
    try {
      await api(`/api/templates/${deleteTarget.id}`, { method: "DELETE" });
      notify.success(`Template "${deleteTarget.nama}" dihapus`);
      setDeleteTarget(null);
      void load();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus template");
    } finally {
      setDeleting(false);
    }
  }

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Halaman template tersedia untuk Admin dan Auditor." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <h2 className="text-lg font-semibold text-slate-900">Template Manager</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Program audit, checklist prosedur, surat tugas, berita acara, dan kerangka laporan hasil audit.
          Semua template awal adalah data yang bisa diedit dan dihapus. Placeholder seperti{" "}
          <code className="rounded bg-slate-900/[0.06] px-1 font-mono text-xs">{"{{perusahaan}}"}</code>,{" "}
          <code className="rounded bg-slate-900/[0.06] px-1 font-mono text-xs">{"{{nomor_surat}}"}</code>, dan{" "}
          <code className="rounded bg-slate-900/[0.06] px-1 font-mono text-xs">{"{{auditor}}"}</code> diisi otomatis saat surat tugas dibuat.
        </p>

        <div className="mt-4 flex gap-1.5 overflow-x-auto pb-1" role="tablist" aria-label="Jenis template">
          <button
            type="button"
            role="tab"
            aria-selected={kindTab === "semua"}
            onClick={() => setKindTab("semua")}
            className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold ${kindTab === "semua" ? "bg-brand text-white" : "border border-slate-900/10 bg-surface text-slate-600 hover:text-slate-900"}`}
          >
            Semua
          </button>
          {KINDS.map((k) => (
            <button
              key={k.kind}
              type="button"
              role="tab"
              aria-selected={kindTab === k.kind}
              onClick={() => setKindTab(k.kind)}
              className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-sm font-bold ${kindTab === k.kind ? "bg-brand text-white" : "border border-slate-900/10 bg-surface text-slate-600 hover:text-slate-900"}`}
            >
              {k.label}
            </button>
          ))}
        </div>

        {canEdit && (
          <form onSubmit={submit} className="mt-4 grid gap-3 rounded-2xl border border-slate-200 bg-slate-50/60 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="tpl-kind" className="field-label">Jenis Template</label>
                <select id="tpl-kind" className="field select-chevron" value={form.kind} onChange={(e) => setForm({ ...form, kind: e.target.value })}>
                  {KINDS.map((k) => <option key={k.kind} value={k.kind}>{k.label}</option>)}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="tpl-nama" className="field-label">Nama Template *</label>
                <input id="tpl-nama" className="field" value={form.nama} required maxLength={200} onChange={(e) => setForm({ ...form, nama: e.target.value })} placeholder="Contoh: Program Audit — Persediaan" />
              </div>
              <div>
                <label htmlFor="tpl-kind-urut" className="field-label">Urutan</label>
                <input id="tpl-kind-urut" className="field" type="number" min={0} max={9999} value={form.sort_order} onChange={(e) => setForm({ ...form, sort_order: e.target.value })} />
              </div>
            </div>
            <div>
              <label htmlFor="tpl-deskripsi" className="field-label">Deskripsi</label>
              <input id="tpl-deskripsi" className="field" value={form.deskripsi} maxLength={500} onChange={(e) => setForm({ ...form, deskripsi: e.target.value })} placeholder="Keterangan singkat (opsional)" />
            </div>
            <div>
              <label htmlFor="tpl-konten" className="field-label">Isi Template *</label>
              <textarea id="tpl-konten" className="field font-mono text-xs leading-relaxed" rows={9} value={form.konten} required onChange={(e) => setForm({ ...form, konten: e.target.value })} placeholder="Tulis isi template di sini. Gunakan {{perusahaan}}, {{nomor_surat}}, {{judul}}, {{area_audit}}, {{auditor}}, {{tanggal_mulai}}, {{tanggal_selesai}} untuk surat tugas." />
            </div>
            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="field-label">Slot Penandatangan (urutan tanda tangan)</span>
                <button type="button" className="btn-secondary px-3" onClick={() => setSigners([...signers, ""])}>
                  + Tambah Slot
                </button>
              </div>
              {signers.length === 0 ? (
                <p className="text-xs italic text-slate-500">
                  Belum ada slot. Saat dokumen tanda tangan dibuat dari template ini, kolom jabatan terisi otomatis.
                </p>
              ) : (
                <ol className="space-y-2">
                  {signers.map((jabatan, idx) => (
                    <li key={idx} className="grid gap-2 rounded-lg border border-slate-900/10 bg-surface p-2 sm:grid-cols-[40px_minmax(0,1fr)_auto]">
                      <span className="flex items-center justify-center text-sm font-bold text-slate-500">{idx + 1}</span>
                      <input
                        className="field"
                        aria-label={`Jabatan penandatangan ${idx + 1}`}
                        value={jabatan}
                        maxLength={120}
                        placeholder="Contoh: Ketua Tim Audit"
                        onChange={(e) => setSigners(signers.map((s, i) => (i === idx ? e.target.value : s)))}
                      />
                      <div className="flex items-center gap-1">
                        <button type="button" className="btn-ghost px-2" aria-label="Naikkan urutan" disabled={idx === 0} onClick={() => moveSigner(idx, -1)}>↑</button>
                        <button type="button" className="btn-ghost px-2" aria-label="Turunkan urutan" disabled={idx === signers.length - 1} onClick={() => moveSigner(idx, 1)}>↓</button>
                        <button type="button" className="btn-ghost px-2 text-red-700" aria-label="Hapus slot" onClick={() => setSigners(signers.filter((_, i) => i !== idx))}>Hapus</button>
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-3">
              <label className="flex min-h-[44px] items-center gap-2 text-sm font-semibold text-slate-700">
                <input type="checkbox" className="h-4 w-4 accent-teal-700" checked={form.is_active} onChange={(e) => setForm({ ...form, is_active: e.target.checked })} />
                Aktif
              </label>
              <button type="submit" disabled={saving} className="btn-primary px-4">
                {saving ? "Menyimpan…" : editingId ? "Simpan Perubahan" : "Tambah Template"}
              </button>
              {editingId && (
                <button type="button" onClick={cancelEdit} className="btn-secondary px-4">
                  Batal
                </button>
              )}
            </div>
          </form>
        )}

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 font-medium text-slate-600">
            <Spinner className="h-5 w-5 text-teal-700" />Memuat template…
          </div>
        ) : templates.length === 0 ? (
          <EmptyState icon="fileText" title="Belum ada template pada jenis ini." desc={canEdit ? "Tambah template pertama dari formulir di atas." : "Minta Admin/Auditor menambahkan template."} />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr>
                  <th scope="col" className="th">Nama</th>
                  <th scope="col" className="th">Jenis</th>
                  <th scope="col" className="th">Deskripsi</th>
                  <th scope="col" className="th">Status</th>
                  <th scope="col" className="th text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {templates.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-900/5 transition-colors">
                    <td className="px-4 py-2.5 font-medium text-slate-800">{t.nama}</td>
                    <td className="px-4 py-2.5 text-slate-600">{kindLabel(t.kind)}</td>
                    <td className="max-w-[240px] truncate px-4 py-2.5 text-slate-500" title={t.deskripsi || undefined}>{t.deskripsi || "—"}</td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${t.is_active === 1 ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-300 bg-slate-100 text-slate-600"}`}>
                        {t.is_active === 1 ? "Aktif" : "Nonaktif"}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <div className="flex flex-wrap items-center justify-end gap-1">
                        <button type="button" onClick={() => setPreview(t)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]">
                          Pratinjau
                        </button>
                        {canEdit && (
                          <>
                            <button type="button" onClick={() => startEdit(t)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-900/[0.06] lg:min-h-[32px]">
                              Edit
                            </button>
                            <button type="button" onClick={() => setDeleteTarget(t)} className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]">
                              Hapus
                            </button>
                          </>
                        )}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {preview && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label={`Pratinjau ${preview.nama}`}>
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm" onClick={() => setPreview(null)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-surface p-6 shadow-pop">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h3 className="text-base font-bold text-slate-900">{preview.nama}</h3>
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">{kindLabel(preview.kind)}</p>
                </div>
                <button type="button" onClick={() => setPreview(null)} className="btn-secondary px-4">Tutup</button>
              </div>
              <pre className="mt-4 max-h-[65vh] overflow-auto whitespace-pre-wrap rounded-xl border border-slate-900/10 bg-slate-900/[0.03] p-4 font-mono text-xs leading-relaxed text-slate-800">{preview.konten}</pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hapus Template"
        message={deleteTarget ? `Hapus template "${deleteTarget.nama}" secara permanen? Penugasan/program yang sudah memakai template ini dengan snapshot isi tidak ikut terhapus.` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
    </div>
  );
}
