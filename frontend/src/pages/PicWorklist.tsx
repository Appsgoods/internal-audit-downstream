import { useCallback, useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api";
import { fmtDateTime } from "../lib/format";
import AppIcon, { Spinner } from "../components/icons";
import EmptyState from "../components/EmptyState";
import StatusPill from "../components/StatusPill";
import type { Finding, User } from "../types";

/** Halaman fokus PIC: tugas terbuka milik sendiri, overdue, dan yang menunggu verifikasi. */
export default function PicWorklist({ user }: { user: User }) {
  const [tab, setTab] = useState<"open" | "overdue" | "waiting">("open");
  const [items, setItems] = useState<Finding[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const params = tab === "waiting"
        ? "status=Menunggu%20Verifikasi"
        : tab === "overdue"
          ? "status=overdue"
          : "status=open";
      const res = await api<{ data: Finding[] }>(`/api/findings?${params}&page=1`);
      setItems(res.data ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat tugas Anda");
    } finally {
      setLoading(false);
    }
  }, [tab]);

  useEffect(() => { void load(); }, [load]);

  if (user.role !== "PIC") {
    return <EmptyState icon="lock" title="Halaman PIC" desc="Halaman ini khusus akun PIC Auditee. Gunakan menu Tindak Lanjut untuk daftar temuan lengkap." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <h2 className="text-xl font-semibold text-slate-900">Tugas Saya</h2>
        <p className="mt-1 text-sm text-slate-500">
          Action plan yang ditugaskan kepada Anda. Unggah bukti dan kirim tindak lanjut dari detail temuan.
        </p>
        <div className="mt-4 flex flex-wrap gap-2" role="tablist" aria-label="Filter tugas PIC">
          {([
            ["open", "Semua Terbuka"],
            ["overdue", "Terlambat"],
            ["waiting", "Menunggu Verifikasi"],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              type="button"
              role="tab"
              aria-selected={tab === key}
              className={tab === key ? "btn-primary px-4" : "btn-secondary px-4"}
              onClick={() => setTab(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </section>

      {error && (
        <div role="alert" className="glass-panel flex items-center justify-between gap-3 rounded-xl border-red-200 bg-red-50 p-4 text-red-800">
          <span className="text-sm font-semibold">{error}</span>
          <button type="button" className="btn-secondary px-4" onClick={() => void load()}>Coba Lagi</button>
        </div>
      )}

      <section className="glass-panel rounded-xl p-5">
        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Memuat tugas…</div>
        ) : items.length === 0 ? (
          <EmptyState
            icon="check"
            title={tab === "overdue" ? "Tidak ada tugas terlambat." : "Tidak ada tugas pada filter ini."}
            desc="Semua action plan Anda sudah tertangani pada kategori ini."
          />
        ) : (
          <ul className="divide-y divide-slate-900/[0.07]">
            {items.map((finding) => {
              const myPlans = (finding.action_plans ?? []).filter((p) => p.pic_id === user.id);
              const earliest = [...myPlans].sort((a, b) => String(a.target_tanggal).localeCompare(String(b.target_tanggal)))[0];
              return (
                <li key={finding.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                  <div className="min-w-0">
                    <p className="font-semibold text-slate-900">{finding.judul}</p>
                    <p className="mt-0.5 text-xs text-slate-500">
                      {finding.no_laporan || finding.nomor} · {finding.nama_pt || "-"}
                      {earliest ? ` · Target terdekat ${fmtDateTime(earliest.target_tanggal)}` : ""}
                    </p>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      <StatusPill text={finding.status} kind="status" />
                      {myPlans.map((plan) => (
                        <StatusPill key={plan.id} text={plan.status} kind="status" />
                      ))}
                    </div>
                  </div>
                  <Link to={`/findings?open=${encodeURIComponent(finding.id)}`} className="btn-primary px-4">
                    <AppIcon name="arrowRight" className="h-4 w-4" /> Kerjakan
                  </Link>
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}
