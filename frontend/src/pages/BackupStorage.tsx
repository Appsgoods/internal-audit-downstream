import { useEffect, useState } from "react";
import { api, downloadBlob, downloadFile } from "../lib/api";
import { createXlsx, type WorkbookSheet } from "../lib/xlsx";

type Summary = {
  findings: number;
  action_plans: number;
  evidence: { file_count: number; tracked_bytes: number };
};

type EvidenceIntegrity = {
  metadata_count: number;
  unique_metadata_key_count: number;
  duplicate_metadata_key_count: number;
  object_count: number;
  missing_object_count: number;
  orphaned_object_count: number;
  missing_object_samples: string[];
  orphaned_object_samples: string[];
  automatic_cleanup: false;
};

type Finding = {
  id: string;
  nomor: string;
  judul: string;
  nama_pt: string | null;
  status: string;
  created_at: string;
  archived_at: string | null;
  evidence_count: number;
  evidence_bytes: number;
};

type FindingExport = {
  findings: Array<Record<string, unknown>>;
  action_plans: Array<Record<string, unknown>>;
  comments: Array<Record<string, unknown>>;
  activities: Array<Record<string, unknown>>;
  monthly_snapshots: Array<Record<string, unknown>>;
  evidence: Array<Record<string, unknown>>;
};

type PageResponse = { data: Finding[]; page: number; total: number; total_pages: number };
const maxExportFindings = 50;
const pageSize = 50;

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

function dateSuffix(): string {
  return new Date().toISOString().slice(0, 10);
}

function sheetsForFindings(data: FindingExport): WorkbookSheet[] {
  return [
    { name: "Temuan", headers: [
      "ID Temuan", "Nomor Temuan", "Nomor Laporan", "Periode", "Nama PT", "Judul", "Deskripsi",
      "Faktor Penyebab", "Indikasi Risiko", "Rekomendasi", "Rencana Tindakan", "Tipe Risiko",
      "Nilai Temuan", "Prioritas", "Status", "Dibuat Oleh", "Dibuat Pada", "Diperbarui Pada",
      "Diarsipkan Pada",
    ], rows: data.findings },
    { name: "Tindak Lanjut", headers: [
      "Nomor Temuan", "ID Tindak Lanjut", "Tindak Lanjut", "Kategori", "PIC", "Email PIC",
      "Tanggal Target", "Status", "Catatan Verifikasi", "Dibuat Pada", "Diperbarui Pada",
      "Diarsipkan Pada",
    ], rows: data.action_plans },
    { name: "Komentar", headers: [
      "Nomor Temuan", "ID Tindak Lanjut", "Pengguna", "Role", "Komentar", "Dibuat Pada",
    ], rows: data.comments },
    { name: "Aktivitas", headers: [
      "Nomor Temuan", "ID Tindak Lanjut", "Pengguna", "Role", "Aktivitas", "Rincian", "Dibuat Pada",
    ], rows: data.activities },
    { name: "Snapshot Bulanan", headers: [
      "Periode Laporan", "Nomor Temuan", "Follow-up PIC", "Status Saat Snapshot", "Dalam Proses",
      "Aktivitas PIC Terakhir", "Diverifikasi Pada",
    ], rows: data.monthly_snapshots },
    { name: "Metadata Evidence", headers: [
      "Nomor Temuan", "ID Evidence", "Nama File", "Jenis File", "Ukuran (byte)", "Diunggah Pada",
    ], rows: data.evidence },
  ];
}

