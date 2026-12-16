import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import StatusPill from "../components/StatusPill";
import EmptyState from "../components/EmptyState";
import { waktuRelatif } from "../lib/format";
import type { DashboardData, Finding, User } from "../types";

type ColorKey = "blue" | "red" | "amber" | "purple" | "green";

const COLOR_MAP: Record<ColorKey, { icon: string; chip: string }> = {
  blue: { icon: "text-blue-300", chip: "border-blue-400/25 bg-blue-400/10" },
  red: { icon: "text-red-300", chip: "border-red-400/25 bg-red-400/10" },
  amber: { icon: "text-amber-300", chip: "border-amber-400/25 bg-amber-400/10" },
  purple: { icon: "text-purple-300", chip: "border-purple-400/25 bg-purple-400/10" },
  green: { icon: "text-emerald-300", chip: "border-emerald-400/25 bg-emerald-400/10" },
};

const KPI_CARDS: {
  key: "total" | "open" | "overdue" | "waiting" | "closed" | "ap_verified" | "ap_inprogress";
  label: string;
  icon: IconName;
  color: ColorKey;
  hint: string;
  filter: string;
}[] = [
  { key: "total", label: "Total Temuan", icon: "layers", color: "blue", hint: "Semua temuan aktif", filter: "" },
  { key: "open", label: "Belum Closed", icon: "clock", color: "red", hint: "Masih dalam proses", filter: "status=open" },
  { key: "overdue", label: "Overdue (Action Plan)", icon: "alert", color: "amber", hint: "Action plan lewat target tanggal, belum terverifikasi", filter: "status=overdue" },
  { key: "waiting", label: "Menunggu Verifikasi", icon: "eye", color: "purple", hint: "Menunggu auditor", filter: "status=Menunggu%20Verifikasi" },
  { key: "closed", label: "Closed", icon: "check", color: "green", hint: "Selesai diverifikasi", filter: "status=Closed" },
  { key: "ap_verified", label: "AP Terverifikasi", icon: "shieldCheck", color: "green", hint: "Action plan terverifikasi auditor", filter: "plan_status=Terverifikasi" },
  { key: "ap_inprogress", label: "AP Dalam Proses", icon: "refresh", color: "blue", hint: "Action plan sedang dijalankan PIC", filter: "plan_status=Jalan" },
];

const ACTIVITY_LABEL: Record<string, string> = {
  PIC_SUBMIT: "mengajukan verifikasi",
  PIC_PROGRESS: "memperbarui progres action plan",
  AUDITOR_VERIFY: "memverifikasi action plan",
  AUDITOR_RETURN: "mengembalikan action plan",
  COMMENT: "berkomentar",
  CREATE: "membuat temuan",
  UPDATE: "memperbarui temuan",
  CLOSE: "menutup temuan",
  PLAN_CREATED: "menambah action plan",
};

