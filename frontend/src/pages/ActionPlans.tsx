import { useCallback, useEffect, useState } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { api, apiDownload } from "../lib/api";
import { notify } from "../lib/toast";
import AppIcon from "../components/icons";
import StatusPill from "../components/StatusPill";
import EmptyState, { LoadingRows } from "../components/EmptyState";
import type { User } from "../types";

type PIC = { id: string; nama: string };

type ActionPlanRow = {
  id: string;
  finding_id: string;
  tindakan: string;
  jenis: string;
  pic_id: string;
  pic_nama: string;
  target_tanggal: string;
  status: string;
  nomor: string;
  judul: string;
  prioritas: string;
  finding_status: string;
  nama_pt: string | null;
  days_overdue: number;
};

type ListResponse = { data: ActionPlanRow[]; page: number; total_pages: number; total: number };

const PLAN_STATUSES = ["Belum Jalan", "Jalan", "Selesai", "Terverifikasi", "Perlu Perbaikan"];

// Monitoring seluruh Action Plan lintas temuan. Preset antrean verifikasi
// Auditor dapat dibuka lewat ?status=Selesai. Klik baris membuka detail
// temuan pemiliknya (tempat tindakan, bukti, dan verifikasi dilakukan).
export default function ActionPlans({ user }: { user: User }) {
  const [searchParams, setSearchParams] = useSearchParams();
  const [items, setItems] = useState<ActionPlanRow[]>([]);
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState(() => searchParams.get("status") || "");
  const [picId, setPicId] = useState(() => searchParams.get("pic_id") || "");
  const [overdueOnly, setOverdueOnly] = useState(() => searchParams.get("overdue") === "1");
  const [q, setQ] = useState("");
  const [appliedQ, setAppliedQ] = useState("");
  const [pics, setPics] = useState<PIC[]>([]);
  const [exportBusy, setExportBusy] = useState(false);
  const navigate = useNavigate();

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    const params = new URLSearchParams({ page: String(page) });
    if (status) params.set("status", status);
    if (picId) params.set("pic_id", picId);
    if (appliedQ) params.set("q", appliedQ);
    if (overdueOnly) params.set("overdue", "1");
    api<ListResponse>(`/api/findings/action-plans?${params.toString()}`)
      .then((res) => {
        setItems(res.data || []);
        setTotalPages(Math.max(1, res.total_pages || 1));
        setTotal(res.total || 0);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat action plan"))
      .finally(() => setLoading(false));
  }, [page, status, picId, appliedQ, overdueOnly]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    if (user.role === "PIC") return;
    api<{ data: PIC[] }>("/api/findings/pics").then((r) => setPics(r.data || [])).catch(() => { /* abaikan */ });
  }, [user.role]);

  function updateParam(key: string, value: string) {
    const next = new URLSearchParams(searchParams);
    if (value) next.set(key, value); else next.delete(key);
    setSearchParams(next, { replace: true });
  }

  function openFinding(findingId: string) {
    navigate(`/findings?open=${encodeURIComponent(findingId)}`);
  }

  async function downloadExport(overdue: boolean) {
    if (exportBusy) return;
    setExportBusy(true);
    try {
      const params = new URLSearchParams();
      if (status) params.set("status", status);
      if (picId) params.set("pic_id", picId);
      if (overdue) params.set("overdue", "1");
      const q = params.toString();
      await apiDownload(
        `/api/findings/export-action-plans${q ? `?${q}` : ""}`,
        `action-plan${overdue ? "-overdue" : ""}-${new Date().toISOString().slice(0, 10)}.csv`,
        ["text/csv"],
      );
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunduh laporan");
    } finally {
      setExportBusy(false);
    }
  }

  const isVerificationQueue = status === "Selesai" && !overdueOnly;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-slate-300">{total} action plan</p>
        <div className="flex flex-wrap gap-2">
          <button type="button" disabled={exportBusy} onClick={() => void downloadExport(false)} className="btn-secondary px-4">
            Export CSV{status || picId ? " (sesuai filter)" : ""}
          </button>
          <button type="button" disabled={exportBusy} onClick={() => void downloadExport(true)} className="btn-secondary px-4">
            Export Overdue
          </button>
        <button
          type="button"
          aria-pressed={overdueOnly}
          onClick={() => { const next = !overdueOnly; setOverdueOnly(next); setPage(1); updateParam("overdue", next ? "1" : ""); }}
          className={`btn-secondary px-4 ${overdueOnly ? "!border-red-400/50 !bg-red-500/15 text-red-200" : ""}`}
        >
          <AppIcon name="alert" className="h-4 w-4" /> Hanya Overdue
        </button>
        </div>
      </div>

      {isVerificationQueue && (
        <div role="note" className="rounded-xl border border-teal-400/30 bg-teal-400/10 px-5 py-3 text-sm text-teal-100">
          <strong className="font-bold">Antrean verifikasi:</strong> action plan berikut sudah dikirim PIC dan menunggu pemeriksaan Auditor. Klik baris untuk membuka temuan, memeriksa bukti, lalu memverifikasi atau mengembalikan.
        </div>
      )}

      <form
        onSubmit={(e) => { e.preventDefault(); setPage(1); setAppliedQ(q.trim()); }}
        className="glass-panel flex flex-col gap-3 rounded-2xl p-4"
        role="search"
      >
        <div className="flex flex-col gap-3 md:flex-row md:items-end">
          <div className="flex-1">
            <label htmlFor="ap-q" className="field-label">Cari</label>
            <input id="ap-q" type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Judul temuan, nomor, atau tindakan…" className="field" />
          </div>
          <button type="submit" className="btn-primary px-8">Cari</button>
        </div>
        <div className="grid grid-cols-2 gap-3 border-t border-white/[0.06] pt-3 lg:grid-cols-3">
          <div>
            <label htmlFor="ap-status" className="field-label">Status Action Plan</label>
            <select
              id="ap-status" className="field select-chevron" value={status}
              onChange={(e) => { setStatus(e.target.value); setPage(1); updateParam("status", e.target.value); }}
            >
              <option value="">Semua Status</option>
              {PLAN_STATUSES.map((s) => <option key={s} value={s}>{s}</option>)}
            </select>
          </div>
          {user.role !== "PIC" && (
            <div>
              <label htmlFor="ap-pic" className="field-label">PIC</label>
              <select
                id="ap-pic" className="field select-chevron" value={picId}
                onChange={(e) => { setPicId(e.target.value); setPage(1); updateParam("pic_id", e.target.value); }}
              >
                <option value="">Semua PIC</option>
                {pics.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
              </select>
            </div>
          )}
        </div>
      </form>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-200">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold underline">Coba lagi</button>
        </div>
      )}

      {/* Tabel desktop */}
      <div className="glass-panel hidden overflow-hidden rounded-2xl md:block">
        <div className="overflow-x-auto">
          <table className="w-full min-w-[820px] text-left text-sm">
            <thead className="border-b border-white/[0.06] bg-white/[0.03]">
              <tr>
                <th scope="col" className="th">Temuan</th>
                <th scope="col" className="th">PIC</th>
                <th scope="col" className="th">Tindakan</th>
                <th scope="col" className="th">Target</th>
                <th scope="col" className="th">Status AP</th>
                <th scope="col" className="th">Status Temuan</th>
                <th scope="col" className="th text-right">Aksi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5">
              {loading ? (
                <tr><td colSpan={7}><LoadingRows rows={4} /></td></tr>
              ) : items.length === 0 ? (
                <tr><td colSpan={7}><EmptyState icon="layers" title="Tidak ada action plan yang cocok dengan filter." /></td></tr>
              ) : (
                items.map((ap) => (
                  <tr key={ap.id} className="hover:bg-white/5">
                    <td className="max-w-[300px] p-4">
                      <button type="button" onClick={() => openFinding(ap.finding_id)} className="text-left" title="Buka detail temuan">
                        <span className="block font-mono text-xs font-semibold text-teal-400">{ap.nomor}</span>
                        <span className="mt-0.5 line-clamp-2 block font-medium text-slate-100">{ap.judul}</span>
                        <span className="block text-xs text-slate-400">{ap.nama_pt || "—"}</span>
                      </button>
                    </td>
                    <td className="p-4 text-slate-200">{ap.pic_nama}</td>
                    <td className="max-w-[320px] p-4 text-slate-300"><span className="line-clamp-2">{ap.tindakan}</span></td>
                    <td className="whitespace-nowrap p-4 text-slate-200">
                      {ap.target_tanggal}
                      {ap.days_overdue > 0 && ap.status !== "Terverifikasi" && (
                        <span className="mt-1 block text-xs font-bold text-red-300">+{ap.days_overdue} hari overdue</span>
                      )}
                    </td>
                    <td className="p-4"><StatusPill text={ap.status} /></td>
                    <td className="p-4"><StatusPill text={ap.finding_status} /></td>
                    <td className="p-4 text-right">
                      <button type="button" onClick={() => openFinding(ap.finding_id)} className="inline-flex min-h-[44px] items-center rounded-lg px-3 text-sm font-bold text-teal-300 transition-colors hover:bg-teal-400/10">Detail</button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Kartu smartphone */}
      <div className="space-y-3 md:hidden">
        {loading ? (
          <div className="glass-panel rounded-2xl"><LoadingRows rows={3} /></div>
        ) : items.length === 0 ? (
          <div className="glass-panel rounded-2xl"><EmptyState icon="layers" title="Tidak ada action plan yang cocok dengan filter." /></div>
        ) : (
          items.map((ap) => (
            <article key={ap.id} className="glass-panel rounded-2xl p-4 transition-colors hover:border-teal-300/30">
              <div className="flex items-start justify-between gap-3">
                <button type="button" onClick={() => openFinding(ap.finding_id)} className="min-w-0 text-left" title="Buka detail temuan">
                  <span className="block font-mono text-xs font-semibold text-teal-400">{ap.nomor}</span>
                  <span className="mt-0.5 line-clamp-2 block text-sm font-semibold text-slate-100">{ap.judul}</span>
                </button>
                <span className="flex shrink-0 flex-col items-end gap-1.5">
                  <StatusPill text={ap.status} />
                  <StatusPill text={ap.finding_status} />
                </span>
              </div>
              <p className="mt-2 line-clamp-2 text-sm text-slate-300">{ap.tindakan}</p>
              <div className="mt-3 flex items-center justify-between gap-2 border-t border-white/[0.06] pt-3 text-xs text-slate-400">
                <span>PIC: <span className="font-semibold text-slate-200">{ap.pic_nama}</span></span>
                <span className="text-right">
                  Target: {ap.target_tanggal}
                  {ap.days_overdue > 0 && ap.status !== "Terverifikasi" && <span className="block font-bold text-red-300">+{ap.days_overdue} hari overdue</span>}
                </span>
              </div>
            </article>
          ))
        )}
      </div>

      {totalPages > 1 && (
        <div className="flex items-center justify-center gap-3">
          <button onClick={() => setPage((p) => Math.max(1, p - 1))} disabled={page <= 1} className="btn-secondary px-4">Sebelumnya</button>
          <span className="text-sm tabular-nums text-slate-300">Halaman {page} dari {totalPages}</span>
          <button onClick={() => setPage((p) => Math.min(totalPages, p + 1))} disabled={page >= totalPages} className="btn-secondary px-4">Berikutnya</button>
        </div>
      )}
    </div>
  );
}
