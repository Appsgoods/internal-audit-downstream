import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { Spinner } from "../components/icons";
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
        // Halaman bisa menjadi kosong (mis. filter berubah) — kembali ke halaman terakhir yang berisi.
        if (page > res.pages) setPage(res.pages);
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
        <h2 className="sr-only">Jejak Audit</h2>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-400">{total} aktivitas</span>
        </div>
      </div>

      <form
        onSubmit={(e) => { e.preventDefault(); setPage(1); setAppliedQ(q.trim()); }}
        className="glass-panel flex flex-wrap items-end gap-3 rounded-2xl p-4"
        role="search"
      >
        <div className="min-w-[220px] flex-1">
          <label htmlFor="auditlogs-search" className="field-label">Cari Jejak Audit</label>
          <input
            id="auditlogs-search"
            type="search"
            value={q}
            onChange={(e) => setQ(e.target.value)}
            placeholder="Cari No. Laporan, judul temuan, detail, user, aksi..."
            className="field"
          />
        </div>
        <div>
          <label htmlFor="auditlogs-action" className="field-label">Jenis Aksi</label>
          <select
            id="auditlogs-action"
            value={action}
            onChange={(e) => { setAction(e.target.value); setPage(1); }}
            className="field select-chevron"
          >
            <option value="">Semua Aksi</option>
            {actions.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        </div>
        <button type="submit" className="btn-primary px-6">Cari</button>
      </form>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-300 flex items-center justify-between gap-3">
          <span>{error}</span>
          <button type="button" onClick={loadLogs} className="underline font-bold whitespace-nowrap">Coba lagi</button>
        </div>
      )}

      <div className="glass-panel overflow-hidden rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-300"><Spinner className="h-5 w-5 text-teal-300" />Memuat log…</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/[0.06] bg-white/[0.03]">
                <tr>
                  <th scope="col" className="th">Waktu</th>
                  <th scope="col" className="th">User</th>
                  <th scope="col" className="th">Aksi</th>
                  <th scope="col" className="th">No. Laporan / Judul Temuan</th>
                  <th scope="col" className="th">Detail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {logs.map((log) => (
                  <tr key={log.id} className="hover:bg-white/5">
                    <td className="whitespace-nowrap p-4 text-slate-300"><span title={fmtDateTime(log.created_at)}>{waktuRelatif(log.created_at)}</span><span className="block text-xs text-slate-400">{fmtDateTime(log.created_at)}</span></td>
                    <td className="p-4 text-slate-200"><strong>{log.user_nama}</strong> <span className="rounded bg-white/10 px-1.5 py-0.5 text-xs">{log.user_role}</span></td>
                    <td className="p-4"><span className="inline-flex whitespace-nowrap rounded-md border border-white/10 bg-white/[0.04] px-2 py-1 text-xs font-bold text-teal-300">{log.action}</span></td>
                    <td className="p-4">
                      {log.finding_no_laporan || log.finding_judul ? (
                        <>
                          {log.finding_no_laporan && <div className="font-mono text-[11px] text-teal-300">{log.finding_no_laporan}</div>}
                          {log.finding_judul && <div className="max-w-[260px] truncate text-xs text-slate-200" title={log.finding_judul}>{log.finding_judul}</div>}
                        </>
                      ) : (
                        <span className="text-slate-500">—</span>
                      )}
                    </td>
                    <td className="p-4 text-slate-300">{log.details}</td>
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={5} className="p-6 text-center text-slate-400">Belum ada aktivitas.</td></tr>}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {pages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="btn-secondary px-4 disabled:opacity-40">Sebelumnya</button>
          <span className="text-sm tabular-nums text-slate-300">Halaman {page} dari {pages}</span>
          <button onClick={() => setPage((p) => Math.min(pages, p + 1))} disabled={page >= pages} className="btn-secondary px-4 disabled:opacity-40">Berikutnya</button>
        </div>
      )}

    </div>
  );
}