export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showAnalysis, setShowAnalysis] = useState(false);
  const navigate = useNavigate();

  const load = () => {
    setLoading(true);
    setError(null);
    api<DashboardData>("/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat dashboard"))
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loading) return <SkeletonDashboard />;
  if (error) return <ErrorState message={error} onRetry={load} />;
  if (!data) return null;
  const monthlyCutoff = data.monthly_cutoff || [];
  const aging = data.aging || { overdue: 0, due_soon: 0, on_track: 0 };
  const worklist = data.worklist || [];

  function exportCutoffCsv() {
    const sorted = [...monthlyCutoff].sort((a, b) => a.bulan.localeCompare(b.bulan));
    const lines = [
      "Bulan,Total Action Plan,Sudah Follow-up,Belum Follow-up,Dalam Proses,Terverifikasi,Persentase Terverifikasi (%)",
      ...sorted.map((m) => {
        const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
        return `${m.bulan},${m.total},${m.followed_up},${m.not_followed_up},${m.on_progress},${m.verified},${pct}`;
      }),
    ];
    const blob = new Blob(["\uFEFF" + lines.join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `laporan-cutoff-${sorted[sorted.length - 1]?.bulan || "snapshot"}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  // Cetak hanya satu seksi dashboard (mis. laporan cut-off) tanpa seluruh halaman.
  function printSection(id: string) {
    const target = document.getElementById(id);
    if (!target) { window.print(); return; }
    target.classList.add("print-target");
    document.body.classList.add("print-area-only");
    const cleanup = () => {
      document.body.classList.remove("print-area-only");
      target.classList.remove("print-target");
      window.removeEventListener("afterprint", cleanup);
    };
    window.addEventListener("afterprint", cleanup);
    window.setTimeout(() => window.print(), 50);
  }

  function kpiValue(key: string): number {
    if (!data) return 0;
    if (key === "total") return data.total_findings;
    if (key === "open") return data.total_findings - data.closed_count;
    if (key === "overdue") return data.overdue_count;
    if (key === "waiting") return data.findings["Menunggu Verifikasi"] || 0;
    if (key === "closed") return data.closed_count;
    if (key === "ap_verified") return data.action_plans["Terverifikasi"] || 0;
    if (key === "ap_inprogress") return data.action_plans["Jalan"] || 0;
    return 0;
  }

  return (
    <div className="dashboard-root space-y-6 animate-fadeIn">
      {/* Header halaman — ringkas, langsung ke data */}
      <section className="flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h2 className="text-2xl font-bold leading-tight text-white">
            Selamat datang, {user.nama.split(" ")[0]}
          </h2>
          <p className="mt-1 max-w-2xl text-sm leading-relaxed text-slate-400">
            Ringkasan kondisi tindak lanjut audit. Klik kartu atau baris untuk langsung membuka data terkait.
          </p>
        </div>
        <div className="flex w-full max-w-xs flex-col gap-2 print:hidden">
          <button type="button" onClick={() => window.print()} className="btn-secondary self-end px-4">
            Cetak Ringkasan
          </button>
        <button
          type="button"
          onClick={() => navigate("/findings?status=Closed")}
          title="Lihat temuan Closed"
          className="w-full rounded-2xl border border-white/[0.07] bg-surface p-4 text-left transition-colors hover:border-teal-300/30"
        >
          <div className="flex items-baseline justify-between gap-3">
            <span className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">Tingkat Penyelesaian</span>
            <span className="text-xl font-bold tabular-nums text-teal-300">{data.progress_percent}%</span>
          </div>
          <div className="mt-2.5 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={data.progress_percent} aria-valuemin={0} aria-valuemax={100} aria-label="Tingkat penyelesaian">
            <div className="h-full rounded-full bg-teal-400 transition-all duration-500" style={{ width: `${Math.min(100, Math.max(0, data.progress_percent))}%` }} />
          </div>
          <p className="mt-2 text-xs text-slate-400">
            {data.closed_count} dari {data.total_findings} temuan sudah closed.
          </p>
        </button>
        </div>
      </section>

      {/* OVERDUE ALERT */}
      {data.overdue_count > 0 && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/30 px-5 py-4 flex items-center gap-3 text-sm">
          <AppIcon name="alert" className="h-6 w-6 shrink-0 text-amber-300" />
          <div className="flex-1 text-amber-100">
            <strong className="text-amber-200 font-bold">{data.overdue_count} action plan</strong> melewati target tanggal dan belum terverifikasi.
          </div>
          <button
            onClick={() => navigate("/findings?due=overdue")}
            className="flex items-center gap-1 text-amber-200 font-bold hover:text-amber-100 hover:underline text-xs uppercase tracking-wider whitespace-nowrap transition-colors"
          >
            Lihat <AppIcon name="arrowRight" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI GRID */}
      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 lg:gap-4 xl:grid-cols-7">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          return (
            <button
              key={kpi.key}
              onClick={() => navigate(`/findings${kpi.filter ? `?${kpi.filter}` : ""}`)}
              className="group relative rounded-2xl border border-white/[0.07] bg-surface p-4 text-left shadow-panel transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-300/30 sm:p-5"
            >
              <div className={`mb-4 flex h-10 w-10 items-center justify-center rounded-lg border ${c.chip} ${c.icon}`}>
                <AppIcon name={kpi.icon} className="h-5 w-5" />
              </div>
              <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-300">
                {kpi.label}
              </div>
              <div className="mt-1.5 text-[32px] font-bold leading-none tabular-nums text-white">
                {kpiValue(kpi.key) || 0}
              </div>
              <div className="mt-2 text-xs leading-relaxed text-slate-400">{kpi.hint}</div>
              <span className="absolute right-4 top-4 text-slate-400 opacity-100 transition-opacity duration-200 group-hover:text-teal-300 lg:opacity-0 lg:group-hover:opacity-100 lg:group-focus-within:opacity-100">
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>

      {/* AGING — panduan prioritas digabung ke caption Distribusi Prioritas di bawah agar tidak redundan */}
      <Panel title="Aging Action Plan Aktif">
          {(() => {
            const total = aging.overdue + aging.due_soon + aging.on_track;
            const rows = [
              { label: "Overdue", value: aging.overdue, due: "overdue", dot: "bg-red-400", bar: "bg-red-400", text: "text-red-300" },
              { label: "Jatuh tempo 7 hari", value: aging.due_soon, due: "soon", dot: "bg-amber-400", bar: "bg-amber-400", text: "text-amber-300" },
              { label: "On track", value: aging.on_track, due: "track", dot: "bg-emerald-400", bar: "bg-emerald-400", text: "text-emerald-300" },
            ];
            if (total === 0) {
              return <EmptyState icon="list" title="Tidak ada action plan aktif." />;
            }
            return (
              <div>
                <div className="flex h-3 w-full overflow-hidden rounded-full bg-white/10" role="img" aria-label={`Overdue ${aging.overdue}, jatuh tempo 7 hari ${aging.due_soon}, on track ${aging.on_track}`}>
                  {rows.map((r) => (
                    <div
                      key={r.label}
                      className={`h-full ${r.bar} transition-all duration-500`}
                      style={{ width: `${(r.value / total) * 100}%` }}
                    />
                  ))}
                </div>
                <div className="mt-4 space-y-1">
                  {rows.map((r) => (
                    <button
                      key={r.label}
                      type="button"
                      onClick={() => navigate(`/findings?due=${r.due}`)}
                      title={`Lihat temuan: ${r.label}`}
                      className="-mx-2 flex min-h-[44px] w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-white/[0.04]"
                    >
                      <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${r.dot}`} />
                      <span className="flex-1 text-slate-200">{r.label}</span>
                      <span className="text-xs tabular-nums text-slate-400">
                        {Math.round((r.value / total) * 100)}%
                      </span>
                      <strong className={`min-w-8 text-right text-base font-bold tabular-nums ${r.text}`}>{r.value}</strong>
                      <AppIcon name="arrowRight" className="h-4 w-4 shrink-0 text-slate-500" />
                    </button>
                  ))}
                </div>
                <p className="mt-3 text-xs text-slate-400">Klik baris untuk membuka daftar temuan pada kelompok jatuh tempo tersebut.</p>
              </div>
            );
          })()}
      </Panel>

      {/* WORKLIST */}
      <Panel
        title={user.role === "PIC" ? "Worklist Saya (Prioritas)" : "Worklist Prioritas"}
        action={
          <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
            Lihat semua
          </Link>
        }
      >
        {worklist.length === 0 ? (
          <EmptyState icon="list" title="Tidak ada action plan aktif." />
        ) : (
          <div className="divide-y divide-white/5">
            {worklist.map((w) => (
              <Link
                key={w.id}
                to={`/findings?open=${encodeURIComponent(w.finding_id)}`}
                className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl hover:bg-white/5 transition-colors"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-sm font-semibold text-slate-200 truncate">{w.judul}</div>
                  <div className="text-xs text-slate-300 truncate">{w.tindakan}</div>
                  <div className="text-xs text-slate-400 mt-0.5">Target: {w.target_tanggal}</div>
                  {user.role !== "PIC" && w.pic_nama && (
                    <div className="text-xs text-slate-400">PIC: {w.pic_nama}</div>
                  )}
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {w.days_overdue > 0 && (
                    <span className="text-xs font-bold px-2 py-1 rounded-full bg-red-500/20 text-red-300 border border-red-500/30">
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

      {/* LAPORAN SNAPSHOT CUT-OFF — KPI, chart tren & komposisi, tabel; klik bulan/angka untuk drill-down */}
      <div id="print-cutoff">
      <Panel
        title="Laporan Snapshot Cut-off"
        action={
          monthlyCutoff.length > 0 ? (
            <div className="flex flex-wrap gap-2 print:hidden">
              <Link to="/cutoff" className="btn-secondary px-4">Semua Riwayat</Link>
              <button type="button" onClick={() => printSection("print-cutoff")} className="btn-secondary px-4">Cetak Laporan</button>
              <button type="button" onClick={exportCutoffCsv} className="btn-primary px-4">Export CSV</button>
            </div>
          ) : undefined
        }
      >
        {monthlyCutoff.length === 0 ? (
          <EmptyState icon="history" title="Belum ada snapshot cut-off." desc="Data pertama akan terbentuk otomatis pada awal bulan berikutnya." />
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

      {/* ANALISIS & DISTRIBUSI — accordion agar monitoring harian tetap di atas */}
      <section className="glass-panel rounded-2xl" aria-label="Analisis dan distribusi">
        <button
          type="button"
          onClick={() => setShowAnalysis((v) => !v)}
          aria-expanded={showAnalysis}
          className="flex min-h-[44px] w-full items-center justify-between gap-3 px-5 py-4 text-left"
        >
          <span>
            <span className="block text-sm font-bold text-white">Analisis &amp; Distribusi</span>
            <span className="mt-0.5 block text-xs leading-relaxed text-slate-400">Prioritas, status, area, kategori &amp; level risiko, tren penyelesaian, kinerja PIC, dan aktivitas terbaru</span>
          </span>
          <span className={`shrink-0 transition-transform duration-200 ${showAnalysis ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-5 w-5 text-teal-300" /></span>
        </button>
        {showAnalysis && (
          <div className="space-y-5 border-t border-white/[0.06] p-5">
      {/* DISTRIBUTION SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Distribusi Prioritas">
          <p className="mb-3 text-xs leading-relaxed text-slate-400">Tinggi = tindak lanjut segera · Sedang = sesuai target disepakati · Rendah = siklus perbaikan berikutnya.</p>
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?prioritas=${encodeURIComponent(label)}`)}
            items={[
              { label: "Tinggi", value: data.prioritas.Tinggi || 0, color: "bg-red-500" },
              { label: "Sedang", value: data.prioritas.Sedang || 0, color: "bg-amber-500" },
              { label: "Rendah", value: data.prioritas.Rendah || 0, color: "bg-emerald-500" },
            ]}
          />
        </Panel>

        <Panel title="Distribusi Status Temuan">
          <DistributionBars
            total={data.total_findings}
            onSelect={(label) => navigate(`/findings?status=${encodeURIComponent(label)}`)}
            items={[
              { label: "Open", value: data.findings.Open || 0, color: "bg-blue-500" },
              { label: "In Progress", value: data.findings["In Progress"] || 0, color: "bg-cyan-500" },
              { label: "Menunggu Verifikasi", value: data.findings["Menunggu Verifikasi"] || 0, color: "bg-purple-500" },
              { label: "Perlu Perbaikan", value: data.findings["Perlu Perbaikan"] || 0, color: "bg-amber-500" },
              { label: "Closed", value: data.findings.Closed || 0, color: "bg-emerald-500" },
            ]}
          />
        </Panel>
      </div>

      {/* INTELIJEN TAMBAHAN — per area, kategori risiko, level risiko, tren closed */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Temuan per Area (PT)">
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

        <Panel title="Kategori Risiko">
          {(data.per_tipe_risiko?.length ?? 0) === 0 ? (
            <EmptyState icon="layers" title="Belum ada data kategori risiko." />
          ) : (
            <DistributionBars
              total={data.total_findings}
              onSelect={(label) => navigate(label.startsWith("(") ? "/findings" : `/findings?tipe_risiko=${encodeURIComponent(label)}`)}
              items={(data.per_tipe_risiko ?? []).map((a) => ({ label: a.label, value: a.n, color: "bg-violet-500" }))}
            />
          )}
        </Panel>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title="Level Risiko Hasil Audit">
          <p className="mb-3 text-xs leading-relaxed text-slate-400">Level risiko dari hasil pemeriksaan audit (High/Medium/Low) — berbeda dari prioritas tindak lanjut pada panel distribusi prioritas.</p>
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
            <EmptyState icon="check" title="Belum ada temuan yang closed." />
          ) : (
            <div>
              <div className="relative">
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-white/10" />
                <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-white/10" />
              <div className="flex h-44 items-end gap-3 overflow-x-auto pb-1" role="img" aria-label="Jumlah temuan closed per bulan">
                {(data.tren_closed ?? []).map((t) => {
                  const maxN = Math.max(1, ...(data.tren_closed ?? []).map((x) => x.n));
                  return (
                    <button
                      key={t.bulan}
                      type="button"
                      onClick={() => navigate("/findings?status=Closed")}
                      title={`Lihat temuan Closed (${formatBulanSingkat(t.bulan)})`}
                      className="flex h-full min-w-[56px] flex-1 flex-col items-center justify-end gap-2 rounded-lg px-1 py-1 transition-colors hover:bg-white/[0.04]"
                    >
                      <span className="text-sm font-bold tabular-nums text-slate-200">{t.n}</span>
                      <span className="block w-full max-w-[56px] rounded-t-md bg-emerald-400/80" style={{ height: `${Math.max(3, (t.n / maxN) * 100)}%` }} />
                      <span className="text-xs text-slate-400">{formatBulanSingkat(t.bulan)}</span>
                    </button>
                  );
                })}
              </div>
              </div>
              <p className="mt-2 text-xs text-slate-400">Klik batang untuk membuka daftar temuan Closed. Skala maks {Math.max(1, ...(data.tren_closed ?? []).map((t) => t.n))} closed/bulan.</p>
            </div>
          )}
        </Panel>
      </div>

      {/* KINERJA PIC & AKTIVITAS */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        <Panel title={user.role === "PIC" ? "Kinerja Saya" : "Top Performance PIC"}>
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
                    className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full border border-teal-400/30 bg-teal-400/10 text-xs font-bold tabular-nums text-teal-200">{i + 1}</span>
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-sm font-semibold text-slate-200">{p.nama}</span>
                      <span className="mt-1 block h-2 overflow-hidden rounded-full bg-white/10">
                        <span className="block h-full rounded-full bg-teal-400 transition-all duration-500" style={{ width: `${pct}%` }} />
                      </span>
                    </span>
                    <span className="shrink-0 text-right">
                      <span className="block text-sm font-bold tabular-nums text-white">{p.verified}<span className="text-slate-400">/{p.total}</span></span>
                      <span className="block text-xs text-slate-400">
                        terverifikasi{p.overdue > 0 && <span className="ml-1 font-bold text-red-300">· {p.overdue} overdue</span>}
                      </span>
                    </span>
                  </button>
                );
              })}
            </div>
          )}
        </Panel>

        <Panel title="Aktivitas Terbaru">
          {(data.aktivitas_terbaru?.length ?? 0) === 0 ? (
            <EmptyState icon="clock" title="Belum ada aktivitas." />
          ) : (
            <div className="divide-y divide-white/5">
              {(data.aktivitas_terbaru ?? []).map((a, i) => (
                <Link
                  key={`${a.finding_id}-${a.created_at}-${i}`}
                  to={`/findings?open=${encodeURIComponent(a.finding_id)}`}
                  className="-mx-2 flex items-start gap-3 rounded-xl px-2 py-3 transition-colors hover:bg-white/[0.04]"
                >
                  <span className={`mt-1.5 h-2.5 w-2.5 shrink-0 rounded-full ${a.actor_role === "Admin" ? "bg-teal-400" : a.actor_role === "Auditor" ? "bg-violet-400" : "bg-slate-400"}`} aria-hidden="true" />
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-slate-200">
                      <strong className="font-bold">{a.actor_nama}</strong>{" "}
                      <span className="text-slate-400">{ACTIVITY_LABEL[a.activity_type] ?? a.activity_type}</span>
                    </span>
                    {a.detail && <span className="mt-0.5 line-clamp-2 block text-xs text-slate-400">{a.detail}</span>}
                  </span>
                  <span className="shrink-0 text-xs text-slate-400" title={a.created_at}>{waktuRelatif(a.created_at)}</span>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>

          </div>
        )}
      </section>

        <Panel
          title="Temuan Terbaru"
          action={
            <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
              Lihat semua
            </Link>
          }
        >
          {data.recent.length === 0 ? (
            <EmptyState icon="list" title="Belum ada temuan." />
          ) : (
            <div className="divide-y divide-white/5">
              {data.recent.map((f: Finding) => (
                <Link
                  key={f.id}
                  to={`/findings?open=${encodeURIComponent(f.id)}`}
                  className="flex items-center justify-between gap-3 py-3 px-2 -mx-2 rounded-xl hover:bg-white/5 transition-colors"
                >
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-xs text-teal-500/80 font-semibold">{f.nomor}</div>
                    <div className="text-sm font-semibold text-slate-200 truncate">{f.judul}</div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <span className="hidden sm:inline-flex">
                      <StatusPill text={f.prioritas} kind="prioritas" />
                    </span>
                    <StatusPill text={f.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
      </Panel>
    </div>
  );
}

/* ---- Sub Components ---- */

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
    <div className="glass-panel flex flex-col overflow-hidden rounded-2xl">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-white/[0.06] px-5 py-4">
        <h3 className="text-sm font-bold text-white">{title}</h3>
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
              <span className="text-slate-200 font-semibold">{item.label}</span>
              <span className="text-slate-300">
                <strong className="text-white">{item.value}</strong>{" "}
                <span className="text-xs opacity-70">({pct}%)</span>
              </span>
            </div>
            <div className="h-2.5 bg-black/40 rounded-full overflow-hidden border border-white/5">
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
            className="-mx-2 w-[calc(100%+1rem)] rounded-lg px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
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
    <div className="space-y-7">
      {/* KPI bulan terakhir */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Bulan Terakhir</div>
          <div className="mt-1 text-[22px] font-bold leading-tight text-white">{formatBulan(latest.bulan)}</div>
          <div className="mt-1 text-xs text-slate-400">dari {sorted.length} bulan snapshot</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Terverifikasi</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-emerald-300">{latestPct}%</div>
          <div className="mt-1 text-xs text-slate-400">{deltaLabel}</div>
        </div>
        <div className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
          <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">Total Action Plan</div>
          <div className="mt-1 text-2xl font-bold tabular-nums text-white">{latest.total}</div>
          <div className="mt-1 text-xs text-slate-400">pada bulan terakhir</div>
        </div>
      </div>

      {/* Chart tren */}
      <section aria-label="Tren persentase terverifikasi per bulan">
        <h4 className="text-sm font-bold text-white">Tren % Terverifikasi per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-400">Semakin tinggi garis, semakin banyak action plan terverifikasi pada snapshot bulan tersebut.</p>
        {/* Mode mobile: batang horizontal sederhana, tanpa scroll menyamping */}
        <div className="mt-3 space-y-1.5 sm:hidden" role="img" aria-label={summary}>
          {pts.map((p) => (
            <div key={p.m.bulan} className="flex items-center gap-3 text-xs">
              <span className="w-10 shrink-0 font-semibold text-slate-300">{formatBulanSingkat(p.m.bulan)}</span>
              <span className="h-2.5 flex-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-full rounded-full bg-teal-400" style={{ width: `${p.p}%` }} />
              </span>
              <span className="w-10 shrink-0 text-right tabular-nums text-teal-200">{p.p}%</span>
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
                  <line x1={LEFT} y1={y} x2={RIGHT} y2={y} stroke="rgba(255,255,255,0.08)" strokeWidth="1" />
                  <text x={LEFT - 8} y={y + 4} textAnchor="end" fontSize="11" fill="#94A3B8">{g}%</text>
                </g>
              );
            })}
            {pts.length > 1 && (
              <>
                <path
                  d={`M ${pts[0].x} ${BASE} ${pts.map((p) => `L ${p.x} ${p.y}`).join(" ")} L ${pts[pts.length - 1].x} ${BASE} Z`}
                  fill="rgba(45,212,191,0.12)"
                />
                <polyline
                  points={pts.map((p) => `${p.x},${p.y}`).join(" ")}
                  fill="none"
                  stroke="#2DD4BF"
                  strokeWidth="3"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </>
            )}
            <line x1={LEFT} y1={BASE} x2={RIGHT} y2={BASE} stroke="rgba(255,255,255,0.18)" strokeWidth="1.5" />
            {pts.map((p, i) => (
              <g key={p.m.bulan}>
                <circle cx={p.x} cy={p.y} r="5" fill="#0E1A2B" stroke="#2DD4BF" strokeWidth="2.5" />
                {sorted.length <= 12 && (
                  <text x={p.x} y={Math.max(14, p.y - 12)} textAnchor="middle" fontSize="12" fontWeight="700" fill="#5EEAD4">{p.p}%</text>
                )}
                {i % labelStride === 0 && (
                  <text x={p.x} y={BASE + 24} textAnchor="middle" fontSize="11" fill="#94A3B8">{formatBulanSingkat(p.m.bulan)}</text>
                )}
              </g>
            ))}
          </svg>
        </div>
      </section>

      {/* Stacked bar komposisi */}
      <section aria-label="Komposisi status action plan per bulan" className="hidden sm:block">
        <h4 className="text-sm font-bold text-white">Komposisi Status per Bulan</h4>
        <p className="mt-0.5 text-xs text-slate-400">Tiap batang = total action plan bulan itu. Klik batang untuk membuka daftar sumber data bulan tersebut.</p>
        <div className="mt-3 overflow-x-auto pb-1">
          <div
            className="relative grid min-w-[560px] items-end gap-3"
            style={{ gridTemplateColumns: `repeat(${sorted.length}, minmax(0, 1fr))` }}
          >
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-1/3 border-t border-dashed border-white/15" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-x-0 top-2/3 border-t border-dashed border-white/15" />
            {sorted.map((m) => (
              <button
                key={m.bulan}
                type="button"
                onClick={() => onOpen(m.bulan)}
                title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                aria-label={`Buka sumber data cut-off ${formatBulan(m.bulan)}`}
                className="group flex flex-col items-center justify-end gap-2 rounded-lg px-1 py-1.5 transition-colors hover:bg-white/[0.04]"
              >
                <span className="text-sm font-bold tabular-nums text-slate-200">{m.total}</span>
                <span className="flex h-44 w-full max-w-[72px] flex-col justify-end overflow-hidden rounded-md bg-white/[0.04]">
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
                        className={`${s.c} block w-full border-t-2 border-[#0E1A2B] first:border-t-0`}
                        style={{ height: `${(s.v / maxTotal) * 100}%` }}
                      />
                    ))}
                </span>
                <span className="text-xs text-slate-400 transition-colors group-hover:text-slate-200">{formatBulanSingkat(m.bulan)}</span>
              </button>
            ))}
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-400">Skala batang: maks {maxTotal} action plan per bulan.</p>
        <ul className="mt-2 flex flex-wrap gap-x-5 gap-y-1.5" aria-label="Legenda komposisi">
          {legend.map((l) => (
            <li key={l.label} className="flex items-center gap-1.5 text-xs text-slate-300">
              <span className={`h-2.5 w-2.5 rounded-full ${l.cls}`} aria-hidden="true" />
              {l.label}
            </li>
          ))}
        </ul>
      </section>

      {/* Tabel data */}
      <section aria-label="Tabel data cut-off">
        <h4 className="text-sm font-bold text-white">Tabel Data Cut-off</h4>
        <div className="mt-3 overflow-x-auto rounded-xl border border-white/[0.06]">
          <table className="w-full min-w-[720px] text-left text-sm">
            <thead className="border-b border-white/[0.06] bg-white/[0.03]">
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
            <tbody className="divide-y divide-white/5">
              {sorted.map((m, idx) => ({ m, idx })).reverse().map(({ m, idx }) => {
                const pct = pctOf(m);
                const prevM = idx > 0 ? sorted[idx - 1] : null;
                const deltaPoin = prevM ? pct - pctOf(prevM) : null;
                const numButton = (group: string, value: number, cls: string, label: string) => (
                  <button
                    type="button"
                    onClick={() => onOpen(m.bulan, group || undefined)}
                    title={`Lihat temuan ${label.toLowerCase()} pada cut-off ${formatBulan(m.bulan)}`}
                    className={`inline-flex min-h-[44px] w-full items-center justify-end tabular-nums font-semibold transition-colors hover:text-white ${cls}`}
                  >
                    {value}
                  </button>
                );
                return (
                  <tr key={m.bulan} className="transition-colors hover:bg-white/[0.03]">
                    <td className="p-4">
                      <button
                        type="button"
                        onClick={() => onOpen(m.bulan)}
                        title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                        className="inline-flex min-h-[44px] items-center font-bold text-teal-300 transition-colors hover:text-teal-200 hover:underline"
                      >
                        {formatBulan(m.bulan)}
                      </button>
                    </td>
                    <td className="p-4 text-right">{numButton("", m.total, "text-white", "Total action plan")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("followed", m.followed_up, "text-teal-300", "Sudah follow-up")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("not_followed", m.not_followed_up, "text-amber-300", "Belum follow-up")}</td>
                    <td className="hidden p-4 text-right md:table-cell">{numButton("on_progress", m.on_progress, "text-blue-300", "Dalam proses")}</td>
                    <td className="p-4 text-right">{numButton("verified", m.verified, "text-emerald-300", "Terverifikasi")}</td>
                    <td className="p-4 text-right font-bold tabular-nums text-emerald-300">{pct}%</td>
                    <td className="hidden p-4 text-right tabular-nums md:table-cell">
                      {deltaPoin === null ? (
                        <span className="text-slate-400">—</span>
                      ) : (
                        <span className={deltaPoin > 0 ? "font-bold text-emerald-300" : deltaPoin < 0 ? "font-bold text-red-300" : "text-slate-400"}>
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
        <p className="mt-3 text-xs text-slate-400">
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
    <div className="space-y-6 animate-pulse">
      <div className="h-36 rounded-2xl bg-white/5 border border-white/10" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-36 rounded-2xl bg-white/5 border border-white/10" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-64 rounded-xl bg-white/5 border border-white/10" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="glass-panel rounded-xl p-6 text-red-200 border-red-500/30 bg-red-500/10 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <AppIcon name="alert" className="h-6 w-6 shrink-0 text-red-300" />
        <span className="font-semibold">{message}</span>
      </div>
      <button onClick={onRetry} className="btn-danger px-5">
        Coba Lagi
      </button>
    </div>
  );
}
