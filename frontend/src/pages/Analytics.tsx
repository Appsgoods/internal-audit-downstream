import { useCallback, useEffect, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { isReadOnly } from "../lib/roles";
import { readFirstSheetRows, saveTemplateWorkbook } from "../lib/findingsImport";
import type { User } from "../types";
import EmptyState from "../components/EmptyState";

type AnalyticsFlag = { row: number; label: string; reasons: string[]; data: Record<string, string> };
type AnalyticsResult = {
  id?: string;
  dataset_type: string;
  total_rows: number;
  threshold: number;
  flagged: AnalyticsFlag[];
};
type ImportSummary = {
  id: string;
  filename: string;
  dataset_type: string;
  total_rows: number;
  flagged_count: number;
  created_at: string;
  created_by_nama?: string | null;
};
type PicOption = { id: string; nama: string; departemen?: string | null };

const DATASET_LABELS: Record<string, string> = {
  lembur: "Lembur Karyawan",
  ar_overdue: "Piutang (AR) Jatuh Tempo",
  selisih_persediaan: "Selisih Persediaan",
  sales_anomali: "Penjualan Tidak Wajar",
  outlier_umum: "Outlier Umum",
  tidak_dikenali: "Tidak Dikenali",
};

const TEMPLATE_TYPES = ["lembur", "ar_overdue", "selisih_persediaan", "sales_anomali"] as const;

/**
 * Data Analytics sederhana: unggah Excel/CSV (lembur, AR, persediaan, sales),
 * baris janggal ditandai dengan alasannya, dan tiap flag bisa diubah menjadi
 * temuan audit nyata lewat satu klik.
 */
export default function Analytics({ user }: { user: User }) {
  const canEdit = (user.role === "Admin" || user.role === "Auditor") && !isReadOnly(user);
  const [file, setFile] = useState<File | null>(null);
  const [threshold, setThreshold] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<AnalyticsResult | null>(null);
  const [importId, setImportId] = useState<string | null>(null);
  const [history, setHistory] = useState<ImportSummary[]>([]);
  const [pics, setPics] = useState<PicOption[]>([]);
  const [findingPic, setFindingPic] = useState("");
  const [findingTarget, setFindingTarget] = useState(() => new Date(Date.now() + 30 * 86400000).toISOString().slice(0, 10));
  const [createdFlags, setCreatedFlags] = useState<Set<number>>(new Set());
  const [creatingIndex, setCreatingIndex] = useState<number | null>(null);
  const [downloadingType, setDownloadingType] = useState<string | null>(null);

  async function downloadTemplate(type: string) {
    if (downloadingType) return;
    setDownloadingType(type);
    try {
      const res = await api<{ data: { filename: string; rows: string[][]; guide: string[][] } }>(
        `/api/analytics/template?type=${encodeURIComponent(type)}`
      );
      await saveTemplateWorkbook(res.data.rows, res.data.guide, res.data.filename);
      notify.success(`Template ${DATASET_LABELS[type] || type} berhasil diunduh`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunduh template");
    } finally {
      setDownloadingType(null);
    }
  }

  const loadHistory = useCallback(async () => {
    try {
      const res = await api<{ data: ImportSummary[] }>("/api/analytics/imports");
      setHistory(res.data || []);
    } catch {
      setHistory([]);
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    api<{ data: PicOption[] }>("/api/findings/pics").then((r) => setPics(r.data || [])).catch(() => undefined);
  }, [loadHistory]);

  async function analyze() {
    if (!file || busy) return;
    setBusy(true);
    try {
      // Parsing Excel/CSV di browser; Worker hanya menerima baris JSON.
      const { rows, sheetName } = await readFirstSheetRows(new Uint8Array(await file.arrayBuffer()), file.name);
      const res = await api<AnalyticsResult & { message?: string }>("/api/analytics/import", {
        method: "POST",
        body: JSON.stringify({
          rows,
          file_name: file.name,
          sheet_name: sheetName,
          threshold: threshold.trim() || undefined,
        }),
      });
      setResult(res);
      setImportId(res.id ?? null);
      setCreatedFlags(new Set());
      notify.success(res.message || `Analisis selesai: ${res.flagged?.length ?? 0} red flag`);
      void loadHistory();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menganalisis berkas");
    } finally {
      setBusy(false);
    }
  }

  async function openImport(id: string) {
    try {
      const res = await api<{ data: { result: AnalyticsResult | null } }>(`/api/analytics/imports/${id}`);
      if (res.data?.result) {
        setResult(res.data.result);
        setImportId(id);
        setCreatedFlags(new Set());
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka hasil analitik");
    }
  }

  async function createFinding(flagIndex: number) {
    if (!importId || creatingIndex !== null) return;
    if (!findingPic || !findingTarget) {
      notify.error("Pilih PIC dan target tanggal terlebih dahulu");
      return;
    }
    setCreatingIndex(flagIndex);
    try {
      await api(`/api/analytics/imports/${importId}/flags/${flagIndex}/finding`, {
        method: "POST",
        body: JSON.stringify({ pic_id: findingPic, target_tanggal: findingTarget, prioritas: "Sedang" }),
      });
      notify.success("Red flag berhasil dibuat menjadi temuan audit");
      setCreatedFlags((prev) => new Set(prev).add(flagIndex));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat temuan dari red flag");
    } finally {
      setCreatingIndex(null);
    }
  }

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Analitik Red Flag tersedia untuk Admin, Auditor, dan Manajemen (read-only)." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel rounded-xl p-5">
        <h2 className="text-slate-900 font-bold">Analitik Red Flag</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Unggah Excel/CSV, baris yang janggal ditandai beserta alasannya: jam lembur berlebih, piutang jatuh tempo yang belum terbayar,
          selisih stok sistem vs fisik, serta nilai penjualan outlier. Jenis data terdeteksi otomatis dari nama kolom
          (contoh kolom: <em>jam lembur</em>, <em>jatuh tempo + sisa piutang</em>, <em>stok sistem/fisik atau selisih</em>, <em>penjualan + nilai</em>).
        </p>

        <div className="mt-4 rounded-xl border border-teal-700/20 bg-teal-50/40 p-4">
          <h3 className="text-sm font-bold text-slate-800">Unduh Template Excel</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Template berisi header kolom yang dikenali aplikasi, contoh baris yang memicu red flag, dan sheet
            Petunjuk. Isi dengan data asli (atau ganti baris contoh) lalu unggah di bawah.
          </p>
          <div className="mt-3 flex flex-wrap gap-2">
            {TEMPLATE_TYPES.map((type) => (
              <button
                key={type}
                type="button"
                className="btn-secondary px-3"
                disabled={downloadingType !== null}
                onClick={() => void downloadTemplate(type)}
              >
                {downloadingType === type ? "Mengunduh…" : `Template ${DATASET_LABELS[type]}`}
              </button>
            ))}
          </div>
        </div>

        {canEdit ? (
          <div className="mt-4 grid gap-3 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-4 sm:grid-cols-[minmax(0,1fr)_160px_auto] sm:items-end">
            <div>
              <label htmlFor="analytics-file" className="field-label">Berkas Excel/CSV</label>
              <input
                id="analytics-file"
                type="file"
                accept=".xlsx,.csv"
                className="field"
                onChange={(e) => {
                  const picked = e.target.files?.[0] || null;
                  e.target.value = "";
                  setFile(picked);
                }}
              />
              {file && <p className="mt-1 text-xs font-semibold text-slate-600">Terpilih: {file.name}</p>}
            </div>
            <div>
              <label htmlFor="analytics-threshold" className="field-label">Ambang (opsional)</label>
              <input id="analytics-threshold" className="field" type="number" step="any" min="0" value={threshold} onChange={(e) => setThreshold(e.target.value)} placeholder="Otomatis" />
              <p className="mt-1 text-[11px] text-slate-500">Jam lembur / umur / selisih minimum / kelipatan outlier — kosongkan untuk bawaan per jenis.</p>
            </div>
            <button type="button" className="btn-primary px-4" disabled={!file || busy} onClick={() => void analyze()}>
              {busy ? "Menganalisis…" : "Analisis Red Flag"}
            </button>
          </div>
        ) : (
          <p className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">Mode read-only Manajemen: Anda dapat melihat hasil analitik, tetapi tidak dapat mengimpor atau membuat temuan.</p>
        )}

        {result && (
          <div className="mt-5">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full border border-teal-200 bg-teal-50 px-3 py-1 text-xs font-bold text-teal-800">
                Jenis data: {DATASET_LABELS[result.dataset_type] || result.dataset_type}
              </span>
              <span className="rounded-full border border-slate-300 bg-slate-100 px-3 py-1 text-xs font-bold text-slate-700">{result.total_rows} baris data</span>
              <span className={`rounded-full border px-3 py-1 text-xs font-bold ${result.flagged.length ? "border-red-200 bg-red-50 text-red-800" : "border-emerald-200 bg-emerald-50 text-emerald-800"}`}>
                {result.flagged.length} red flag
              </span>
              {result.threshold > 0 && <span className="text-xs text-slate-500">Ambang terpakai: {result.threshold}</span>}
            </div>

            {result.flagged.length === 0 ? (
              <p className="mt-4 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-900">Tidak ditemukan baris janggal pada berkas ini dengan ambang tersebut.</p>
            ) : (
              <>
                {canEdit && (
                  <div className="mt-4 flex flex-wrap items-end gap-3 rounded-xl border border-dashed border-teal-700/30 bg-teal-50/50 p-3">
                    <div className="min-w-[200px]">
                      <label htmlFor="flag-pic" className="field-label">PIC untuk temuan dari flag</label>
                      <select id="flag-pic" className="field select-chevron" value={findingPic} onChange={(e) => setFindingPic(e.target.value)}>
                        <option value="">Pilih PIC…</option>
                        {pics.map((p) => <option key={p.id} value={p.id}>{p.nama}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="flag-target" className="field-label">Target Tanggal</label>
                      <input id="flag-target" className="field" type="date" value={findingTarget} onChange={(e) => setFindingTarget(e.target.value)} />
                    </div>
                  </div>
                )}
                <div className="mt-3 overflow-x-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                      <tr><th scope="col" className="th">Baris</th><th scope="col" className="th">Label</th><th scope="col" className="th">Alasan Red Flag</th><th scope="col" className="th">Data</th>{canEdit && <th scope="col" className="th text-right">Aksi</th>}</tr>
                    </thead>
                    <tbody className="divide-y divide-slate-900/10">
                      {result.flagged.map((flag, idx) => (
                        <tr key={`${flag.row}-${idx}`} className="hover:bg-slate-900/5">
                          <td className="whitespace-nowrap px-4 py-2.5 tabular-nums text-slate-500">{flag.row}</td>
                          <td className="max-w-[200px] px-4 py-2.5 font-medium text-slate-800" title={flag.label}>{flag.label}</td>
                          <td className="px-4 py-2.5 text-slate-700">{flag.reasons.join("; ")}</td>
                          <td className="max-w-[260px] truncate px-4 py-2.5 text-xs text-slate-500" title={Object.entries(flag.data).map(([k, v]) => `${k}: ${v}`).join("; ")}>{Object.entries(flag.data).slice(0, 4).map(([k, v]) => `${k}: ${v}`).join("; ")}</td>
                          {canEdit && (
                            <td className="whitespace-nowrap px-4 py-2.5 text-right">
                              {createdFlags.has(idx) ? (
                                <span className="text-xs font-bold text-emerald-700">Sudah jadi temuan</span>
                              ) : (
                                <button type="button" className="btn-primary px-3" disabled={creatingIndex !== null} onClick={() => void createFinding(idx)}>
                                  {creatingIndex === idx ? "Membuat…" : "Jadikan Temuan"}
                                </button>
                              )}
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </>
            )}
          </div>
        )}
      </section>

      <section className="glass-panel rounded-xl p-5">
        <h3 className="text-slate-900 font-bold">Riwayat Import Analitik</h3>
        {history.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500">Belum ada import analitik.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr><th scope="col" className="th">Berkas</th><th scope="col" className="th">Jenis</th><th scope="col" className="th">Baris</th><th scope="col" className="th">Red Flag</th><th scope="col" className="th">Oleh</th><th scope="col" className="th text-right">Aksi</th></tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {history.map((h) => (
                  <tr key={h.id} className="hover:bg-slate-900/5">
                    <td className="max-w-[240px] truncate px-4 py-2.5 text-slate-800" title={h.filename}>{h.filename}</td>
                    <td className="px-4 py-2.5 text-slate-600">{DATASET_LABELS[h.dataset_type] || h.dataset_type}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-600">{h.total_rows}</td>
                    <td className="px-4 py-2.5 tabular-nums font-bold text-red-700">{h.flagged_count}</td>
                    <td className="px-4 py-2.5 text-slate-600">{h.created_by_nama || "-"}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]" onClick={() => void openImport(h.id)}>
                        Lihat Hasil
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
