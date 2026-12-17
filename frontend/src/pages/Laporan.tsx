import { useCallback, useEffect, useMemo, useState } from "react";
import { api, saveBlob } from "../lib/api";
import { printDocument } from "../lib/printDocument";
import { useBranding } from "../lib/branding";
import { notify } from "../lib/toast";
import type { AuditAssignment, AuditTemplate, Finding, User } from "../types";
import EmptyState from "../components/EmptyState";
import ConfirmDialog from "../components/ConfirmDialog";
import { Spinner } from "../components/icons";

type LhaPlan = { id: string; tindakan: string; jenis: string; target_tanggal: string; status: string; pic_nama?: string };
type LhaFinding = Finding & { plans: LhaPlan[] };
type LhaData = {
  generated_at: string;
  branding: { company_name: string; app_name: string; app_subtitle: string; footer_text: string };
  scope: { assignment_id: string | null; assignment: { nomor_surat: string; judul: string; area_audit: string; auditor_nama: string | null } | null };
  findings: LhaFinding[];
};

function formatRupiah(value: number): string {
  return new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
}

function formatTanggal(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : d.toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" });
}

type SavedDoc = {
  id: string;
  doc_type: "berita_acara" | "lha";
  title: string;
  assignment_id: string | null;
  assignment_nomor?: string | null;
  created_at: string;
  created_by_nama?: string | null;
};

/** Teks LHA siap cetak/arsip dari data laporan (kop + semua temuan). */
function buildLhaText(data: LhaData): string {
  const lines: string[] = [];
  lines.push(data.branding.company_name || data.branding.app_name);
  lines.push(data.branding.app_subtitle);
  lines.push(data.branding.footer_text);
  lines.push("");
  lines.push("LAPORAN HASIL AUDIT");
  lines.push(data.scope.assignment
    ? `${data.scope.assignment.nomor_surat} — ${data.scope.assignment.judul} · Area: ${data.scope.assignment.area_audit} · Auditor: ${data.scope.assignment.auditor_nama || "-"}`
    : "Ruang lingkup: seluruh temuan aktif");
  lines.push(`Dibuat: ${formatTanggal(data.generated_at)} · Total ${data.findings.length} temuan`);
  data.findings.forEach((f, idx) => {
    lines.push("");
    lines.push(`${idx + 1}. [${f.nomor}] ${f.judul}`);
    lines.push(`${f.no_laporan} · ${f.periode} · ${f.nama_pt} · Prioritas: ${f.prioritas} · ${f.tipe_risiko} · Nilai: ${formatRupiah(f.nilai_temuan)} · Status: ${f.status}`);
    lines.push(`Kondisi: ${f.deskripsi}`);
    if (f.kriteria) lines.push(`Kriteria: ${f.kriteria}`);
    if (f.faktor_penyebab) lines.push(`Sebab: ${f.faktor_penyebab}`);
    if (f.indikasi_risiko) lines.push(`Akibat / Risiko: ${f.indikasi_risiko}`);
    if (f.rekomendasi) lines.push(`Rekomendasi: ${f.rekomendasi}`);
    for (const p of f.plans) {
      lines.push(`  Action Plan: ${p.tindakan} [PIC: ${p.pic_nama || "-"} · Target ${p.target_tanggal} · ${p.status}]`);
    }
  });
  return lines.join("\n");
}

