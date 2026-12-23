import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { api } from "../lib/api";
import { printDocument } from "../lib/printDocument";
import { useBranding } from "../lib/branding";
import { notify } from "../lib/toast";
import type { AuditAssignment, AuditTemplate, Finding, User } from "../types";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import SignaturePanel from "../components/SignaturePanel";
import { canAuditContent, isAdminSystem } from "../lib/roles";
import { confirmPermanentDelete } from "../lib/permanentDelete";

function formatTanggal(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

type SavedReportSummary = {
  id: string;
  assignment_id: string | null;
  status: string;
  title: string;
  nomor_laporan: string;
  findings_count: number;
  ttd_total?: number;
  ttd_signed?: number;
  created_at: string;
};

const REPORT_STATUS_LABELS: Record<string, string> = {
  draft: "Draft", in_review: "In Review", approved: "Approved", distributed: "Distributed",
  archived: "Archived", final: "Final (legacy)", superseded: "Superseded",
};

type SavedDoc = {
  id: string;
  doc_type: "berita_acara" | "lha";
  title: string;
  assignment_id: string | null;
  assignment_nomor?: string | null;
  created_at: string;
  created_by_nama?: string | null;
};

function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

/**
 * Laporan Hasil Audit (LHA) dan Berita Acara dengan kop perusahaan aktif
 * (logo + nama dari Branding Admin). Dokumen bisa dicetak/disimpa PDF dari
 * browser atau diunduh sebagai Excel.
 */
export default function Laporan({ user }: { user: User }) {
  const { branding, logoUrl } = useBranding();
  const [searchParams, setSearchParams] = useSearchParams();
  const [signatureTarget, setSignatureTarget] = useState<SavedDoc | null>(null);
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReportSummary[]>([]);
  const [reportStatusFilter, setReportStatusFilter] = useState("");
  const [reportAssignmentFilter, setReportAssignmentFilter] = useState("");
  const [reportMonthFilter, setReportMonthFilter] = useState("");
  const navigate = useNavigate();

  const [baTemplates, setBaTemplates] = useState<AuditTemplate[]>([]);
  const [baTemplateId, setBaTemplateId] = useState("");
  const [baAssignmentId, setBaAssignmentId] = useState("");
  const [baFindings, setBaFindings] = useState<Finding[]>([]);
  const [baText, setBaText] = useState<string | null>(null);
  const [documents, setDocuments] = useState<SavedDoc[]>([]);
  const [docPreview, setDocPreview] = useState<{ title: string; content: string } | null>(null);
  const [docDeleteTarget, setDocDeleteTarget] = useState<SavedDoc | null>(null);
  const [docBusy, setDocBusy] = useState(false);

  const loadDocuments = useCallback(async () => {
    try {
      const res = await api<{ data: SavedDoc[] }>("/api/reports/documents");
      setDocuments(res.data || []);
    } catch {
      setDocuments([]);
    }
  }, []);

  async function saveDocument(docType: "berita_acara" | "lha", title: string, content: string, assignmentId?: string | null) {
    if (docBusy) return;
    setDocBusy(true);
    try {
      await api("/api/reports/documents", {
        method: "POST",
        body: JSON.stringify({ doc_type: docType, title, content, assignment_id: assignmentId || undefined }),
      });
      notify.success("Dokumen berhasil diarsipkan");
      await loadDocuments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengarsipkan dokumen");
    } finally {
      setDocBusy(false);
    }
  }

  async function openDocument(id: string) {
    try {
      const res = await api<{ data: { title: string; content: string } }>(`/api/reports/documents/${id}`);
      setDocPreview({ title: res.data.title, content: res.data.content });
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka dokumen");
    }
  }

  async function confirmDeleteDocument() {
    if (!docDeleteTarget || docBusy) return;
    setDocBusy(true);
    try {
      await api(`/api/reports/documents/${docDeleteTarget.id}`, { method: "DELETE" });
      notify.success("Dokumen diarsipkan");
      setDocDeleteTarget(null);
      await loadDocuments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus dokumen");
    } finally {
      setDocBusy(false);
    }
  }

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments").then((r) => setAssignments(r.data || [])).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates?kind=berita_acara").then((r) => {
      const active = (r.data || []).filter((t) => t.is_active === 1);
      setBaTemplates(active);
      if (active[0]) setBaTemplateId(active[0].id);
    }).catch(() => undefined);
  }, []);

  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  useEffect(() => {
    api<{ data: SavedReportSummary[] }>("/api/report-format/reports")
      .then((r) => setSavedReports(r.data ?? []))
      .catch(() => setSavedReports([]));
  }, []);

  // Notifikasi TTD dapat menautkan langsung ke dokumen arsip: /laporan?doc=<id>.
  const docParam = searchParams.get("doc");
  useEffect(() => {
    if (docParam) void openDocument(docParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [docParam]);

  function closeDocPreview() {
    setDocPreview(null);
    if (searchParams.has("doc")) {
      const next = new URLSearchParams(searchParams);
      next.delete("doc");
      setSearchParams(next, { replace: true });
    }
  }

  useEffect(() => {
    if (!baAssignmentId) {
      setBaFindings([]);
      setBaText(null);
      return;
    }
    api<{ data: Finding[] }>(`/api/findings?assignment_id=${encodeURIComponent(baAssignmentId)}&page=1`)
      .then((r) => setBaFindings(r.data || []))
      .catch(() => setBaFindings([]));
  }, [baAssignmentId]);

  const baAssignment = useMemo(
    () => assignments.find((a) => a.id === baAssignmentId) ?? null,
    [assignments, baAssignmentId]
  );

  function generateBeritaAcara() {
    const tpl = baTemplates.find((t) => t.id === baTemplateId);
    if (!tpl || !baAssignment) {
      notify.error("Pilih penugasan dan template berita acara terlebih dahulu");
      return;
    }
    const temuanLines = baFindings.length
      ? baFindings.map((f) => `- ${f.nomor} ${f.judul} (${f.status})`).join("\n")
      : "(Belum ada temuan terkait penugasan ini)";
    setBaText(renderTemplate(tpl.konten, {
      perusahaan: branding.company_name || "",
      tanggal: formatTanggal(new Date().toISOString()),
      area_audit: baAssignment.area_audit,
      judul: baAssignment.judul,
      auditor: baAssignment.auditor_nama || "",
      nomor_surat: baAssignment.nomor_surat,
      temuan: temuanLines,
    }));
  }

  const canCreateReport = canAuditContent(user);
  const filteredReports = savedReports.filter((report) =>
    (!reportStatusFilter || report.status === reportStatusFilter) &&
    (!reportAssignmentFilter || report.assignment_id === reportAssignmentFilter) &&
    (!reportMonthFilter || (report.created_at || "").slice(0, 7) === reportMonthFilter)
  );

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Laporan dan arsip dokumen tersedia untuk Admin, Auditor, dan Manajemen." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <div>
        <h2 className="text-xl font-semibold tracking-tight text-slate-900 dark:text-white">Laporan Hasil Audit &amp; Arsip</h2>
        <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
          Buat berita acara pemeriksaan dari template dan kelola arsip Laporan Hasil Audit (LHA) serta Berita Acara.
        </p>
      </div>
      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Daftar laporan">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-slate-900 font-bold">Daftar Laporan</h2>
            <p className="mt-1 text-sm text-slate-500">Laporan yang sedang disusun, direview, disetujui, dan didistribusikan.</p>
          </div>
          {canCreateReport && (
            <Link to="/laporan/baru" className="btn-primary px-4">+ Buat Laporan Baru</Link>
          )}
        </div>
        <div className="mt-4 grid gap-2 sm:grid-cols-3">
          <div>
            <label htmlFor="report-filter-status" className="field-label">Status</label>
            <select id="report-filter-status" className="field select-chevron" value={reportStatusFilter} onChange={(e) => setReportStatusFilter(e.target.value)}>
              <option value="">Semua status</option>
              {Object.entries(REPORT_STATUS_LABELS).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="report-filter-assignment" className="field-label">Penugasan</label>
            <select id="report-filter-assignment" className="field select-chevron" value={reportAssignmentFilter} onChange={(e) => setReportAssignmentFilter(e.target.value)}>
              <option value="">Semua penugasan</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="report-filter-month" className="field-label">Bulan</label>
            <input id="report-filter-month" type="month" className="field" value={reportMonthFilter} onChange={(e) => setReportMonthFilter(e.target.value)} />
          </div>
        </div>
        {filteredReports.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500">Belum ada laporan pada filter ini.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04] dark:border-white/[0.1] dark:bg-white/[0.05]">
                <tr>
                  <th scope="col" className="th">Judul</th>
                  <th scope="col" className="th">Penugasan</th>
                  <th scope="col" className="th">Status</th>
                  <th scope="col" className="th">Tim</th>
                  <th scope="col" className="th text-right">Temuan</th>
                  <th scope="col" className="th text-right">TTD</th>
                  <th scope="col" className="th">Tanggal</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
                {filteredReports.map((report) => {
                  const assignment = assignments.find((a) => a.id === report.assignment_id);
                  return (
                    <tr key={report.id} className="hover:bg-slate-900/5 dark:hover:bg-white/[0.04]">
                      <td className="px-4 py-2.5">
                        <Link to={`/laporan/${report.id}`} className="font-semibold text-teal-700 hover:underline dark:text-teal-300">{report.title}</Link>
                        <span className="block text-xs text-slate-500">{report.nomor_laporan || "-"}</span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{assignment ? `${assignment.nomor_surat} — ${assignment.judul}` : "—"}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{REPORT_STATUS_LABELS[report.status] ?? report.status}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{assignment?.team_nama || "—"}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">{report.findings_count}</td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-slate-700 dark:text-slate-200">
                        {(report.ttd_total ?? 0) > 0 ? `${report.ttd_signed ?? 0}/${report.ttd_total}` : "Belum Ditetapkan"}
                      </td>
                      <td className="whitespace-nowrap px-4 py-2.5 text-slate-600 dark:text-slate-300">{formatTanggal(report.created_at)}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Berita acara">
        <h2 className="text-slate-900 font-bold">Berita Acara Pemeriksaan</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Buat berita acara dari template untuk satu penugasan, lalu cetak/simpan PDF. Isi temuan terisi otomatis dari daftar temuan penugasan tersebut.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="ba-assignment" className="field-label">Penugasan</label>
            <select id="ba-assignment" className="field select-chevron" value={baAssignmentId} onChange={(e) => setBaAssignmentId(e.target.value)}>
              <option value="">Pilih penugasan…</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
          </div>
          <div className="min-w-[220px] flex-1">
            <label htmlFor="ba-template" className="field-label">Template Berita Acara</label>
            <select id="ba-template" className="field select-chevron" value={baTemplateId} onChange={(e) => setBaTemplateId(e.target.value)}>
              <option value="">Pilih template…</option>
              {baTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
            </select>
          </div>
          <button type="button" className="btn-primary px-4" disabled={!baAssignmentId || !baTemplateId} onClick={generateBeritaAcara}>
            Buat Berita Acara
          </button>
        </div>
        {baTemplates.length === 0 && (
          <p className="mt-2 text-xs text-amber-800">Belum ada template berita acara aktif. Tambahkan dari Admin → Template Audit.</p>
        )}
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Arsip dokumen">
        <h2 className="text-slate-900 font-bold">Arsip Dokumen</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Dokumen yang pernah disimpan (Berita Acara dan LHA versi lama) tetap bisa dibuka dan dicetak ulang kapan pun
          (tidak hilang saat halaman dimuat ulang).
        </p>
        {documents.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500">Belum ada dokumen tersimpan.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr>
                  <th scope="col" className="th">Dokumen</th>
                  <th scope="col" className="th">Jenis</th>
                  <th scope="col" className="th">Penugasan</th>
                  <th scope="col" className="th">Disimpan</th>
                  <th scope="col" className="th text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-900/5">
                    <td className="max-w-[280px] truncate px-4 py-2.5 font-medium text-slate-800" title={doc.title}>{doc.title}</td>
                    <td className="px-4 py-2.5 text-slate-600">{doc.doc_type === "lha" ? "Laporan Hasil Audit" : "Berita Acara"}</td>
                    <td className="px-4 py-2.5 text-slate-600">{doc.assignment_nomor || "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatTanggal(doc.created_at)}{doc.created_by_nama ? ` · ${doc.created_by_nama}` : ""}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]" onClick={() => void openDocument(doc.id)}>
                        Buka
                      </button>
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-slate-700 hover:bg-slate-100 lg:min-h-[32px]" onClick={() => setSignatureTarget(doc)}>
                        TTD
                      </button>
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]" onClick={() => setDocDeleteTarget(doc)}>
                        Arsipkan
                      </button>
                      {isAdminSystem(user) && (
                        <button
                          type="button"
                          className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-800 hover:bg-red-100 lg:min-h-[32px]"
                          onClick={() => {
                            void (async () => {
                              if (await confirmPermanentDelete(`dokumen "${doc.title}"`, `/api/admin/permanent/documents/${doc.id}`)) {
                                await loadDocuments();
                              }
                            })();
                          }}
                        >
                          Hapus Permanen
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {signatureTarget && (
          <div className="mt-4">
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <p className="text-sm font-semibold text-slate-800">TTD: {signatureTarget.title}</p>
              <button type="button" className="btn-secondary px-3" onClick={() => setSignatureTarget(null)}>Tutup</button>
            </div>
            <SignaturePanel
              user={user}
              entityType={signatureTarget.doc_type === "lha" ? "laporan" : "berita_acara"}
              entityId={signatureTarget.id}
              title={`Tanda Tangan ${signatureTarget.doc_type === "lha" ? "LHA" : "Berita Acara"}`}
              description="Ajukan TTD berjenjang lalu tandatangani sesuai giliran. Notifikasi otomatis diarahkan ke penandatangan berikutnya."
            />
          </div>
        )}
      </section>

      {baText && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Dokumen Berita Acara">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={() => setBaText(null)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-surface p-6 shadow-pop sm:p-8">
              <div className="flex items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Pratinjau Berita Acara</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => {
                    if (baText) {
                      printDocument({ title: "Berita Acara", companyName: branding.company_name || branding.app_name, subtitle: branding.app_subtitle, logoUrl, content: baText });
                    }
                  }}>Cetak / Simpan PDF</button>
                  <button
                    type="button"
                    className="btn-secondary px-4"
                    disabled={docBusy}
                    onClick={() => {
                      const assignment = assignments.find((a) => a.id === baAssignmentId);
                      void saveDocument("berita_acara", `Berita Acara ${assignment?.nomor_surat || ""} — ${formatTanggal(new Date().toISOString())}`, baText, baAssignmentId);
                    }}
                  >
                    {docBusy ? "Menyimpan…" : "Simpan Berita Acara"}
                  </button>
                  <button type="button" className="btn-secondary px-4" onClick={() => setBaText(null)}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{baText}</pre>
            </div>
          </div>
        </div>
      )}

      {docPreview && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Dokumen tersimpan">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={closeDocPreview} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-surface p-6 shadow-pop sm:p-8">
              <div className="flex items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">{docPreview.title}</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => printDocument({
                    title: docPreview.title,
                    companyName: branding.company_name || branding.app_name,
                    subtitle: branding.app_subtitle,
                    logoUrl,
                    content: docPreview.content,
                  })}>Cetak / Simpan PDF</button>
                  <button type="button" className="btn-secondary px-4" onClick={closeDocPreview}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{docPreview.content}</pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={docDeleteTarget !== null}
        title="Arsipkan Dokumen Tersimpan"
        message={docDeleteTarget ? `Arsipkan dokumen "${docDeleteTarget.title}"? Dokumen dan isinya tetap tersimpan untuk retensi audit.` : ""}
        confirmLabel="Ya, Arsipkan"
        tone="danger"
        busy={docBusy}
        onCancel={() => { if (!docBusy) setDocDeleteTarget(null); }}
        onConfirm={() => void confirmDeleteDocument()}
      />
    </div>
  );
}