export default function BackupStorage() {
  const [summary, setSummary] = useState<Summary | null>(null);
  const [evidenceIntegrity, setEvidenceIntegrity] = useState<EvidenceIntegrity | null>(null);
  const [findings, setFindings] = useState<Finding[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [excelBackupIds, setExcelBackupIds] = useState<string[]>([]);
  const [excelBackupDownloaded, setExcelBackupDownloaded] = useState(false);
  const [zipBackupDownloaded, setZipBackupDownloaded] = useState(false);
  const [backupStored, setBackupStored] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingFindings, setLoadingFindings] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [checkingEvidence, setCheckingEvidence] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [refreshKey, setRefreshKey] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const hasBothBackups = excelBackupDownloaded && zipBackupDownloaded;

  useEffect(() => {
    setLoadingSummary(true);
    api<{ data: Summary }>("/api/admin/backup/summary")
      .then((response) => setSummary(response.data))
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat ringkasan backup"))
      .finally(() => setLoadingSummary(false));
  }, [refreshKey]);

  useEffect(() => {
    setLoadingFindings(true);
    api<PageResponse>(`/api/admin/backup/findings?page=${page}`)
      .then((response) => {
        setFindings(response.data);
        setTotal(response.total);
        setTotalPages(response.total_pages);
        if (response.page !== page) setPage(response.page);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat daftar temuan"))
      .finally(() => setLoadingFindings(false));
  }, [page, refreshKey]);

  function toggleFinding(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
    setError(null);
    setNotice(null);
  }

  async function downloadExcel() {
    setError(null);
    setNotice(null);
    setDownloadingExcel(true);
    setExcelBackupDownloaded(false);
    setExcelBackupIds([]);
    setBackupStored(false);
    try {
      const firstPage = await api<PageResponse>("/api/admin/backup/findings?page=1");
      const findingIds = firstPage.data.map((finding) => finding.id);
      for (let currentPage = 2; currentPage <= firstPage.total_pages; currentPage += 1) {
        const response = await api<PageResponse>(`/api/admin/backup/findings?page=${currentPage}`);
        findingIds.push(...response.data.map((finding) => finding.id));
      }

      const exported: FindingExport = {
        findings: [],
        action_plans: [],
        comments: [],
        activities: [],
        monthly_snapshots: [],
        evidence: [],
      };
      for (let offset = 0; offset < findingIds.length; offset += maxExportFindings) {
        const response = await api<{ data: FindingExport }>("/api/admin/backup/findings/export-data", {
          method: "POST",
          body: JSON.stringify({ finding_ids: findingIds.slice(offset, offset + maxExportFindings) }),
        });
        for (const key of Object.keys(exported) as Array<keyof FindingExport>) {
          exported[key].push(...response.data[key]);
        }
      }

      const workbook = createXlsx(sheetsForFindings(exported));
      const workbookBuffer = new ArrayBuffer(workbook.byteLength);
      new Uint8Array(workbookBuffer).set(workbook);
      const blob = new Blob([workbookBuffer], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      });
      downloadBlob(blob, `ia-ds-backup-temuan-${dateSuffix()}.xlsx`);
      setExcelBackupIds(findingIds);
      setExcelBackupDownloaded(true);
      setNotice(`Excel seluruh data berhasil dibuat (${findingIds.length} temuan). Simpan di luar Cloudflare.`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat Excel backup");
    } finally {
      setDownloadingExcel(false);
    }
  }

  async function downloadEvidenceZip() {
    setError(null);
    setNotice(null);
    setDownloadingZip(true);
    setZipBackupDownloaded(false);
    setBackupStored(false);
    try {
      await downloadFile(
        "/api/admin/backup/evidence.zip",
        `ia-ds-backup-evidence-${dateSuffix()}.zip`,
        {
          method: "POST",
          body: JSON.stringify({ all: true }),
        }
      );
      setZipBackupDownloaded(true);
      setNotice("ZIP seluruh evidence berhasil dibuat. Periksa dan simpan di luar Cloudflare sebelum menghapus data.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal membuat ZIP evidence");
    } finally {
      setDownloadingZip(false);
    }
  }

  async function checkEvidenceIntegrity() {
    setCheckingEvidence(true);
    setError(null);
    try {
      const response = await api<{ data: EvidenceIntegrity }>("/api/admin/backup/evidence-integrity");
      setEvidenceIntegrity(response.data);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memeriksa konsistensi evidence");
    } finally {
      setCheckingEvidence(false);
    }
  }

  async function purgeFinding(finding: Finding) {
    if (!hasBothBackups || !backupStored || !excelBackupIds.includes(finding.id)) {
      setError("Unduh Excel dan ZIP, lalu konfirmasi bahwa kedua backup sudah disimpan terlebih dahulu.");
      return;
    }
    if (!window.confirm(
      `Hapus permanen temuan ${finding.nomor}, semua tindak lanjut, komentar, snapshot terkait, dan object evidence R2 terkait? Data ini tidak bisa dipulihkan dari aplikasi.`
    )) return;

    const confirmNumber = window.prompt(`Ketik nomor temuan ${finding.nomor} untuk melanjutkan penghapusan permanen.`);
    if (confirmNumber === null) return;
    setError(null);
    setNotice(null);
    setDeletingId(finding.id);
    try {
      const response = await api<{ message: string; affected_snapshots: number }>(
        `/api/admin/backup/findings/${encodeURIComponent(finding.id)}`,
        {
          method: "DELETE",
          body: JSON.stringify({ backup_confirmed: true, confirm_number: confirmNumber }),
        }
      );
      setSelectedIds((current) => current.filter((id) => id !== finding.id));
      setNotice(`${response.message} ${response.affected_snapshots} snapshot bulanan diperbarui.`);
      setRefreshKey((current) => current + 1);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal menghapus temuan");
    } finally {
      setDeletingId(null);
    }
  }

  return (
    <div className="space-y-6 animate-fadeIn">
      <div>
        <h2 className="text-xl font-black tracking-wide text-white">Backup &amp; Storage</h2>
        <p className="mt-1 text-sm text-slate-400">
          Buat Excel temuan dan ZIP evidence untuk disimpan sebelum membersihkan data Cloudflare.
        </p>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200">
          {error}
        </div>
      )}
      {notice && (
        <div role="status" className="rounded-xl border border-teal-500/30 bg-teal-500/10 p-4 text-teal-100">
          {notice}
        </div>
      )}

      <div className="grid gap-4 md:grid-cols-2">
        <section className="glass-panel rounded-2xl p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-teal-300">Data yang tersimpan</div>
          <div className="mt-3 text-2xl font-black text-white">
            {loadingSummary && !summary ? "Memuat…" : summary ? `${summary.findings.toLocaleString("id-ID")} temuan` : "—"}
          </div>
          <p className="mt-2 text-sm text-slate-400">
            {summary?.action_plans.toLocaleString("id-ID") ?? "—"} tindak lanjut tercatat
          </p>
        </section>
        <section className="glass-panel rounded-2xl p-5">
          <div className="text-xs font-bold uppercase tracking-wider text-teal-300">File evidence R2</div>
          <div className="mt-3 text-2xl font-black text-white">
            {loadingSummary && !summary ? "Memuat…" : summary ? formatBytes(summary.evidence.tracked_bytes) : "—"}
          </div>
          <p className="mt-2 text-sm text-slate-400">
            {summary?.evidence.file_count.toLocaleString("id-ID") ?? "—"} file tercatat di database; ZIP juga
            memasukkan object R2 tanpa metadata.
          </p>
        </section>
      </div>

      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-bold text-white">Konsistensi D1 dan R2</h3>
            <p className="mt-1 text-xs text-slate-400">Pemeriksaan baca-saja untuk metadata evidence yang kehilangan file dan object tanpa metadata. Tidak ada file yang dihapus.</p>
          </div>
          <button
            type="button"
            onClick={() => void checkEvidenceIntegrity()}
            disabled={checkingEvidence}
            className="rounded-xl border border-teal-400/40 px-4 py-2.5 text-sm font-bold text-teal-200 hover:bg-teal-400/10 disabled:opacity-50"
          >
            {checkingEvidence ? "Memeriksa…" : "Periksa konsistensi"}
          </button>
        </div>
        {evidenceIntegrity && (
          <div className={`mt-4 rounded-xl border p-4 text-sm ${
            evidenceIntegrity.missing_object_count || evidenceIntegrity.orphaned_object_count || evidenceIntegrity.duplicate_metadata_key_count
              ? "border-amber-400/20 bg-amber-400/5 text-amber-100"
              : "border-emerald-400/20 bg-emerald-400/5 text-emerald-100"
          }`}>
            <p>
              D1: {evidenceIntegrity.metadata_count} metadata · R2: {evidenceIntegrity.object_count} file ·
              {" "}{evidenceIntegrity.missing_object_count} metadata tanpa file ·
              {" "}{evidenceIntegrity.orphaned_object_count} file tanpa metadata ·
              {" "}{evidenceIntegrity.duplicate_metadata_key_count} metadata duplikat.
            </p>
            {(evidenceIntegrity.missing_object_samples.length > 0 || evidenceIntegrity.orphaned_object_samples.length > 0) && (
              <ul className="mt-3 space-y-1 break-all text-xs">
                {evidenceIntegrity.missing_object_samples.map((key) => <li key={`missing-${key}`}>Tidak ditemukan di R2: {key}</li>)}
                {evidenceIntegrity.orphaned_object_samples.map((key) => <li key={`orphan-${key}`}>Tanpa metadata D1: {key}</li>)}
              </ul>
            )}
          </div>
        )}
      </section>

      <section className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col gap-4">
          <div>
            <h3 className="font-bold text-white">1. Buat backup seluruh data</h3>
            <p className="mt-1 text-sm text-slate-400">
              Excel memuat semua temuan dan data terkait. ZIP berisi semua file evidence yang tersimpan di R2.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={downloadExcel}
              disabled={downloadingExcel || downloadingZip || loadingFindings}
              className="rounded-xl bg-teal-600 px-4 py-2.5 text-sm font-bold text-white hover:bg-teal-500 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {downloadingExcel ? "Membuat Excel seluruh temuan…" : "Unduh Excel Semua Temuan"}
            </button>
            <button
              type="button"
              onClick={downloadEvidenceZip}
              disabled={downloadingExcel || downloadingZip}
              className="rounded-xl border border-teal-400/40 px-4 py-2.5 text-sm font-bold text-teal-200 hover:bg-teal-400/10 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {downloadingZip ? "Membuat ZIP semua evidence…" : "Unduh ZIP Semua Evidence"}
            </button>
          </div>
          <div className="text-xs text-slate-400">
            Backup siap: Excel {excelBackupDownloaded ? "✓" : "—"} · ZIP {zipBackupDownloaded ? "✓" : "—"}
          </div>
          <label className="flex items-start gap-3 rounded-xl border border-amber-400/20 bg-amber-400/5 p-4 text-sm text-amber-100/90">
            <input
              type="checkbox"
              checked={backupStored}
              onChange={(event) => setBackupStored(event.target.checked)}
              disabled={!hasBothBackups}
              className="mt-0.5 h-4 w-4 accent-teal-500"
            />
            <span>
              Saya sudah mengunduh dan memeriksa Excel serta ZIP, lalu menyimpan keduanya di perangkat atau penyimpanan
              aman di luar Cloudflare. File tidak disimpan otomatis di aplikasi.
            </span>
          </label>
        </div>
      </section>

      <section className="glass-panel overflow-hidden rounded-2xl">
        <div className="flex flex-col gap-3 border-b border-white/10 bg-white/5 p-5 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="font-bold text-white">Temuan yang dapat dibersihkan</h3>
            <p className="mt-1 text-xs text-slate-400">
              Pilih satu atau beberapa temuan untuk dihapus. Penghapusan dilakukan satu per satu dan menghapus file R2 terkait.
            </p>
          </div>
          <div className="text-xs text-slate-400">
            Halaman {page} dari {totalPages} · {total.toLocaleString("id-ID")} temuan
          </div>
        </div>
        {loadingFindings ? (
          <div className="p-8 text-center text-slate-400">Memuat daftar temuan…</div>
        ) : findings.length === 0 ? (
          <div className="p-8 text-center text-slate-400">Belum ada data temuan.</div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="border-b border-white/10 bg-black/20 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="p-4" aria-label="Pilih" />
                  <th className="p-4">Temuan</th>
                  <th className="p-4">Status</th>
                  <th className="p-4">Evidence</th>
                  <th className="p-4 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {findings.map((finding) => {
                  const backedUp = hasBothBackups && excelBackupIds.includes(finding.id);
                  return (
                    <tr key={finding.id} className="hover:bg-white/5">
                      <td className="p-4">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(finding.id)}
                          onChange={() => toggleFinding(finding.id)}
                          aria-label={`Pilih temuan ${finding.nomor}`}
                          className="h-4 w-4 accent-teal-500"
                        />
                      </td>
                      <td className="min-w-64 p-4">
                        <div className="font-bold text-slate-200">{finding.nomor}</div>
                        <div className="mt-1 text-slate-300">{finding.judul}</div>
                        <div className="mt-1 text-xs text-slate-500">{finding.nama_pt || "—"}</div>
                        {finding.archived_at && (
                          <span className="mt-2 inline-block rounded-full border border-amber-400/20 bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-200">
                            Diarsipkan
                          </span>
                        )}
                      </td>
                      <td className="whitespace-nowrap p-4 text-slate-300">{finding.status}</td>
                      <td className="whitespace-nowrap p-4 text-slate-400">
                        {finding.evidence_count} file · {formatBytes(Number(finding.evidence_bytes || 0))}
                      </td>
                      <td className="p-4 text-right">
                        {selectedIds.includes(finding.id) && backedUp ? (
                          <button
                            type="button"
                            onClick={() => purgeFinding(finding)}
                            disabled={!backupStored || deletingId !== null}
                            className="whitespace-nowrap font-bold text-red-300 hover:text-red-200 disabled:cursor-not-allowed disabled:opacity-40"
                          >
                            {deletingId === finding.id ? "Menghapus…" : "Hapus permanen"}
                          </button>
                        ) : (
                          <span className="whitespace-nowrap text-xs text-slate-500">
                            {selectedIds.includes(finding.id) ? "Backup dulu" : "Pilih temuan"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setPage((current) => Math.max(1, current - 1))}
            disabled={page <= 1 || loadingFindings}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <button
            type="button"
            onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
            disabled={page >= totalPages || loadingFindings}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Berikutnya
          </button>
        </div>
      </section>

      <aside className="rounded-2xl border border-amber-400/20 bg-amber-400/5 p-5 text-sm leading-relaxed text-amber-100/80">
        <h3 className="font-bold text-amber-200">Penting untuk Free Tier</h3>
        <p className="mt-2">
          Menghapus temuan menghapus tindak lanjut, komentar, aktivitas, detail snapshot bulanan terkait, metadata
          evidence D1, dan file evidence R2. Ringkasan snapshot bulanan dihitung ulang; koreksi dan audit log tetap
          disimpan. Ini permanen dan tidak dapat dibatalkan. Ekspor bukan fitur restore otomatis.
        </p>
        <p className="mt-2">
          Penghapusan R2 mengurangi file yang tersimpan, tetapi penghapusan data D1 tidak menjamin ukuran fisik database
          langsung mengecil atau kuota Cloudflare “reset”. Pantau penggunaan aktual di dashboard Cloudflare sebelum
          mengandalkan penghapusan sebagai cara memperpanjang Free Tier.
        </p>
      </aside>
    </div>
  );
}
