import { useEffect, useState } from "react";
import { api, downloadFile } from "../lib/api";

type Summary = {
  database: { record_count: number; estimated_bytes: number };
  evidence: { file_count: number; tracked_bytes: number };
};

type Evidence = {
  id: string;
  file_name: string;
  content_type: string | null;
  size_bytes: number | null;
  created_at: string;
  finding_number: string | null;
  finding_title: string | null;
};

const pageSize = 25;

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes / 1024;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }
  return `${new Intl.NumberFormat("id-ID", { maximumFractionDigits: 1 }).format(value)} ${units[unitIndex]}`;
}

function safeFilename(filename: string): string {
  return filename.replace(/[\\/:*?"<>|]/g, "_").trim() || "evidence";
}

export default function BackupStorage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [evidence, setEvidence] = useState<Evidence[]>([]);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [downloading, setDownloading] = useState(false);
  const [downloadingEvidence, setDownloadingEvidence] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    api<{ data: Summary }>("/api/admin/backup/summary")
      .then((response) => setSummary(response.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat ringkasan"))
      .finally(() => setLoading(false));
  }, []);

  useEffect(() => {
    setLoading(true);
    api<{ data: Evidence[] }>("/api/admin/backup/evidence?page=" + page)
      .then((response) => setEvidence(response.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat daftar bukti"))
      .finally(() => setLoading(false));
  }, [page]);

  async function downloadDatabase() {
    setError(null);
    setDownloading(true);
    try {
      const date = new Date().toISOString().slice(0, 10);
      await downloadFile("/api/admin/backup/database.json", `ia-ds-database-backup-${date}.json`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengunduh backup database");
    } finally {
      setDownloading(false);
    }
  }

  async function downloadEvidence(file: Evidence) {
    setError(null);
    setDownloadingEvidence(file.id);
    try {
      await downloadFile(
        `/api/admin/backup/evidence/${encodeURIComponent(file.id)}`,
        safeFilename(file.file_name)
      );
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal mengunduh file bukti");
    } finally {
      setDownloadingEvidence(null);
    }
  }

  const pageCount = summary ? Math.max(1, Math.ceil(summary.evidence.file_count / pageSize)) : 1;

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h2 className="text-xl font-black tracking-wide text-white">Backup &amp; Storage</h2>
        <p className="mt-1 text-sm text-slate-400">
          Unduh salinan data IA-DS dan file bukti secara manual.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200">
          {error}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="glass-panel rounded-2xl p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-teal-300">Data D1</div>
          <div className="mt-3 text-2xl font-black text-white">
            {loading && !summary ? "Memuat…" : summary ? formatBytes(summary.database.estimated_bytes) : "—"}
          </div>
          <p className="mt-2 text-sm text-slate-400">
            Estimasi ukuran isi field database · {summary?.database.record_count.toLocaleString("id-ID") ?? "—"} record
          </p>
        </section>
        <section className="glass-panel rounded-2xl p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-teal-300">File bukti R2</div>
          <div className="mt-3 text-2xl font-black text-white">
            {loading && !summary ? "Memuat…" : summary ? formatBytes(summary.evidence.tracked_bytes) : "—"}
          </div>
          <p className="mt-2 text-sm text-slate-400">
            {summary?.evidence.file_count.toLocaleString("id-ID") ?? "—"} file tercatat di database
          </p>
        </section>
      </div>

      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-bold text-white">Backup database</h3>
            <p className="mt-1 text-sm text-slate-400">
              Mengunduh JSON berisi data temuan, tindak lanjut, pengguna, audit log, dan metadata lainnya.
            </p>
          </div>
          <button
            type="button"
            onClick={downloadDatabase}
            disabled={downloading}
            className="shrink-0 rounded-xl bg-teal-600 px-4 py-3 text-sm font-bold text-white transition-colors hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {downloading ? "Menyiapkan…" : "Unduh database JSON"}
          </button>
        </div>
        <p className="mt-3 text-xs leading-relaxed text-amber-200/80">
          Password hash dan catatan percobaan login tidak disertakan. File bukti R2 diunduh terpisah di bawah.
          Simpan hasil unduhan di perangkat atau penyimpanan lain yang aman, bukan hanya di bucket yang sama.
        </p>
      </section>

      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-white/10 bg-white/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-bold text-white">File bukti</h3>
            <p className="mt-1 text-xs text-slate-400">Unduh setiap file yang ingin disertakan dalam salinan R2.</p>
          </div>
          <div className="text-xs text-slate-400">
            Halaman {page} dari {pageCount}
          </div>
        </div>
        {loading ? (
          <div className="p-8 text-center text-slate-400">Memuat daftar file…</div>
        ) : evidence.length === 0 ? (
          <div className="p-8 text-center text-slate-400">Belum ada file bukti.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-black/20 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="p-4">File</th>
                  <th className="p-4">Temuan</th>
                  <th className="p-4">Ukuran</th>
                  <th className="p-4">Tanggal</th>
                  <th className="p-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {evidence.map((file) => (
                  <tr key={file.id} className="hover:bg-white/5">
                    <td className="max-w-64 break-words p-4 text-slate-200">{file.file_name}</td>
                    <td className="p-4 text-slate-400">
                      {file.finding_number ? `${file.finding_number} · ${file.finding_title ?? ""}` : "—"}
                    </td>
                    <td className="whitespace-nowrap p-4 text-slate-400">
                      {formatBytes(Number(file.size_bytes || 0))}
                    </td>
                    <td className="whitespace-nowrap p-4 text-slate-400">
                      {new Date(file.created_at).toLocaleDateString("id-ID")}
                    </td>
                    <td className="p-4 text-right">
                      <button
                        type="button"
                        onClick={() => downloadEvidence(file)}
                        disabled={downloadingEvidence !== null}
                        className="font-bold text-teal-300 hover:text-teal-200 disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {downloadingEvidence === file.id ? "Mengunduh…" : "Unduh"}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loading}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <button
            type="button"
            onClick={() => setPage((current) => Math.min(pageCount, current + 1))}
            disabled={page >= pageCount || loading}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </section>

      <aside className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-5 text-sm leading-relaxed text-amber-100/80">
        <h3 className="font-bold text-amber-200">Catatan kapasitas Cloudflare</h3>
        <p className="mt-2">
          Angka di atas adalah estimasi isi field D1 dan ukuran file bukti yang tercatat—bukan pemakaian disk atau
          persentase kuota Cloudflare. Indeks D1 dan file R2 yang tidak tercatat tidak dihitung, jadi halaman ini
          tidak dapat memastikan apakah akun hampir mencapai batas. Untuk pemakaian dan backup bawaan, periksa
          dashboard Cloudflare pada Workers &amp; Pages → D1 serta R2.
        </p>
      </aside>
    </div>
  );
}
