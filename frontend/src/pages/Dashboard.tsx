import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import type { DashboardData, Finding, User } from "../types";

type ColorKey = "blue" | "red" | "amber" | "purple" | "green";

const COLOR_MAP: Record<ColorKey, { icon: string }> = {
  blue: { icon: "text-blue-400" },
  red: { icon: "text-red-400" },
  amber: { icon: "text-amber-400" },
  purple: { icon: "text-purple-400" },
  green: { icon: "text-emerald-400" },
};

const ACTION_PLAN_STATUS_UI: Record<string, { label: string; description: string }> = {
  "Belum Jalan": { label: "Belum dimulai", description: "PIC belum memulai pekerjaan" },
  Jalan: { label: "Sedang dikerjakan", description: "PIC sedang menindaklanjuti" },
  Selesai: { label: "Menunggu pemeriksaan", description: "Menunggu auditor memeriksa" },
  "Perlu Perbaikan": { label: "Perlu perbaikan", description: "PIC perlu mengikuti catatan auditor" },
  Terverifikasi: { label: "Selesai diverifikasi", description: "Auditor sudah menyetujui" },
};

const KPI_CARDS: {
  key: "total" | "open" | "overdue" | "waiting" | "closed";
  label: string;
  icon: string;
  color: ColorKey;
  hint: string;
  filter: string;
}[] = [
  { key: "total", label: "Total Temuan", icon: "◎", color: "blue", hint: "Semua temuan aktif", filter: "" },
  { key: "open", label: "Belum selesai", icon: "◔", color: "red", hint: "Masih ada tindak lanjut", filter: "open" },
  { key: "overdue", label: "Lewat tenggat", icon: "!", color: "amber", hint: "Melewati tanggal target", filter: "overdue" },
  { key: "waiting", label: "Menunggu pemeriksaan", icon: "◈", color: "purple", hint: "Menunggu auditor memeriksa", filter: "Menunggu Verifikasi" },
  { key: "closed", label: "Selesai diperiksa", icon: "✓", color: "green", hint: "Sudah diverifikasi auditor", filter: "Closed" },
];

