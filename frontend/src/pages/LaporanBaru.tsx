import { useEffect, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { contextToDraft } from "../lib/reportDraft";
import type { ReportContext, ReportOptions } from "../lib/reportHtml";
import type { AuditAssignment, User } from "../types";
import { Spinner } from "../components/icons";
import WordReportUpload from "../components/WordReportUpload";

const EMPTY_OPTIONS: ReportOptions = {
  kota: "", tanggal: new Date().toISOString().slice(0, 10), kepada: "", tembusan: "", dari: "",
  nomor_laporan: "", audit_title: "", tanggal_pemeriksaan: new Date().toISOString().slice(0, 10),
  periode: "", dasar: "", scope: "", tujuan: "", teknik: "", latar: "", overview: "",
  overview_table: "", sumber_data: "",
};

const META_FIELDS: Array<{ key: keyof ReportOptions; label: string; type?: "date" }> = [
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

/**
 * Pembuatan report manual: satu form (penugasan + metadata) → draft →
 * langsung masuk editor A4 di /laporan/:id. Narasi & temuan diisi di editor.
 */
export default function LaporanBaru({ user }: { user: User }) {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const uploadMode = searchParams.get("mode") === "upload";
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [context, setContext] = useState<ReportContext | null>(null);
  const [options, setOptions] = useState<ReportOptions>(EMPTY_OPTIONS);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments")
      .then((r) => {
        const list = r.data ?? [];
        setAssignments(list);
        // Satu penugasan saja → langsung dipilih otomatis.
        if (list.length === 1) void selectAssignment(list[0].id);
      })
      .catch(() => setAssignments([]));
    // eslint-disable-next-line react-hooks/exhaustive-deps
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
      setContext(ctx);
      setOptions({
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
      });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat penugasan");
    } finally {
      setLoading(false);
    }
  }

  async function createDraft() {
    if (saving) return;
    setSaving(true);
    try {
      const header = context ? contextToDraft({ ...context, findings: [] }, options).header : options;
      const res = await api<{ id: string }>("/api/report-format/reports", {
        method: "POST",
        body: JSON.stringify({ assignment_id: assignmentId || undefined, header, findings: [] }),
      });
      notify.success("Draft laporan dibuat");
      navigate(`/laporan/${res.id}`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat draft laporan");
    } finally {
      setSaving(false);
    }
  }

  if (uploadMode) return <WordReportUpload user={user} />;

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">Buat Report</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">Laporan Baru</h2>
            <p className="mt-1 max-w-2xl text-sm text-slate-500 dark:text-slate-400">
              Pilih penugasan, cek metadata, lalu buka editor A4. Narasi dan temuan diisi di editor.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <Link to="/laporan" className="btn-secondary px-4">Batal</Link>
            <Link to="/laporan/baru?mode=upload" className="btn-secondary px-4">Upload Laporan Word</Link>
            <button type="button" className="btn-primary px-4" disabled={saving} onClick={() => void createDraft()}>
              {saving ? "Membuat…" : "Buat Draft & Buka Editor"}
            </button>
          </div>
        </div>
        {error && <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 p-3 text-sm text-red-900 dark:border-red-500/40 dark:bg-red-500/10 dark:text-red-200">{error}</p>}
      </section>

      <section className="glass-panel p-5 sm:p-6">
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <label htmlFor="wizard-assignment" className="field-label">Penugasan audit</label>
            <select id="wizard-assignment" className="field select-chevron" value={assignmentId} onChange={(e) => void selectAssignment(e.target.value)}>
              <option value="">Tanpa penugasan (metadata manual)</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
            {context && (
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                Tim: {[context.team.penanggung_jawab.nama, context.team.team_leader.nama, ...context.team.anggota.map((m) => m.nama)].filter(Boolean).join(", ") || "-"}
                {" · "}Penanggung jawab: {context.team.penanggung_jawab.nama || "-"}
              </p>
            )}
          </div>
          {loading ? (
            <div className="flex items-center gap-2 p-4 text-slate-600 dark:text-slate-300 sm:col-span-2"><Spinner className="h-5 w-5 text-teal-700" />Memuat penugasan…</div>
          ) : (
            META_FIELDS.map((field) => (
              <div key={field.key}>
                <label htmlFor={`wizard-${field.key}`} className="field-label">{field.label}</label>
                <input
                  id={`wizard-${field.key}`}
                  type={field.type ?? "text"}
                  className="field"
                  value={String(options[field.key] ?? "")}
                  onChange={(e) => setOptions({ ...options, [field.key]: e.target.value })}
                />
              </div>
            ))
          )}
        </div>
      </section>
    </div>
  );
}
