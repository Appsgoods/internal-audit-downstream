import { useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { contextToDraft } from "../lib/reportDraft";
import type { ReportContext, ReportOptions } from "../lib/reportHtml";
import type { AuditAssignment, User } from "../types";
import { Spinner } from "../components/icons";
import WordReportUpload from "../components/WordReportUpload";

const STEPS = ["Pilih Penugasan", "Konfirmasi Metadata", "Isi Narasi", "Pilih Temuan"] as const;

const EMPTY_OPTIONS: ReportOptions = {
  kota: "", tanggal: new Date().toISOString().slice(0, 10), kepada: "", tembusan: "", dari: "",
  nomor_laporan: "", audit_title: "", tanggal_pemeriksaan: new Date().toISOString().slice(0, 10),
  periode: "", dasar: "", scope: "", tujuan: "", teknik: "", latar: "", overview: "",
  overview_table: "", sumber_data: "",
};

const META_FIELDS: Array<{ key: keyof ReportOptions; label: string; type?: "date" | "text" }> = [
  { key: "kota", label: "Kota" },
  { key: "tanggal", label: "Tanggal Surat", type: "date" },
  { key: "kepada", label: "Kepada Yth" },
  { key: "tembusan", label: "Tembusan" },
  { key: "dari", label: "Dari" },
  { key: "nomor_laporan", label: "No. Laporan / No. AR" },
  { key: "audit_title", label: "Judul Audit" },
  { key: "tanggal_pemeriksaan", label: "Tanggal Pemeriksaan", type: "date" },
  { key: "periode", label: "Periode Pemeriksaan" },
];

const NARRATIVE_FIELDS: Array<{ key: keyof ReportOptions; label: string }> = [
  { key: "dasar", label: "Dasar Pemeriksaan" },
  { key: "scope", label: "Ruang Lingkup" },
  { key: "tujuan", label: "Tujuan Pemeriksaan" },
  { key: "teknik", label: "Teknik Pemeriksaan" },
  { key: "latar", label: "Latar Belakang" },
  { key: "overview", label: "Overview" },
  { key: "sumber_data", label: "Sumber Data" },
];

export default function LaporanBaru({ user }: { user: User }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const uploadMode = searchParams.get("mode") === "upload";
  const [step, setStep] = useState(0);
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [context, setContext] = useState<ReportContext | null>(null);
  const [options, setOptions] = useState<ReportOptions>(EMPTY_OPTIONS);
  const [selectedFindingIds, setSelectedFindingIds] = useState<Set<string>>(new Set());
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments")
      .then((r) => setAssignments(r.data ?? []))
      .catch(() => setAssignments([]));
  }, []);

  async function selectAssignment(id: string) {
    setAssignmentId(id);
    setContext(null);
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ data: ReportContext }>(`/api/report-format/context/${encodeURIComponent(id)}`);
      const ctx = res.data;
      const next: ReportOptions = {
        kota: ctx.branding.company_city || "",
        tanggal: new Date().toISOString().slice(0, 10),
        kepada: ctx.branding.company_name ? `Direksi ${ctx.branding.company_name}` : "",
        tembusan: "",
        dari: user.jabatan ? `${user.nama} — ${user.jabatan}` : user.nama,
        nomor_laporan: ctx.defaults.nomor_laporan,
        audit_title: ctx.defaults.audit_title,
        tanggal_pemeriksaan: ctx.defaults.tanggal_pemeriksaan,
        periode: ctx.defaults.periode,
        dasar: ctx.defaults.dasar.join("\n"),
        scope: ctx.defaults.scope.join("\n"),
        tujuan: ctx.defaults.tujuan.join("\n"),
        teknik: ctx.defaults.teknik.join("\n"),
        latar: ctx.defaults.latar,
        overview: ctx.defaults.overview,
        overview_table: "",
        sumber_data: ctx.defaults.sumber_data,
      };
      setContext(ctx);
      setOptions(next);
      // Default: semua temuan penugasan terpilih; pengguna bisa mengubah di langkah 4.
      setSelectedFindingIds(new Set(ctx.findings.map((f) => f.id)));
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat penugasan");
    } finally {
      setLoading(false);
    }
  }

  const selectedCount = useMemo(
    () => (context?.findings ?? []).filter((f) => selectedFindingIds.has(f.id)).length,
    [context, selectedFindingIds]
  );

  const canSave = Boolean(context) && !saving;

  async function saveDraft() {
    if (!context || saving) return;
    setSaving(true);
    try {
      const filteredContext: ReportContext = {
        ...context,
        findings: context.findings.filter((f) => selectedFindingIds.has(f.id)),
      };
      const payload = contextToDraft(filteredContext, options);
      const res = await api<{ id: string }>("/api/report-format/reports", {
        method: "POST",
        body: JSON.stringify({
          assignment_id: assignmentId,
          header: payload.header,
          findings: payload.findings,
        }),
      });
      notify.success("Draft laporan dibuat");
      navigate(`/laporan/${res.id}`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan draft laporan");
    } finally {
      setSaving(false);
    }
  }

  if (uploadMode) {
    return <WordReportUpload user={user} />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">Wizard</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">Buat Laporan Baru</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/laporan" className="btn-secondary px-4">Batal</Link>
            <button type="button" className="btn-primary px-4" disabled={!canSave} onClick={() => void saveDraft()}>
              {saving ? "Menyimpan…" : "Simpan Draft"}
            </button>
          </div>
        </div>
        <ol className="mt-4 flex flex-wrap gap-2" aria-label="Langkah wizard">
          {STEPS.map((label, index) => (
            <li key={label} className={`rounded-full border px-3 py-1 text-xs font-bold ${index === step ? "border-teal-700 bg-teal-700 text-white" : index < step ? "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200" : "border-slate-300 bg-slate-100 text-slate-500 dark:border-white/20 dark:bg-white/10 dark:text-slate-300"}`}>
              {index + 1}. {label}
            </li>
          ))}
        </ol>
        {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
      </section>

      <section className="glass-panel p-5 sm:p-6">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-600 dark:text-slate-300"><Spinner className="h-5 w-5 text-teal-700" />Memuat penugasan…</div>
        ) : step === 0 ? (
          <div className="grid gap-3">
            <label htmlFor="wizard-assignment" className="field-label">Penugasan audit</label>
            <select id="wizard-assignment" className="field select-chevron" value={assignmentId} onChange={(e) => void selectAssignment(e.target.value)}>
              <option value="">Pilih penugasan…</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
            {context && (
              <p className="rounded-xl border border-slate-900/10 bg-slate-900/[0.02] px-4 py-3 text-sm text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-200">
                Tim: {[context.team.penanggung_jawab.nama, context.team.team_leader.nama, ...context.team.anggota.map((m) => m.nama)].filter(Boolean).join(", ") || "-"} · Penanggung jawab: {context.team.penanggung_jawab.nama || "-"}
              </p>
            )}
          </div>
        ) : step === 1 ? (
          <div className="grid gap-3 sm:grid-cols-2">
            {META_FIELDS.map((field) => (
              <div key={field.key}>
                <label htmlFor={`wizard-${field.key}`} className="field-label">{field.label}</label>
                <input id={`wizard-${field.key}`} type={field.type ?? "text"} className="field" value={String(options[field.key] ?? "")} onChange={(e) => setOptions({ ...options, [field.key]: e.target.value })} />
              </div>
            ))}
          </div>
        ) : step === 2 ? (
          <div className="grid gap-3">
            {NARRATIVE_FIELDS.map((field) => (
              <div key={field.key}>
                <label htmlFor={`wizard-${field.key}`} className="field-label">{field.label}</label>
                <textarea id={`wizard-${field.key}`} className="field" rows={3} value={String(options[field.key] ?? "")} onChange={(e) => setOptions({ ...options, [field.key]: e.target.value })} />
              </div>
            ))}
          </div>
        ) : (
          <div>
            <p className="text-sm text-slate-600 dark:text-slate-300">{selectedCount} dari {context?.findings.length ?? 0} temuan penugasan dipilih.</p>
            {(context?.findings ?? []).length === 0 ? (
              <p className="mt-3 text-sm italic text-slate-500">Belum ada temuan pada penugasan ini.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-900/[0.07] dark:divide-white/[0.08]">
                {(context?.findings ?? []).map((finding) => (
                  <li key={finding.id} className="flex items-start gap-3 py-2.5">
                    <input
                      id={`wizard-finding-${finding.id}`}
                      type="checkbox"
                      className="mt-1 h-4 w-4 accent-teal-700"
                      checked={selectedFindingIds.has(finding.id)}
                      onChange={(e) => setSelectedFindingIds((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(finding.id); else next.delete(finding.id);
                        return next;
                      })}
                    />
                    <label htmlFor={`wizard-finding-${finding.id}`} className="min-w-0 cursor-pointer">
                      <span className="block text-sm font-semibold text-slate-800 dark:text-slate-100">{finding.judul}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">{finding.prioritas} · {finding.plans.length} action plan</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </section>

      <div className="flex flex-wrap justify-between gap-2">
        <button type="button" className="btn-secondary px-4" disabled={step === 0} onClick={() => setStep((v) => Math.max(0, v - 1))}>Kembali</button>
        {step < STEPS.length - 1 ? (
          <button type="button" className="btn-primary px-4" disabled={step === 0 && !context} onClick={() => setStep((v) => Math.min(STEPS.length - 1, v + 1))}>Lanjut</button>
        ) : (
          <button type="button" className="btn-primary px-4" disabled={!canSave} onClick={() => void saveDraft()}>Selesai → Simpan Draft</button>
        )}
      </div>
    </div>
  );
}
