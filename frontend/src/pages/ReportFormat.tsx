import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api, apiFetchBlob, apiUpload } from "../lib/api";
import { notify } from "../lib/toast";
import { printHtmlDocument } from "../lib/printHtml";
import { REPORT_CSS, buildReportPages, type ReportContext, type ReportOptions, type ReportSignature } from "../lib/reportHtml";
import {
  contextToDraft,
  draftToContext,
  emptyFinding,
  emptyPlan,
  type ReportFindingData,
  type ReportFollowup,
  type ReportPayload,
  type ReportSummary,
} from "../lib/reportDraft";
import type { AuditAssignment, User } from "../types";
import { isManagerUser, isSupervisorUser } from "../lib/roles";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import SignaturePanel from "../components/SignaturePanel";
import SignatureSlotPanel from "../components/SignatureSlotPanel";
import ReportBlockEditor from "../components/ReportBlockEditor";
import { Spinner } from "../components/icons";

type Candidate = { id: string; nama: string; role: string; jabatan?: string | null; departemen?: string | null; job_level?: string | null };
type SavedReport = ReportSummary & {
  header: ReportOptions;
  findings: ReportFindingData[];
  followups: ReportFollowup[];
  recipients?: Array<{ nama: string; metode?: string | null; tanggal?: string | null }> | null;
  distributed_at?: string | null;
};
type ReportStatus = "none" | "draft" | "in_review" | "approved" | "distributed" | "archived" | "final" | "superseded";
const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  none: "Belum disimpan", draft: "Draft", in_review: "In Review", approved: "Approved",
  distributed: "Distributed", archived: "Archived", final: "Final (legacy)", superseded: "Superseded",
};

const EMPTY_OPTIONS: ReportOptions = {
  kota: "", tanggal: new Date().toISOString().slice(0, 10), kepada: "", tembusan: "", dari: "",
  nomor_laporan: "", audit_title: "", tanggal_pemeriksaan: new Date().toISOString().slice(0, 10),
  periode: "", dasar: "", scope: "", tujuan: "", teknik: "", latar: "", overview: "",
  overview_table: "", sumber_data: "",
};

const SHORT_FIELDS: Array<{ key: keyof ReportOptions; label: string; placeholder?: string }> = [
  { key: "kota", label: "Kota", placeholder: "Kota perusahaan (dari Branding Admin)" },
  { key: "tanggal", label: "Tanggal Surat" },
  { key: "kepada", label: "Kepada Yth", placeholder: "Jabatan dan nama perusahaan penerima" },
  { key: "dari", label: "Dari" },
  { key: "nomor_laporan", label: "No. Laporan / No. AR" },
  { key: "audit_title", label: "Judul Audit", placeholder: "GENERAL AUDIT AREA" },
  { key: "tanggal_pemeriksaan", label: "Tanggal Pemeriksaan" },
  { key: "periode", label: "Periode Pemeriksaan" },
];

const LONG_FIELDS: Array<{ key: keyof ReportOptions; label: string }> = [
  { key: "tembusan", label: "Tembusan (satu per baris)" },
  { key: "dasar", label: "Dasar Pemeriksaan (satu per baris)" },
  { key: "scope", label: "Scope Pemeriksaan (satu per baris)" },
  { key: "tujuan", label: "Tujuan Pemeriksaan (satu per baris)" },
  { key: "teknik", label: "Teknik Pemeriksaan (satu per baris)" },
  { key: "latar", label: "Latar Belakang" },
  { key: "overview", label: "Overview Hasil Pemeriksaan" },
  { key: "overview_table", label: "Tabel Data Pendukung Overview (baris: kolom1 | kolom2 | …)" },
  { key: "sumber_data", label: "Sumber Data" },
];

const STATUS_BADGE: Record<string, string> = {
  draft: "border-amber-200 bg-amber-50 text-amber-800",
  final: "border-emerald-200 bg-emerald-50 text-emerald-800",
  superseded: "border-slate-300 bg-slate-100 text-slate-600",
};