function renderTemplate(body: string, vars: Record<string, string>): string {
  return body.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

/**
 * Laporan Hasil Audit (LHA) dan Berita Acara dengan kop perusahaan aktif
 * (logo + nama dari Branding Admin). Dokumen bisa dicetak/disimpa PDF dari
 * browser atau diunduh sebagai Excel.
 */
export default function Laporan({ user }: { user: User }) {
  const { branding, logoUrl } = useBranding();
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [scopeId, setScopeId] = useState("");
  const [data, setData] = useState<LhaData | null>(null);
  const [loading, setLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  const [baTemplates, setBaTemplates] = useState<AuditTemplate[]>([]);
  const [lhaTemplates, setLhaTemplates] = useState<AuditTemplate[]>([]);
  const [lhaTemplateId, setLhaTemplateId] = useState("");
  const [lhaNarrative, setLhaNarrative] = useState<string | null>(null);
  const [baTemplateId, setBaTemplateId] = useState("");
  const [baAssignmentId, setBaAssignmentId] = useState("");
  const [baFindings, setBaFindings] = useState<Finding[]>([]);
  const [baText, setBaText] = useState<string | null>(null);
  const [documents, setDocuments] = useState<SavedDoc[]>([]);
  const [docPreview, setDocPreview] = useState<{ title: string; content: string } | null>(null);
  const [docDeleteTarget, setDocDeleteTarget] = useState<SavedDoc | null>(null);
  const [docBusy, setDocBusy] = useState(false);

  const loadDocuments = useCallback(async () => {
    try {
      const res = await api<{ data: SavedDoc[] }>("/api/reports/documents");
      setDocuments(res.data || []);
    } catch {
      setDocuments([]);
    }
  }, []);

  async function saveDocument(docType: "berita_acara" | "lha", title: string, content: string, assignmentId?: string | null) {
    if (docBusy) return;
    setDocBusy(true);
    try {
      await api("/api/reports/documents", {
        method: "POST",
        body: JSON.stringify({ doc_type: docType, title, content, assignment_id: assignmentId || undefined }),
      });
      notify.success("Dokumen berhasil diarsipkan");
      await loadDocuments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengarsipkan dokumen");
    } finally {
      setDocBusy(false);
    }
  }

  async function openDocument(id: string) {
    try {
      const res = await api<{ data: { title: string; content: string } }>(`/api/reports/documents/${id}`);
      setDocPreview({ title: res.data.title, content: res.data.content });
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka dokumen");
    }
  }

  async function confirmDeleteDocument() {
    if (!docDeleteTarget || docBusy) return;
    setDocBusy(true);
    try {
      await api(`/api/reports/documents/${docDeleteTarget.id}`, { method: "DELETE" });
      notify.success("Dokumen dihapus");
      setDocDeleteTarget(null);
      await loadDocuments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus dokumen");
    } finally {
      setDocBusy(false);
    }
  }

  const loadLha = useCallback(async () => {
    setLoading(true);
    try {
      const path = scopeId ? `/api/reports/lha?assignment_id=${encodeURIComponent(scopeId)}` : "/api/reports/lha";
      const res = await api<{ data: LhaData }>(path);
      setData(res.data);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat laporan");
      setData(null);
    } finally {
      setLoading(false);
    }
  }, [scopeId]);

  useEffect(() => {
    api<{ data: AuditAssignment[] }>("/api/planning/assignments").then((r) => setAssignments(r.data || [])).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates?kind=berita_acara").then((r) => {
      const active = (r.data || []).filter((t) => t.is_active === 1);
      setBaTemplates(active);
      if (active[0]) setBaTemplateId(active[0].id);
    }).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates?kind=laporan").then((r) => {
      const active = (r.data || []).filter((t) => t.is_active === 1);
      setLhaTemplates(active);
      if (active[0]) setLhaTemplateId(active[0].id);
    }).catch(() => undefined);
  }, []);

  useEffect(() => { void loadLha(); }, [loadLha]);
  useEffect(() => { void loadDocuments(); }, [loadDocuments]);

  useEffect(() => {
    if (!baAssignmentId) {
      setBaFindings([]);
      setBaText(null);
      return;
    }
    api<{ data: Finding[] }>(`/api/findings?assignment_id=${encodeURIComponent(baAssignmentId)}&page=1`)
      .then((r) => setBaFindings(r.data || []))
      .catch(() => setBaFindings([]));
  }, [baAssignmentId]);

  const baAssignment = useMemo(
    () => assignments.find((a) => a.id === baAssignmentId) ?? null,
    [assignments, baAssignmentId]
  );

  function generateBeritaAcara() {
    const tpl = baTemplates.find((t) => t.id === baTemplateId);
    if (!tpl || !baAssignment) {
      notify.error("Pilih penugasan dan template berita acara terlebih dahulu");
      return;
    }
    const temuanLines = baFindings.length
      ? baFindings.map((f) => `- ${f.nomor} ${f.judul} (${f.status})`).join("\n")
      : "(Belum ada temuan terkait penugasan ini)";
    setBaText(renderTemplate(tpl.konten, {
      perusahaan: branding.company_name || "",
      tanggal: formatTanggal(new Date().toISOString()),
      area_audit: baAssignment.area_audit,
      judul: baAssignment.judul,
      auditor: baAssignment.auditor_nama || "",
      nomor_surat: baAssignment.nomor_surat,
      temuan: temuanLines,
    }));
  }

  function generateLhaNarrative() {
    const tpl = lhaTemplates.find((t) => t.id === lhaTemplateId);
    if (!tpl || !data) {
      notify.error("Muat laporan dan pilih template laporan terlebih dahulu");
      return;
    }
    const temuanLines = data.findings.length
      ? data.findings.map((f, i) => `${i + 1}. [${f.nomor}] ${f.judul} (${f.status})\n   Kondisi: ${f.deskripsi}`).join("\n")
      : "(Belum ada temuan pada ruang lingkup ini)";
    const rekomendasiLines = data.findings
      .map((f, i) => `${i + 1}. ${f.rekomendasi || f.action_plan || "-"}`)
      .join("\n");
    const assignment = data.scope.assignment;
    setLhaNarrative(renderTemplate(tpl.konten, {
      perusahaan: branding.company_name || branding.app_name,
      judul: assignment?.judul || "Laporan Hasil Audit",
      area_audit: assignment?.area_audit || "Seluruh area",
      periode: String(new Date().getFullYear()),
      auditor: assignment?.auditor_nama || user.nama,
      nomor_surat: assignment?.nomor_surat || "-",
      tanggal: formatTanggal(data.generated_at),
      temuan: temuanLines,
      rekomendasi: rekomendasiLines || "(Tidak ada rekomendasi)",
    }));
  }

  async function downloadExcel() {
    if (!data) return;
    setExporting(true);
    try {
      const XLSX = await import("xlsx");
      const aoa: Array<Array<string | number>> = [
        [data.branding.company_name || data.branding.app_name],
        [`${data.branding.app_subtitle} — ${data.branding.footer_text}`],
        ["LAPORAN HASIL AUDIT"],
        [data.scope.assignment ? `Penugasan: ${data.scope.assignment.nomor_surat} — ${data.scope.assignment.judul} (Area: ${data.scope.assignment.area_audit}, Auditor: ${data.scope.assignment.auditor_nama || "-"})` : "Ruang lingkup: Seluruh temuan aktif"],
        [`Dibuat: ${formatTanggal(data.generated_at)}`],
        [],
        ["Nomor", "No. Laporan", "Periode", "Area (PT)", "Judul Temuan", "Kondisi", "Kriteria", "Sebab", "Akibat", "Rekomendasi", "Prioritas", "Tipe Risiko", "Nilai Temuan", "Status", "Action Plan (PIC — Target — Status)"],
      ];
      for (const f of data.findings) {
        aoa.push([
          f.nomor, f.no_laporan, f.periode, f.nama_pt, f.judul, f.deskripsi,
          f.kriteria || "", f.faktor_penyebab || "", f.indikasi_risiko || "", f.rekomendasi || "",
          f.prioritas, f.tipe_risiko, f.nilai_temuan, f.status,
          f.plans.map((p) => `${p.tindakan} [${p.pic_nama || "-"} — ${p.target_tanggal} — ${p.status}]`).join("; "),
        ]);
      }
      const ws = XLSX.utils.aoa_to_sheet(aoa);
      ws["!cols"] = [16, 14, 12, 18, 34, 44, 34, 34, 34, 34, 10, 14, 16, 14, 50].map((wch) => ({ wch }));
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "LHA");
      const out = XLSX.write(wb, { bookType: "xlsx", type: "array" }) as Uint8Array;
      const copy = new Uint8Array(out);
      saveBlob(
        new Blob([copy.buffer as ArrayBuffer], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }),
        `lha-${new Date().toISOString().slice(0, 10)}.xlsx`
      );
      notify.success("Excel LHA berhasil diunduh");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat Excel LHA");
    } finally {
      setExporting(false);
    }
  }

  if (user.role === "PIC") {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Laporan Hasil Audit tersedia untuk Admin, Auditor, dan Manajemen." />;
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel rounded-xl p-5 print:hidden">
        <h2 className="text-slate-900 font-bold">Laporan Hasil Audit (LHA)</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Dokumen berkop perusahaan aktif (logo dan nama dari Admin → Branding). Pilih penugasan untuk laporan per surat tugas,
          atau semua temuan untuk laporan gabungan. Gunakan Cetak untuk menyimpan PDF, atau unduh Excel.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[260px] flex-1">
            <label htmlFor="lha-scope" className="field-label">Ruang Lingkup Penugasan</label>
            <select id="lha-scope" className="field select-chevron" value={scopeId} onChange={(e) => setScopeId(e.target.value)}>
              <option value="">Semua temuan aktif</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
          </div>
          <button type="button" className="btn-secondary px-4" disabled={loading} onClick={() => void loadLha()}>
            {loading ? "Memuat…" : "Muat Ulang"}
          </button>
          <button type="button" className="btn-primary px-4" disabled={exporting || !data} onClick={() => void downloadExcel()}>
            {exporting ? "Membuat…" : "Unduh Excel (.xlsx)"}
          </button>
          <button type="button" className="btn-secondary px-4" disabled={!data} onClick={() => window.print()}>
            Cetak / Simpan PDF
          </button>
          <div className="min-w-[220px]">
            <label htmlFor="lha-template" className="field-label">Template Kerangka Laporan</label>
            <select id="lha-template" className="field select-chevron" value={lhaTemplateId} onChange={(e) => setLhaTemplateId(e.target.value)}>
              <option value="">Pilih template…</option>
              {lhaTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
            </select>
          </div>
          <button type="button" className="btn-secondary px-4" disabled={!data || !lhaTemplateId} onClick={generateLhaNarrative}>
            Buat Kerangka dari Template
          </button>
          <button
            type="button"
            className="btn-secondary px-4"
            disabled={!data || docBusy}
            onClick={() => {
              if (!data) return;
              const scope = data.scope.assignment ? data.scope.assignment.nomor_surat : "Semua Temuan";
              void saveDocument("lha", `LHA ${scope} — ${formatTanggal(data.generated_at)}`, buildLhaText(data), data.scope.assignment_id);
            }}
          >
            {docBusy ? "Menyimpan…" : "Simpan Laporan"}
          </button>
        </div>
      </section>

      {loading && !data ? (
        <div className="flex items-center justify-center gap-2 p-10 font-medium text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Menyusun laporan…</div>
      ) : data ? (
        <article className="lha-main-doc rounded-xl border border-slate-900/10 bg-white p-6 shadow-card sm:p-8" aria-label="Dokumen Laporan Hasil Audit">
          <header className="flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
            <img src={logoUrl} alt="" className="h-14 w-14 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
            <div className="min-w-0">
              <p className="text-lg font-bold leading-tight text-slate-900">{data.branding.company_name || data.branding.app_name}</p>
              <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{data.branding.app_subtitle}</p>
              <p className="text-xs text-slate-500">{data.branding.footer_text}</p>
            </div>
          </header>

          <h3 className="mt-6 text-center text-xl font-bold uppercase tracking-wide text-slate-900">Laporan Hasil Audit</h3>
          <p className="mt-1 text-center text-sm text-slate-600">
            {data.scope.assignment
              ? `${data.scope.assignment.nomor_surat} — ${data.scope.assignment.judul} · Area: ${data.scope.assignment.area_audit} · Auditor: ${data.scope.assignment.auditor_nama || "-"}`
              : "Ruang lingkup: seluruh temuan aktif"}
          </p>
          <p className="text-center text-xs text-slate-500">Dibuat {formatTanggal(data.generated_at)} · Total {data.findings.length} temuan</p>

          {data.findings.length === 0 ? (
            <p className="mt-8 text-center text-sm italic text-slate-500">Tidak ada temuan pada ruang lingkup ini.</p>
          ) : (
            <div className="mt-6 space-y-7">
              {data.findings.map((f, idx) => (
                <section key={f.id} className="border-t border-slate-900/10 pt-4">
                  <h4 className="text-sm font-bold text-slate-900">
                    {idx + 1}. [{f.nomor}] {f.judul}
                  </h4>
                  <p className="mt-1 text-xs text-slate-500">
                    {f.no_laporan} · {f.periode} · {f.nama_pt} · Prioritas: {f.prioritas} · {f.tipe_risiko} · Nilai: {formatRupiah(f.nilai_temuan)} · Status: {f.status}
                  </p>
                  <dl className="mt-3 space-y-2 text-sm leading-relaxed text-slate-800">
                    <div><dt className="font-bold">Kondisi</dt><dd className="whitespace-pre-wrap">{f.deskripsi}</dd></div>
                    {f.kriteria && <div><dt className="font-bold">Kriteria</dt><dd className="whitespace-pre-wrap">{f.kriteria}</dd></div>}
                    {f.faktor_penyebab && <div><dt className="font-bold">Sebab</dt><dd className="whitespace-pre-wrap">{f.faktor_penyebab}</dd></div>}
                    {f.indikasi_risiko && <div><dt className="font-bold">Akibat / Risiko</dt><dd className="whitespace-pre-wrap">{f.indikasi_risiko}</dd></div>}
                    {f.rekomendasi && <div><dt className="font-bold">Rekomendasi</dt><dd className="whitespace-pre-wrap">{f.rekomendasi}</dd></div>}
                  </dl>
                  {f.plans.length > 0 && (
                    <table className="mt-3 w-full border-collapse text-xs">
                      <thead>
                        <tr className="border-y border-slate-900/20 bg-slate-900/[0.04] text-left">
                          <th className="px-2 py-1.5 font-bold text-slate-700">Action Plan</th>
                          <th className="px-2 py-1.5 font-bold text-slate-700">PIC</th>
                          <th className="px-2 py-1.5 font-bold text-slate-700">Target</th>
                          <th className="px-2 py-1.5 font-bold text-slate-700">Status</th>
                        </tr>
                      </thead>
                      <tbody>
                        {f.plans.map((p) => (
                          <tr key={p.id} className="border-b border-slate-900/[0.08]">
                            <td className="px-2 py-1.5 text-slate-800">{p.tindakan}</td>
                            <td className="px-2 py-1.5 text-slate-700">{p.pic_nama || "-"}</td>
                            <td className="whitespace-nowrap px-2 py-1.5 text-slate-700">{p.target_tanggal}</td>
                            <td className="px-2 py-1.5 text-slate-700">{p.status}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ))}
            </div>
          )}
          <p className="mt-8 border-t border-slate-900/10 pt-3 text-center text-xs text-slate-500">
            {data.branding.company_name} — {data.branding.footer_text}
          </p>
        </article>
      ) : null}

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Berita acara">
        <h2 className="text-slate-900 font-bold">Berita Acara Pemeriksaan</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Buat berita acara dari template untuk satu penugasan, lalu cetak/simpan PDF. Isi temuan terisi otomatis dari daftar temuan penugasan tersebut.
        </p>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <div className="min-w-[220px] flex-1">
            <label htmlFor="ba-assignment" className="field-label">Penugasan</label>
            <select id="ba-assignment" className="field select-chevron" value={baAssignmentId} onChange={(e) => setBaAssignmentId(e.target.value)}>
              <option value="">Pilih penugasan…</option>
              {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
            </select>
          </div>
          <div className="min-w-[220px] flex-1">
            <label htmlFor="ba-template" className="field-label">Template Berita Acara</label>
            <select id="ba-template" className="field select-chevron" value={baTemplateId} onChange={(e) => setBaTemplateId(e.target.value)}>
              <option value="">Pilih template…</option>
              {baTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
            </select>
          </div>
          <button type="button" className="btn-primary px-4" disabled={!baAssignmentId || !baTemplateId} onClick={generateBeritaAcara}>
            Buat Berita Acara
          </button>
        </div>
        {baTemplates.length === 0 && (
          <p className="mt-2 text-xs text-amber-800">Belum ada template berita acara aktif. Tambahkan dari Admin → Template Audit.</p>
        )}
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Arsip dokumen">
        <h2 className="text-slate-900 font-bold">Arsip Dokumen</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
          Berita Acara dan Laporan Hasil Audit yang pernah disimpan tetap bisa dibuka dan dicetak ulang kapan pun
          (tidak hilang saat halaman dimuat ulang).
        </p>
        {documents.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500">Belum ada dokumen tersimpan.</p>
        ) : (
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr>
                  <th scope="col" className="th">Dokumen</th>
                  <th scope="col" className="th">Jenis</th>
                  <th scope="col" className="th">Penugasan</th>
                  <th scope="col" className="th">Disimpan</th>
                  <th scope="col" className="th text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {documents.map((doc) => (
                  <tr key={doc.id} className="hover:bg-slate-900/5">
                    <td className="max-w-[280px] truncate px-4 py-2.5 font-medium text-slate-800" title={doc.title}>{doc.title}</td>
                    <td className="px-4 py-2.5 text-slate-600">{doc.doc_type === "lha" ? "Laporan Hasil Audit" : "Berita Acara"}</td>
                    <td className="px-4 py-2.5 text-slate-600">{doc.assignment_nomor || "—"}</td>
                    <td className="whitespace-nowrap px-4 py-2.5 text-slate-600">{formatTanggal(doc.created_at)}{doc.created_by_nama ? ` · ${doc.created_by_nama}` : ""}</td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]" onClick={() => void openDocument(doc.id)}>
                        Buka
                      </button>
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-red-700 hover:bg-red-50 lg:min-h-[32px]" onClick={() => setDocDeleteTarget(doc)}>
                        Hapus
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {baText && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Dokumen Berita Acara">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={() => setBaText(null)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-white p-6 shadow-pop sm:p-8">
              <div className="flex items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Pratinjau Berita Acara</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => {
                    if (baText) {
                      printDocument({ title: "Berita Acara", companyName: branding.company_name || branding.app_name, subtitle: branding.app_subtitle, logoUrl, content: baText });
                    }
                  }}>Cetak / Simpan PDF</button>
                  <button
                    type="button"
                    className="btn-secondary px-4"
                    disabled={docBusy}
                    onClick={() => {
                      const assignment = assignments.find((a) => a.id === baAssignmentId);
                      void saveDocument("berita_acara", `Berita Acara ${assignment?.nomor_surat || ""} — ${formatTanggal(new Date().toISOString())}`, baText, baAssignmentId);
                    }}
                  >
                    {docBusy ? "Menyimpan…" : "Simpan Berita Acara"}
                  </button>
                  <button type="button" className="btn-secondary px-4" onClick={() => setBaText(null)}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{baText}</pre>
            </div>
          </div>
        </div>
      )}

      {lhaNarrative && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Kerangka Laporan dari Template">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={() => setLhaNarrative(null)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-white p-6 shadow-pop sm:p-8">
              <div className="flex flex-wrap items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">Kerangka Laporan dari Template</p>
                <div className="flex flex-wrap gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => {
                    if (lhaNarrative) {
                      printDocument({ title: "Laporan Hasil Audit", companyName: branding.company_name || branding.app_name, subtitle: branding.app_subtitle, logoUrl, content: lhaNarrative });
                    }
                  }}>Cetak / Simpan PDF</button>
                  <button
                    type="button"
                    className="btn-secondary px-4"
                    disabled={docBusy}
                    onClick={() => {
                      if (!lhaNarrative) return;
                      const scope = data?.scope.assignment ? data.scope.assignment.nomor_surat : "Semua Temuan";
                      void saveDocument("lha", `Kerangka LHA ${scope} — ${formatTanggal(new Date().toISOString())}`, lhaNarrative, scopeId || null).then(() => setLhaNarrative(null));
                    }}
                  >
                    {docBusy ? "Menyimpan…" : "Simpan ke Arsip"}
                  </button>
                  <button type="button" className="btn-secondary px-4" onClick={() => setLhaNarrative(null)}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{lhaNarrative}</pre>
            </div>
          </div>
        </div>
      )}

      {docPreview && (
        <div className="fixed inset-0 z-[120] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Dokumen tersimpan">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm print:hidden" onClick={() => setDocPreview(null)} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="ba-print-root relative w-full max-w-3xl rounded-xl border border-slate-900/10 bg-white p-6 shadow-pop sm:p-8">
              <div className="flex items-start justify-between gap-3 print:hidden">
                <p className="text-xs font-bold uppercase tracking-wide text-teal-700">{docPreview.title}</p>
                <div className="flex gap-2">
                  <button type="button" className="btn-primary px-4" onClick={() => printDocument({
                    title: docPreview.title,
                    companyName: branding.company_name || branding.app_name,
                    subtitle: branding.app_subtitle,
                    logoUrl,
                    content: docPreview.content,
                  })}>Cetak / Simpan PDF</button>
                  <button type="button" className="btn-secondary px-4" onClick={() => setDocPreview(null)}>Tutup</button>
                </div>
              </div>
              <header className="mt-4 flex items-start gap-4 border-b-2 border-slate-900/70 pb-4">
                <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                <div>
                  <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                  <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                </div>
              </header>
              <pre className="mt-5 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{docPreview.content}</pre>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={docDeleteTarget !== null}
        title="Hapus Dokumen Tersimpan"
        message={docDeleteTarget ? `Hapus dokumen "${docDeleteTarget.title}" dari arsip? Tindakan ini tidak dapat dibatalkan.` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={docBusy}
        onCancel={() => { if (!docBusy) setDocDeleteTarget(null); }}
        onConfirm={() => void confirmDeleteDocument()}
      />
    </div>
  );
}
