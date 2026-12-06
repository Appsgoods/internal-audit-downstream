import { useEffect, useState } from "react";
import { api } from "../lib/api";
import type { AuditLog } from "../types";

export default function AuditLogs() {
  const [logs, setLogs] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: AuditLog[] }>("/api/audit-logs")
      .then((res) => setLogs(res.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat audit log"))
      .finally(() => setLoading(false));
  }, []);

  return (
    <div className="space-y-6 animate-fadeIn">
      <h2 className="text-xl font-black text-white tracking-wide">Audit Trail</h2>
      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-200">
          {error}
        </div>
      )}
      <div className="glass-panel rounded-2xl overflow-hidden">
        {loading ? (
          <div className="p-10 text-center text-slate-400">Memuat log...</div>
        ) : (
          <table className="w-full text-sm text-left">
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
                  <td className="p-4 text-slate-200"><strong>{log.user_nama}</strong> <span className="text-[10px] bg-white/10 px-1 rounded">{log.user_role}</span></td>
                  <td className="p-4"><span className="text-teal-400 font-bold">{log.action}</span></td>
                  <td className="p-4 text-slate-300">{log.details}</td>
                </tr>
              ))}
              {logs.length === 0 && <tr><td colSpan={4} className="p-6 text-center text-slate-500">Belum ada aktivitas.</td></tr>}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
}