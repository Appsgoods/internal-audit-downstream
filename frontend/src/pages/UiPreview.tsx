import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import type { DashboardData, User } from "../types";

// PROTOTIPE UI — Clean Light Enterprise (belum menggantikan UI lama).
// Shell terang penuh: sidebar putih, kartu putih ber-border slate, tabel padat,
// ikon garis (gaya Lucide), aksen emerald tipis. Data diambil dari API yang sama.

function Icon({ d, className = "h-[18px] w-[18px]" }: { d: string; className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

const ICONS = {
  grid: "M3 3h7v7H3zM14 3h7v7h-7zM14 14h7v7h-7zM3 14h7v7H3z",
  list: "M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01",
  upload: "M12 16V5m0 0l-4 4m4-4l4 4M4 16v3a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-3",
  fileText: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6M9 13h6M9 17h6",
  sliders: "M4 21v-7M4 10V3M12 21v-9M12 8V3M20 21v-5M20 12V3M1 14h6M9 8h6M17 16h6",
  bell: "M18 8a6 6 0 0 0-12 0c0 7-3 8-3 8h18s-3-1-3-8M10.3 21a2 2 0 0 0 3.4 0",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3",
  alert: "M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0zM12 9v4M12 17h.01",
  check: "M20 6L9 17l-5-5",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2",
  eye: "M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7zM12 12m-3 0a3 3 0 1 0 6 0a3 3 0 1 0-6 0",
  layers: "M12 2l10 5-10 5L2 7zM2 17l10 5 10-5M2 12l10 5 10-5",
  arrowRight: "M5 12h14M13 6l6 6-6 6",
};

function Pill({ text, kind }: { text: string; kind: "prioritas" | "status" }) {
  const styles: Record<string, string> = {
    Tinggi: "bg-red-50 text-red-700 border-red-200",
    Sedang: "bg-amber-50 text-amber-700 border-amber-200",
    Rendah: "bg-emerald-50 text-emerald-700 border-emerald-200",
    Open: "bg-blue-50 text-blue-700 border-blue-200",
    "In Progress": "bg-cyan-50 text-cyan-700 border-cyan-200",
    "Menunggu Verifikasi": "bg-violet-50 text-violet-700 border-violet-200",
    "Perlu Perbaikan": "bg-amber-50 text-amber-700 border-amber-200",
    Closed: "bg-emerald-50 text-emerald-700 border-emerald-200",
  };
  void kind;
  return (
    <span className={`inline-flex items-center rounded-full border px-2.5 py-0.5 text-[11px] font-semibold whitespace-nowrap ${styles[text] ?? "bg-slate-50 text-slate-600 border-slate-200"}`}>
      {text}
    </span>
  );
}

function Card({ title, action, children }: { title: string; action?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
      <div className="flex items-center justify-between gap-3 border-b border-slate-100 px-5 py-3.5">
        <h3 className="text-sm font-semibold text-slate-900">{title}</h3>
        {action}
      </div>
      <div className="p-5">{children}</div>
    </section>
  );
}

function DistBar({ label, value, total, barClass }: { label: string; value: number; total: number; barClass: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0;
  return (
    <div>
      <div className="mb-1.5 flex items-center justify-between text-[13px]">
        <span className="font-medium text-slate-600">{label}</span>
        <span className="text-slate-500">
          <strong className="font-semibold text-slate-900">{value}</strong> <span className="text-xs">({pct}%)</span>
        </span>
      </div>
      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
        <div className={`h-full rounded-full ${barClass}`} style={{ width: `${pct}%` }} />
      </div>
    </div>
  );
}

export default function UiPreview({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  function load() {
    setLoading(true);
    setError(null);
    api<DashboardData>("/api/dashboard")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat dashboard"))
      .finally(() => setLoading(false));
  }

  useEffect(() => { load(); }, []);

  const initials = user.nama.split(" ").map((s) => s[0]).slice(0, 2).join("").toUpperCase();
  const canManage = user.role === "Admin" || user.role === "Auditor";

  const navMain = [
    { to: "/", label: "Dashboard", icon: ICONS.grid, active: true },
    { to: "/findings", label: "Temuan", icon: ICONS.list, active: false },
    ...(canManage ? [{ to: "/findings/import", label: "Import Temuan", icon: ICONS.upload, active: false }] : []),
  ];
  const navAdmin = [
    ...(user.role !== "PIC" ? [{ to: "/audit-logs", label: "Audit Log", icon: ICONS.fileText }] : []),
    ...(user.role === "Admin" ? [{ to: "/admin", label: "Pengaturan", icon: ICONS.sliders }] : []),
  ];

  const kpis = data
    ? [
        { label: "Total Temuan", value: data.total_findings, hint: "Semua temuan aktif", icon: ICONS.layers, chip: "bg-blue-50 text-blue-600", to: "/findings" },
        { label: "Belum Closed", value: data.total_findings - data.closed_count, hint: "Masih dalam proses", icon: ICONS.clock, chip: "bg-amber-50 text-amber-600", to: "/findings?status=open" },
        { label: "Overdue", value: data.overdue_count, hint: "Lewat target tanggal", icon: ICONS.alert, chip: "bg-red-50 text-red-600", to: "/findings?status=overdue" },
        { label: "Menunggu Verifikasi", value: data.findings["Menunggu Verifikasi"] || 0, hint: "Menunggu auditor", icon: ICONS.eye, chip: "bg-violet-50 text-violet-600", to: "/findings?status=Menunggu%20Verifikasi" },
        { label: "Closed", value: data.closed_count, hint: `${data.progress_percent}% selesai`, icon: ICONS.check, chip: "bg-emerald-50 text-emerald-600", to: "/findings?status=Closed" },
      ]
    : [];

  const cutoff = (data?.monthly_cutoff || []).slice(-6);
  const cutoffMax = Math.max(1, ...cutoff.map((m) => m.total));

  return (
    <div className="flex min-h-screen bg-[#f8fafc] font-sans text-slate-900 antialiased">
      {/* Sidebar putih */}
      <aside className="sticky top-0 hidden h-screen w-64 shrink-0 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-3 px-5 pt-5 pb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-lg bg-emerald-600 text-sm font-bold text-white">IA</div>
          <div>
            <div className="text-[15px] font-bold leading-tight text-slate-900">IA-DS</div>
            <div className="text-[11px] leading-tight text-slate-500">Internal Audit Downstream</div>
          </div>
        </div>
        <div className="px-5 pb-2">
          <span className="inline-flex items-center rounded-full border border-amber-200 bg-amber-50 px-2.5 py-1 text-[10px] font-bold tracking-wide text-amber-700">PROTOTIPE UI BARU</span>
        </div>

        <nav className="flex-1 space-y-6 overflow-y-auto px-3 py-3">
          <div>
            <p className="px-2 pb-2 text-[10px] font-bold tracking-wider text-slate-400">MENU UTAMA</p>
            <div className="space-y-1">
              {navMain.map((n) => (
                <Link
                  key={n.to + n.label}
                  to={n.to}
                  className={`flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
                    n.active ? "bg-emerald-50 font-semibold text-emerald-700" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900"
                  }`}
                >
                  <Icon d={n.icon} className={`h-[18px] w-[18px] ${n.active ? "text-emerald-600" : "text-slate-400"}`} />
                  {n.label}
                </Link>
              ))}
            </div>
          </div>
          {navAdmin.length > 0 && (
            <div>
              <p className="px-2 pb-2 text-[10px] font-bold tracking-wider text-slate-400">ADMINISTRASI</p>
              <div className="space-y-1">
                {navAdmin.map((n) => (
                  <Link key={n.to} to={n.to} className="flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium text-slate-600 transition-colors hover:bg-slate-50 hover:text-slate-900">
                    <Icon d={n.icon} className="h-[18px] w-[18px] text-slate-400" />
                    {n.label}
                  </Link>
                ))}
              </div>
            </div>
          )}
        </nav>

        <div className="border-t border-slate-100 p-4">
          <Link to="/" className="mb-3 block rounded-lg border border-slate-200 px-3 py-2 text-center text-xs font-semibold text-slate-600 hover:bg-slate-50">
            Kembali ke UI lama
          </Link>
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white">{initials}</div>
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-slate-900">{user.nama}</div>
              <div className="truncate text-xs text-slate-500">{user.role}</div>
            </div>
          </div>
        </div>
      </aside>

      {/* Main */}
      <div className="min-w-0 flex-1">
        <header className="sticky top-0 z-20 flex h-16 items-center justify-between gap-4 border-b border-slate-200 bg-white px-5 lg:px-8">
          <div className="flex items-center gap-2 text-sm">
            <span className="font-semibold text-slate-900">IA-DS</span>
            <span className="text-slate-300">/</span>
            <span className="text-slate-500">Dashboard</span>
            <span className="ml-2 rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-700 lg:hidden">PROTOTIPE</span>
          </div>
          <div className="flex items-center gap-3">
            <label className="relative hidden md:block">
              <span className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-400"><Icon d={ICONS.search} className="h-4 w-4" /></span>
              <input type="search" placeholder="Cari temuan, laporan…" className="w-64 rounded-lg border border-slate-200 bg-slate-50 py-2 pl-9 pr-4 text-sm text-slate-900 placeholder-slate-400 outline-none transition focus:border-emerald-500 focus:bg-white focus:ring-2 focus:ring-emerald-100" />
            </label>
            <button type="button" aria-label="Notifikasi" className="relative flex h-9 w-9 items-center justify-center rounded-lg border border-slate-200 bg-white text-slate-600 hover:bg-slate-50">
              <Icon d={ICONS.bell} className="h-[18px] w-[18px]" />
              <span className="absolute right-2 top-2 h-2 w-2 rounded-full bg-red-500" />
            </button>
            <div className="flex h-9 w-9 items-center justify-center rounded-full bg-emerald-600 text-xs font-bold text-white lg:hidden">{initials}</div>
          </div>
        </header>

        <main className="mx-auto max-w-[1400px] space-y-5 p-5 lg:p-8">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-2xl font-bold tracking-tight text-slate-900">Dashboard</h1>
              <p className="mt-1 text-sm text-slate-500">Ringkasan tindak lanjut audit — klik kartu untuk membuka data terkait.</p>
            </div>
            <div className="flex gap-2">
              <Link to="/findings" className="rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 shadow-sm hover:bg-slate-50">Export CSV</Link>
              {canManage && (
                <Link to="/findings/import" className="rounded-lg bg-emerald-600 px-4 py-2 text-sm font-semibold text-white shadow-sm hover:bg-emerald-500">Import Temuan</Link>
              )}
            </div>
          </div>

          {error && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
              <span>{error}</span>
              <button type="button" onClick={load} className="font-semibold underline">Coba lagi</button>
            </div>
          )}

          {loading || !data ? (
            <div className="space-y-5" aria-busy="true">
              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
                {[...Array(5)].map((_, i) => <div key={i} className="h-32 animate-pulse rounded-xl border border-slate-200 bg-white" />)}
              </div>
              <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
                {[...Array(2)].map((_, i) => <div key={i} className="h-72 animate-pulse rounded-xl border border-slate-200 bg-white" />)}
              </div>
            </div>
          ) : (
            <>
              {data.overdue_count > 0 && (
                <div className="flex flex-wrap items-center gap-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
                  <Icon d={ICONS.alert} className="h-5 w-5 text-amber-500" />
                  <p className="flex-1"><strong className="font-semibold">{data.overdue_count} action plan</strong> melewati target tanggal dan belum terverifikasi.</p>
                  <Link to="/findings?status=overdue" className="inline-flex items-center gap-1 font-semibold text-amber-700 hover:underline">Lihat <Icon d={ICONS.arrowRight} className="h-4 w-4" /></Link>
                </div>
              )}

              <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-5">
                {kpis.map((kpi) => (
                  <Link key={kpi.label} to={kpi.to} className="group rounded-xl border border-slate-200 bg-white p-5 shadow-sm transition hover:border-emerald-300 hover:shadow">
                    <div className="flex items-start justify-between">
                      <span className={`flex h-10 w-10 items-center justify-center rounded-lg ${kpi.chip}`}><Icon d={kpi.icon} /></span>
                      <Icon d={ICONS.arrowRight} className="h-4 w-4 text-slate-300 transition group-hover:text-emerald-600" />
                    </div>
                    <div className="mt-4 text-xs font-semibold uppercase tracking-wide text-slate-500">{kpi.label}</div>
                    <div className="mt-1 text-3xl font-bold text-slate-900">{kpi.value}</div>
                    <div className="mt-1 text-xs text-slate-400">{kpi.hint}</div>
                  </Link>
                ))}
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
                <Card title="Snapshot Cut-off Bulanan" action={<span className="text-xs text-slate-400">Action plan terverifikasi per bulan</span>}>
                  {cutoff.length === 0 ? (
                    <p className="py-10 text-center text-sm text-slate-400">Belum ada snapshot cut-off.</p>
                  ) : (
                    <div className="flex h-48 items-end gap-4 px-2 pt-4 sm:gap-6">
                      {cutoff.map((m) => (
                        <div key={m.bulan} className="group flex flex-1 flex-col items-center gap-2">
                          <span className="text-xs font-semibold text-slate-700">{m.verified}</span>
                          <div className="flex h-36 w-full max-w-10 items-end overflow-hidden rounded-t-md bg-slate-100" title={`Total ${m.total} · Terverifikasi ${m.verified}`}>
                            <div className="w-full rounded-t-md bg-emerald-500 transition-all group-hover:bg-emerald-400" style={{ height: `${Math.max(4, Math.round((m.verified / cutoffMax) * 100))}%` }} />
                          </div>
                          <span className="text-[11px] font-medium text-slate-500">{m.bulan}</span>
                        </div>
                      ))}
                    </div>
                  )}
                </Card>

                <Card title="Distribusi Status Temuan">
                  <div className="space-y-4">
                    <DistBar label="Open" value={data.findings.Open || 0} total={data.total_findings} barClass="bg-blue-500" />
                    <DistBar label="In Progress" value={data.findings["In Progress"] || 0} total={data.total_findings} barClass="bg-cyan-500" />
                    <DistBar label="Menunggu Verifikasi" value={data.findings["Menunggu Verifikasi"] || 0} total={data.total_findings} barClass="bg-violet-500" />
                    <DistBar label="Perlu Perbaikan" value={data.findings["Perlu Perbaikan"] || 0} total={data.total_findings} barClass="bg-amber-500" />
                    <DistBar label="Closed" value={data.findings.Closed || 0} total={data.total_findings} barClass="bg-emerald-500" />
                  </div>
                </Card>
              </div>

              <div className="grid grid-cols-1 gap-5 lg:grid-cols-5">
                <Card title={user.role === "PIC" ? "Worklist Saya" : "Worklist Prioritas"} action={<Link to="/findings" className="text-xs font-semibold text-emerald-700 hover:underline">Lihat semua</Link>}>
                  {(data.worklist || []).length === 0 ? (
                    <p className="py-8 text-center text-sm text-slate-400">Tidak ada action plan aktif.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100">
                      {(data.worklist || []).slice(0, 6).map((w) => (
                        <li key={w.id}>
                          <Link to={`/findings?open=${encodeURIComponent(w.finding_id)}`} className="flex items-center justify-between gap-3 rounded-lg px-2 py-3 transition hover:bg-slate-50">
                            <div className="min-w-0">
                              <div className="truncate text-sm font-medium text-slate-800">{w.judul}</div>
                              <div className="truncate text-xs text-slate-500">{w.tindakan}</div>
                              <div className="mt-0.5 text-[11px] text-slate-400">Target {w.target_tanggal}</div>
                            </div>
                            <div className="flex shrink-0 items-center gap-2">
                              {w.days_overdue > 0 && <span className="rounded-full border border-red-200 bg-red-50 px-2 py-0.5 text-[11px] font-semibold text-red-700">+{w.days_overdue} hari</span>}
                              <Pill text={w.status} kind="status" />
                            </div>
                          </Link>
                        </li>
                      ))}
                    </ul>
                  )}
                </Card>

                <Card title="Prioritas Temuan">
                  <div className="space-y-4">
                    <DistBar label="Tinggi" value={data.prioritas.Tinggi || 0} total={data.total_findings} barClass="bg-red-500" />
                    <DistBar label="Sedang" value={data.prioritas.Sedang || 0} total={data.total_findings} barClass="bg-amber-500" />
                    <DistBar label="Rendah" value={data.prioritas.Rendah || 0} total={data.total_findings} barClass="bg-emerald-500" />
                  </div>
                  <div className="mt-6 grid grid-cols-3 gap-3 border-t border-slate-100 pt-4 text-center">
                    <div><div className="text-[10px] font-bold uppercase tracking-wide text-red-500">Overdue</div><div className="text-xl font-bold text-slate-900">{data.aging?.overdue ?? 0}</div></div>
                    <div><div className="text-[10px] font-bold uppercase tracking-wide text-amber-600">≤ 7 hari</div><div className="text-xl font-bold text-slate-900">{data.aging?.due_soon ?? 0}</div></div>
                    <div><div className="text-[10px] font-bold uppercase tracking-wide text-emerald-600">On track</div><div className="text-xl font-bold text-slate-900">{data.aging?.on_track ?? 0}</div></div>
                  </div>
                </Card>
              </div>

              <Card title="Temuan Terbaru" action={<Link to="/findings" className="text-xs font-semibold text-emerald-700 hover:underline">Lihat semua</Link>}>
                {data.recent.length === 0 ? (
                  <p className="py-10 text-center text-sm text-slate-400">Belum ada temuan.</p>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[640px] text-left text-sm">
                      <thead>
                        <tr className="border-b border-slate-200 text-left text-[11px] uppercase tracking-wide text-slate-400">
                          <th className="pb-3 pr-4 font-semibold">Nomor</th>
                          <th className="pb-3 pr-4 font-semibold">Judul</th>
                          <th className="pb-3 pr-4 font-semibold">PT</th>
                          <th className="pb-3 pr-4 font-semibold">Prioritas</th>
                          <th className="pb-3 font-semibold">Status</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100">
                        {data.recent.map((f) => (
                          <tr key={f.id} className="transition hover:bg-slate-50">
                            <td className="py-3 pr-4 font-mono text-xs text-slate-500">{f.nomor}</td>
                            <td className="max-w-[320px] py-3 pr-4">
                              <Link to={`/findings?open=${encodeURIComponent(f.id)}`} className="block truncate font-medium text-slate-800 hover:text-emerald-700" title={f.judul}>{f.judul}</Link>
                            </td>
                            <td className="py-3 pr-4 text-slate-600">{f.nama_pt}</td>
                            <td className="py-3 pr-4"><Pill text={f.prioritas} kind="prioritas" /></td>
                            <td className="py-3"><Pill text={f.status} kind="status" /></td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </Card>

              <p className="text-center text-xs text-slate-400">
                Prototipe Clean Light Enterprise — data sama dari API dashboard. Tampilan lama tetap aktif di route biasa.
              </p>
            </>
          )}
        </main>
      </div>
    </div>
  );
}
