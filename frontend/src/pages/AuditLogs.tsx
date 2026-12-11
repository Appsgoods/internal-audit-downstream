import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import type { AuditLog } from "../types";

type AuditResponse = {
  data: AuditLog[];
  total: number;
  page: number;
  pages: number;
  actions: string[];
};

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [actions, setActions] = useState<string[]>([]);
  const [total, setTotal] = useState(0);
  const [pages, setPages] = useState(1);
  const [page, setPage] = useState(1);
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [action, setAction] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const loadSeqRef = useRef(0);

  const loadLogs = useCallback(() => {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page), page_size: "25" });
    if (appliedQ) params.set("q", appliedQ);
    if (action) params.set("action", action);
    api<AuditResponse>(`/api/audit-logs?${params.toString()}`)
      .then((res) => {
        if (loadSeqRef.current !== seq) return;
        setLogs(res.data);
        setActions(res.actions || []);
        setTotal(res.total);
        setPages(res.pages);
      })
      .catch((err) => {
        if (loadSeqRef.current !== seq) return;
        setError(err instanceof Error ? err.message : "Gagal memuat audit log");
      })
      .finally(() => {
        if (loadSeqRef.current === seq) setLoading(false);
      });
  }, [page, appliedQ, action]);

  useEffect(() => {
    loadLogs();
  }, [loadLogs]);

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="text-xl font-black text-white tracking-wide">Audit Trail</h2>
        <span className="text-xs text-slate-400">{total} aktivitas</span>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); setPage(1); setAppliedQ(q.trim()); }}
        className="flex flex-wrap gap-2"
      >
        <input
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Cari No. Laporan, judul temuan, detail, user, aksi..."
          className="flex-1 min-w-[200px] bg-black/30 border border-white/10 rounded-xl px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-teal-400"
        />
        <select
          value={action}
          onChange={(e) => { setAction(e.target.value); setPage(1); }}
          className="bg-black/30 border border-white/10 rounded-xl px-3 py-2.5 text-sm text-white focus:outline-none focus:border-teal-400 select-chevron"
        >
          <option value="">Semua Aksi</option>
          {actions.map((a) => <option key={a} value={a}>{a}</option>)}
        </select>
        <button type="submit" className="bg-teal-600 hover:bg-teal-500 text-white font-bold rounded-xl px-5 py-2.5 text-sm">Cari</button>
      </form>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={loadLogs} className="underline font-bold whitespace-nowrap">Coba lagi</button>
        </div>
      )}

      <div className="glass-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-slate-400">Memuat log...</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="bg-white/5 border-b border-white/10">
                <tr>
                  <th className="p-4 text-xs text-slate-400 font-bold">Waktu</th>
                  <th className="p-4 text-xs text-slate-400 font-bold">User</th>
                  <th className="p-4 text-xs text-slate-400 font-bold">Aksi</th>
                  <th className="p-4 text-xs text-slate-400 font-bold">No. Laporan / Judul Temuan</th>
                  <th className="p-4 text-xs text-slate-400 font-bold">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/5">
                    <td className="p-4 text-slate-400 whitespace-nowrap">{new Date(log.created_at).toLocaleString("id-ID")}</td>
                    <td className="p-4 text-slate-200"><strong>{log.user_nama}</strong> <span className="text-[10px] bg-white/10 px-1 rounded">{log.user_role}</span></td>
                    <td className="p-4"><span className="text-teal-400 font-bold">{log.action}</span></td>
                    <td className="p-4">
                      {log.finding_no_laporan || log.finding_judul ? (
                        <>
                          {log.finding_no_laporan && <div className="font-mono text-[11px] text-teal-300">{log.finding_no_laporan}</div>}
                          {log.finding_judul && <div className="max-w-[260px] truncate text-xs text-slate-300" title={log.finding_judul}>{log.finding_judul}</div>}
                        </>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="p-4 text-slate-300">{log.details}</td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-500">Belum ada aktivitas.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-sm font-bold disabled:opacity-40">Sebelumnya</button>
          <span className="text-xs text-slate-400">Halaman {page} / {pages}</span>
          <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} className="px-4 py-2 rounded-xl bg-white/5 border border-white/10 text-slate-200 text-sm font-bold disabled:opacity-40">Berikutnya</button>
        </div>
      )}
    </div>
  );
}