function toLines(value: string): string[] {
  return value.split("\n");
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Gagal membaca berkas"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Report Audit resmi: preview A4 dan pengelolaan draft.
 * Draft bisa diedit per bagian; finalisasi mengunci dokumen (SHA-256) dan
 * setiap baris Action Plan menjadi action plan followup per PIC & due date.
 */
export default function ReportFormat({ user }: { user: User }) {
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [assignmentId, setAssignmentId] = useState("");
  const [context, setContext] = useState<ReportContext | null>(null);
  const [options, setOptions] = useState<ReportOptions>(EMPTY_OPTIONS);
  const [findings, setFindings] = useState<ReportFindingData[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [drafts, setDrafts] = useState<ReportSummary[]>([]);
  const [reportId, setReportId] = useState<string | null>(null);
  const [reportStatus, setReportStatus] = useState<ReportStatus>("none");
  const [distribution, setDistribution] = useState<Array<{ nama: string; metode?: string | null; tanggal?: string | null }>>([]);
  const [distributionText, setDistributionText] = useState("");
  const [reportVersion, setReportVersion] = useState(0);
  const [reportHash, setReportHash] = useState<string | null>(null);
  const [signatures, setSignatures] = useState<ReportSignature[]>([]);
  const [followups, setFollowups] = useState<ReportFollowup[]>([]);
  const [busy, setBusy] = useState(false);
  const [confirmAction, setConfirmAction] = useState<null | "finalize" | "delete">(null);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
  const [photoBusy, setPhotoBusy] = useState<string | null>(null);

  const locked = reportStatus !== "none" && reportStatus !== "draft";

  const loadDrafts = useCallback(async (id: string) => {
    if (!id) return;
    try {
      const res = await api<{ data: ReportSummary[] }>(`/api/report-format/reports?assignment_id=${encodeURIComponent(id)}`);
      setDrafts(res.data || []);
    } catch {
      setDrafts([]);
    }
  }, []);

  const loadContext = useCallback(async (id: string) => {
    if (!id) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ data: ReportContext }>(`/api/report-format/context/${encodeURIComponent(id)}`);
      const ctx = res.data;
      const nextOptions: ReportOptions = {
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
      setOptions(nextOptions);
      setFindings(contextToDraft(ctx, nextOptions).findings);
      setReportId(null);
      setReportStatus("none");
      setReportHash(null);
      setFollowups([]);
      setReportVersion(0);
      await loadDrafts(id);
    } catch (e) {
      setContext(null);
      setError(e instanceof Error ? e.message : "Gagal memuat konteks report");
    } finally {
      setLoading(false);
    }
  }, [loadDrafts, user.jabatan, user.nama]);

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments")
      .then((res) => {
        const list = res.data || [];
        setAssignments(list);
        if (list[0]) {
          setAssignmentId(list[0].id);
          void loadContext(list[0].id);
        }
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat penugasan"));
    api<{ data: Candidate[] }>("/api/signatures/signers-candidates")
      .then((res) => setCandidates(res.data || []))
      .catch(() => setCandidates([]));
  }, [loadContext]);

  async function resolvePhoto(key: string) {
    if (!key || photoUrls[key]) return;
    try {
      const blob = await apiFetchBlob(`/api/report-format/photos/${encodeURIComponent(key)}`);
      const dataUrl = await blobToDataUrl(blob);
      setPhotoUrls((prev) => ({ ...prev, [key]: dataUrl }));
    } catch {
      /* foto tidak tersedia: tetap tampil sebagai nama berkas */
    }
  }

  async function uploadPhoto(findingId: string, file: File | null, current: string[]) {
    if (!file) return;
    setPhotoBusy(findingId);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await apiUpload<{ key: string }>("/api/report-format/photos", formData);
      updateFinding(findingId, { foto: [...current, res.key] });
      await resolvePhoto(res.key);
      notify.success("Foto evidence diunggah ke penyimpanan R2");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunggah foto");
    } finally {
      setPhotoBusy(null);
    }
  }

  function currentPayload(): ReportPayload {
    return { header: options, findings };
  }

  async function createDraft() {
    if (!assignmentId || busy) return;
    setBusy(true);
    try {
      const res = await api<{ id: string }>("/api/report-format/reports", {
        method: "POST",
        body: JSON.stringify({ assignment_id: assignmentId, ...currentPayload() }),
      });
      setReportId(res.id);
      setReportStatus("draft");
      setReportVersion(1);
      setReportHash(null);
      setFollowups([]);
      notify.success("Draft report dibuat");
      await loadDrafts(assignmentId);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat draft");
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    if (!reportId || busy) return;
    setBusy(true);
    try {
      await api(`/api/report-format/reports/${reportId}`, { method: "PUT", body: JSON.stringify(currentPayload()) });
      notify.success("Draft report disimpan");
      await loadDrafts(assignmentId);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan draft");
    } finally {
      setBusy(false);
    }
  }

  async function loadSaved(id: string) {
    if (!id) return;
    setBusy(true);
    try {
      const res = await api<{ data: SavedReport }>(`/api/report-format/reports/${id}`);
      const saved = res.data;
      setReportId(saved.id);
      setReportStatus((["draft","in_review","approved","distributed","archived","final","superseded"].includes(saved.status) ? saved.status : "draft") as ReportStatus);
      setReportVersion(saved.version);
      setReportHash(saved.document_hash);
      setDistribution(Array.isArray(saved.recipients) ? saved.recipients : []);
      setDistributionText((Array.isArray(saved.recipients) ? saved.recipients : []).map((r) => r.nama).join(", "));
      setOptions(saved.header);
      setFindings(saved.findings);
      setFollowups(saved.followups || []);
      for (const finding of saved.findings) {
        for (const key of finding.foto) void resolvePhoto(key);
      }
      notify.info(`Report v${saved.version} (${saved.status}) dimuat`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat report");
    } finally {
      setBusy(false);
    }
  }

  async function finalizeReport() {
    if (!reportId || busy) return;
    setBusy(true);
    try {
      const res = await api<{ message?: string; document_hash?: string }>(`/api/report-format/reports/${reportId}/finalize`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      notify.success(res.message || "Report difinalisasi dan dikunci");
      setConfirmAction(null);
      const saved = await api<{ data: SavedReport }>(`/api/report-format/reports/${reportId}`);
      setReportStatus("final");
      setReportHash(saved.data.document_hash);
      setFollowups(saved.data.followups || []);
      await loadDrafts(assignmentId);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal finalisasi report");
    } finally {
      setBusy(false);
    }
  }

  async function reviseReport() {
    if (!reportId || busy) return;
    setBusy(true);
    try {
      const res = await api<{ id: string; message?: string }>(`/api/report-format/reports/${reportId}/revise`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      notify.success(res.message || "Versi baru dibuat");
      await loadDrafts(assignmentId);
      await loadSaved(res.id);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat revisi");
    } finally {
      setBusy(false);
    }
  }

  async function deleteDraft() {
    if (!reportId || busy) return;
    setBusy(true);
    try {
      await api(`/api/report-format/reports/${reportId}`, { method: "DELETE" });
      notify.success("Draft report dihapus");
      setConfirmAction(null);
      setReportId(null);
      setReportStatus("none");
      setReportHash(null);
      setFollowups([]);
      await loadDrafts(assignmentId);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus draft");
    } finally {
      setBusy(false);
    }
  }

  function updateFinding(id: string, patch: Partial<ReportFindingData>) {
    setFindings((prev) => prev.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  }

  function updatePlan(findingId: string, planId: string, patch: Partial<{ text: string; pic_id: string | null; pic_jabatan: string; due_date: string }>) {
    setFindings((prev) => prev.map((f) => (f.id === findingId
      ? { ...f, action_plans: f.action_plans.map((p) => (p.id === planId ? { ...p, ...patch } : p)) }
      : f)));
  }

  async function changeReportStatus(status: ReportStatus) {
    if (!reportId || busy) return;
    setBusy(true);
    try {
      const body: Record<string, unknown> = { status };
      if (status === "distributed") {
        const recipients = distributionText.split(",").map((n) => ({ nama: n.trim(), metode: "email" })).filter((r) => r.nama);
        if (!recipients.length) { notify.error("Isi penerima distribusi terlebih dahulu"); return; }
        body.recipients = recipients;
      }
      await api(`/api/report-format/reports/${reportId}/status`, { method: "POST", body: JSON.stringify(body) });
      notify.success(`Status laporan: ${REPORT_STATUS_LABELS[status]}`);
      await loadSaved(reportId);
      if (assignmentId) await loadDrafts(assignmentId);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status laporan");
    } finally {
      setBusy(false);
    }
  }

  const handleSignaturesChange = useCallback(async (rows: ReportSignature[]) => {
    const resolved = await Promise.all(rows.map(async (row) => {
      if (row.status !== "signed" || !row.id || !row.signature_key) return row;
      try {
        const blob = await apiFetchBlob(`/api/signatures/${row.id}/image`);
        return { ...row, signature_image: await blobToDataUrl(blob) };
      } catch {
        return row;
      }
    }));
    setSignatures(resolved);
  }, []);

  const previewCtx = context
    ? {
        ...draftToContext(context, { header: options, findings }, (key) => photoUrls[key]),
        signatures,
        distribution,
        report_meta: { document_hash: reportHash, version: reportVersion },
      }
    : null;
  const pagesHtml = previewCtx ? buildReportPages(previewCtx, options) : "";

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Format Laporan Audit</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
              Executive Summary, Audit Report, uraian temuan, dan lembar tanda tangan dalam format A4.
              Draft bisa diedit per bagian; setelah final dokumen terkunci dan action plan menjadi followup PIC.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-primary px-4" disabled={!previewCtx} onClick={() => {
              if (!previewCtx) return;
              const ok = printHtmlDocument(`Report ${options.nomor_laporan}`, REPORT_CSS, pagesHtml);
              if (!ok) notify.error("Jendela cetak diblokir browser. Izinkan pop-up untuk mencetak.");
            }}>
              Cetak / Simpan PDF
            </button>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <div className="min-w-[240px] flex-1">
            <label htmlFor="report-draft-select" className="field-label">Report tersimpan (per penugasan)</label>
            <select id="report-draft-select" className="field select-chevron" value={reportId ?? ""} onChange={(e) => void loadSaved(e.target.value)} disabled={busy}>
              <option value="">— Draft baru / belum disimpan —</option>
              {drafts.map((d) => (
                <option key={d.id} value={d.id}>v{d.version} · {d.status === "final" ? "FINAL" : "draft"} · {d.title}{d.nomor_laporan ? ` (${d.nomor_laporan})` : ""}</option>
              ))}
            </select>
          </div>
          <span className={`soft-badge ${["approved","final","distributed","archived"].includes(reportStatus) ? STATUS_BADGE.final : reportStatus === "draft" || reportStatus === "in_review" ? STATUS_BADGE.draft : "border-slate-300 bg-slate-100 text-slate-600"}`}>
            {REPORT_STATUS_LABELS[reportStatus]}{reportStatus !== "none" ? ` v${reportVersion}` : ""}
          </span>
          {!locked && (
            <>
              <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void createDraft()}>Simpan sebagai Draft Baru</button>
              {reportId && <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void saveDraft()}>Simpan Draft</button>}
              {reportId && <button type="button" className="btn-primary px-3" disabled={busy} onClick={() => setConfirmAction("finalize")}>Finalisasi &amp; Kirim ke Temuan</button>}
            </>
          )}
          {locked && (
            <>
              {reportHash && <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] text-emerald-800">SHA-256 {reportHash.slice(0, 16)}…</span>}
              <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void reviseReport()}>Revisi (Versi Baru)</button>
            </>
          )}
          {user.role === "Admin" && reportId && reportStatus === "draft" && (
            <button type="button" className="btn-danger px-3" disabled={busy} onClick={() => setConfirmAction("delete")}>Hapus Draft</button>
          )}
        </div>

        {reportId && (
          <div className="mt-4 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4 print:hidden" aria-label="Alur dan distribusi laporan">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Alur &amp; Distribusi Laporan</h3>
            <p className="mt-1 text-xs text-slate-500">Draft → In Review → Approved → Distributed → Archived. Approve/arsip hanya Manager atau acting berdelegasi.</p>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {reportStatus === "draft" && <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void changeReportStatus("in_review")}>Ajukan Review</button>}
              {reportStatus === "in_review" && (
                <>
                  {(isManagerUser(user) || isSupervisorUser(user)) && <button type="button" className="btn-primary px-3" disabled={busy} onClick={() => void changeReportStatus("approved")}>Setujui Laporan</button>}
                  <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void changeReportStatus("draft")}>Kembalikan ke Draft</button>
                </>
              )}
              {["approved", "final"].includes(reportStatus) && (
                <>
                  <input aria-label="Penerima distribusi" className="field max-w-[320px]" placeholder="Penerima, pisah koma" value={distributionText} onChange={(e) => setDistributionText(e.target.value)} />
                  <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void changeReportStatus("distributed")}>Distribusikan</button>
                  {isManagerUser(user) && <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void changeReportStatus("archived")}>Arsipkan</button>}
                </>
              )}
              {reportStatus === "distributed" && isManagerUser(user) && (
                <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void changeReportStatus("archived")}>Arsipkan</button>
              )}
            </div>
          </div>
        )}

        <div className="mt-4">
          <SignaturePanel
            user={user}
            entityType="laporan"
            entityId={reportId}
            documentVersion={reportVersion}
            candidates={candidates}
            title="Tanda Tangan Laporan"
            description="Urutan otomatis: Prepared by → Reviewed by → Approved by → Received by. Hanya giliran aktif yang dapat menandatangani; setelah TTD, giliran berpindah dan notifikasi dikirim ke penandatangan berikutnya."
            canRequest={user.role !== "PIC"}
            onSignaturesChange={handleSignaturesChange}
          />
          {reportId && (
            <div className="mt-3">
              <Link to={`/laporan/${reportId}`} className="btn-secondary px-4">
                Buka Kolaborasi &amp; Review Laporan
              </Link>
            </div>
          )}
        </div>

        <div className="mt-4">
          <SignatureSlotPanel user={user} />
        </div>

        <div className="mt-4">
          <ReportBlockEditor user={user} onSaved={() => { if (assignmentId) void loadContext(assignmentId); }} />
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="sm:col-span-2 lg:col-span-1">
            <label htmlFor="report-assignment" className="field-label">Penugasan (sumber tim &amp; temuan)</label>
            <select id="report-assignment" className="field select-chevron" value={assignmentId} disabled={locked} onChange={(e) => { setAssignmentId(e.target.value); void loadContext(e.target.value); }}>
              <option value="">Pilih penugasan…</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
          </div>
          {SHORT_FIELDS.map((field) => (
            <div key={field.key}>
              <label htmlFor={`report-${field.key}`} className="field-label">{field.label}</label>
              <input
                id={`report-${field.key}`}
                className="field"
                type={field.key === "tanggal" || field.key === "tanggal_pemeriksaan" ? "date" : "text"}
                value={options[field.key]}
                disabled={locked}
                placeholder={field.placeholder}
                onChange={(e) => setOptions({ ...options, [field.key]: e.target.value })}
              />
            </div>
          ))}
        </div>

        <details className="mt-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3" open={false}>
          <summary className="cursor-pointer text-sm font-semibold text-slate-700">Isi teks report (kop, scope, tujuan, teknik, latar, overview)</summary>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            {LONG_FIELDS.map((field) => (
              <div key={field.key} className={field.key === "tembusan" ? "" : "sm:col-span-2"}>
                <label htmlFor={`report-${field.key}`} className="field-label">{field.label}</label>
                <textarea
                  id={`report-${field.key}`}
                  className="field font-mono text-xs leading-relaxed"
                  rows={field.key === "latar" || field.key === "overview" ? 3 : 4}
                  value={options[field.key]}
                  disabled={locked}
                  onChange={(e) => setOptions({ ...options, [field.key]: e.target.value })}
                />
              </div>
            ))}
          </div>
        </details>

        {context && (
          <p className="mt-3 text-xs text-slate-500">
            {findings.length} temuan pada report · Tim: {context.team.team_leader.nama || "-"}
            {context.team.anggota.length ? ` + ${context.team.anggota.length} anggota` : ""} ·
            Penanggung jawab: {context.team.penanggung_jawab.nama || "-"}
          </p>
        )}
      </section>

      {loading ? (
        <div className="flex items-center justify-center gap-2 p-10 font-medium text-slate-600"><Spinner className="h-5 w-5 text-brand" />Menyusun report…</div>
      ) : error ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>
      ) : !context ? (
        <EmptyState icon="fileText" title="Belum ada penugasan untuk direport." desc="Buat penugasan audit terlebih dahulu di menu Penugasan Audit." />
      ) : (
        <>
          {/* Editor isi report per bagian */}
          <section className="glass-panel p-5 sm:p-6" aria-label="Editor isi report">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-base font-semibold text-slate-900">Edit Isi Report</h3>
                <p className="mt-0.5 text-xs text-slate-500">Perubahan langsung tampil di preview A4 di bawah. Tersimpan sebagai draft lewat tombol di atas.</p>
              </div>
              <button type="button" className="btn-secondary px-3" disabled={locked} onClick={() => setFindings([...findings, emptyFinding()])}>
                + Tambah Temuan
              </button>
            </div>

            {findings.length === 0 ? (
              <p className="mt-3 rounded-xl border border-dashed border-slate-300 p-6 text-center text-sm text-slate-500">Belum ada temuan pada report ini. Tambahkan temuan.</p>
            ) : (
              <div className="mt-3 space-y-2">
                {findings.map((finding, idx) => (
                  <details key={finding.id} className="rounded-xl border border-slate-200 bg-surface">
                    <summary className="flex cursor-pointer flex-wrap items-center gap-2 px-4 py-3 text-sm font-semibold text-slate-800">
                      <span className="rounded-md bg-slate-100 px-1.5 py-0.5 text-xs">#{idx + 1}</span>
                      <span className="min-w-0 flex-1 truncate">{finding.judul || "(temuan tanpa judul)"}</span>
                      <span className={`soft-badge ${finding.indikasi === "Tinggi" ? "border-red-200 bg-red-50 text-red-700" : finding.indikasi === "Rendah" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-800"}`}>{finding.indikasi}</span>
                      <span className="text-xs font-normal text-slate-500">{finding.action_plans.length} action plan</span>
                    </summary>
                    <fieldset disabled={locked} className="grid gap-3 border-t border-slate-200 p-4 sm:grid-cols-2">
                      <div className="sm:col-span-2">
                        <label className="field-label" htmlFor={`tf-judul-${finding.id}`}>Judul Temuan</label>
                        <input id={`tf-judul-${finding.id}`} className="field" value={finding.judul} onChange={(e) => updateFinding(finding.id, { judul: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-indikasi-${finding.id}`}>Indikasi Risiko</label>
                        <select id={`tf-indikasi-${finding.id}`} className="field select-chevron" value={finding.indikasi} onChange={(e) => updateFinding(finding.id, { indikasi: e.target.value })}>
                          <option>Tinggi</option><option>Menengah</option><option>Rendah</option>
                        </select>
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-sumber-${finding.id}`}>Sumber Data</label>
                        <input id={`tf-sumber-${finding.id}`} className="field" value={finding.sumber_data} onChange={(e) => updateFinding(finding.id, { sumber_data: e.target.value })} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="field-label" htmlFor={`tf-kondisi-${finding.id}`}>Kondisi</label>
                        <textarea id={`tf-kondisi-${finding.id}`} className="field" rows={3} value={finding.kondisi} onChange={(e) => updateFinding(finding.id, { kondisi: e.target.value })} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="field-label" htmlFor={`tf-kriteria-${finding.id}`}>Kriteria</label>
                        <textarea id={`tf-kriteria-${finding.id}`} className="field" rows={2} value={finding.kriteria} onChange={(e) => updateFinding(finding.id, { kriteria: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-faktor-${finding.id}`}>Faktor Penyebab (satu per baris)</label>
                        <textarea id={`tf-faktor-${finding.id}`} className="field" rows={3} value={finding.faktor.join("\n")} onChange={(e) => updateFinding(finding.id, { faktor: toLines(e.target.value) })} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-ind-${finding.id}`}>Indikasi Risiko (satu per baris)</label>
                        <textarea id={`tf-ind-${finding.id}`} className="field" rows={3} value={finding.indikasi_risiko.join("\n")} onChange={(e) => updateFinding(finding.id, { indikasi_risiko: toLines(e.target.value) })} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="field-label" htmlFor={`tf-rek-${finding.id}`}>Rekomendasi (satu per baris)</label>
                        <textarea id={`tf-rek-${finding.id}`} className="field" rows={2} value={finding.rekomendasi.join("\n")} onChange={(e) => updateFinding(finding.id, { rekomendasi: toLines(e.target.value) })} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-kof-nama-${finding.id}`}>Konfirmasi — Nama</label>
                        <input id={`tf-kof-nama-${finding.id}`} className="field" value={finding.konfirmasi_nama} onChange={(e) => updateFinding(finding.id, { konfirmasi_nama: e.target.value })} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor={`tf-kof-jab-${finding.id}`}>Konfirmasi — Jabatan</label>
                        <input id={`tf-kof-jab-${finding.id}`} className="field" value={finding.konfirmasi_jabatan} onChange={(e) => updateFinding(finding.id, { konfirmasi_jabatan: e.target.value })} />
                      </div>
                      <div className="sm:col-span-2">
                        <label className="field-label" htmlFor={`tf-kof-isi-${finding.id}`}>Konfirmasi dengan Pihak Terkait</label>
                        <textarea id={`tf-kof-isi-${finding.id}`} className="field" rows={2} value={finding.konfirmasi_isi} onChange={(e) => updateFinding(finding.id, { konfirmasi_isi: e.target.value })} />
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="field-label">Sub Temuan (opsional, bernomor otomatis)</span>
                          <button type="button" className="btn-secondary px-3" onClick={() => updateFinding(finding.id, { sub_temuan: [...finding.sub_temuan, { judul: "", isi: "" }] })}>+ Sub Temuan</button>
                        </div>
                        <div className="space-y-2">
                          {finding.sub_temuan.map((sub, subIdx) => (
                            <div key={subIdx} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2">
                              <div className="flex gap-2">
                                <input className="field" aria-label={`Judul sub temuan ${subIdx + 1}`} value={sub.judul} placeholder="Judul sub temuan" onChange={(e) => updateFinding(finding.id, { sub_temuan: finding.sub_temuan.map((x, i) => (i === subIdx ? { ...x, judul: e.target.value } : x)) })} />
                                <button type="button" className="btn-ghost px-2 text-red-700" onClick={() => updateFinding(finding.id, { sub_temuan: finding.sub_temuan.filter((_, i) => i !== subIdx) })}>Hapus</button>
                              </div>
                              <textarea className="field" rows={2} aria-label={`Isi sub temuan ${subIdx + 1}`} value={sub.isi} placeholder="Uraian sub temuan" onChange={(e) => updateFinding(finding.id, { sub_temuan: finding.sub_temuan.map((x, i) => (i === subIdx ? { ...x, isi: e.target.value } : x)) })} />
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <span className="field-label">Tabel Data Pendukung (opsional)</span>
                        <input
                          className="field"
                          aria-label="Header tabel data (pisah dengan |)"
                          value={finding.data_table.headers.join(" | ")}
                          placeholder="Header kolom, pisah dengan | — contoh: Keterangan | Jumlah"
                          onChange={(e) => updateFinding(finding.id, { data_table: { ...finding.data_table, headers: e.target.value.split("|").map((s) => s.trim()) } })}
                        />
                        <textarea
                          className="field mt-2 font-mono text-xs"
                          rows={3}
                          aria-label="Baris tabel data (satu baris per line, sel dipisah |)"
                          value={finding.data_table.rows.map((row) => row.join(" | ")).join("\n")}
                          placeholder={"Satu baris per line, sel dipisah |\nContoh:\nJumlah sampel | 40\nTotal selisih | 128"}
                          onChange={(e) => updateFinding(finding.id, {
                            data_table: {
                              ...finding.data_table,
                              rows: e.target.value.split("\n").filter((line) => line.trim()).map((line) => line.split("|").map((s) => s.trim())),
                            },
                          })}
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="field-label">Foto Evidence (R2, tampil 2 kolom)</span>
                          <label className="btn-secondary cursor-pointer px-3">
                            {photoBusy === finding.id ? "Mengunggah…" : "Unggah Foto"}
                            <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" disabled={photoBusy !== null} onChange={(e) => {
                              const file = e.target.files?.[0] || null;
                              e.target.value = "";
                              void uploadPhoto(finding.id, file, finding.foto);
                            }} />
                          </label>
                        </div>
                        {finding.foto.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-2">
                            {finding.foto.map((key) => (
                              <div key={key} className="relative">
                                {photoUrls[key] ? (
                                  <img src={photoUrls[key]} alt="Foto evidence" className="h-16 w-24 rounded-lg border border-slate-200 object-cover" />
                                ) : (
                                  <div className="flex h-16 w-24 items-center justify-center rounded-lg border border-slate-200 bg-slate-100 text-[10px] text-slate-500">memuat…</div>
                                )}
                                <button type="button" aria-label="Hapus foto" className="absolute -right-1.5 -top-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-red-600 text-[10px] font-bold text-white" onClick={() => updateFinding(finding.id, { foto: finding.foto.filter((k) => k !== key) })}>×</button>
                              </div>
                            ))}
                          </div>
                        )}
                        <input className="field mt-2" aria-label="Sumber foto" value={finding.sumber_foto} placeholder="Sumber Foto (contoh: Dokumentasi audit lapangan gudang)" onChange={(e) => updateFinding(finding.id, { sumber_foto: e.target.value })} />
                      </div>

                      <div className="sm:col-span-2">
                        <div className="flex items-center justify-between gap-2">
                          <span className="field-label">Action Plan (tiap baris menjadi followup PIC)</span>
                          <button type="button" className="btn-secondary px-3" onClick={() => updateFinding(finding.id, { action_plans: [...finding.action_plans, emptyPlan()] })}>+ Baris</button>
                        </div>
                        <div className="space-y-2">
                          {finding.action_plans.map((plan) => (
                            <div key={plan.id} className="grid gap-2 rounded-lg border border-slate-200 bg-slate-50/60 p-2 sm:grid-cols-[minmax(0,1fr)_200px_150px_auto]">
                              <input className="field" aria-label="Uraian action plan" value={plan.text} onChange={(e) => updatePlan(finding.id, plan.id, { text: e.target.value })} placeholder="Uraian action plan" />
                              <select
                                className="field select-chevron"
                                aria-label="PIC action plan"
                                value={plan.pic_id ?? ""}
                                onChange={(e) => {
                                  const cand = candidates.find((x) => x.id === e.target.value);
                                  updatePlan(finding.id, plan.id, { pic_id: e.target.value || null, pic_jabatan: cand ? (cand.jabatan || cand.departemen || "") : "" });
                                }}
                              >
                                <option value="">Pilih PIC…</option>
                                {candidates.filter((c) => c.role === "PIC").map((c) => <option key={c.id} value={c.id}>{c.nama}</option>)}
                              </select>
                              <input className="field" type="date" aria-label="Due date action plan" value={plan.due_date} onChange={(e) => updatePlan(finding.id, plan.id, { due_date: e.target.value })} />
                              <button type="button" className="btn-ghost px-2 text-red-700" onClick={() => updateFinding(finding.id, { action_plans: finding.action_plans.filter((p) => p.id !== plan.id) })}>Hapus</button>
                              {plan.created_action_plan_id && <span className="text-[11px] text-emerald-700 sm:col-span-4">Sudah menjadi followup tersimpan.</span>}
                            </div>
                          ))}
                        </div>
                      </div>

                      <div className="sm:col-span-2">
                        <button type="button" className="btn-danger px-3" onClick={() => setFindings(findings.filter((f) => f.id !== finding.id))}>Hapus Temuan dari Report</button>
                      </div>
                    </fieldset>
                  </details>
                ))}
              </div>
            )}
          </section>

          {followups.length > 0 && (
            <section className="glass-panel p-5" aria-label="Followup report">
              <h3 className="text-sm font-semibold text-slate-900">Followup yang Dibuat ({followups.length})</h3>
              <div className="mt-2 overflow-x-auto">
                <table className="w-full text-sm text-left">
                  <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                    <tr><th className="th">Temuan</th><th className="th">Action Plan</th><th className="th">PIC</th><th className="th">Due Date</th></tr>
                  </thead>
                  <tbody className="divide-y divide-slate-900/10">
                    {followups.map((f) => (
                      <tr key={f.id}>
                        <td className="px-4 py-2 text-slate-800">{f.finding_judul}</td>
                        <td className="px-4 py-2 text-slate-700">{f.tindakan}</td>
                        <td className="px-4 py-2 text-slate-600">{f.pic_nama}</td>
                        <td className="px-4 py-2 text-slate-600">{f.target_tanggal}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <section aria-label="Preview report A4" className="overflow-x-auto pb-4">
            <p className="mb-3 text-xs text-slate-500">
              Preview kertas A4 (210 × 297 mm) · margin atas/bawah 1,5 cm, kiri 1,8 cm, kanan 1,5 cm · Tahoma 9pt.
              Di HP, geser horizontal untuk membaca kertas.
            </p>
            <style>{REPORT_CSS}</style>
            <div className="report-doc space-y-6" dangerouslySetInnerHTML={{ __html: pagesHtml }} />
          </section>
        </>
      )}

      <ConfirmDialog
        open={confirmAction !== null}
        title={confirmAction === "finalize" ? "Finalisasi Report?" : "Hapus Draft Report?"}
        message={confirmAction === "finalize"
          ? `Report akan DIKUNCI dengan hash SHA-256. ${findings.length} temuan dan ${findings.reduce((n, f) => n + f.action_plans.length, 0)} baris action plan akan dibuat/diubah menjadi item followup TEMUKAN per PIC dan due date. Setelah final tidak bisa diedit; revisi harus versi baru.`
          : "Draft report ini akan dihapus permanen. Tindakan ini tidak dapat dibatalkan."}
        confirmLabel={confirmAction === "finalize" ? "Ya, Finalisasi" : "Ya, Hapus"}
        tone={confirmAction === "finalize" ? "primary" : "danger"}
        busy={busy}
        onCancel={() => { if (!busy) setConfirmAction(null); }}
        onConfirm={() => { if (confirmAction === "finalize") void finalizeReport(); else void deleteDraft(); }}
      />
    </div>
  );
}
