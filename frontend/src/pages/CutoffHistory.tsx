import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import AppIcon, { Spinner } from "../components/icons";
import type { DashboardData, User } from "../types";

type MonthlyCutoff = DashboardData["monthly_cutoff"][number];

function formatBulan(bulan: string): string {
  const [year, month] = bulan.split("-").map(Number);
  if (!year || !month) return bulan;
  return new Intl.DateTimeFormat("id-ID", { month: "long", year: "numeric" }).format(
    new Date(Date.UTC(year, month - 1, 1)),
  );
}

// Riwayat seluruh snapshot cut-off bulanan (bukan hanya 6 periode terakhir
// di dashboard). Data berasal dari endpoint yang sama dengan parameter
// cutoff_limit lebih besar; untuk PIC backend membatasinya ke action plan
// miliknya sendiri. Klik periode membuka daftar temuan sumber snapshot itu.
export default function CutoffHistory({ user }: { user: User }) {
  const [months, setMonths] = useState<MonthlyCutoff[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const navigate = useNavigate();

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api<DashboardData>("/api/dashboard?cutoff_limit=60")
      .then((res) => setMonths(res.monthly_cutoff || []))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat riwayat cut-off"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  function exportCsv() {
    const sorted = [...months].sort((a, b) => a.bulan.localeCompare(b.bulan));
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
    a.download = "laporan-cutoff-semua-periode.csv";
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
          Seluruh snapshot bulanan yang sudah terbentuk. Klik periode untuk membuka daftar
          temuan sumber data snapshot tersebut
          {user.role === "PIC" ? " (menampilkan action plan milik Anda)" : ""}.
        </p>
        {months.length > 0 && (
          <div className="flex flex-wrap gap-2 print:hidden">
            <button type="button" onClick={() => window.print()} className="btn-secondary px-4">Cetak</button>
            <button type="button" onClick={exportCsv} className="btn-primary px-4">Export CSV</button>
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-200">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold underline">Coba lagi</button>
        </div>
      )}

      <div className="glass-panel overflow-hidden rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-300">
            <Spinner className="h-5 w-5 text-teal-300" />Memuat riwayat cut-off…
          </div>
        ) : months.length === 0 ? (
          <div className="p-10 text-center text-sm text-slate-400">
            Belum ada snapshot cut-off. Data pertama akan terbentuk otomatis pada awal bulan berikutnya.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-left text-sm">
              <thead className="border-b border-white/10 bg-white/5">
                <tr>
                  <th scope="col" className="th">Periode</th>
                  <th scope="col" className="th text-right">Total Action Plan</th>
                  <th scope="col" className="th text-right">Sudah Follow-up</th>
                  <th scope="col" className="th text-right">Belum Follow-up</th>
                  <th scope="col" className="th text-right">Dalam Proses</th>
                  <th scope="col" className="th text-right">Terverifikasi</th>
                  <th scope="col" className="th text-right">% Terverifikasi</th>
                  <th scope="col" className="th print:hidden"><span className="sr-only">Buka sumber data</span></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {months.map((m) => {
                  const pct = m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0;
                  return (
                    <tr key={m.bulan} className="hover:bg-white/5">
                      <td className="p-4">
                        <button
                          type="button"
                          onClick={() => navigate(`/findings?cutoff=${encodeURIComponent(m.bulan)}`)}
                          title={`Lihat sumber data cut-off ${formatBulan(m.bulan)}`}
                          className="inline-flex min-h-[44px] items-center font-bold text-teal-300 hover:underline"
                        >
                          {formatBulan(m.bulan)}
                        </button>
                        <span className="block text-xs text-slate-400">{m.bulan}</span>
                      </td>
                      <td className="p-4 text-right tabular-nums text-white">{m.total}</td>
                      <td className="p-4 text-right tabular-nums text-slate-200">{m.followed_up}</td>
                      <td className="p-4 text-right tabular-nums text-slate-200">{m.not_followed_up}</td>
                      <td className="p-4 text-right tabular-nums text-slate-200">{m.on_progress}</td>
                      <td className="p-4 text-right tabular-nums text-emerald-300">{m.verified}</td>
                      <td className="p-4 text-right tabular-nums text-slate-200">{pct}%</td>
                      <td className="p-4 text-right print:hidden">
                        <button
                          type="button"
                          aria-label={`Buka sumber data cut-off ${formatBulan(m.bulan)}`}
                          onClick={() => navigate(`/findings?cutoff=${encodeURIComponent(m.bulan)}`)}
                          className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg text-slate-400 transition-colors hover:bg-white/10 hover:text-teal-300"
                        >
                          <AppIcon name="arrowRight" className="h-4 w-4" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      <p className="text-xs leading-relaxed text-slate-400 print:hidden">
        Angka mengikuti status action plan <em>saat cut-off</em> pada snapshot, bukan status temuan saat ini.
      </p>
    </div>
  );
}
