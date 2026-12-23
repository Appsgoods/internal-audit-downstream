import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import StatusPill from "../components/StatusPill";
import EmptyState from "../components/EmptyState";
import { notify } from "../lib/toast";
import type { DashboardData, Finding, SignatureDocument, User } from "../types";
import { waktuRelatif } from "../lib/format";
import { useDisplaySettings, type DashSection } from "../lib/displaySettings";
import { useUserPreferences } from "../lib/userPreferences";

type ColorKey = "teal" | "blue" | "red" | "amber" | "emerald";
const SECTION_LABELS: Record<DashSection, string> = {
  banner: "Banner Overdue",
  kpi: "Kartu KPI",
  worklist: "Worklist",
  cutoff: "Laporan Cut-off",
  analysis: "Analisis & Distribusi",
};

const COLOR_MAP: Record<ColorKey, { icon: string; chip: string }> = {
  teal: { icon: "text-brand dark:text-teal-300", chip: "border-blue-100 bg-blue-50 dark:border-blue-500/30 dark:bg-blue-500/10" },
  blue: { icon: "text-sky-600 dark:text-sky-300", chip: "border-sky-100 bg-sky-50 dark:border-sky-500/30 dark:bg-sky-500/10" },
  red: { icon: "text-red-600 dark:text-red-300", chip: "border-red-100 bg-red-50 dark:border-red-500/30 dark:bg-red-500/10" },
  amber: { icon: "text-amber-600 dark:text-amber-300", chip: "border-amber-100 bg-amber-50 dark:border-amber-500/30 dark:bg-amber-500/10" },
  emerald: { icon: "text-emerald-600 dark:text-emerald-300", chip: "border-emerald-100 bg-emerald-50 dark:border-emerald-500/30 dark:bg-emerald-500/10" },
};

// KPI level temuan saja. Metrik keterlambatan adalah milik Action Plan
// (overdue_count dari backend), sehingga ditampilkan terpisah di panel/banner
// "Action Plan Terlambat", bukan di kartu temuan.
const KPI_CARDS: {
  key: "total" | "open" | "waiting" | "closed";
  label: string;
  icon: IconName;
  color: ColorKey;
  hint: string;
  filter: string;
}[] = [
  { key: "total", label: "Total Temuan", icon: "layers", color: "teal", hint: "Semua temuan aktif", filter: "" },
  { key: "open", label: "Belum Ditutup", icon: "clock", color: "blue", hint: "Total temuan dikurangi temuan Closed", filter: "status=open" },
  { key: "waiting", label: "Menunggu Verifikasi", icon: "eye", color: "amber", hint: "Menunggu auditor", filter: "status=Menunggu%20Verifikasi" },
  { key: "closed", label: "Ditutup", icon: "check", color: "emerald", hint: "Selesai diverifikasi", filter: "status=Closed" },
];



