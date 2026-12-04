import { useEffect, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import type { DashboardData, Finding, User } from "../types";

type ColorKey = "blue" | "red" | "amber" | "purple" | "green";

const COLOR_MAP: Record<ColorKey, { bg: string; text: string; icon: string }> = {
  blue: { bg: "bg-blue-50", text: "text-blue-600", icon: "text-blue-500" },
  red: { bg: "bg-red-50", text: "text-red-600", icon: "text-red-500" },
  amber: { bg: "bg-amber-50", text: "text-amber-600", icon: "text-amber-500" },
  purple: { bg: "bg-purple-50", text: "text-purple-600", icon: "text-purple-500" },
  green: { bg: "bg-emerald-50", text: "text-emerald-600", icon: "text-emerald-500" },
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
  { key: "open", label: "Belum Closed", icon: "◔", color: "red", hint: "Masih dalam proses", filter: "open" },
  { key: "overdue", label: "Overdue", icon: "!", color: "amber", hint: "Lewat target tanggal", filter: "overdue" },
  { key: "waiting", label: "Menunggu Verifikasi", icon: "◈", color: "purple", hint: "Menunggu auditor", filter: "Menunggu Verifikasi" },
  { key: "closed", label: "Closed", icon: "✓", color: "green", hint: "Selesai diverifikasi", filter: "Closed" },
];

export default function Dashboard({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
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
    <div className="space-y-5 animate-fadeIn">
      {/* HERO */}
      <section className="relative overflow-hidden rounded-2xl bg-gradient-to-br from-[#0d1f2d] via-[#0f4c5c] to-[#0f766e] p-6 lg:p-8 text-white shadow-xl">
        <div
          className="absolute inset-0 opacity-25 pointer-events-none"
          style={{ backgroundImage: "radial-gradient(circle at 85% 15%, #2dd4bf 0, transparent 45%)" }}
        />
        <div className="relative flex flex-col lg:flex-row lg:items-center lg:justify-between gap-5">
          <div className="max-w-xl">
            <div className="text-[10px] uppercase tracking-[.2em] text-teal-300 font-bold mb-2">
              Audit Control Center
            </div>
            <h2 className="text-2xl lg:text-3xl font-bold leading-tight">
              Selamat datang, {user.nama.split(" ")[0]}
            </h2>
            <p className="mt-2 text-sm text-teal-50/90">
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
        <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 flex items-center gap-3 text-sm">
          <span className="text-amber-600 text-xl">⚠</span>
          <div className="flex-1 text-amber-900">
            <strong>{data.overdue_count} action plan</strong> melewati target tanggal dan belum terverifikasi.
          </div>
          <button
            onClick={() => navigate("/findings?status=overdue")}
            className="text-amber-800 font-bold hover:underline text-xs whitespace-nowrap"
          >
            Lihat →
          </button>
        </div>
      )}

      {/* KPI GRID */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {KPI_CARDS.map((kpi) => {
          const c = COLOR_MAP[kpi.color];
          return (
            <button
              key={kpi.key}
              onClick={() =>
                navigate(`/findings${kpi.filter ? `?status=${encodeURIComponent(kpi.filter)}` : ""}`)
              }
              className="text-left bg-white rounded-2xl p-4 border border-slate-200 hover:-translate-y-0.5 hover:shadow-lg hover:border-slate-300 transition-all group relative"
            >
              <div className={`w-9 h-9 rounded-xl ${c.bg} flex items-center justify-center mb-3 ${c.icon} text-lg font-bold`}>
                {kpi.icon}
              </div>
              <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                {kpi.label}
              </div>
              <div className={`text-3xl font-black mt-1 ${c.text}`}>{kpiValue(kpi.key)}</div>
              <div className="text-[10px] text-slate-400 mt-1">{kpi.hint}</div>
              <span className="absolute top-3 right-3 text-slate-300 group-hover:text-slate-500 transition">
                ↗
              </span>
            </button>
          );
        })}
      </div>

      {/* DISTRIBUTION */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel title="Distribusi Prioritas">
          <DistributionBars
            total={data.total_findings}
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

      {/* BOTTOM ROW */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        <Panel
          title="Status Action Plan"
          action={
            <Link to="/findings" className="text-xs text-teal-600 hover:underline font-semibold">
              Lihat semua →
            </Link>
          }
        >
          <div className="grid grid-cols-2 gap-2">
            {Object.entries(data.action_plans).map(([status, count]) => (
              <div key={status} className="rounded-xl border border-slate-200 p-3 bg-slate-50">
                <div className="text-[10px] uppercase tracking-wider text-slate-500 font-bold">
                  {status}
                </div>
                <div className="text-2xl font-black text-slate-800 mt-1">{count}</div>
              </div>
            ))}
          </div>
        </Panel>

        <Panel
          title="Temuan Terbaru"
          action={
            <Link to="/findings" className="text-xs text-teal-600 hover:underline font-semibold">
              Lihat semua →
            </Link>
          }
        >
          {data.recent.length === 0 ? (
            <div className="text-center py-10 text-slate-400 text-sm">Belum ada temuan.</div>
          ) : (
            <div className="divide-y divide-slate-100">
              {data.recent.map((f: Finding) => (
                <div key={f.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0 flex-1">
                    <div className="font-mono text-[10px] text-slate-500">{f.nomor}</div>
                    <div className="text-sm font-semibold text-slate-800 truncate">{f.judul}</div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-shrink-0">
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

/* ---- Sub components ---- */

function HeroChip({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-[140px] rounded-xl border border-white/20 bg-white/10 backdrop-blur px-3 py-2.5">
      <div className="text-[9px] uppercase tracking-widest text-teal-100 font-bold">{label}</div>
      <div className="text-lg font-black mt-0.5">{value}</div>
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
    <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
      <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
        <h3 className="font-bold text-sm text-slate-800">{title}</h3>
        {action}
      </div>
      <div className="p-4">{children}</div>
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
    <div className="space-y-3">
      {items.map((item) => {
        const pct = total > 0 ? Math.round((item.value / total) * 100) : 0;
        return (
          <div key={item.label}>
            <div className="flex items-center justify-between text-xs mb-1">
              <span className="text-slate-700 font-semibold">{item.label}</span>
              <span className="text-slate-500">
                <strong className="text-slate-800">{item.value}</strong>{" "}
                <span className="text-[10px]">({pct}%)</span>
              </span>
            </div>
            <div className="h-2 bg-slate-100 rounded-full overflow-hidden">
              <div
                className={`h-full ${item.color} rounded-full transition-all duration-700`}
                style={{ width: `${pct}%` }}
              />
            </div>
          </div>
        );
      })}
    </div>
  );
}

function PillBadge({ text, kind }: { text: string; kind: "prioritas" | "status" }) {
  const PRIO: Record<string, string> = {
    Tinggi: "bg-red-100 text-red-700",
    Sedang: "bg-amber-100 text-amber-700",
    Rendah: "bg-emerald-100 text-emerald-700",
  };
  const STATUS: Record<string, string> = {
    Open: "bg-blue-100 text-blue-700",
    "In Progress": "bg-cyan-100 text-cyan-700",
    "Menunggu Verifikasi": "bg-purple-100 text-purple-700",
    "Perlu Perbaikan": "bg-amber-100 text-amber-700",
    Closed: "bg-emerald-100 text-emerald-700",
  };
  const cls =
    kind === "prioritas" ? PRIO[text] ?? "bg-slate-100 text-slate-700" : STATUS[text] ?? "bg-slate-100 text-slate-700";
  return (
    <span className={`text-[10px] font-bold px-2 py-0.5 rounded-full whitespace-nowrap ${cls}`}>
      {text}
    </span>
  );
}

function SkeletonDashboard() {
  return (
    <div className="space-y-5 animate-pulse">
      <div className="h-32 rounded-2xl bg-slate-200" />
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-5 gap-3">
        {[...Array(5)].map((_, i) => (
          <div key={i} className="h-32 rounded-2xl bg-slate-200" />
        ))}
      </div>
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
        {[...Array(2)].map((_, i) => (
          <div key={i} className="h-64 rounded-2xl bg-slate-200" />
        ))}
      </div>
    </div>
  );
}

function ErrorState({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div className="rounded-xl bg-red-50 border border-red-200 p-4 text-red-800 text-sm">
      {message}
      <button onClick={onRetry} className="ml-3 underline font-bold">
        Coba lagi
      </button>
    </div>
  );
}
