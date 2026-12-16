import { useCallback, useEffect, useState, type ReactNode } from "react";
import { api, apiDownload } from "../lib/api";
import { notify } from "../lib/toast";
import AppIcon from "../components/icons";
import type { DashboardData, User } from "../types";

function csvCell(value: unknown): string {
  let text = value == null ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function saveCsv(fileName: string, headers: string[], rows: unknown[][]) {
  const lines = [headers.map(csvCell).join(","), ...rows.map((r) => r.map(csvCell).join(","))];
  const blob = new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  URL.revokeObjectURL(url);
}

// Pusat laporan: setiap kartu mengunduh CSV dari data aktual (endpoint ekspor
// backend atau agregat dashboard yang sama dengan panel monitoring).
// Untuk role PIC seluruh data otomatis terbatas pada miliknya sendiri.
export default function Reports({ user }: { user: User }) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const load = useCallback(() => {
    setLoading(true);
    setError(null);
    api<DashboardData>("/api/dashboard?cutoff_limit=60")
      .then(setData)
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat data laporan"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => { load(); }, [load]);

  async function downloadServer(key: string, path: string, fileName: string) {
    if (busy) return;
    setBusy(key);
    try {
      await apiDownload(path, fileName, ["text/csv"]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunduh laporan");
    } finally {
      setBusy(null);
    }
  }

  function downloadLocal(key: string, fileName: string, headers: string[], rows: unknown[][]) {
    if (busy) return;
    setBusy(key);
    try {
      saveCsv(fileName, headers, rows);
      notify.success("Laporan berhasil diunduh");
    } finally {
      setBusy(null);
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  const totalPlans = data ? Object.values(data.action_plans).reduce((s, n) => s + n, 0) : 0;

  const cards: { key: string; title: string; desc: string; preview: ReactNode; action: ReactNode }[] = [
    {
      key: "temuan",
      title: "Laporan Temuan Audit",
      desc: "Seluruh temuan aktif beserta prioritas, nilai, level risiko, PIC, target, dan status action plan pertama.",
      preview: data ? <PreviewStat label="Total temuan aktif" value={data.total_findings} sub={`${data.closed_count} closed · ${data.progress_percent}% selesai`} /> : null,
      action: <DownloadButton busy={busy === "temuan"} onClick={() => void downloadServer("temuan", "/api/findings/export", `temuan-${stamp}.csv`)} />,
    },
    {
      key: "action-plan",
      title: "Laporan Action Plan",
      desc: "Seluruh action plan lintas temuan: PIC, jenis tindakan, target, status, dan hari overdue.",
      preview: data ? <PreviewStat label="Total action plan" value={totalPlans} sub={`${data.action_plans["Terverifikasi"] || 0} terverifikasi · ${data.overdue_count} overdue`} /> : null,
      action: <DownloadButton busy={busy === "action-plan"} onClick={() => void downloadServer("action-plan", "/api/findings/export-action-plans", `action-plan-${stamp}.csv`)} />,
    },
    {
      key: "overdue",
      title: "Laporan Overdue",
      desc: "Action plan yang melewati target tanggal dan belum terverifikasi, termasuk jumlah hari keterlambatan.",
      preview: data ? <PreviewStat label="Action plan overdue" value={data.overdue_count} sub="Belum terverifikasi dan lewat target" /> : null,
      action: <DownloadButton busy={busy === "overdue"} onClick={() => void downloadServer("overdue", "/api/findings/export-action-plans?overdue=1", `action-plan-overdue-${stamp}.csv`)} />,
    },
    {
      key: "pic",
      title: "Laporan per PIC",
      desc: "Kinerja tindak lanjut per PIC: total action plan, terverifikasi, overdue, dan persentase penyelesaian.",
      preview: data?.top_pic?.length ? (
        <PreviewList
          rows={(data.top_pic ?? []).slice(0, 5).map((p) => ({
            label: p.nama,
            value: `${p.verified}/${p.total} terverifikasi${p.overdue > 0 ? ` · ${p.overdue} overdue` : ""}`,
          }))}
        />
      ) : <PreviewEmpty />,
      action: (
        <DownloadButton
          busy={busy === "pic"}
          disabled={!data?.top_pic?.length}
          onClick={() => downloadLocal("pic", `laporan-per-pic-${stamp}.csv`,
            ["PIC", "Total Action Plan", "Terverifikasi", "Overdue", "Persentase Terverifikasi (%)"],
            (data?.top_pic ?? []).map((p) => [p.nama, p.total, p.verified, p.overdue, p.total > 0 ? Math.round((p.verified / p.total) * 100) : 0]))}
        />
      ),
    },
    {
      key: "area",
      title: "Laporan per Area (PT)",
      desc: "Distribusi temuan aktif berdasarkan nama PT/area.",
      preview: data?.per_area?.length ? (
        <PreviewList rows={(data.per_area ?? []).slice(0, 5).map((a) => ({ label: a.label, value: `${a.n} temuan` }))} />
      ) : <PreviewEmpty />,
      action: (
        <DownloadButton
          busy={busy === "area"}
          disabled={!data?.per_area?.length}
          onClick={() => downloadLocal("area", `laporan-per-area-${stamp}.csv`,
            ["Area (PT)", "Jumlah Temuan"],
            (data?.per_area ?? []).map((a) => [a.label, a.n]))}
        />
      ),
    },
    {
      key: "risiko",
      title: "Laporan Risiko",
      desc: "Distribusi temuan berdasarkan kategori risiko (tipe) dan level risiko (High/Medium/Low).",
      preview: data?.per_tipe_risiko?.length ? (
        <PreviewList rows={(data.per_tipe_risiko ?? []).slice(0, 5).map((a) => ({ label: a.label, value: `${a.n} temuan` }))} />
      ) : <PreviewEmpty />,
      action: (
        <DownloadButton
          busy={busy === "risiko"}
          disabled={!data?.per_tipe_risiko?.length && !data?.per_risk_level?.length}
          onClick={() => downloadLocal("risiko", `laporan-risiko-${stamp}.csv`,
            ["Kelompok", "Kategori", "Jumlah Temuan"],
            [
              ...(data?.per_tipe_risiko ?? []).map((a) => ["Kategori Risiko", a.label, a.n]),
              ...(data?.per_risk_level ?? []).map((a) => ["Level Risiko", a.label, a.n]),
            ])}
        />
      ),
    },
    {
      key: "cutoff",
      title: "Laporan Monthly Cut-off",
      desc: "Snapshot bulanan action plan (follow-up, dalam proses, terverifikasi) untuk seluruh periode yang terbentuk.",
      preview: data?.monthly_cutoff?.length ? (
        <PreviewList
          rows={[...(data.monthly_cutoff ?? [])].sort((a, b) => b.bulan.localeCompare(a.bulan)).slice(0, 5).map((m) => ({
            label: m.bulan,
            value: `${m.verified}/${m.total} terverifikasi`,
          }))}
        />
      ) : <PreviewEmpty text="Belum ada snapshot cut-off." />,
      action: (
        <DownloadButton
          busy={busy === "cutoff"}
          disabled={!data?.monthly_cutoff?.length}
          onClick={() => downloadLocal("cutoff", `laporan-cutoff-${stamp}.csv`,
            ["Bulan", "Total Action Plan", "Sudah Follow-up", "Belum Follow-up", "Dalam Proses", "Terverifikasi", "Persentase Terverifikasi (%)"],
            [...(data?.monthly_cutoff ?? [])]
              .sort((a, b) => a.bulan.localeCompare(b.bulan))
              .map((m) => [m.bulan, m.total, m.followed_up, m.not_followed_up, m.on_progress, m.verified, m.total > 0 ? Math.round((m.verified / m.total) * 100) : 0]))}
        />
      ),
    },
  ];

  return (
    <div className="space-y-6 animate-fadeIn">
      <p className="max-w-2xl text-sm leading-relaxed text-slate-400">
        Unduh laporan sesuai kebutuhan monitoring. Seluruh angka berasal dari data aktual
        {user.role === "PIC" ? " milik Anda" : ""}; format CSV dapat dibuka di Excel.
      </p>

      {error && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 px-5 py-4 text-sm text-red-200">
          <span>{error}</span>
          <button type="button" onClick={load} className="font-bold underline">Coba lagi</button>
        </div>
      )}

      {loading ? (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3" aria-busy="true" aria-label="Memuat data laporan">
          {[...Array(6)].map((_, i) => (
            <div key={i} className="h-44 animate-pulse rounded-2xl border border-white/10 bg-white/5" />
          ))}
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3">
          {cards.map((card) => (
            <section key={card.key} className="glass-panel flex flex-col rounded-2xl p-5 transition-all duration-200 hover:-translate-y-0.5 hover:border-teal-300/30">
              <h3 className="text-base font-bold text-white">{card.title}</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-400">{card.desc}</p>
              <div className="mt-4 flex-1">{card.preview}</div>
              <div className="mt-5 border-t border-white/[0.06] pt-4">{card.action}</div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

function DownloadButton({ busy, disabled, onClick }: { busy: boolean; disabled?: boolean; onClick: () => void }) {
  return (
    <button type="button" disabled={busy || disabled} onClick={onClick} className="btn-primary w-full px-4">
      <AppIcon name="upload" className="h-4 w-4 rotate-180" />
      {busy ? "Menyiapkan..." : "Unduh CSV"}
    </button>
  );
}

function PreviewStat({ label, value, sub }: { label: string; value: number; sub: string }) {
  return (
    <div>
      <div className="text-xs font-bold uppercase tracking-[0.14em] text-slate-400">{label}</div>
      <div className="mt-1 text-3xl font-bold tabular-nums text-white">{value}</div>
      <div className="mt-1 text-xs text-slate-400">{sub}</div>
    </div>
  );
}

function PreviewList({ rows }: { rows: { label: string; value: string }[] }) {
  return (
    <ul className="space-y-1.5">
      {rows.map((r) => (
        <li key={r.label} className="flex items-baseline justify-between gap-3 text-sm">
          <span className="min-w-0 truncate text-slate-300" title={r.label}>{r.label}</span>
          <span className="shrink-0 text-xs tabular-nums text-slate-400">{r.value}</span>
        </li>
      ))}
    </ul>
  );
}

function PreviewEmpty({ text = "Belum ada data." }: { text?: string }) {
  return <p className="text-sm text-slate-400">{text}</p>;
}
