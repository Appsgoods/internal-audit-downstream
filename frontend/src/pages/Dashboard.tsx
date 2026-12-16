import { Fragment, useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import StatusPill from "../components/StatusPill";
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
  key: "total" | "open" | "overdue" | "waiting" | "closed";
  label: string;
  icon: IconName;
  color: ColorKey;
  hint: string;
  filter: string;
}[] = [
  { key: "total", label: "Total Temuan", icon: "layers", color: "blue", hint: "Semua temuan aktif", filter: "" },
  { key: "open", label: "Belum Closed", icon: "clock", color: "red", hint: "Masih dalam proses", filter: "open" },
  { key: "overdue", label: "Overdue", icon: "alert", color: "amber", hint: "Lewat target tanggal", filter: "overdue" },
  { key: "waiting", label: "Menunggu Verifikasi", icon: "eye", color: "purple", hint: "Menunggu auditor", filter: "Menunggu Verifikasi" },
  { key: "closed", label: "Closed", icon: "check", color: "green", hint: "Selesai diverifikasi", filter: "Closed" },
];

export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [guideOpen, setGuideOpen] = useState(false);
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

  function kpiValue(key: string): number {
    if (!data) return 0;
    if (key === "total") return data.total_findings;
    if (key === "open") return data.total_findings - data.closed_count;
    if (key === "overdue") return data.overdue_count;
    if (key === "waiting") return data.findings["Menunggu Verifikasi"] || 0;
    if (key === "closed") return data.closed_count;
    return 0;
  }

  return (
    <div className="space-y-6 animate-fadeIn">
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
        <button
          type="button"
          onClick={() => navigate("/findings?status=Closed")}
          title="Lihat temuan Closed"
          className="w-full max-w-xs rounded-2xl border border-white/[0.07] bg-surface p-4 text-left transition-colors hover:border-teal-300/30"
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
      <div className="grid grid-cols-2 gap-3 md:grid-cols-3 lg:grid-cols-5 lg:gap-4">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          return (
            <button
              key={kpi.key}
              onClick={() => navigate(`/findings${kpi.filter ? `?status=${encodeURIComponent(kpi.filter)}` : ""}`)}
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
              <span className="absolute right-4 top-4 text-slate-400 opacity-0 transition-opacity duration-200 group-hover:opacity-100 group-hover:text-teal-300">
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>

      {/* AGING + RISK MATRIX */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Aging Action Plan Aktif">
          {(() => {
            const total = aging.overdue + aging.due_soon + aging.on_track;
            const rows = [
              { label: "Overdue", value: aging.overdue, due: "overdue", dot: "bg-red-400", bar: "bg-red-400", text: "text-red-300" },
              { label: "Jatuh tempo 7 hari", value: aging.due_soon, due: "soon", dot: "bg-amber-400", bar: "bg-amber-400", text: "text-amber-300" },
              { label: "On track", value: aging.on_track, due: "track", dot: "bg-emerald-400", bar: "bg-emerald-400", text: "text-emerald-300" },
            ];
            if (total === 0) {
              return <div className="py-6 text-center text-sm text-slate-400">Tidak ada action plan aktif.</div>;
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
                      className="-mx-2 flex w-[calc(100%+1rem)] items-center gap-3 rounded-lg px-2 py-2 text-left text-sm transition-colors hover:bg-white/[0.04]"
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
        <section className="glass-panel self-start overflow-hidden rounded-2xl">
          <button
            type="button"
            onClick={() => setGuideOpen(!guideOpen)}
            aria-expanded={guideOpen}
            className="flex w-full items-center justify-between px-5 py-4 text-left transition-colors hover:bg-white/5"
          >
            <span className="text-sm font-bold text-white">Panduan Prioritas Temuan</span>
            <span className={`text-slate-300 transition-transform duration-200 ${guideOpen ? "rotate-180" : ""}`}>
              <AppIcon name="chevronDown" className="h-4 w-4" />
            </span>
          </button>
          {guideOpen && (
            <div className="animate-fadeIn space-y-3 border-t border-white/10 px-5 py-4 text-sm">
              {[
                { label: "Tinggi", cls: "border-red-500/20 bg-red-500/10", dot: "bg-red-400", titleCls: "text-red-200", descCls: "text-red-100/80", desc: "Perlu tindak lanjut segera, berisiko signifikan terhadap operasional/kepatuhan." },
                { label: "Sedang", cls: "border-amber-500/20 bg-amber-500/10", dot: "bg-amber-400", titleCls: "text-amber-200", descCls: "text-amber-100/80", desc: "Prioritas normal, ditindaklanjuti sesuai target yang disepakati." },
                { label: "Rendah", cls: "border-emerald-500/20 bg-emerald-500/10", dot: "bg-emerald-400", titleCls: "text-emerald-200", descCls: "text-emerald-100/80", desc: "Dapat dijadwalkan pada siklus perbaikan berikutnya." },
              ].map((g) => (
                <button
                  key={g.label}
                  type="button"
                  onClick={() => navigate(`/findings?prioritas=${encodeURIComponent(g.label)}`)}
                  title={`Lihat temuan prioritas ${g.label}`}
                  className={`flex w-full items-start gap-3 rounded-xl border p-3 text-left transition-colors hover:border-teal-300/40 ${g.cls}`}
                >
                  <span className={`mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full ${g.dot}`} />
                  <span className="min-w-0 flex-1">
                    <span className={`block font-bold ${g.titleCls}`}>{g.label}</span>
                    <span className={`block text-xs leading-relaxed ${g.descCls}`}>{g.desc}</span>
                  </span>
                  <AppIcon name="arrowRight" className="mt-1 h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
            </div>
          )}
        </section>
      </div>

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
          <div className="text-center py-6 text-slate-400 text-sm">Tidak ada action plan aktif.</div>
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

      {/* DISTRIBUTION SECTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Distribusi Prioritas">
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

      {/* RISK MATRIX */}
      <Panel
        title="Matriks Risiko (Likelihood × Impact)"
        action={
          <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
            Lihat semua
          </Link>
        }
      >
        <RiskMatrix
          matrix={data.risk_matrix || []}
          onSelect={(l, i) => navigate(`/findings?likelihood=${l}&impact=${i}`)}
        />
      </Panel>

      {/* MONTHLY CUT-OFF PANEL */}
      <Panel
        title="Snapshot Cut-off Bulanan (Status Action Plan)"
        action={
          <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
            Lihat temuan
          </Link>
        }
      >
        {monthlyCutoff.length === 0 ? (
          <div className="text-center py-6 text-slate-400 text-sm">Belum ada snapshot cut-off. Data pertama akan terbentuk otomatis pada awal bulan berikutnya.</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {monthlyCutoff.map((m) => {
              const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
              return (
                <div key={m.bulan} className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4">
                  <div className="mb-3 flex items-baseline justify-between gap-2">
                    <span className="text-sm font-bold text-white">{m.bulan}</span>
                    <span className="text-lg font-bold tabular-nums text-teal-300">{pct}%</span>
                  </div>
                  <div className="mb-4 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label={`Terverifikasi ${m.bulan}`}>
                    <div className="h-full rounded-full bg-teal-400 transition-all duration-500" style={{ width: `${pct}%` }} />
                  </div>
                  <div className="space-y-1.5 text-xs">
                    <div className="flex justify-between text-slate-300"><span>Total Action Plan</span><strong className="text-white">{m.total}</strong></div>
                    <div className="flex justify-between text-slate-300"><span>Sudah follow-up</span><strong className="text-teal-300">{m.followed_up}</strong></div>
                    <div className="flex justify-between text-slate-300"><span>Belum follow-up</span><strong className="text-amber-300">{m.not_followed_up}</strong></div>
                    <div className="flex justify-between text-slate-300"><span>Dalam proses</span><strong className="text-blue-300">{m.on_progress}</strong></div>
                    <div className="flex justify-between text-slate-300"><span>Terverifikasi</span><strong className="text-emerald-300">{m.verified}</strong></div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel
          title="Status Action Plan"
          action={
            <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
              Lihat semua
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(data.action_plans).map(([status, count]) => (
              <button
                key={status}
                type="button"
                onClick={() => navigate(`/findings?plan_status=${encodeURIComponent(status)}`)}
                title={`Lihat temuan dengan action plan berstatus ${status}`}
                className="rounded-xl border border-white/[0.06] bg-white/[0.03] p-4 text-left transition-colors hover:border-teal-300/30 hover:bg-white/[0.06]"
              >
                <div className="text-xs uppercase tracking-wider text-slate-300 font-bold">
                  {status}
                </div>
                <div className="mt-1 text-2xl font-bold tabular-nums text-white">{count}</div>
              </button>
            ))}
          </div>
        </Panel>

        <Panel
          title="Temuan Terbaru"
          action={
            <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
              Lihat semua
            </Link>
          }
        >
          {data.recent.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm font-medium">Belum ada temuan.</div>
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
                    <StatusPill text={f.prioritas} kind="prioritas" />
                    <StatusPill text={f.status} />
                  </div>
                </Link>
              ))}
            </div>
          )}
        </Panel>
      </div>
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
      <div className="flex items-center justify-between border-b border-white/[0.06] px-5 py-4">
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

function RiskMatrix({ matrix, onSelect }: { matrix: { likelihood: number; impact: number; n: number }[]; onSelect: (likelihood: number, impact: number) => void }) {
  const byKey = new Map(matrix.map((m) => [`${m.likelihood}|${m.impact}`, m.n]));
  const axis = [5, 4, 3, 2, 1];
  function cellClass(l: number, i: number, n: number) {
    if (n === 0) return "border-white/[0.06] bg-white/[0.02] text-slate-500";
    const score = l * i;
    if (score >= 15) return "border-red-400/40 bg-red-400/15 text-red-200 hover:bg-red-400/25";
    if (score >= 8) return "border-amber-400/40 bg-amber-400/15 text-amber-200 hover:bg-amber-400/25";
    if (score >= 4) return "border-teal-400/30 bg-teal-400/10 text-teal-200 hover:bg-teal-400/20";
    return "border-white/10 bg-white/[0.05] text-slate-200 hover:bg-white/10";
  }
  return (
    <div className="overflow-x-auto">
      <div className="min-w-[340px]">
        <div className="grid grid-cols-[2rem_repeat(5,minmax(3.5rem,1fr))] gap-1.5">
          <span />
          {[1, 2, 3, 4, 5].map((i) => (
            <span key={i} className="pb-1 text-center text-xs font-bold text-slate-400">Dampak {i}</span>
          ))}
          {axis.map((l) => (
            <Fragment key={l}>
              <span className="flex items-center justify-center text-xs font-bold text-slate-400">L{l}</span>
              {[1, 2, 3, 4, 5].map((i) => {
                const n = byKey.get(`${l}|${i}`) || 0;
                return (
                  <button
                    key={`${l}-${i}`}
                    type="button"
                    disabled={n === 0}
                    onClick={() => onSelect(l, i)}
                    title={n > 0 ? `Lihat ${n} temuan — Likelihood ${l}, Impact ${i}` : `Likelihood ${l}, Impact ${i}: tidak ada temuan`}
                    className={`min-h-[44px] rounded-lg border text-sm font-bold tabular-nums transition-colors ${cellClass(l, i, n)} ${n === 0 ? "cursor-default" : ""}`}
                  >
                    {n}
                  </button>
                );
              })}
            </Fragment>
          ))}
        </div>
        <p className="mt-3 text-xs text-slate-400">Klik sel berisi angka untuk membuka daftar temuan pada kombinasi risiko tersebut. Warna mengikuti skor Likelihood × Impact.</p>
      </div>
    </div>
  );
}

function SkeletonDashboard() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-32 rounded-3xl bg-white/5 border border-white/10" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-32 rounded-xl bg-white/5 border border-white/10" />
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
      <button onClick={onRetry} className="bg-red-500/20 hover:bg-red-500/40 text-red-100 px-4 py-2 rounded-xl font-bold transition-all">
        Coba Lagi
      </button>
    </div>
  );
}