export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const [cutoffLimit, setCutoffLimit] = useState(6);
  const [signatureQueue, setSignatureQueue] = useState<SignatureDocument[]>([]);
  const [recentDiscussions, setRecentDiscussions] = useState<Finding[]>([]);
  const navigate = useNavigate();

  // Widget ringkas memakai API yang sudah ada (tanpa perubahan backend):
  // dokumen tanda tangan yang menunggu giliran pengguna dan diskusi terbaru.
  useEffect(() => {
    let active = true;
    api<{ data: SignatureDocument[] }>("/api/signatures/documents")
      .then((res) => { if (active) setSignatureQueue((res.data || []).filter((doc) => doc.my_turn)); })
      .catch(() => undefined);
    api<{ data: Finding[] }>("/api/findings?page=1")
      .then((res) => {
        if (!active) return;
        const withDiscussion = (res.data || [])
          .filter((f) => f.last_comment)
          .sort((a, b) => String(b.last_comment_at || "").localeCompare(String(a.last_comment_at || "")))
          .slice(0, 5);
        setRecentDiscussions(withDiscussion);
      })
      .catch(() => undefined);
    return () => { active = false; };
  }, []);

  // Kustomisasi tampilan Dashboard oleh Super Admin (Admin) disimpan di server
  // dan berlaku global untuk Auditor & PIC (lihat DisplaySettingsProvider).
  const isSuperAdmin = user.role === "Admin";
  // Dashboard PIC-first: PIC melihat tugasnya (KPI miliknya, worklist, snapshot
  // cut-off terakhir) — laporan komite lengkap & analisis hanya untuk Auditor/Admin.
  const isPIC = user.role === "PIC";
  const [showCustomize, setShowCustomize] = useState(false);
  const { settings: displaySettings } = useDisplaySettings();
  const { preferences, updatePreferences } = useUserPreferences();
  const dashSections = displaySettings.dashboard_sections;
  const sectionVisible = (key: DashSection) => dashSections[key] && !preferences.hidden_sections.includes(key);
  function toggleSection(key: DashSection, value: boolean) {
    const hidden = value
      ? preferences.hidden_sections.filter((item) => item !== key)
      : [...new Set([...preferences.hidden_sections, key])];
    void updatePreferences({ hidden_sections: hidden })
      .catch((err) => notify.error(err instanceof Error ? err.message : "Gagal menyimpan preferensi tampilan"));
  }
  function resetSections() {
    void updatePreferences({ hidden_sections: [] })
      .catch((err) => notify.error(err instanceof Error ? err.message : "Gagal menyimpan preferensi tampilan"));
  }

  const load = (limitOverride?: number) => {
    setLoading(true);
    setError(null);
    const lim = limitOverride ?? cutoffLimit;
    api<DashboardData>(lim > 6 ? `/api/dashboard?cutoff_limit=${lim}` : "/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat dashboard"))
      .finally(() => setLoading(false));
  };

  function changeCutoffLimit(n: number) {
    setCutoffLimit(n);
    load(n);
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const headerSection = (
      <section className="flex flex-col gap-3 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-xl font-semibold leading-tight tracking-tight text-slate-900 dark:text-white sm:text-2xl">
            Selamat datang, <span className="text-brand dark:text-teal-300">{user.nama.split(" ")[0]}</span>
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-600 dark:text-slate-400">
            Ringkasan kondisi tindak lanjut audit. Klik kartu atau baris untuk langsung membuka data terkait.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2 print:hidden">
          {user.role !== "PIC" ? (
            <Link to="/findings?new=1" className="btn-primary px-4"><AppIcon name="plus" className="h-4 w-4" />Temuan Baru</Link>
          ) : (
            <Link to="/findings?due=overdue" className="btn-primary px-4"><AppIcon name="alert" className="h-4 w-4" />Tugas Terlambat Saya</Link>
          )}
          {user.role !== "PIC" && (
            <Link to="/findings/import" className="btn-secondary px-4"><AppIcon name="upload" className="h-4 w-4" />Import Temuan</Link>
          )}
          <button type="button" onClick={() => setShowCustomize((v) => !v)} aria-expanded={showCustomize} aria-controls="dashboard-customize-panel" className="btn-secondary px-4">
            <AppIcon name="sliders" className="h-4 w-4" /> Atur Tampilan
          </button>
        </div>
      </section>
  );

  if (loading) return <div className="dashboard-root space-y-4">{headerSection}<SkeletonDashboard /></div>;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return null;
  const monthlyCutoff = data.monthly_cutoff || [];
  const worklist = data.worklist || [];
  const sortedCutoff = [...monthlyCutoff].sort((a, b) => a.bulan.localeCompare(b.bulan));
  const lastCutoff = sortedCutoff[sortedCutoff.length - 1] ?? null;
  const lastCutoffPct = lastCutoff && lastCutoff.total > 0 ? Math.round((lastCutoff.verified / lastCutoff.total) * 100) : 0;
  // Grafik/tabel cut-off hanya bermakna bila ada >= 2 periode dan ada action plan.
  const cutoffHasData = sortedCutoff.length >= 2 && sortedCutoff.some((m) => m.total > 0);

  function exportCutoffCsv() {
    const sorted = [...monthlyCutoff].sort((a, b) => a.bulan.localeCompare(b.bulan));
    saveCsv(
      `laporan-cutoff-${sorted[sorted.length - 1]?.bulan || "snapshot"}.csv`,
      ["Bulan", "Total Action Plan", "Sudah Follow-up", "Belum Follow-up", "Dalam Proses", "Terverifikasi", "Persentase Terverifikasi (%)"],
      sorted.map((m) => {
        const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
        return [m.bulan, m.total, m.followed_up, m.not_followed_up, m.on_progress, m.verified, pct];
      }),
    );
  }

  function kpiLabel(key: string, label: string): string {
    if (!isPIC) return label;
    if (key === "total") return "Total Temuan Saya";
    if (key === "open") return "Belum Ditutup (Saya)";
    return label;
  }

  function kpiValue(key: string): number {
    if (!data) return 0;
    if (key === "total") return data.total_findings;
    // Belum Ditutup + Ditutup = Total Temuan (open = total - closed).
    if (key === "open") return data.total_findings - data.closed_count;
    if (key === "waiting") return data.findings["Menunggu Verifikasi"] || 0;
    if (key === "closed") return data.closed_count;
    return 0;
  }

  return (
    <div className="dashboard-root space-y-4">
      {headerSection}

      {/* Panel selalu ada di DOM agar aria-controls="dashboard-customize-panel" valid. */}
      <section id="dashboard-customize-panel" hidden={!showCustomize} aria-hidden={!showCustomize} className="glass-panel rounded-xl p-5 print:hidden max-sm:fixed max-sm:inset-x-0 max-sm:bottom-0 max-sm:z-[95] max-sm:max-h-[80vh] max-sm:overflow-y-auto max-sm:rounded-b-none max-sm:rounded-t-2xl" aria-label="Atur tampilan dashboard">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Atur Tampilan Dashboard (Milik Anda)</h3>
          <span className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void updatePreferences({ hidden_sections: ["cutoff", "analysis"] }).catch((err) => notify.error(err instanceof Error ? err.message : "Gagal menyimpan mode fokus"))}
              className="text-xs font-bold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300 dark:hover:text-teal-200"
            >
              Mode Fokus
            </button>
            <button
              type="button"
              onClick={resetSections}
              className="text-xs font-bold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300 dark:hover:text-teal-200"
            >
              Tampilkan Semua
            </button>
          </span>
        </div>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
          Pilihan ini tersimpan per akun Anda (tidak mengubah pengguna lain). Seksi yang disembunyikan Super Admin secara global tetap tidak tampil.
          PIC selalu melihat versi ringkas: KPI &amp; worklist miliknya plus snapshot cut-off terakhir.
        </p>
        <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 lg:grid-cols-5">
          {(Object.keys(SECTION_LABELS) as DashSection[]).map((key) => (
            <label key={key} className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-900/[0.04] px-3 text-sm font-semibold text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white">
              <input
                type="checkbox"
                className="h-4 w-4 accent-teal-700 dark:accent-teal-400"
                checked={!preferences.hidden_sections.includes(key)}
                disabled={!dashSections[key]}
                onChange={(e) => toggleSection(key, e.target.checked)}
              />
              <span>
                {SECTION_LABELS[key]}
                {!dashSections[key] && <span className="block text-[10px] font-normal text-slate-500">disembunyikan global</span>}
              </span>
            </label>
          ))}
        </div>
        <label className="mt-3 flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-slate-900/10 bg-slate-900/[0.04] px-3 text-sm font-semibold text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.06] dark:text-white">
          <input
            type="checkbox"
            className="h-4 w-4 accent-teal-700 dark:accent-teal-400"
            checked={preferences.compact_mode}
            onChange={(e) => void updatePreferences({ compact_mode: e.target.checked }).catch((err) => notify.error(err instanceof Error ? err.message : "Gagal menyimpan mode ringkas"))}
          />
          Mode Ringkas (kepadatan tabel &amp; panel)
        </label>
      </section>

      {/* KPI GRID — level temuan: Total, Belum Ditutup, Menunggu Verifikasi, Ditutup */}
      {sectionVisible("kpi") && (
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          const href = `/findings${kpi.filter ? `?${kpi.filter}` : ""}`;
          const label = kpiLabel(kpi.key, kpi.label);
          const desc = kpi.key === "waiting" && user.role !== "PIC" ? "Siap diperiksa Anda" : kpi.hint;
          return (
            <Link
              key={kpi.key}
              to={href}
              aria-describedby={`kpi-${kpi.key}-value kpi-${kpi.key}-desc`}
              className="group relative block cursor-pointer overflow-hidden rounded-2xl border border-slate-200/80 bg-surface p-3.5 text-left shadow-panel transition-all duration-200 hover:-translate-y-0.5 hover:border-slate-300 hover:shadow-card focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand focus-visible:ring-offset-2 focus-visible:ring-offset-app dark:border-white/[0.08] dark:bg-deep/60 dark:hover:border-white/[0.15] dark:focus-visible:ring-blue-300 sm:p-4"
            >
              <span className={`mb-2.5 flex h-8 w-8 items-center justify-center rounded-lg border ${c.chip} ${c.icon}`}>
                <AppIcon name={kpi.icon} className="h-4 w-4" />
              </span>
              <span className="block text-2xs font-semibold uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">
                {label}
              </span>
              <span id={`kpi-${kpi.key}-value`} className="mt-1 block text-2xl font-semibold leading-none tabular-nums text-slate-900 dark:text-white">
                {kpiValue(kpi.key) || 0}
              </span>
              <span id={`kpi-${kpi.key}-desc`} className="mt-1.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">{desc}</span>
              <span aria-hidden="true" className="absolute right-4 top-4 text-slate-400 opacity-0 transition-opacity duration-200 group-hover:text-slate-600 group-hover:opacity-100 dark:text-slate-500 dark:group-hover:text-white">
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </span>
            </Link>
          );
        })}
      </div>
      )}

      {/* OVERDUE ALERT — metrik tindakan terpisah: Action Plan Terlambat, bukan KPI temuan. */}
      {sectionVisible("banner") && (
        <section
          aria-label="Metrik tindakan: Action Plan Terlambat"
          className={`flex items-center gap-3 rounded-xl border px-4 py-3 text-sm ${
            data.overdue_count > 0
              ? "border-amber-200 bg-amber-50 dark:border-amber-700/50 dark:bg-amber-900/20"
              : "border-slate-200 bg-surface dark:border-white/[0.08] dark:bg-deep/60"
          }`}
        >
          <AppIcon name="alert" className={`h-5 w-5 shrink-0 ${data.overdue_count > 0 ? "text-amber-600 dark:text-amber-300" : "text-slate-400 dark:text-slate-400"}`} />
          <div className={`flex-1 ${data.overdue_count > 0 ? "text-amber-900 dark:text-amber-200" : "text-slate-700 dark:text-slate-400"}`}>
            <span className={`block text-2xs font-bold uppercase tracking-[0.12em] ${data.overdue_count > 0 ? "text-amber-800 dark:text-amber-200" : "text-slate-500 dark:text-slate-400"}`}>Action Plan Terlambat</span>
            <span className="mt-0.5 block">
              <strong className={`font-semibold ${data.overdue_count > 0 ? "text-amber-800 dark:text-amber-100" : "text-slate-900 dark:text-white"}`}>{data.overdue_count} action plan</strong> melewati target tanggal dan belum terverifikasi.
            </span>
          </div>
          <Link
            to="/findings?status=overdue"
            aria-label="Lihat temuan dengan action plan terlambat"
            className={`flex min-h-[44px] items-center gap-1 whitespace-nowrap px-2 text-xs font-semibold transition-colors hover:underline ${
              data.overdue_count > 0
                ? "text-amber-800 hover:text-amber-900 dark:text-amber-200 dark:hover:text-amber-100"
                : "text-teal-700 hover:text-teal-800 dark:text-teal-300 dark:hover:text-teal-200"
            }`}
          >
            Lihat <AppIcon name="arrowRight" className="h-3.5 w-3.5" />
          </Link>
        </section>
      )}

      {/* GILIRAN TANDA TANGAN + DISKUSI TERBARU */}
      <div className="grid gap-4 lg:grid-cols-2 print:hidden">
        <section className="glass-panel p-5" aria-label="Giliran tanda tangan">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><AppIcon name="check" className="h-4 w-4 text-brand dark:text-teal-300" /> Giliran Tanda Tangan</h3>
            <Link to="/tanda-tangan" className="text-xs font-semibold text-brand hover:underline dark:text-blue-300">Buka</Link>
          </div>
          {signatureQueue.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Tidak ada dokumen yang menunggu tanda tangan Anda.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {signatureQueue.slice(0, 4).map((doc) => (
                <li key={doc.id}>
                  <Link to="/tanda-tangan" className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 bg-surface px-3 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-white/[0.15] dark:hover:bg-white/[0.06]">
                    <span className="min-w-0">
                      <span className="block truncate text-sm font-medium text-slate-800 dark:text-white">{doc.title}</span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">v{doc.version} · {doc.signer_signed ?? 0}/{doc.signer_total ?? 0} tanda tangan</span>
                    </span>
                    <span className="shrink-0 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-2xs font-semibold text-amber-800 dark:border-amber-700/50 dark:bg-amber-900/30 dark:text-amber-200">Giliran Anda</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="glass-panel p-5" aria-label="Diskusi terbaru">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><AppIcon name="chat" className="h-4 w-4 text-brand dark:text-teal-300" /> Diskusi Terbaru</h3>
            <Link to="/findings" className="text-xs font-semibold text-brand hover:underline dark:text-blue-300">Semua</Link>
          </div>
          {recentDiscussions.length === 0 ? (
            <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Belum ada diskusi pada temuan yang dapat Anda akses.</p>
          ) : (
            <ul className="mt-3 space-y-2">
              {recentDiscussions.map((f) => (
                <li key={f.id}>
                  <Link to={`/findings?open=${encodeURIComponent(f.id)}`} className="block rounded-lg border border-slate-200 bg-surface px-3 py-2 transition-colors hover:border-slate-300 hover:bg-slate-50 dark:border-white/[0.08] dark:bg-white/[0.03] dark:hover:border-white/[0.15] dark:hover:bg-white/[0.06]">
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-sm font-medium text-slate-800 dark:text-white">{f.judul}</span>
                      <span className="shrink-0 text-2xs text-slate-500 dark:text-slate-400">{waktuRelatif(f.last_comment_at)}</span>
                    </span>
                    <span className="mt-0.5 block truncate text-xs text-slate-500 dark:text-slate-400">{f.last_comment_by ? `${f.last_comment_by}: ` : ""}{f.last_comment}</span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {/* WORKLIST */}
      {sectionVisible("worklist") && (
      <Panel
        title={user.role === "PIC" ? "Worklist Saya (Prioritas)" : "Worklist Prioritas"}
        action={
          <Link to="/findings" className="inline-flex min-h-[44px] items-center px-2 text-xs text-teal-700 hover:text-teal-700 hover:underline font-semibold transition-colors dark:text-teal-300 dark:hover:text-teal-200">
            Lihat semua
          </Link>
        }
      >
        {worklist.length === 0 ? (
          <EmptyState icon="list" title="Tidak ada action plan aktif." />
        ) : (
          <div className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
            {worklist.map((w) => (
              <Link
                key={w.id}
                to={`/findings?open=${encodeURIComponent(w.finding_id)}`}
                className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl hover:bg-slate-900/5 transition-colors dark:hover:bg-white/[0.05]"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-700 truncate dark:text-white">{w.judul}</div>
                  <div className="text-xs text-slate-600 truncate dark:text-slate-400">{w.tindakan}</div>
                  <div className="text-xs text-slate-600 mt-0.5 dark:text-slate-400">Target: {w.target_tanggal}</div>
                  {user.role !== "PIC" && w.pic_nama && (
                    <div className="text-xs text-slate-600 dark:text-slate-400">PIC: {w.pic_nama}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {w.days_overdue > 0 && (
                    <span className="text-xs font-bold px-2 py-1 rounded-full bg-red-50 text-red-700 border border-red-200 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300">
                      +{w.days_overdue} hari
                    </span>
                  )}
                  <StatusPill text={w.status} />
                </div>
              </Link>
            ))}
          </div>
        )}
      </Panel>
      )}

      {/* MENDEKATI JATUH TEMPO — plan belum terverifikasi dengan target <= 7 hari */}
      {sectionVisible("worklist") && (
      <Panel
        title="Mendekati Jatuh Tempo (7 Hari)"
        action={
          <Link to="/findings?due=soon" className="inline-flex min-h-[44px] items-center px-2 text-xs text-teal-700 hover:text-teal-600 hover:underline font-semibold transition-colors dark:text-teal-300 dark:hover:text-teal-200">
            Lihat semua
          </Link>
        }
      >
        {(data.due_soon?.length ?? 0) === 0 ? (
          <EmptyState icon="clock" title="Tidak ada action plan yang mendekati jatuh tempo dalam 7 hari." desc="Semua tindak lanjut memiliki tenggat yang aman untuk minggu ini." />
        ) : (
          <div className="divide-y divide-slate-900/[0.06] dark:divide-white/[0.06]">
            {(data.due_soon ?? []).map((w) => (
              <Link
                key={w.id}
                to={`/findings?open=${encodeURIComponent(w.finding_id)}`}
                className="flex items-center justify-between gap-3 rounded-xl px-2 py-3 -mx-2 transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
              >
                <div className="min-w-0 flex-1">
                  <div className="truncate text-sm font-semibold text-slate-800 dark:text-white">{w.judul}</div>
                  <div className="truncate text-xs text-slate-500 dark:text-slate-400">{w.tindakan}</div>
                  <div className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    Target: {w.target_tanggal}
                    {user.role !== "PIC" && w.pic_nama ? ` \u00b7 PIC: ${w.pic_nama}` : ""}
                  </div>
                </div>
                <span className={`shrink-0 rounded-full border px-2.5 py-1 text-xs font-bold ${w.days_until <= 1 ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-300" : "border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-200"}`}>
                  {w.days_until <= 0 ? "Hari ini" : w.days_until === 1 ? "Besok" : `${w.days_until} hari lagi`}
                </span>
              </Link>
            ))}
          </div>
        )}
      </Panel>
      )}

      {/* LAPORAN SNAPSHOT CUT-OFF — PIC: snapshot terakhir saja; Auditor/Admin: laporan lengkap */}
      {sectionVisible("cutoff") && (isPIC ? (
      <Panel
        title="Snapshot Cut-off Terakhir"
        action={lastCutoff ? (
          <Link to={`/findings?cutoff=${encodeURIComponent(lastCutoff.bulan)}`} className="inline-flex min-h-[44px] items-center px-2 text-xs text-teal-700 hover:text-teal-700 hover:underline font-semibold transition-colors dark:text-teal-300 dark:hover:text-teal-200">
            Lihat temuan saya
          </Link>
        ) : undefined}
      >
        {!lastCutoff ? (
          <EmptyState icon="history" title="Belum ada snapshot cut-off." desc="Data pertama akan terbentuk otomatis pada awal bulan berikutnya." />
        ) : (
          <div className="space-y-4">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
              <span className="text-lg font-bold text-slate-900 dark:text-white">{lastCutoff.bulan}</span>
              <span className="text-xs text-slate-500 dark:text-slate-400">Snapshot bulan terakhir untuk action plan Anda</span>
            </div>
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              {[
                { label: "Total Action Plan", value: lastCutoff.total },
                { label: "Sudah Follow-up", value: lastCutoff.followed_up },
                { label: "Dalam Proses", value: lastCutoff.on_progress },
                { label: "Terverifikasi", value: lastCutoff.verified },
              ].map((s) => (
                <div key={s.label} className="rounded-xl border border-slate-900/10 bg-slate-900/[0.04] p-3 dark:border-white/[0.08] dark:bg-white/[0.04]">
                  <div className="text-2xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">{s.label}</div>
                  <div className="mt-1 text-xl font-bold text-slate-900 tabular-nums dark:text-white">{s.value}</div>
                </div>
              ))}
            </div>
            <div>
              <div className="mb-1.5 flex justify-between text-xs">
                <span className="text-slate-600 dark:text-slate-400">Terverifikasi</span>
                <span className="font-bold text-teal-700 tabular-nums dark:text-teal-300">{lastCutoffPct}%</span>
              </div>
              <div className="h-2.5 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/[0.1]">
                <div className="h-full rounded-full bg-teal-600" style={{ width: `${lastCutoffPct}%` }} />
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">{lastCutoff.not_followed_up} action plan belum follow-up pada snapshot ini.</p>
            </div>
          </div>
        )}
      </Panel>
      ) : (
      <div>
      <Panel
        title="Laporan Snapshot Cut-off"
        action={
          cutoffHasData ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              <div className="flex overflow-hidden rounded-lg border border-slate-900/10 dark:border-white/[0.1]" role="group" aria-label="Jumlah periode cut-off">
                <button type="button" aria-pressed={cutoffLimit === 6} onClick={() => changeCutoffLimit(6)} className={`min-h-[44px] px-3.5 text-sm font-bold transition-colors ${cutoffLimit === 6 ? "bg-teal-700 text-white dark:bg-teal-700 dark:text-white" : "text-slate-600 hover:bg-slate-900/10 dark:text-slate-400 dark:hover:bg-white/[0.1] dark:hover:text-white"}`}>6 Terakhir</button>
                <button type="button" aria-pressed={cutoffLimit === 60} onClick={() => changeCutoffLimit(60)} className={`min-h-[44px] px-3.5 text-sm font-bold transition-colors ${cutoffLimit === 60 ? "bg-teal-700 text-white dark:bg-teal-700 dark:text-white" : "text-slate-600 hover:bg-slate-900/10 dark:text-slate-400 dark:hover:bg-white/[0.1] dark:hover:text-white"}`}>Semua</button>
              </div>
              <button type="button" onClick={exportCutoffCsv} className="btn-primary px-4">Unduh CSV</button>
            </div>
          ) : undefined
        }
      >
        {monthlyCutoff.length === 0 ? (
          <EmptyState icon="history" title="Belum ada snapshot cut-off." desc="Data pertama akan terbentuk otomatis pada awal bulan berikutnya." />
        ) : !cutoffHasData ? (
          <EmptyState icon="history" title="Belum ada data snapshot cut-off yang cukup." desc="Snapshot dibuat otomatis pada akhir bulan. Grafik dan tabel akan tampil setelah tersedia minimal dua periode dengan action plan." />
        ) : (
          <CutoffReport
            months={monthlyCutoff}
            onOpen={(bulan, group) =>
              navigate(`/findings?cutoff=${encodeURIComponent(bulan)}${group ? `&cutoff_group=${group}` : ""}`)
            }
          />
        )}
      </Panel>
      </div>
      ))}

      {/* ANALISIS & DISTRIBUSI — accordion agar monitoring harian tetap di atas; khusus Auditor/Admin.
          Section & panel tetap di DOM (hidden) agar aria-controls selalu punya target. */}
      <section hidden={isPIC || !sectionVisible("analysis")} aria-hidden={isPIC || !sectionVisible("analysis")} className="glass-panel rounded-xl" aria-label="Analisis dan distribusi">
        <button
          type="button"
          onClick={() => setShowAnalysis((v) => !v)}
          aria-expanded={showAnalysis}
          aria-controls="dashboard-analysis-panel"
          className="flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <span>
            <span className="block text-sm font-bold text-slate-900 dark:text-white">Analisis &amp; Distribusi</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-slate-500 dark:text-slate-400">Prioritas, status, area, kategori &amp; level risiko, tren penyelesaian, dan kinerja PIC</span>
          </span>
          <span className={`shrink-0 transition-transform duration-200 ${showAnalysis ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-5 w-5 text-teal-700 dark:text-teal-300" /></span>
        </button>
        {/* Panel selalu ada di DOM agar aria-controls="dashboard-analysis-panel" valid. */}
        <div id="dashboard-analysis-panel" hidden={!showAnalysis} aria-hidden={!showAnalysis} className="space-y-5 border-t border-slate-900/[0.08] p-5 dark:border-white/[0.08]">
      {/* DISTRIBUTION SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Distribusi Prioritas">
          <p className="mb-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Tinggi = tindak lanjut segera · Sedang = sesuai target disepakati · Rendah = siklus perbaikan berikutnya.</p>
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?prioritas=${encodeURIComponent(label)}`)}
            items={[
              { label: "Tinggi", value: data.prioritas.Tinggi || 0, color: "bg-red-500" },
              { label: "Sedang", value: data.prioritas.Sedang || 0, color: "bg-amber-500" },
              { label: "Rendah", value: data.prioritas.Rendah || 0, color: "bg-slate-500" },
            ]}
          />
        </Panel>

        <Panel title="Distribusi Status Temuan">
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?status=${encodeURIComponent(label)}`)}
            items={[
              { label: "Open", value: data.findings.Open || 0, color: "bg-blue-500" },
              { label: "In Progress", value: data.findings["In Progress"] || 0, color: "bg-sky-500" },
              { label: "Menunggu Verifikasi", value: data.findings["Menunggu Verifikasi"] || 0, color: "bg-amber-500" },
              { label: "Perlu Perbaikan", value: data.findings["Perlu Perbaikan"] || 0, color: "bg-red-500" },
              { label: "Closed", value: data.findings.Closed || 0, color: "bg-emerald-500" },
            ]}
          />
        </Panel>
      </div>

      {/* INTELIJEN TAMBAHAN — per area, kategori risiko, level risiko, tren closed */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Temuan per Area (PT)" action={<CsvButton onClick={() => saveCsv(`per-area-${todayStamp()}.csv`, ["Area (PT)", "Jumlah Temuan"], (data.per_area ?? []).map((a) => [a.label, a.n]))} />}>
          {(data.per_area?.length ?? 0) === 0 ? (
            <EmptyState icon="folder" title="Belum ada data area." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label.startsWith("(") ? "/findings" : `/findings?nama_pt=${encodeURIComponent(label)}`)}
              items={(data.per_area ?? []).map((a) => ({ label: a.label, value: a.n, color: "bg-teal-500" }))}
            />
          )}
        </Panel>

        <Panel title="Kategori Risiko" action={<CsvButton onClick={() => saveCsv(`per-kategori-risiko-${todayStamp()}.csv`, ["Kategori Risiko", "Jumlah Temuan"], (data.per_tipe_risiko ?? []).map((a) => [a.label, a.n]))} />}>
          {(data.per_tipe_risiko?.length ?? 0) === 0 ? (
            <EmptyState icon="layers" title="Belum ada data kategori risiko." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label.startsWith("(") ? "/findings" : `/findings?tipe_risiko=${encodeURIComponent(label)}`)}
              items={(data.per_tipe_risiko ?? []).map((a) => ({ label: a.label, value: a.n, color: "bg-teal-500" }))}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Level Risiko Hasil Audit" action={<CsvButton onClick={() => saveCsv(`per-level-risiko-${todayStamp()}.csv`, ["Level Risiko", "Jumlah Temuan"], (data.per_risk_level ?? []).map((a) => [a.label, a.n]))} />}>
          <p className="mb-3 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Level risiko dari hasil pemeriksaan audit (High/Medium/Low) — berbeda dari prioritas tindak lanjut pada panel distribusi prioritas.</p>
          {(data.per_risk_level?.length ?? 0) === 0 ? (
            <EmptyState icon="shieldCheck" title="Belum ada data tingkat risiko." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label === "Belum Dinilai" ? "/findings" : `/findings?risk_level=${encodeURIComponent(label)}`)}
              items={(data.per_risk_level ?? []).map((a) => ({
                label: a.label,
                value: a.n,
                color: a.label === "High" ? "bg-red-500" : a.label === "Medium" ? "bg-amber-500" : a.label === "Low" ? "bg-emerald-500" : "bg-slate-500",
              }))}
            />
          )}
        </Panel>

        <Panel title="Tren Penyelesaian (Temuan Closed)">
          {(data.tren_closed?.length ?? 0) === 0 ? (
            <EmptyState icon="check" title="Belum ada temuan yang ditutup (Closed)." />
          ) : (
            <div>
              <div className="relative">
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-slate-900/10 dark:border-white/[0.1]" />
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-slate-900/10 dark:border-white/[0.1]" />
              <div className="flex h-44 items-end gap-3 overflow-x-auto pb-1" role="img" aria-label="Jumlah temuan closed per bulan">
                {(data.tren_closed ?? []).map((t) => {
                  const maxN = Math.max(1, ...(data.tren_closed ?? []).map((x) => x.n));
                  return (
                    <button
                      key={t.bulan}
                      type="button"
                      onClick={() => navigate("/findings?status=Closed")}
                      title={`Lihat temuan Closed (${formatBulanSingkat(t.bulan)})`}
                      className="flex h-full min-w-[56px] flex-1 flex-col items-center justify-end gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
                    >
                      <span className="text-sm font-bold tabular-nums text-slate-700 dark:text-white">{t.n}</span>
                      <span className="block w-full max-w-[56px] rounded-t-md bg-emerald-400/80" style={{ height: `${Math.max(3, (t.n / maxN) * 100)}%` }} />
                      <span className="text-xs text-slate-500 dark:text-slate-400">{formatBulanSingkat(t.bulan)}</span>
                    </button>
                  );
                })}
              </div>
              </div>
              <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Klik batang untuk membuka daftar temuan Closed. Skala maks {Math.max(1, ...(data.tren_closed ?? []).map((t) => t.n))} closed/bulan.</p>
            </div>
          )}
        </Panel>
      </div>

      {/* KINERJA PIC & AKTIVITAS */}
      <Panel title={user.role === "PIC" ? "Kinerja Saya" : "Kinerja PIC Teratas"} action={<CsvButton onClick={() => saveCsv(`per-pic-${todayStamp()}.csv`, ["PIC", "Total Action Plan", "Terverifikasi", "Overdue", "Persentase Terverifikasi (%)"], (data.top_pic ?? []).map((pic) => [pic.nama, pic.total, pic.verified, pic.overdue, pic.total > 0 ? Math.round((pic.verified / pic.total) * 100) : 0]))} />}>
          {(data.top_pic?.length ?? 0) === 0 ? (
            <EmptyState icon="grid" title="Belum ada action plan." />
          ) : (
            <div className="space-y-1">
              {(data.top_pic ?? []).map((p, i) => {
                const pct = p.total > 0 ? Math.round((p.verified / p.total) * 100) : 0;
                return (
                  <button
                    key={p.pic_id}
                    type="button"
                    onClick={() => navigate(`/findings?pic_id=${encodeURIComponent(p.pic_id)}`)}
                    title={`Lihat temuan ${p.nama}`}
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-200 bg-teal-50 text-xs font-bold tabular-nums text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-200">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-700 dark:text-white">{p.nama}</span>
                      <span className="mt-1 block h-2 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/[0.1]">
                        <span className="block h-full rounded-full bg-teal-600 transition-all duration-500" style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-bold tabular-nums text-slate-900 dark:text-white">{p.verified}<span className="text-slate-500 dark:text-slate-400">/{p.total}</span></span>
                      <span className="block text-xs text-slate-500 dark:text-slate-400">
                        terverifikasi{p.overdue > 0 && <span className="ml-1 font-bold text-red-700 dark:text-red-300">· {p.overdue} overdue</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Panel>


        </div>
      </section>

    </div>
  );
}

/* ---- Sub Components ---- */

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function saveCsv(fileName: string, headers: string[], rows: unknown[][]) {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  // Jangan revoke langsung: sebagian browser membatalkan unduhan bila URL objek dicabut sebelum klik diproses.
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

function CsvButton({ onClick }: { onClick: () => void }) {
  return (
    <button type="button" onClick={onClick} title="Unduh CSV panel ini" className="inline-flex min-h-[44px] items-center px-2 text-xs font-bold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300 dark:hover:text-teal-200">
      CSV
    </button>
  );
}

const todayStamp = () => new Date().toISOString().slice(0, 10);

function Panel({
  title,
  action,
  children,
}: {
  title: string;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="glass-panel flex flex-col overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-slate-200/80 px-5 py-3.5 dark:border-white/[0.06]">
        <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span aria-hidden="true" className="h-3.5 w-1 shrink-0 rounded-full bg-brand dark:bg-teal-300" />{title}</h3>
        {action}
      </div>
      <div className="flex-1 p-5">{children}</div>
    </div>
  );
}

function DistributionBars({
  items,
  total,
  onSelect,
}: {
  items: { label: string; value: number; color: string }[];
  total: number;
  onSelect?: (label: string) => void;
}) {
  return (
    <div className="space-y-1">
      {items.map((item) => {
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        const bar = (
          <>
            <div className="mb-1.5 flex items-center justify-between text-xs">
              <span className="text-slate-700 font-semibold dark:text-white">{item.label}</span>
              <span className="text-slate-600 dark:text-slate-400">
                <strong className="text-slate-900 dark:text-white">{item.value}</strong>{" "}
                <span className="text-xs opacity-70">({pct}%)</span>
              </span>
            </div>
            <div className="h-2.5 bg-slate-900/[0.06] rounded-full overflow-hidden border border-slate-900/5 dark:border-white/[0.06] dark:bg-white/[0.08]">
              <div
                className={`h-full ${item.color} rounded-full transition-all duration-1000 ease-out`}
                style={{ width: `${pct}%` }}
              ></div>
            </div>
          </>
        );
        return onSelect ? (
          <button
            key={item.label}
            type="button"
            onClick={() => onSelect(item.label)}
            title={`Lihat temuan: ${item.label}`}
            className="-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 py-2 text-left transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
          >
            {bar}
          </button>
        ) : (
          <div key={item.label} className="px-2 py-2">{bar}</div>
        );
      })}
    </div>
  );
}

const MONTHS_ID_SHORT = ["Jan", "Feb", "Mar", "Apr", "Mei", "Jun", "Jul", "Agu", "Sep", "Okt", "Nov", "Des"];

/** "2026-11" -> "Nov" untuk label sumbu chart (fallback: teks asli). */
function formatBulanSingkat(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period || "");
  if (!match) return period;
  return MONTHS_ID_SHORT[Number(match[2]) - 1] || period;
}

/**
 * Laporan snapshot cut-off: KPI bulan terakhir, tren % terverifikasi (chart garis SVG),
 * komposisi status per bulan (stacked bar), dan tabel data. Semua bulan/angka bisa
 * diklik untuk membuka daftar temuan sumber data cut-off tersebut (perilaku lama dipertahankan).
 * Chart digambar dari data monthly_cutoff yang sama — tanpa library chart tambahan.
 */
function CutoffReport({
  months,
  onOpen,
}: {
  months: DashboardData["monthly_cutoff"];
  onOpen: (bulan: string, group?: string) => void;
}) {
  const sorted = [...months].sort((a, b) => a.bulan.localeCompare(b.bulan));
  const pctOf = (m: DashboardData["monthly_cutoff"][number]) =>
    m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
  const latest = sorted[sorted.length - 1];
  const prev = sorted.length > 1 ? sorted[sorted.length - 2] : null;
  const latestPct = pctOf(latest);
  const delta = prev ? latestPct - pctOf(prev) : null;
  const deltaLabel = !prev
    ? "Bulan pertama dalam snapshot"
    : `${delta !== null && delta > 0 ? "+" : ""}${delta} poin vs ${formatBulan(prev.bulan)}`;
  const maxTotal = Math.max(1, ...sorted.map((m) => m.total));

  // Geometri chart garis (viewBox 720x220)
  const W = 720, H = 220, LEFT = 46, RIGHT = 694, TOP = 20, BASE = 182;
  const xAt = (i: number) =>
    sorted.length === 1 ? (LEFT + RIGHT) / 2 : LEFT + (i * (RIGHT - LEFT)) / (sorted.length - 1);
  const yAt = (p: number) => BASE - (p / 100) * (BASE - TOP);
  const pts = sorted.map((m, i) => ({ m, p: pctOf(m), x: xAt(i), y: yAt(pctOf(m)) }));
  const labelStride = Math.max(1, Math.ceil(sorted.length / 12));
  const summary = `Tren persentase terverifikasi per bulan: ${sorted
    .map((m) => `${formatBulan(m.bulan)} ${pctOf(m)}%`)
    .join(", ")}`;

  const legend = [
    { label: "Terverifikasi", cls: "bg-emerald-400" },
    { label: "Dalam proses", cls: "bg-blue-400" },
    { label: "Sudah follow-up", cls: "bg-teal-400" },
    { label: "Belum follow-up", cls: "bg-amber-400" },
  ];

  return (
    <div className="space-y-6">
      {/* KPI bulan terakhir */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.03] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="text-2xs font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Bulan Terakhir</div>
          <div className="mt-1 text-xl font-bold leading-tight text-slate-900 dark:text-white lg:text-2xl">{formatBulan(latest.bulan)}</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">dari {sorted.length} bulan snapshot</div>
        </div>
        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.03] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="text-2xs font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Terverifikasi</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{latestPct}%</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">{deltaLabel}</div>
        </div>
        <div className="rounded-xl border border-slate-900/[0.08] bg-slate-900/[0.03] p-3.5 dark:border-white/[0.08] dark:bg-white/[0.04]">
          <div className="text-2xs font-bold uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">Total Action Plan</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-slate-900 dark:text-white">{latest.total}</div>
          <div className="mt-1 text-xs text-slate-500 dark:text-slate-400">pada bulan terakhir</div>
        </div>
      </div>

      {/* Chart tren */}
      <section aria-label="Tren persentase terverifikasi per bulan">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tren % Terverifikasi per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Semakin tinggi garis, semakin banyak action plan terverifikasi pada snapshot bulan tersebut.</p>
        {/* Mode mobile: batang horizontal sederhana, tanpa scroll menyamping */}
        <div className="mt-3 space-y-1.5 sm:hidden" role="img" aria-label={summary}>
          {pts.map((p) => (
            <div key={p.m.bulan} className="flex items-center gap-3 text-xs">
              <span className="w-10 shrink-0 font-semibold text-slate-600 dark:text-slate-400">{formatBulanSingkat(p.m.bulan)}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-slate-900/10 dark:bg-white/[0.1]">
                <span className="block h-full rounded-full bg-teal-600" style={{ width: `${p.p}%` }} />
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums text-teal-800 dark:text-teal-300">{p.p}%</span>
            </div>
          ))}
        </div>
        <div className="mt-3 hidden overflow-x-auto pb-1 sm:block">
          <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full min-w-[560px]" role="img" aria-label={summary}>
            <title>{summary}</title>
            {[0, 25, 50, 75, 100].map((g) => {
              const y = yAt(g);
              return (
                <g key={g}>
                  <line x1={LEFT} y1={y} x2={RIGHT} y2={y} className="stroke-slate-900/10 dark:stroke-white/10" strokeWidth="1" />
                  <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize="11" className="fill-slate-500 dark:fill-slate-400">{g}%</text>
                </g>
              );
            })}
            {pts.length > 1 && (
              <>
                <path
                  d={`M ${pts[0].x} ${BASE} ${pts.map((p) => `L ${p.x} ${p.y}`).join(" ")} L ${pts[pts.length - 1].x} ${BASE} Z`}
                  className="fill-teal-500/10 dark:fill-blue-400/10"
                />
                <polyline
                  points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  className="stroke-teal-600 dark:stroke-teal-300"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}
            <line x1={LEFT} y1={BASE} x2={RIGHT} y2={BASE} className="stroke-slate-900/20 dark:stroke-white/20" strokeWidth="1.5" />
            {pts.map((p, i) => (
              <g key={p.m.bulan}>
                <circle cx={p.x} cy={p.y} r="5" className="fill-surface stroke-teal-600 dark:stroke-teal-300" strokeWidth="2.5" />
                {sorted.length <= 12 && (
                  <text x={p.x} y={Math.max(14, p.y - 12)} textAnchor="middle" fontSize="12" fontWeight="700" className="fill-teal-700 dark:fill-teal-300">{p.p}%</text>
                )}
                {i % labelStride === 0 && (
                  <text x={p.x} y={BASE + 24} textAnchor="middle" fontSize="11" className="fill-slate-500 dark:fill-slate-400">{formatBulanSingkat(p.m.bulan)}</text>
                )}
              </g>
            ))}
          </svg>
        </div>
      </section>

      {/* Stacked bar komposisi */}
      <section aria-label="Komposisi status action plan per bulan" className="hidden sm:block">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">Komposisi Status per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">Tiap batang = total action plan bulan itu. Klik batang untuk membuka daftar sumber data bulan tersebut.</p>
        <div className="mt-3 overflow-x-auto pb-1">
          <div
            className="relative grid min-w-[560px] items-end gap-3"
            style={{ gridTemplateColumns: `repeat(${sorted.length}, minmax(0, 1fr))` }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-slate-900/15 dark:border-white/15" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-slate-900/15 dark:border-white/15" />
            {sorted.map((m) => (
              <button
                key={m.bulan}
                type="button"
                onClick={() => onOpen(m.bulan)}
                title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                aria-label={`Buka sumber data cut-off ${formatBulan(m.bulan)}`}
                className="group flex flex-col items-center justify-end gap-2 rounded-lg px-1 py-1.5 transition-colors hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.05]"
              >
                <span className="text-sm font-bold tabular-nums text-slate-700 dark:text-white">{m.total}</span>
                <span className="flex h-44 w-full max-w-[72px] flex-col justify-end overflow-hidden rounded-md bg-slate-900/[0.04] dark:bg-white/[0.05]">
                  {[
                    { v: m.not_followed_up, c: "bg-amber-400" },
                    { v: m.followed_up, c: "bg-teal-400" },
                    { v: m.on_progress, c: "bg-blue-400" },
                    { v: m.verified, c: "bg-emerald-400" },
                  ]
                    .filter((s) => s.v > 0)
                    .map((s, idx) => (
                      <span
                        key={idx}
                        className={`${s.c} block w-full border-t-2 border-surface first:border-t-0 dark:border-surface`}
                        style={{ height: `${(s.v / maxTotal) * 100}%` }}
                      />
                    ))}
                </span>
                <span className="text-xs text-slate-500 transition-colors group-hover:text-slate-700 dark:text-slate-400 dark:group-hover:text-white">{formatBulanSingkat(m.bulan)}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">Skala batang: maks {maxTotal} action plan per bulan.</p>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5" aria-label="Legenda komposisi">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400">
              <span className={`h-2.5 w-2.5 rounded-full ${l.cls}`} aria-hidden="true" />
              {l.label}
            </li>
          ))}
        </ul>
      </section>

      {/* Tabel data */}
      <section aria-label="Tabel data cut-off">
        <h4 className="text-sm font-bold text-slate-900 dark:text-white">Tabel Data Cut-off</h4>
        <div className="mt-3 overflow-x-auto rounded-xl border border-slate-900/[0.08] dark:border-white/[0.08]">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-slate-900/[0.08] bg-slate-900/[0.03] dark:border-white/[0.08] dark:bg-white/[0.04]">
              <tr>
                <th scope="col" className="th">Bulan</th>
                <th scope="col" className="th text-right">Total</th>
                <th scope="col" className="th hidden text-right md:table-cell">Sudah Follow-up</th>
                <th scope="col" className="th hidden text-right md:table-cell">Belum Follow-up</th>
                <th scope="col" className="th hidden text-right md:table-cell">Dalam Proses</th>
                <th scope="col" className="th text-right">Terverifikasi</th>
                <th scope="col" className="th text-right">Terverifikasi %</th>
                <th scope="col" className="th hidden text-right md:table-cell" title="Perubahan poin persentase terverifikasi vs bulan sebelumnya secara kronologis">Δ Poin</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-900/10 dark:divide-white/[0.08]">
              {sorted.map((m, idx) => ({ m, idx })).reverse().map(({ m, idx }) => {
                const pct = pctOf(m);
                const prevM = idx > 0 ? sorted[idx - 1] : null;
                const deltaPoin = prevM ? pct - pctOf(prevM) : null;
                const numButton = (group: string, value: number, cls: string, label: string) => (
                  <button
                    type="button"
                    onClick={() => onOpen(m.bulan, group || undefined)}
                    title={`Lihat temuan ${label.toLowerCase()} pada cut-off ${formatBulan(m.bulan)}`}
                    className={`inline-flex min-h-[44px] w-full items-center justify-end tabular-nums font-semibold transition-colors hover:text-slate-900 dark:hover:text-white ${cls}`}
                  >
                    {value}
                  </button>
                );
                return (
                  <tr key={m.bulan} className="transition-colors hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03]">
                    <td className="px-4 py-3">
                      <button
                        type="button"
                        onClick={() => onOpen(m.bulan)}
                        title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                        className="inline-flex min-h-[44px] items-center font-bold text-teal-700 transition-colors hover:text-teal-800 hover:underline dark:text-teal-300 dark:hover:text-teal-200"
                      >
                        {formatBulan(m.bulan)}
                      </button>
                    </td>
                    <td className="px-4 py-3 text-right">{numButton("", m.total, "text-slate-900 dark:text-white", "Total action plan")}</td>
                    <td className="hidden px-4 py-3 text-right md:table-cell">{numButton("followed", m.followed_up, "text-teal-700 dark:text-teal-300", "Sudah follow-up")}</td>
                    <td className="hidden px-4 py-3 text-right md:table-cell">{numButton("not_followed", m.not_followed_up, "text-amber-700 dark:text-amber-300", "Belum follow-up")}</td>
                    <td className="hidden px-4 py-3 text-right md:table-cell">{numButton("on_progress", m.on_progress, "text-blue-700 dark:text-blue-300", "Dalam proses")}</td>
                    <td className="px-4 py-3 text-right">{numButton("verified", m.verified, "text-emerald-700 dark:text-emerald-300", "Terverifikasi")}</td>
                    <td className="px-4 py-3 text-right font-bold tabular-nums text-emerald-700 dark:text-emerald-300">{pct}%</td>
                    <td className="hidden px-4 py-3 text-right tabular-nums md:table-cell">
                      {deltaPoin === null ? (
                        <span className="text-slate-500 dark:text-slate-400">—</span>
                      ) : (
                        <span className={deltaPoin > 0 ? "font-bold text-emerald-700 dark:text-emerald-300" : deltaPoin < 0 ? "font-bold text-red-700 dark:text-red-300" : "text-slate-500 dark:text-slate-400"}>
                          {deltaPoin > 0 ? `+${deltaPoin}` : deltaPoin}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        <p className="mt-3 text-xs text-slate-500 dark:text-slate-400">
          Klik bulan, batang, atau angka untuk membuka daftar temuan sumber data snapshot cut-off tersebut.
          Filter mengikuti status action plan <em>saat cut-off</em>, bukan status temuan saat ini.
        </p>
      </section>
    </div>
  );
}

const MONTHS_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

/** "2026-11" -> "November 2026" (fallback: teks asli bila format tak dikenal). */
function formatBulan(period: string): string {
  const match = /^(\d{4})-(\d{2})$/.exec(period || "");
  if (!match) return period;
  const month = MONTHS_ID[Number(match[2]) - 1];
  return month ? `${month} ${match[1]}` : period;
}

function SkeletonDashboard() {
  return (
    <div className="space-y-6" aria-busy="true">
      <div className="h-32 rounded-xl bg-slate-900/5 border border-slate-900/10 dark:border-white/[0.08] dark:bg-white/[0.06]" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-32 rounded-xl bg-slate-900/5 border border-slate-900/10 dark:border-white/[0.08] dark:bg-white/[0.06]" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-64 rounded-xl bg-slate-900/5 border border-slate-900/10 dark:border-white/[0.08] dark:bg-white/[0.06]" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="glass-panel rounded-xl p-6 text-red-800 border-red-200 bg-red-50 flex items-center justify-between dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200">
      <div className="flex items-center gap-3">
        <AppIcon name="alert" className="h-6 w-6 shrink-0 text-red-700 dark:text-red-300" />
        <span className="font-semibold">{message}</span>
      </div>
      <button type="button" onClick={onRetry} className="btn-danger px-5">
        Coba Lagi
      </button>
    </div>
  );
}
