import { FormEvent, useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AuditLog } from "../types";

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [query, setQuery] = useState("");
  const [appliedQuery, setAppliedQuery] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [refreshKey, setRefreshKey] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    const params = new URLSearchParams({ page: String(page) });
    if (appliedQuery) params.set("q", appliedQuery);
    setLoading(true);
    setError(null);
    api<{ data: AuditLog[]; page: number; total: number; total_pages: number }>(`/api/audit-logs?${params}`)
      .then((res) => {
        if (!active) return;
        setLogs(res.data);
        setTotal(res.total);
        setTotalPages(res.total_pages);
        if (res.page !== page) setPage(res.page);
      })
      .catch((e) => {
        if (active) setError(e instanceof Error ? e.message : "Gagal memuat audit log");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => { active = false; };
  }, [page, appliedQuery, refreshKey]);

  function search(e: FormEvent) {
    e.preventDefault();
    setPage(1);
    setAppliedQuery(query.trim());
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <h2 className="text-xl font-black text-white tracking-wide">Audit Trail</h2>
      <form onSubmit={search} className="glass-panel flex flex-col gap-3 rounded-2xl p-4 sm:flex-row">
        <input
          type="search"
          value={query}
          maxLength={200}
          onChange={(event) => setQuery(event.target.value)}
          placeholder="Cari nama, role, aksi, atau detail..."
          aria-label="Cari audit log"
          className="flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-2.5 text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none"
        />
        <button type="submit" className="rounded-xl bg-teal-600 px-6 py-2.5 font-bold text-white transition-colors hover:bg-teal-500">
          Cari
        </button>
      </form>
      {error && (
        <div role="alert" className="flex items-center justify-between gap-4 rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          <span>{error}</span>
          <button type="button" onClick={() => setRefreshKey((current) => current + 1)} className="font-bold text-red-100 hover:text-white">
            Coba lagi
          </button>
        </div>
      )}
      <div className="glass-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-slate-400">Memuat log...</div>
        ) : (
          <>
            <div className="border-b border-white/10 px-4 py-3 text-xs text-slate-400">
              {total.toLocaleString("id-ID")} aktivitas ditemukan
            </div>
            <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm text-left">
            <thead className="bg-white/5 border-b border-white/10">
              <tr>
                <th className="p-4 text-xs text-slate-400 font-bold">Waktu</th>
                <th className="p-4 text-xs text-slate-400 font-bold">User</th>
                <th className="p-4 text-xs text-slate-400 font-bold">Aksi</th>
                <th className="p-4 text-xs text-slate-400 font-bold">Detail</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {logs.map((log) => (
                <tr key={log.id} className="hover:bg-white/5">
                  <td className="p-4 text-slate-400 whitespace-nowrap">{new Date(log.created_at).toLocaleString("id-ID")}</td>
                  <td className="p-4 text-slate-200"><strong>{log.user_nama || "Pengguna tidak diketahui"}</strong> <span className="text-[10px] bg-white/10 px-1 rounded">{log.user_role || "—"}</span></td>
                  <td className="p-4"><span className="text-teal-400 font-bold">{log.action}</span></td>
                  <td className="p-4 text-slate-300">{log.details || "—"}</td>
                </tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500">{appliedQuery ? "Tidak ada aktivitas yang cocok dengan pencarian." : "Belum ada aktivitas."}</td></tr>}
            </tbody>
          </table>
            </div>
            <div className="flex items-center justify-between border-t border-white/10 bg-black/20 p-4">
              <button
                type="button"
                disabled={page <= 1}
                onClick={() => setPage((current) => Math.max(1, current - 1))}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              >
                Sebelumnya
              </button>
              <div className="text-sm text-slate-400">
                Halaman <strong className="text-white">{page}</strong> dari {totalPages}
              </div>
              <button
                type="button"
                disabled={page >= totalPages}
                onClick={() => setPage((current) => current + 1)}
                className="rounded-xl border border-white/10 px-4 py-2 text-xs font-semibold text-slate-300 transition hover:bg-white/10 disabled:cursor-not-allowed disabled:opacity-30"
              >
                Berikutnya
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}