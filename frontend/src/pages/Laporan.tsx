import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { canAuditContent } from "../lib/roles";
import EmptyState from "../components/EmptyState";
import type { AuditAssignment, User } from "../types";

function formatTanggal(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

/** Ringkas daftar tim: "A, B" atau "A, B, +3 lainnya"; "—" bila kosong. */
function formatTeam(teamNama?: string | null): string {
  const names = String(teamNama ?? "").split(",").map((name) => name.trim()).filter(Boolean);
  if (!names.length) return "—";
  if (names.length <= 2) return names.join(", ");
  return `${names.slice(0, 2).join(", ")}, +${names.length - 2} lainnya`;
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

// Hanya status alur saat ini yang boleh muncul di filter.
const REPORT_STATUS_LABELS: Record<string, string> = {
  draft: "Draft", in_review: "In Review", approved: "Approved",
  distributed: "Distributed", archived: "Archived",
};

/**
 * Laporan Hasil Audit & Arsip: daftar laporan nyata (bukan konfigurasi format).
 * Pembuatan laporan lewat wizard /laporan/baru; detail & TTD di /laporan/:id.
 */
export default function Laporan({ user }: { user: User }) {
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [savedReports, setSavedReports] = useState<SavedReportSummary[]>([]);
  const [reportStatusFilter, setReportStatusFilter] = useState("");
  const [reportAssignmentFilter, setReportAssignmentFilter] = useState("");
  const [reportMonthFilter, setReportMonthFilter] = useState("");

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments")
      .then((r) => setAssignments(r.data || []))
      .catch(() => undefined);
    api<{ data: SavedReportSummary[] }>("/api/report-format/reports")
      .then((r) => setSavedReports(r.data ?? []))
      .catch(() => setSavedReports([]));
  }, []);

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Laporan dan arsip dokumen tersedia untuk Admin, Auditor, dan Manajemen." />;
  }

  const canCreateReport = canAuditContent(user);
  const filteredReports = savedReports.filter((report) =>
    (!reportStatusFilter || report.status === reportStatusFilter) &&
    (!reportAssignmentFilter || report.assignment_id === reportAssignmentFilter) &&
    (!reportMonthFilter || (report.created_at || "").slice(0, 7) === reportMonthFilter)
  );

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Daftar laporan">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-slate-900 font-bold dark:text-white">Daftar Laporan</h2>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Laporan yang sedang disusun, direview, disetujui, dan didistribusikan.</p>
          </div>
          {canCreateReport && (
            <div className="flex flex-wrap gap-2">
              <Link to="/laporan/baru" className="btn-primary px-4">+ Buat Laporan Baru</Link>
              <Link to="/laporan/baru?mode=upload" className="btn-secondary px-4">Upload Laporan Word</Link>
            </div>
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
          <p className="mt-3 text-sm italic text-slate-500 dark:text-slate-400">Belum ada laporan pada filter ini.</p>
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
                        <span className="block text-xs text-slate-500 dark:text-slate-400">{report.nomor_laporan || "-"}</span>
                      </td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{assignment ? `${assignment.nomor_surat} — ${assignment.judul}` : "—"}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{REPORT_STATUS_LABELS[report.status] ?? report.status}</td>
                      <td className="px-4 py-2.5 text-slate-600 dark:text-slate-300">{formatTeam(assignment?.team_nama)}</td>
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
    </div>
  );
}
