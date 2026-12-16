import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { notify } from "../lib/toast";
import { useFocusTrap } from "../lib/focusTrap";
import AppIcon, { Spinner } from "../components/icons";
import ConfirmDialog from "../components/ConfirmDialog";
import type { AuditLog, User } from "../types";

type AuditResponse = {
  data: AuditLog[];
  total: number;
  page: number;
  pages: number;
  actions: string[];
};

export default function AuditLogs({ user }: { user: User }) {
  const isSuperAdmin = user.role === "Admin";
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

  // Penghapusan khusus Super Admin: satu per satu + keseluruhan.
  const [deleteTarget, setDeleteTarget] = useState<AuditLog | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [showPurge, setShowPurge] = useState(false);
  const [purgeText, setPurgeText] = useState("");
  const [purgeBusy, setPurgeBusy] = useState(false);
  const purgeFormRef = useRef<HTMLFormElement>(null);
  useFocusTrap(showPurge, purgeFormRef);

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
        // Halaman bisa menjadi kosong setelah penghapusan — kembali ke halaman terakhir yang berisi.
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

  useEffect(() => {
    if (!showPurge) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === "Escape" && !purgeBusy) setShowPurge(false);
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [showPurge, purgeBusy]);

  async function confirmDeleteOne() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await api(`/api/audit-logs/${deleteTarget.id}`, { method: "DELETE" });
      notify.success("Catatan audit log berhasil dihapus.");
      setDeleteTarget(null);
      loadLogs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus catatan audit log");
    } finally {
      setDeleteBusy(false);
    }
  }

  async function confirmPurgeAll(e: React.FormEvent) {
    e.preventDefault();
    if (purgeBusy || purgeText.trim() !== "HAPUS SEMUA LOG") return;
    setPurgeBusy(true);
    try {
      const res = await api<{ message: string; deleted: number }>("/api/audit-logs", {
        method: "DELETE",
        body: JSON.stringify({ confirm: "HAPUS SEMUA LOG" }),
      });
      notify.success(res.message);
      setShowPurge(false);
      setPurgeText("");
      setPage(1);
      setAction("");
      loadLogs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus seluruh audit log");
    } finally {
      setPurgeBusy(false);
    }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap justify-between items-center gap-3">
        <h2 className="sr-only">Jejak Audit</h2>
        <div className="flex flex-wrap items-center gap-3">
          <span className="text-xs text-slate-400">{total} aktivitas</span>
          {isSuperAdmin && (
            <button
              type="button"
              onClick={() => { setPurgeText(""); setShowPurge(true); }}
              className="btn-danger px-4"
            >
              <AppIcon name="trash" className="h-4 w-4" />
              Hapus Semua Log
            </button>
          )}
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
                  {isSuperAdmin && <th scope="col" className="th text-right">Aksi</th>}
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
                    {isSuperAdmin && (
                      <td className="p-4 text-right">
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(log)}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg px-3 text-sm font-bold text-red-300 transition-colors hover:bg-red-400/10"
                          aria-label={`Hapus catatan audit log ${log.action} oleh ${log.user_nama}`}
                        >
                          <AppIcon name="trash" className="h-4 w-4" />
                          Hapus
                        </button>
                      </td>
                    )}
                  </tr>
                ))}
                {logs.length === 0 && <tr><td colSpan={isSuperAdmin ? 6 : 5} className="p-6 text-center text-slate-400">Belum ada aktivitas.</td></tr>}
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

      <ConfirmDialog
        open={deleteTarget !== null}
        title="Hapus Catatan Audit Log"
        message={deleteTarget ? `Hapus catatan “${deleteTarget.action}” oleh ${deleteTarget.user_nama} (${fmtDateTime(deleteTarget.created_at)})? Tindakan ini tidak dapat dibatalkan.` : ""}
        confirmLabel="Hapus Catatan"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleteTarget(null); }}
        onConfirm={confirmDeleteOne}
      />

      {showPurge && (
        <div className="fixed inset-0 z-[120] overflow-y-auto print:hidden" role="dialog" aria-modal="true" aria-label="Hapus semua audit log">
          <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!purgeBusy) setShowPurge(false); }} />
          <div className="flex min-h-full items-center justify-center p-4">
            <form ref={purgeFormRef} onSubmit={confirmPurgeAll} className="relative w-full max-w-md rounded-2xl border border-red-500/40 bg-surface p-6 shadow-pop">
              <h3 className="text-lg font-bold text-red-300">Hapus Seluruh Audit Log?</h3>
              <p className="mt-2 text-sm leading-relaxed text-slate-300">
                Seluruh catatan jejak audit akan dihapus permanen dan tidak dapat dipulihkan.
                Sesudah pembersihan, sistem menulis satu catatan bukti pembersihan atas nama Anda.
              </p>
              <label htmlFor="purge-confirm" className="field-label mt-4">
                Ketik <strong className="text-red-300">HAPUS SEMUA LOG</strong> untuk konfirmasi
              </label>
              <input
                id="purge-confirm"
                className="field"
                autoComplete="off"
                placeholder="HAPUS SEMUA LOG"
                value={purgeText}
                onChange={(e) => setPurgeText(e.target.value)}
              />
              <div className="mt-5 flex justify-end gap-2">
                <button type="button" disabled={purgeBusy} onClick={() => setShowPurge(false)} className="btn-secondary px-5">Batal</button>
                <button type="submit" disabled={purgeText.trim() !== "HAPUS SEMUA LOG" || purgeBusy} className="btn-danger px-5">
                  {purgeBusy ? "Menghapus…" : "Ya, Hapus Semua Log"}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
