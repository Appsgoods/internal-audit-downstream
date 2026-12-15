import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { type IconName } from "../components/icons";
import StatusPill from "../components/StatusPill";
import type { DashboardData, Finding, User } from "../types";

type ColorKey = "blue" | "red" | "amber" | "purple" | "green";

const COLOR_MAP: Record<ColorKey, { icon: string }> = {
  blue: { icon: "text-blue-400" },
  red: { icon: "text-red-400" },
  amber: { icon: "text-amber-400" },
  purple: { icon: "text-purple-400" },
  green: { icon: "text-emerald-400" },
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
      <section className="glass-panel flex flex-col gap-4 rounded-xl p-5 lg:flex-row lg:items-center lg:justify-between">
        <div>
          <div className="text-[11px] uppercase tracking-[.2em] text-teal-300 font-bold">
            Audit Control Center
          </div>
          <h2 className="mt-1 text-xl font-bold leading-tight text-white lg:text-2xl">
            Selamat datang, {user.nama.split(" ")[0]}
          </h2>
          <p className="mt-1 text-sm text-slate-300 font-medium">
            Ringkasan real-time kondisi tindak lanjut audit. Klik kartu untuk langsung membuka data terkait.
          </p>
        </div>
        <div className="flex gap-3 flex-wrap">
          <HeroChip label="Total Temuan" value={String(data.total_findings)} />
          <HeroChip label="Tingkat Penyelesaian" value={`${data.progress_percent}%`} />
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
            onClick={() => navigate("/findings?status=overdue")}
            className="flex items-center gap-1 text-amber-200 font-bold hover:text-amber-100 hover:underline text-xs uppercase tracking-wider whitespace-nowrap transition-colors"
          >
            Lihat <AppIcon name="arrowRight" className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* KPI GRID */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          return (
            <button
              key={kpi.key}
              onClick={() => navigate(`/findings${kpi.filter ? `?status=${encodeURIComponent(kpi.filter)}` : ""}`)}
              className="text-left glass-panel rounded-xl p-5 hover:-translate-y-0.5 hover:bg-white/10 transition-all duration-200 group relative"
            >
              <div className={`w-10 h-10 rounded-lg bg-white/5 border border-white/10 flex items-center justify-center mb-4 ${c.icon}`}>
                <AppIcon name={kpi.icon} className="h-5 w-5" />
              </div>
              <div className="text-[11px] uppercase tracking-[0.15em] text-slate-300 font-bold">
                {kpi.label}
              </div>
              <div className="text-3xl font-bold mt-1 text-white">
                {kpiValue(kpi.key) || 0}
              </div>
              <div className="text-[11px] text-slate-300 mt-2 font-medium">{kpi.hint}</div>
              <span className="absolute top-4 right-4 text-teal-500/0 group-hover:text-teal-300 transition-colors duration-200">
                <AppIcon name="arrowRight" className="h-4 w-4" />
              </span>
            </button>
          );
        })}
      </div>

      {/* AGING + RISK MATRIX */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel title="Aging Action Plan Aktif">
          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-red-500/20 bg-red-500/10 p-4">
              <div className="text-[11px] uppercase tracking-wider text-red-300 font-bold">Overdue</div>
              <div className="text-3xl font-bold text-red-200 mt-1">{aging.overdue}</div>
            </div>
            <div className="rounded-xl border border-amber-500/20 bg-amber-500/10 p-4">
              <div className="text-[11px] uppercase tracking-wider text-amber-300 font-bold">Jatuh Tempo 7 Hari</div>
              <div className="text-3xl font-bold text-amber-200 mt-1">{aging.due_soon}</div>
            </div>
            <div className="rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-4">
              <div className="text-[11px] uppercase tracking-wider text-emerald-300 font-bold">On Track</div>
              <div className="text-3xl font-bold text-emerald-200 mt-1">{aging.on_track}</div>
            </div>
          </div>
        </Panel>
        <section className="glass-panel self-start overflow-hidden rounded-xl">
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
              <div className="flex items-start gap-3 rounded-xl border border-red-500/20 bg-red-500/10 p-3">
                <span className="mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-red-400" />
                <div>
                  <div className="font-bold text-red-200">Tinggi</div>
                  <p className="text-xs text-red-100/80">Perlu tindak lanjut segera, berisiko signifikan terhadap operasional/kepatuhan.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-amber-500/20 bg-amber-500/10 p-3">
                <span className="mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-amber-400" />
                <div>
                  <div className="font-bold text-amber-200">Sedang</div>
                  <p className="text-xs text-amber-100/80">Prioritas normal, ditindaklanjuti sesuai target yang disepakati.</p>
                </div>
              </div>
              <div className="flex items-start gap-3 rounded-xl border border-emerald-500/20 bg-emerald-500/10 p-3">
                <span className="mt-1 h-2.5 w-2.5 flex-shrink-0 rounded-full bg-emerald-400" />
                <div>
                  <div className="font-bold text-emerald-200">Rendah</div>
                  <p className="text-xs text-emerald-100/80">Dapat dijadwalkan pada siklus perbaikan berikutnya.</p>
                </div>
              </div>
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
                  <div className="text-[11px] text-slate-300 truncate">{w.tindakan}</div>
                  <div className="text-[11px] text-slate-400 mt-0.5">Target: {w.target_tanggal}</div>
                </div>
                <div className="flex items-center gap-2 flex-shrink-0">
                  {w.days_overdue > 0 && (
                    <span className="text-[11px] font-bold px-2 py-1 rounded-full bg-red-500/20 text-red-300 border border-red-500/30">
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
            items={[
              { label: "Tinggi", value: data.prioritas.Tinggi || 0, color: "bg-red-500 shadow-[0_0_10px_rgba(239,68,68,0.5)]" },
              { label: "Sedang", value: data.prioritas.Sedang || 0, color: "bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.5)]" },
              { label: "Rendah", value: data.prioritas.Rendah || 0, color: "bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]" },
            ]}
          />
        </Panel>

        <Panel title="Distribusi Status Temuan">
          <DistributionBars
            total={data.total_findings}
            items={[
              { label: "Open", value: data.findings.Open || 0, color: "bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]" },
              { label: "In Progress", value: data.findings["In Progress"] || 0, color: "bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]" },
              { label: "Menunggu Verifikasi", value: data.findings["Menunggu Verifikasi"] || 0, color: "bg-purple-500 shadow-[0_0_10px_rgba(168,85,247,0.5)]" },
              { label: "Perlu Perbaikan", value: data.findings["Perlu Perbaikan"] || 0, color: "bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.5)]" },
              { label: "Closed", value: data.findings.Closed || 0, color: "bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]" },
            ]}
          />
        </Panel>
      </div>

      {/* MONTHLY CUT-OFF PANEL */}
      <Panel title="Snapshot Cut-off Bulanan (Status Action Plan)">
        {monthlyCutoff.length === 0 ? (
          <div className="text-center py-6 text-slate-400 text-sm">Belum ada snapshot cut-off. Data pertama akan terbentuk otomatis pada awal bulan berikutnya.</div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {monthlyCutoff.map((m) => {
              const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
              return (
                <div key={m.bulan} className="bg-black/30 border border-white/5 rounded-xl p-4">
                  <div className="text-xs font-bold text-teal-400 mb-3 text-center">{m.bulan}</div>
                  <div className="flex items-center justify-center mb-3">
                    <div className="w-16 h-16 rounded-full flex items-center justify-center bg-gradient-to-br from-teal-900 to-emerald-900 border-2 border-teal-500/30">
                      <span className="text-sm font-bold text-white">{pct}%</span>
                    </div>
                  </div>
                  <div className="space-y-1.5 text-[11px]">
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
              <div key={status} className="rounded-xl border border-white/5 p-4 bg-white/5 hover:bg-white/10 transition-colors">
                <div className="text-[11px] uppercase tracking-wider text-slate-300 font-bold">
                  {status}
                </div>
                <div className="text-2xl font-bold text-white mt-1 drop-shadow-sm">{count}</div>
              </div>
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
                    <div className="font-mono text-[11px] text-teal-500/80 font-semibold">{f.nomor}</div>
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

function HeroChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[140px] rounded-xl border border-white/20 bg-white/10 backdrop-blur-md px-4 py-3 shadow-lg">
      <div className="text-[11px] uppercase tracking-widest text-teal-200 font-bold">{label}</div>
      <div className="text-xl font-bold mt-1 text-white drop-shadow-md">{value}</div>
    </div>
  );
}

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
    <div className="glass-panel rounded-xl overflow-hidden flex flex-col">
      <div className="px-5 py-4 border-b border-white/10 flex items-center justify-between bg-white/5">
        <h3 className="font-bold text-sm text-white tracking-wide">{title}</h3>
        {action}
      </div>
      <div className="p-5 flex-1">{children}</div>
    </div>
  );
}

function DistributionBars({
  items,
  total,
}: {
  items: { label: string; value: number; color: string }[];
  total: number;
}) {
  return (
    <div className="space-y-4">
      {items.map((item) => {
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        return (
          <div key={item.label}>
            <div className="flex items-center justify-between text-xs mb-1.5">
              <span className="text-slate-200 font-semibold">{item.label}</span>
              <span className="text-slate-300">
                <strong className="text-white">{item.value}</strong>{" "}
                <span className="text-[11px] opacity-70">({pct}%)</span>
              </span>
            </div>
            <div className="h-2.5 bg-black/40 rounded-full overflow-hidden border border-white/5">
              <div
                className={`h-full ${item.color} rounded-full transition-all duration-1000 ease-out`}
                style={{ width: `${pct}%` }}
              ></div>
            </div>
          </div>
        );
      })}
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
