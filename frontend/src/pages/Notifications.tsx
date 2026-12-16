import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api";
import { fmtDateTime, waktuRelatif } from "../lib/format";
import { notify } from "../lib/toast";
import AppIcon, { Spinner } from "../components/icons";
import EmptyState from "../components/EmptyState";

type NotificationItem = {
  id: string;
  finding_id: string | null;
  action_plan_id?: string | null;
  type: string;
  title: string;
  message: string;
  is_read: number;
  created_at: string;
};

const TYPE_LABELS: Record<string, string> = {
  OVERDUE: "Overdue",
  DUE_SOON: "Jatuh tempo",
  SUBMISSION: "Menunggu verifikasi",
  VERIFIED: "Terverifikasi",
  RETURNED: "Perlu perbaikan",
  PLAN_ASSIGNED: "Penugasan",
  ASSIGNMENT: "Penugasan",
  FINDING_CLOSED: "Temuan ditutup",
  FINDING_REVISION: "Revisi temuan",
  FINDING_REOPENED: "Dibuka kembali",
};

export default function Notifications() {
  const [items, setItems] = useState<NotificationItem[]>([]);
  const [unread, setUnread] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [unreadOnly, setUnreadOnly] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api<{ data: NotificationItem[]; unread: number }>("/api/notifications")
      .then((res) => {
        setItems(res.data || []);
        setUnread(res.unread || 0);
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Gagal memuat notifikasi"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function openItem(item: NotificationItem) {
    if (!item.is_read) {
      setItems((prev) => prev.map((n) => n.id === item.id ? { ...n, is_read: 1 } : n));
      setUnread((u) => Math.max(0, u - 1));
      try { await api(`/api/notifications/${item.id}/read`, { method: "PATCH" }); } catch { /* tetap lanjutkan */ }
    }
    if (item.finding_id) navigate(`/findings?open=${encodeURIComponent(item.finding_id)}`);
  }

  async function markAll() {
    try {
      await api("/api/notifications/read-all", { method: "PATCH" });
      setItems((prev) => prev.map((n) => ({ ...n, is_read: 1 })));
      setUnread(0);
      notify.success("Semua notifikasi ditandai telah dibaca");
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menandai semua notifikasi");
    }
  }

  const shown = unreadOnly ? items.filter((n) => !n.is_read) : items;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-white">Pusat Notifikasi</h2>
          <p className="mt-1 text-sm text-slate-400">{unread} belum dibaca · menampilkan {shown.length} dari {items.length} notifikasi terakhir</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <label className="flex min-h-[44px] cursor-pointer items-center gap-2.5 rounded-xl border border-white/10 bg-black/20 px-3 text-sm font-semibold text-slate-200">
            <input type="checkbox" className="h-6 w-6 accent-teal-400" checked={unreadOnly} onChange={(e) => setUnreadOnly(e.target.checked)} />
            Hanya yang belum dibaca
          </label>
          <button type="button" onClick={markAll} disabled={unread === 0} className="btn-secondary px-4 disabled:opacity-50">
            Tandai semua dibaca
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="glass-panel flex items-center justify-between gap-3 rounded-2xl border-red-500/30 bg-red-500/10 p-4 text-red-200">
          <span className="text-sm font-semibold">{error}</span>
          <button type="button" onClick={load} className="btn-secondary px-4">Coba Lagi</button>
        </div>
      )}

      <div className="glass-panel overflow-hidden rounded-2xl">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-10 text-slate-300"><Spinner className="h-5 w-5 text-teal-300" />Memuat notifikasi…</div>
        ) : shown.length === 0 ? (
          <EmptyState
            icon="bell"
            title={unreadOnly ? "Tidak ada notifikasi yang belum dibaca." : "Belum ada notifikasi."}
            desc={unreadOnly ? "Semua notifikasi sudah Anda baca. Hilangkan centang filter untuk melihat semuanya." : "Notifikasi tugas, pengingat jatuh tempo, dan hasil verifikasi akan muncul di sini."}
          />
        ) : (
          <div className="divide-y divide-white/5">
            {shown.map((n) => (
              <button
                key={n.id}
                type="button"
                onClick={() => void openItem(n)}
                className={`block w-full px-5 py-4 text-left transition-colors hover:bg-white/5 ${n.is_read ? "" : "bg-teal-500/[0.06]"}`}
              >
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-white">{n.title}</span>
                  <span className="rounded-full border border-white/10 bg-white/[0.06] px-2 py-0.5 text-[11px] font-bold text-slate-300">
                    {TYPE_LABELS[n.type] ?? n.type.replace(/_/g, " ")}
                  </span>
                  {!n.is_read && <span className="rounded-full bg-teal-400 px-2 py-0.5 text-[11px] font-bold text-ink">Baru</span>}
                  <span className="ml-auto text-xs text-slate-400" title={fmtDateTime(n.created_at)}>{waktuRelatif(n.created_at)}</span>
                </div>
                <p className="mt-1 break-words text-sm leading-relaxed text-slate-300">{n.message}</p>
                <p className="mt-1 flex items-center gap-1 text-xs text-slate-500"><AppIcon name="clock" className="h-3.5 w-3.5" />{fmtDateTime(n.created_at)}</p>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