export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const navigate = useNavigate();
  const refreshing = useRef(false);

  const load = useCallback(async () => {
    if (refreshing.current) return;
    refreshing.current = true;
    try {
      const latest = await api<DashboardData>("/api/dashboard");
      setData(latest);
      setError(null);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat dashboard");
    } finally {
      refreshing.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    const intervalId = window.setInterval(() => {
      if (!document.hidden) void load();
    }, 30_000);
    const refreshOnFocus = () => void load();
    const refreshWhenVisible = () => {
      if (!document.hidden) void load();
    };
    window.addEventListener("focus", refreshOnFocus);
    document.addEventListener("visibilitychange", refreshWhenVisible);

    return () => {
      window.clearInterval(intervalId);
      window.removeEventListener("focus", refreshOnFocus);
      document.removeEventListener("visibilitychange", refreshWhenVisible);
    };
  }, [load]);

  if (loading) return <SkeletonDashboard />;
  if (error && !data) return <ErrorState message={error} onRetry={load} />;
  if (!data) return null;
  const monthlyFindings = data.monthly_findings || [];
  const monthlyCutoffs = data.monthly_cutoffs || [];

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
      {error && (
        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 py-3 flex items-center justify-between gap-4 text-sm text-amber-100">
          <span>Gagal menyinkronkan dashboard: {error}</span>
          <button onClick={load} className="font-bold text-amber-300 hover:text-amber-100 whitespace-nowrap">
            Coba lagi
          </button>
        </div>
      )}
      {/* HERO SECTION */}
      <section className="relative overflow-hidden rounded-3xl bg-gradient-to-br from-[#0d1f2d]/90 via-[#0f4c5c]/80 to-[#0f766e]/60 border border-white/10 backdrop-blur-xl p-6 lg:p-8 text-white shadow-[0_8px_32px_0_rgba(0,0,0,0.4)]">
        <div
          className="absolute inset-0 opacity-30 pointer-events-none"
          style={{ backgroundImage: "radial-gradient(circle at 85% 15%, #2dd4bf 0, transparent 45%)" }}
        ></div>
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6">
          <div className="max-w-xl">
            <div className="text-[10px] uppercase tracking-[.2em] text-teal-300 font-bold mb-2">
              Audit Control Center
            </div>
            <h2 className="text-2xl lg:text-3xl font-black leading-tight drop-shadow-md">
              Selamat datang, {user.nama.split(" ")[0]}
            </h2>
            <p className="mt-2 text-sm text-teal-50/80 font-medium">
              Ringkasan real-time kondisi tindak lanjut audit. Klik kartu untuk langsung membuka data terkait.
            </p>
          </div>
          <div className="flex gap-3 flex-wrap">
            <HeroChip label="Total Temuan" value={String(data.total_findings)} />
            <HeroChip label="Tingkat Penyelesaian" value={`${data.progress_percent}%`} />
          </div>
        </div>
      </section>

      {/* OVERDUE ALERT */}
      {data.overdue_count > 0 && (
        <div className="rounded-2xl bg-amber-500/10 backdrop-blur-md border border-amber-500/30 px-5 py-4 flex items-center gap-4 text-sm shadow-lg">
          <span className="text-amber-400 text-2xl drop-shadow-[0_0_8px_rgba(251,191,36,0.8)]">⚠</span>
          <div className="flex-1 text-amber-100">
            <strong className="text-amber-300 font-bold">{data.overdue_count} tindak lanjut</strong> melewati tanggal target dan belum disetujui auditor.
            {data.high_priority_overdue_count > 0 && (
              <span className="ml-1 font-semibold text-rose-200">{data.high_priority_overdue_count} di antaranya prioritas tinggi.</span>
            )}
          </div>
          <button
            onClick={() => navigate("/findings?status=overdue")}
            className="text-amber-300 font-bold hover:text-amber-100 hover:underline text-xs uppercase tracking-wider whitespace-nowrap transition-colors"
          >
            Lihat →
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
              className="text-left glass-panel rounded-2xl p-5 hover:-translate-y-1 hover:bg-white/10 hover:shadow-[0_10px_40px_rgba(20,184,166,0.2)] transition-all duration-300 group relative"
            >
              <div className={`w-10 h-10 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center mb-4 ${c.icon} text-xl font-bold shadow-inner`}>
                {kpi.icon}
              </div>
              <div className="text-[10px] uppercase tracking-[0.15em] text-slate-400 font-bold">
                {kpi.label}
              </div>
              <div className="text-4xl font-black mt-1 text-white drop-shadow-md">
  {kpiValue(kpi.key) || 0} 
</div>
              <div className="text-[11px] text-slate-500 mt-2 font-medium">{kpi.hint}</div>
              <span className="absolute top-4 right-4 text-teal-500/0 group-hover:text-teal-400 transition-colors duration-300 text-lg">
                ↗
              </span>
            </button>
          );
        })}
      </div>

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
              { label: "Menunggu PIC", value: data.findings.Open || 0, color: "bg-blue-500 shadow-[0_0_10px_rgba(59,130,246,0.5)]" },
              { label: "Sedang dikerjakan", value: data.findings["In Progress"] || 0, color: "bg-cyan-500 shadow-[0_0_10px_rgba(6,182,212,0.5)]" },
              { label: "Menunggu pemeriksaan", value: data.findings["Menunggu Verifikasi"] || 0, color: "bg-purple-500 shadow-[0_0_10px_rgba(168,85,247,0.5)]" },
              { label: "Perlu perbaikan", value: data.findings["Perlu Perbaikan"] || 0, color: "bg-amber-500 shadow-[0_0_10px_rgba(245,158,11,0.5)]" },
              { label: "Selesai diperiksa", value: data.findings.Closed || 0, color: "bg-emerald-500 shadow-[0_0_10px_rgba(16,185,129,0.5)]" },
            ]}
          />
        </Panel>
      </div>

      {/* FINDINGS BY CREATION MONTH */}
      <Panel title="Temuan berdasarkan bulan dibuat">
        <p className="text-xs text-slate-500 mb-4">Status yang ditampilkan adalah status saat ini, bukan snapshot cut-off bulanan.</p>
        {monthlyFindings.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-sm">Belum ada data temuan.</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
            {monthlyFindings.map((m) => {
              const pct = m.total > 0 ? Math.round((m.closed / m.total) * 100) : 0;
              return (
                <div key={m.bulan} className="bg-black/30 border border-white/5 rounded-xl p-4 flex flex-col items-center text-center">
                  <span className="text-xs font-bold text-teal-400 mb-2">{m.bulan}</span>
                  <div className="relative w-16 h-16 rounded-full flex items-center justify-center mb-2 bg-gradient-to-br from-teal-900 to-emerald-900 border-2 border-teal-500/30">
                    <span className="text-sm font-black text-white">{pct}%</span>
                  </div>
                  <span className="text-[10px] text-slate-400">
                    <strong className="text-white">{m.closed}</strong> dari {m.total} temuan selesai diperiksa
                  </span>
                </div>
              );
            })}
          </div>
        )}
      </Panel>
      <Panel title="Ringkasan tindak lanjut bulanan">
        <p className="mb-4 text-xs leading-5 text-slate-400">
          Snapshot menunjukkan kondisi akhir bulan. “Ada kabar dari PIC” berarti PIC memberi komentar, mengunggah bukti, atau mengubah status selama bulan tersebut.
        </p>
        {monthlyCutoffs.length === 0 ? (
          <div className="text-center py-6 text-slate-500 text-sm">Belum ada snapshot bulanan.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-xs">
              <thead className="text-slate-400 border-b border-white/10">
                <tr>
                  <th className="py-2 pr-3">Periode</th>
                  <th className="py-2 px-3">Tindak lanjut</th>
                  <th className="py-2 px-3">Ada kabar dari PIC</th>
                  <th className="py-2 px-3">Belum ada kabar</th>
                  <th className="py-2 px-3">Masih dikerjakan</th>
                  <th className="py-2 px-3">Disetujui auditor</th>
                  <th className="py-2 pl-3">Temuan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5 text-slate-200">
                {monthlyCutoffs.map((cutoff) => (
                  <tr key={cutoff.period}>
                    <td className="py-3 pr-3 font-bold text-teal-300">{cutoff.period}</td>
                    <td className="py-3 px-3">{cutoff.total_action_plans}</td>
                    <td className="py-3 px-3">{cutoff.followed_up_count}</td>
                    <td className="py-3 px-3">{cutoff.not_followed_up_count}</td>
                    <td className="py-3 px-3">{cutoff.on_progress_count}</td>
                    <td className="py-3 px-3">{cutoff.verified_in_period_count}</td>
                    <td className="py-3 pl-3">{cutoff.total_findings}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Panel>
      <Panel
        title="Antrian verifikasi"
        action={
          <Link to="/findings?status=Menunggu%20Verifikasi" className="text-xs font-semibold text-teal-400 hover:text-teal-300 hover:underline">
            Lihat daftar →
          </Link>
        }
      >
        <p className="mb-3 text-xs text-slate-400">
          Lama menunggu ditampilkan sebagai informasi saja; belum ada SLA verifikasi yang diberlakukan.
        </p>
        {data.verification_queue.length === 0 ? (
          <p className="py-5 text-center text-sm text-slate-400">Tidak ada tindak lanjut yang menunggu verifikasi.</p>
        ) : (
          <ul className="divide-y divide-white/5">
            {data.verification_queue.map((item) => (
              <li key={item.action_plan_id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                <Link
                  to={`/findings?finding=${encodeURIComponent(item.finding_id)}`}
                  className="min-w-0 text-sm font-semibold text-slate-100 hover:text-teal-200"
                >
                  <span className="block font-mono text-[10px] text-teal-300">{item.nomor}</span>
                  <span className="block truncate">{item.judul}</span>
                  <span className="mt-1 block text-xs font-normal text-slate-400">PIC: {item.pic_nama}</span>
                </Link>
                <span className="shrink-0 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-xs text-slate-300">
                  Menunggu {item.days_waiting} hari
                </span>
              </li>
            ))}
          </ul>
        )}
      </Panel>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Panel
          title="Status tindak lanjut"
          action={
            <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
              Lihat semua →
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-3">
            {Object.entries(data.action_plans).map(([status, count]) => {
              const info = ACTION_PLAN_STATUS_UI[status] || { label: status, description: "Status tindak lanjut" };
              return (
                <div key={status} className="rounded-xl border border-white/5 bg-white/5 p-4 transition-colors hover:bg-white/10">
                  <div className="text-xs font-bold text-slate-200">{info.label}</div>
                  <div className="mt-1 text-[10px] leading-4 text-slate-500">{info.description}</div>
                  <div className="mt-2 text-2xl font-black text-white drop-shadow-sm">{count}</div>
                </div>
              );
            })}
          </div>
        </Panel>

        <Panel
          title="Temuan Terbaru"
          action={
            <Link to="/findings" className="text-xs text-teal-400 hover:text-teal-300 hover:underline font-semibold transition-colors">
              Lihat semua →
            </Link>
          }
        >
          {data.recent.length === 0 ? (
            <div className="text-center py-10 text-slate-500 text-sm font-medium">Belum ada temuan.</div>
          ) : (
            <div className="divide-y divide-white/5">
              {data.recent.map((f: Finding) => (
                <div key={f.id} className="flex items-center justify-between gap-3 py-3">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[10px] text-teal-500/80 font-semibold">{f.nomor}</div>
                    <div className="text-sm font-semibold text-slate-200 truncate">{f.judul}</div>
                  </div>
                  <div className="flex items-center gap-2 flex-shrink-0">
                    <PillBadge text={f.prioritas} kind="prioritas" />
                    <PillBadge text={f.status} kind="status" />
                  </div>
                </div>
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
    <div className="min-w-[140px] rounded-2xl border border-white/20 bg-white/10 backdrop-blur-md px-4 py-3 shadow-lg">
      <div className="text-[9px] uppercase tracking-widest text-teal-200 font-bold">{label}</div>
      <div className="text-xl font-black mt-1 text-white drop-shadow-md">{value}</div>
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
    <div className="glass-panel rounded-2xl overflow-hidden flex flex-col">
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
              <span className="text-slate-300 font-semibold">{item.label}</span>
              <span className="text-slate-400">
                <strong className="text-white">{item.value}</strong>{" "}
                <span className="text-[10px] opacity-70">({pct}%)</span>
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

function PillBadge({ text, kind }: { text: string; kind: "prioritas" | "status" }) {
  const PRIO: Record<string, string> = {
    Tinggi: "bg-red-500/20 text-red-300 border-red-500/30",
    Sedang: "bg-amber-500/20 text-amber-300 border-amber-500/30",
    Rendah: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  };
  const STATUS: Record<string, string> = {
    Open: "bg-blue-500/20 text-blue-300 border-blue-500/30",
    "In Progress": "bg-cyan-500/20 text-cyan-300 border-cyan-500/30",
    "Menunggu Verifikasi": "bg-purple-500/20 text-purple-300 border-purple-500/30",
    "Perlu Perbaikan": "bg-amber-500/20 text-amber-300 border-amber-500/30",
    Closed: "bg-emerald-500/20 text-emerald-300 border-emerald-500/30",
  };
  const STATUS_LABEL: Record<string, string> = {
    Open: "Menunggu PIC",
    "In Progress": "Sedang dikerjakan",
    "Menunggu Verifikasi": "Menunggu pemeriksaan",
    "Perlu Perbaikan": "Perlu perbaikan",
    Closed: "Selesai diperiksa",
  };
  const cls =
    kind === "prioritas" ? PRIO[text] ?? "bg-slate-500/20 text-slate-300 border-slate-500/30" : STATUS[text] ?? "bg-slate-500/20 text-slate-300 border-slate-500/30";
  return (
    <span className={`text-[10px] font-bold px-2.5 py-1 rounded-full border whitespace-nowrap backdrop-blur-sm ${cls}`}>
      {kind === "status" ? STATUS_LABEL[text] ?? text : text}
    </span>
  );
}

function SkeletonDashboard() {
  return (
    <div className="space-y-6 animate-pulse">
      <div className="h-32 rounded-3xl bg-white/5 border border-white/10" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-4">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-32 rounded-2xl bg-white/5 border border-white/10" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-64 rounded-2xl bg-white/5 border border-white/10" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="glass-panel rounded-2xl p-6 text-red-200 border-red-500/30 bg-red-500/10 flex items-center justify-between">
      <div className="flex items-center gap-3">
        <span className="text-2xl">⚠</span>
        <span className="font-semibold">{message}</span>
      </div>
      <button onClick={onRetry} className="bg-red-500/20 hover:bg-red-500/40 text-red-100 px-4 py-2 rounded-xl font-bold transition-all">
        Coba Lagi
      </button>
    </div>
  );
}
