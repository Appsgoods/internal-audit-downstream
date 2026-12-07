import { useEffect, useState, type FormEvent } from "react";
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
  judul: string;
  nama_pt: string | null;
  status: string;
  created_at: string;
  archived_at: string | null;
  evidence_count: number;
  evidence_bytes: number;
};

type DeletableEvidence = {
  id: string;
  file_name: string;
  size_bytes: number;
  created_at: string;
  finding_title: string;
  finding_number: string;
  action_plan_status: string;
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
  const [evidence, setEvidence] = useState<DeletableEvidence[]>([]);
  const [evidencePage, setEvidencePage] = useState(1);
  const [evidenceTotal, setEvidenceTotal] = useState(0);
  const [evidenceTotalPages, setEvidenceTotalPages] = useState(1);
  const [evidenceQuery, setEvidenceQuery] = useState("");
  const [appliedEvidenceQuery, setAppliedEvidenceQuery] = useState("");
  const [selectedEvidenceIds, setSelectedEvidenceIds] = useState<string[]>([]);
  const [excelBackupIds, setExcelBackupIds] = useState<string[]>([]);
  const [excelBackupDownloaded, setExcelBackupDownloaded] = useState(false);
  const [zipBackupDownloaded, setZipBackupDownloaded] = useState(false);
  const [backupStored, setBackupStored] = useState(false);
  const [loadingSummary, setLoadingSummary] = useState(true);
  const [loadingFindings, setLoadingFindings] = useState(true);
  const [loadingEvidence, setLoadingEvidence] = useState(true);
  const [downloadingExcel, setDownloadingExcel] = useState(false);
  const [downloadingZip, setDownloadingZip] = useState(false);
  const [checkingEvidence, setCheckingEvidence] = useState(false);
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [deletingEvidence, setDeletingEvidence] = useState(false);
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

  useEffect(() => {
    setLoadingEvidence(true);
    const params = new URLSearchParams({ page: String(evidencePage) });
    if (appliedEvidenceQuery) params.set("q", appliedEvidenceQuery);
    api<{ data: DeletableEvidence[]; page: number; total: number; total_pages: number }>(
      `/api/admin/backup/evidence?${params}`
    )
      .then((response) => {
        setEvidence(response.data);
        setEvidenceTotal(response.total);
        setEvidenceTotalPages(response.total_pages);
        if (response.page !== evidencePage) setEvidencePage(response.page);
      })
      .catch((e) => setError(e instanceof Error ? e.message : "Gagal memuat daftar evidence"))
      .finally(() => setLoadingEvidence(false));
  }, [evidencePage, appliedEvidenceQuery, refreshKey]);

  function toggleFinding(id: string) {
    setSelectedIds((current) =>
      current.includes(id) ? current.filter((item) => item !== id) : [...current, id]
    );
    setError(null);
    setNotice(null);
  }

  function toggleEvidence(id: string) {
    if (selectedEvidenceIds.includes(id)) {
      setSelectedEvidenceIds((current) => current.filter((item) => item !== id));
    } else if (selectedEvidenceIds.length >= 20) {
      setError("Pilih maksimal 20 file evidence untuk satu kali penghapusan.");
      return;
    } else {
      setSelectedEvidenceIds((current) => [...current, id]);
    }
    setNotice(null);
  }

  function toggleCurrentPageEvidence(checked: boolean) {
    const currentIds = evidence.map((item) => item.id);
    if (!checked) {
      setSelectedEvidenceIds((current) => current.filter((id) => !currentIds.includes(id)));
      return;
    }
    const notSelected = currentIds.filter((id) => !selectedEvidenceIds.includes(id));
    const availableSlots = 20 - selectedEvidenceIds.length;
    if (notSelected.length > availableSlots) {
      setError("Maksimal 20 file evidence dapat dipilih. Sebagian file halaman ini tidak dipilih.");
    }
    setSelectedEvidenceIds((current) => [...current, ...notSelected.slice(0, availableSlots)]);
  }

  function searchEvidence(event: FormEvent) {
    event.preventDefault();
    setEvidencePage(1);
    setAppliedEvidenceQuery(evidenceQuery.trim());
  }

  async function deleteSelectedEvidence() {
    if (selectedEvidenceIds.length === 0) return;
    if (!hasBothBackups || !backupStored) {
      setError("Unduh dan simpan backup Excel serta ZIP sebelum menghapus evidence.");
      return;
    }

    const reason = window.prompt("Alasan penghapusan evidence terpilih (10–1.000 karakter):");
    if (reason === null) return;
    if (reason.trim().length < 10 || reason.trim().length > 1000) {
      setError("Alasan penghapusan wajib 10–1.000 karakter.");
      return;
    }
    if (!window.confirm(
      `Hapus permanen ${selectedEvidenceIds.length} file evidence terpilih dari R2 dan metadata D1? Tindakan ini tidak dapat dibatalkan.`
    )) return;

    setDeletingEvidence(true);
    setError(null);
    setNotice(null);
    const deletedIds: string[] = [];
    const failures: string[] = [];
    for (const id of selectedEvidenceIds) {
      try {
        await api(`/api/evidence/${encodeURIComponent(id)}`, {
          method: "DELETE",
          body: JSON.stringify({ reason: reason.trim() }),
        });
        deletedIds.push(id);
      } catch (e) {
        failures.push(e instanceof Error ? e.message : "Gagal menghapus evidence");
      }
    }
    setSelectedEvidenceIds((current) => current.filter((id) => !deletedIds.includes(id)));
    setDeletingEvidence(false);
    setRefreshKey((current) => current + 1);
    if (failures.length > 0) {
      setError(`${deletedIds.length} file berhasil dihapus; ${failures.length} gagal. ${failures[0]}`);
    } else {
      setNotice(`${deletedIds.length} file evidence berhasil dihapus dari Cloudflare.`);
    }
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
      `Hapus permanen temuan "${finding.judul}", semua tindak lanjut, komentar, snapshot terkait, dan object evidence R2 terkait? Data ini tidak bisa dipulihkan dari aplikasi.`
    )) return;

    const confirmTitle = window.prompt(`Ketik judul temuan berikut untuk melanjutkan penghapusan permanen:\n${finding.judul}`);
    if (confirmTitle === null) return;
    setError(null);
    setNotice(null);
    setDeletingId(finding.id);
    try {
      const response = await api<{ message: string; affected_snapshots: number }>(
        `/api/admin/backup/findings/${encodeURIComponent(finding.id)}`,
        {
          method: "DELETE",
          body: JSON.stringify({ backup_confirmed: true, confirm_title: confirmTitle }),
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
        <div className="border-b border-white/10 bg-white/5 p-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
            <div>
              <h3 className="font-bold text-white">Hapus evidence secara massal</h3>
              <p className="mt-1 max-w-3xl text-xs leading-5 text-slate-400">
                Pilih maksimal 20 file per proses. Hanya evidence pada temuan aktif dan tindak lanjut yang belum dikirim
                untuk verifikasi yang dapat dihapus. Evidence terverifikasi/menunggu verifikasi dan object R2 tanpa
                metadata tidak termasuk.
              </p>
            </div>
            <div className="flex shrink-0 flex-wrap items-center gap-3">
              <span className="text-xs text-slate-400">{selectedEvidenceIds.length}/20 dipilih</span>
              <button
                type="button"
                onClick={() => void deleteSelectedEvidence()}
                disabled={selectedEvidenceIds.length === 0 || deletingEvidence || !backupStored}
                className="rounded-xl border border-red-400/30 bg-red-400/10 px-4 py-2.5 text-sm font-bold text-red-200 hover:bg-red-400/20 disabled:cursor-not-allowed disabled:opacity-40"
              >
                {deletingEvidence ? "Menghapus evidence…" : `Hapus ${selectedEvidenceIds.length || ""} file terpilih`}
              </button>
            </div>
          </div>
          <form onSubmit={searchEvidence} className="mt-4 flex flex-col gap-2 sm:flex-row">
            <input
              type="search"
              value={evidenceQuery}
              maxLength={200}
              onChange={(event) => setEvidenceQuery(event.target.value)}
              placeholder="Cari nama temuan, nomor, atau file..."
              aria-label="Cari evidence untuk dihapus"
              className="flex-1 rounded-xl border border-white/10 bg-black/30 px-4 py-2.5 text-sm text-white placeholder-slate-500 focus:border-teal-400 focus:outline-none"
            />
            <button type="submit" className="rounded-xl border border-white/10 px-5 py-2.5 text-sm font-bold text-slate-200 hover:bg-white/10">
              Cari evidence
            </button>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            Untuk menghapus, unduh dan simpan backup Excel serta ZIP di atas terlebih dahulu. Setiap file diproses satu per satu;
            jika sebagian gagal, hasil yang berhasil tetap tercatat.
          </p>
        </div>
        {loadingEvidence ? (
          <div className="p-8 text-center text-slate-400">Memuat daftar evidence…</div>
        ) : evidence.length === 0 ? (
          <div className="p-8 text-center text-slate-400">
            {appliedEvidenceQuery ? "Tidak ada evidence yang cocok dan dapat dihapus." : "Tidak ada evidence aktif yang dapat dihapus."}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[780px] text-left text-sm">
              <thead className="border-b border-white/10 bg-black/20 text-xs uppercase tracking-wider text-slate-400">
                <tr>
                  <th className="p-4">
                    <input
                      type="checkbox"
                      checked={evidence.length > 0 && evidence.every((item) => selectedEvidenceIds.includes(item.id))}
                      onChange={(event) => toggleCurrentPageEvidence(event.target.checked)}
                      aria-label="Pilih semua evidence pada halaman ini"
                      className="h-4 w-4 accent-teal-500"
                    />
                  </th>
                  <th className="p-4">Evidence</th>
                  <th className="p-4">Temuan</th>
                  <th className="p-4">Status tindak lanjut</th>
                  <th className="p-4 text-right">Ukuran</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/5">
                {evidence.map((item) => (
                  <tr key={item.id} className="hover:bg-white/5">
                    <td className="p-4">
                      <input
                        type="checkbox"
                        checked={selectedEvidenceIds.includes(item.id)}
                        onChange={() => toggleEvidence(item.id)}
                        aria-label={`Pilih evidence ${item.file_name} pada temuan ${item.finding_title}`}
                        className="h-4 w-4 accent-teal-500"
                      />
                    </td>
                    <td className="max-w-64 break-all p-4 text-slate-200">
                      <div>{item.file_name}</div>
                      <div className="mt-1 text-[10px] text-slate-500">{new Date(item.created_at).toLocaleString("id-ID")}</div>
                    </td>
                    <td className="p-4">
                      <div className="font-semibold text-slate-100">{item.finding_title}</div>
                      <div className="mt-1 text-xs text-slate-500">{item.finding_number}</div>
                    </td>
                    <td className="whitespace-nowrap p-4 text-slate-300">{item.action_plan_status}</td>
                    <td className="whitespace-nowrap p-4 text-right text-slate-400">{formatBytes(Number(item.size_bytes || 0))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        <div className="flex items-center justify-between border-t border-white/10 p-4">
          <button
            type="button"
            onClick={() => setEvidencePage((current) => Math.max(1, current - 1))}
            disabled={evidencePage <= 1 || loadingEvidence}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Sebelumnya
          </button>
          <span className="text-xs text-slate-400">
            {evidenceTotal.toLocaleString("id-ID")} file · Halaman {evidencePage} dari {evidenceTotalPages}
          </span>
          <button
            type="button"
            onClick={() => setEvidencePage((current) => Math.min(evidenceTotalPages, current + 1))}
            disabled={evidencePage >= evidenceTotalPages || loadingEvidence}
            className="rounded-lg border border-white/10 px-3 py-2 text-xs font-bold text-slate-300 disabled:opacity-40"
          >
            Berikutnya
          </button>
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
                          aria-label={`Pilih temuan ${finding.judul}`}
                          className="h-4 w-4 accent-teal-500"
                        />
                      </td>
                      <td className="min-w-64 p-4">
                        <div className="font-bold text-slate-100">{finding.judul}</div>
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
