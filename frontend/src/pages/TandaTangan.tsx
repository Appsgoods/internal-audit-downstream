import { FormEvent, useCallback, useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, apiFetchBlob } from "../lib/api";
import { useBranding } from "../lib/branding";
import { CANONICAL_ROLE_LABELS, canonicalRole, isAdminSystem, isReadOnly } from "../lib/roles";
import { confirmPermanentDelete } from "../lib/permanentDelete";
import { notify } from "../lib/toast";
import { printDocument } from "../lib/printDocument";
import type { AuditAssignment, AuditTemplate, MySignatureStatus, SignatureDocument, User } from "../types";
import ConfirmDialog from "../components/ConfirmDialog";
import EmptyState from "../components/EmptyState";
import { Spinner } from "../components/icons";

const DOC_TYPES = [
  { value: "surat_tugas", label: "Surat Tugas" },
  { value: "berita_acara", label: "Berita Acara" },
  { value: "tanggapan_manajemen", label: "Tanggapan Manajemen" },
  { value: "lha", label: "Laporan Hasil Audit" },
] as const;

const DOC_TYPE_LABELS: Record<string, string> = Object.fromEntries(DOC_TYPES.map((d) => [d.value, d.label]));
// Template otomatis sistem: dipakai bila user belum memilih template.
const AUTO_TEMPLATES: Record<string, string> = {
  surat_tugas: `SURAT TUGAS AUDIT
Nomor: {{nomor_surat}}

Yang bertanda tangan di bawah ini menugaskan pelaksanaan audit:
Perusahaan        : {{perusahaan}}
Area Audit        : {{area_audit}}
Judul Penugasan   : {{judul}}
Periode           : {{tanggal_mulai}} s.d. {{tanggal_selesai}}
Tim Pemeriksa     : {{tim}}
Penanggung Jawab  : {{auditor}}

Demikian surat tugas ini dibuat untuk dilaksanakan dengan penuh tanggung jawab.

{{kota}}, {{tanggal}}`,
  berita_acara: `BERITA ACARA PEMERIKSAAN
Nomor: {{nomor_surat}}

Pada hari ini telah dilaksanakan pembahasan hasil pemeriksaan atas:
Perusahaan      : {{perusahaan}}
Area Audit      : {{area_audit}}
Judul           : {{judul}}
Tim Pemeriksa   : {{tim}}

Hasil pembahasan dan tindak lanjut yang disepakati dicatat pada temuan audit terkait,
termasuk kondisi, penyebab, dampak, rekomendasi, dan rencana aksi beserta
penanggung jawab dan target tanggalnya.

{{kota}}, {{tanggal}}`,
  tanggapan_manajemen: `TANGGAPAN MANAJEMEN
Perusahaan : {{perusahaan}}
Area       : {{area_audit}}
Topik      : {{judul}}

Tanggapan:
[isi tanggapan manajemen]

Rencana tindak lanjut:
[isi rencana]

PIC                : [isi PIC]
Target penyelesaian: [tanggal]

{{kota}}, {{tanggal}}`,
  lha: `LAPORAN HASIL AUDIT
Perusahaan    : {{perusahaan}}
Area Audit    : {{area_audit}}
Judul         : {{judul}}
No. Laporan   : {{nomor_surat}}
Periode       : {{tanggal_mulai}} s.d. {{tanggal_selesai}}
Tim Pemeriksa : {{tim}}

1. RINGKASAN EKSEKUTIF
[ringkasan hasil audit]

2. DASAR PEMERIKSAAN
[dasar pelaksanaan audit]

3. RUANG LINGKUP
[ruang lingkup pemeriksaan]

4. TUJUAN PEMERIKSAAN
[tujuan pemeriksaan]

5. HASIL PEMERIKSAAN
[uraian temuan]

6. REKOMENDASI
[rekomendasi tindak lanjut]

{{kota}}, {{tanggal}}`,
};


const STATUS_STYLE: Record<string, string> = {
  in_progress: "border-amber-200 bg-amber-50 text-amber-800",
  signed_all: "border-emerald-200 bg-emerald-50 text-emerald-800",
  rejected: "border-red-200 bg-red-50 text-red-800",
  superseded: "border-slate-300 bg-slate-100 text-slate-600",
};

const STATUS_LABELS: Record<string, string> = {
  in_progress: "Berjalan",
  signed_all: "Lengkap (Terkunci)",
  rejected: "Ditolak",
  superseded: "Diganti Versi Baru",
};

type Candidate = { id: string; nama: string; role: string; departemen?: string | null; jabatan?: string | null; job_level?: string | null; canonical_role?: string | null };

function esc(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

function formatTanggal(iso?: string | null): string {
  if (!iso) return "-";
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "-" : d.toLocaleString("id-ID");
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(new Error("Gagal membaca berkas"));
    reader.readAsDataURL(blob);
  });
}

/**
 * Pusat Tanda Tangan Online Internal: dokumen (surat tugas, berita acara,
 * tanggapan manajemen, LHA) ditandatangani berurutan oleh penandatangan
 * dengan PIN mereka sendiri. Setelah lengkap dokumen dikunci dengan hash
 * SHA-256, dan revisi selalu membuat versi baru dengan tanda tangan ulang.
 */
type CentralSignature = {
  id: string;
  entity_type: string;
  entity_id: string;
  slot?: string | null;
  document_version?: number;
  signer_role: string;
  status: string;
  note: string | null;
  link?: string | null;
  created_at: string;
};

function centralTarget(item: CentralSignature): string {
  if (item.link) return item.link;
  switch (item.entity_type) {
    case "finding":
    case "verifikasi":
    case "penutupan":
      return `/findings?open=${encodeURIComponent(item.entity_id)}`;
    case "berita_acara":
      return `/laporan?doc=${encodeURIComponent(item.entity_id)}`;
    case "perencanaan":
      return "/perencanaan";
    case "penugasan":
      return "/penugasan";
    case "action_plan":
      return "/findings";
    case "laporan":
      return "/laporan";
    default:
      return "/tanda-tangan";
  }
}

const CENTRAL_ENTITY_LABELS: Record<string, string> = {
  perencanaan: "Perencanaan",
  penugasan: "Penugasan",
  kertas_kerja: "Kertas Kerja",
  finding: "Temuan",
  action_plan: "Action Plan",
  verifikasi: "Verifikasi",
  penutupan: "Penutupan",
  laporan: "Laporan (LHA)",
  berita_acara: "Berita Acara",
  executive_summary: "Executive Summary",
  format_laporan: "Format Laporan",
};

export default function TandaTangan({ user }: { user: User }) {
  const { branding, logoUrl } = useBranding();
  const canManage = (user.role === "Admin" || user.role === "Auditor") && !isReadOnly(user);

  const [docs, setDocs] = useState<SignatureDocument[]>([]);
  const [inbox, setInbox] = useState<CentralSignature[]>([]);
  const [loading, setLoading] = useState(false);
  const [onlyMine, setOnlyMine] = useState(false);

  const [detail, setDetail] = useState<SignatureDocument | null>(null);
  const [detailBusy, setDetailBusy] = useState(false);
  const [signatureImages, setSignatureImages] = useState<Record<string, string>>({});
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editId, setEditId] = useState<string | null>(null);
  const [docType, setDocType] = useState<string>("berita_acara");
  const [title, setTitle] = useState("");
  const [content, setContent] = useState("");
  const [contentAuto, setContentAuto] = useState(true);
  const [assignmentId, setAssignmentId] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [signerRows, setSignerRows] = useState<Array<{ user_id: string; jabatan: string }>>([{ user_id: "", jabatan: "" }]);
  const [saving, setSaving] = useState(false);

  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [assignments, setAssignments] = useState<AuditAssignment[]>([]);
  const [templates, setTemplates] = useState<AuditTemplate[]>([]);
  const [myStatus, setMyStatus] = useState<MySignatureStatus | null>(null);

  const [signOpen, setSignOpen] = useState(false);
  const [pin, setPin] = useState("");
  const [signBusy, setSignBusy] = useState(false);
  const [rejectOpen, setRejectOpen] = useState(false);
  const [rejectReason, setRejectReason] = useState("");
  const [rejectBusy, setRejectBusy] = useState(false);
  const [reviseTarget, setReviseTarget] = useState<SignatureDocument | null>(null);
  const [reviseBusy, setReviseBusy] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<SignatureDocument | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const loadDocs = useCallback(async () => {
    setLoading(true);
    try {
      const res = await api<{ data: SignatureDocument[] }>("/api/signatures/documents");
      setDocs(res.data || []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat dokumen tanda tangan");
    } finally {
      setLoading(false);
    }
  }, []);

  const loadInbox = useCallback(async () => {
    try {
      const res = await api<{ data: CentralSignature[] }>("/api/signatures/inbox");
      setInbox(res.data || []);
    } catch {
      setInbox([]);
    }
  }, []);

  useEffect(() => {
    void loadDocs();
    void loadInbox();
    api<{ data: MySignatureStatus }>("/api/signatures/me").then((r) => setMyStatus(r.data)).catch(() => undefined);
    api<{ data: AuditAssignment[] }>("/api/planning/assignments").then((r) => setAssignments(r.data || [])).catch(() => undefined);
    api<{ data: AuditTemplate[] }>("/api/templates").then((r) => setTemplates(r.data || [])).catch(() => undefined);
    if (user.role !== "PIC") {
      api<{ data: Candidate[] }>("/api/signatures/signers-candidates").then((r) => setCandidates(r.data || [])).catch(() => undefined);
    }
  }, [loadDocs, loadInbox, user.role]);

  async function openDetail(id: string) {
    setDetailBusy(true);
    try {
      const res = await api<{ data: SignatureDocument }>(`/api/signatures/documents/${id}`);
      const doc = res.data;
      setDetail(doc);
      const images: Record<string, string> = {};
      for (const signer of doc.signers ?? []) {
        if (signer.status !== "signed") continue;
        try {
          const blob = await apiFetchBlob(`/api/signatures/documents/${doc.id}/signers/${signer.id}/image`);
          images[signer.id] = await blobToDataUrl(blob);
        } catch {
          /* gambar tidak tersedia: blok tanda tangan tetap tampil tanpa gambar */
        }
      }
      setSignatureImages(images);
      if (doc.status === "signed_all" && doc.verify_token) {
        const QRCode = (await import("qrcode")).default;
        setQrDataUrl(await QRCode.toDataURL(`${window.location.origin}/verify/${doc.verify_token}`, { margin: 1, width: 180 }));
      } else {
        setQrDataUrl(null);
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka dokumen");
    } finally {
      setDetailBusy(false);
    }
  }

  function resetForm() {
    setEditId(null);
    setDocType("berita_acara");
    // Mode otomatis: bila hanya ada satu penugasan, langsung dipakai.
    const autoAssignment = assignments.length === 1 ? assignments[0] : undefined;
    setAssignmentId(autoAssignment?.id ?? "");
    setTemplateId("");
    setTitle(autoAssignment ? `Berita Acara ${autoAssignment.nomor_surat}` : "");
    // Form langsung terisi template otomatis sistem (bukan textarea kosong).
    setContent(renderTemplateContent(AUTO_TEMPLATES.berita_acara, autoAssignment?.id ?? ""));
    setContentAuto(true);

    if (!autoAssignment) {
      setSignerRows([{ user_id: "", jabatan: "" }]);
      return;
    }
    // Susun penandatangan otomatis: tim penugasan + Manager + PIC (dedupe).
    const ids: string[] = [
      autoAssignment.auditor_id,
      ...String(autoAssignment.team_ids || "").split(",").map((v) => v.trim()).filter(Boolean),
    ];
    const manager = candidates.find((c) => canonicalRole({ role: c.role as never, job_level: c.job_level, canonical_role: c.canonical_role }) === "manager");
    const pic = candidates.find((c) => canonicalRole({ role: c.role as never, job_level: c.job_level, canonical_role: c.canonical_role }) === "auditee_pic");
    if (manager) ids.push(manager.id);
    if (pic) ids.push(pic.id);
    const uniqueIds = [...new Set(ids)].slice(0, 10);
    setSignerRows(uniqueIds.map((uid) => {
      const cand = candidates.find((c) => c.id === uid);
      return { user_id: uid, jabatan: cand?.jabatan || "Tim Pemeriksa" };
    }));
  }

  function startEdit(doc: SignatureDocument) {
    setEditId(doc.id);
    setDocType(doc.doc_type);
    setTitle(doc.title);
    setContent(doc.content);
    setContentAuto(false);
    setAssignmentId(doc.assignment_id || "");
    setTemplateId(doc.template_id || "");
    setSignerRows((doc.signers ?? []).map((s) => ({ user_id: s.user_id, jabatan: s.jabatan || "" })));
    setFormOpen(true);
    setDetail(null);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  // Template yang relevan per jenis dokumen (jangan campur program/checklist).
  const TEMPLATE_KINDS: Record<string, string[]> = {
    surat_tugas: ["surat_tugas"],
    berita_acara: ["berita_acara", "laporan"],
    tanggapan_manajemen: ["berita_acara", "laporan"],
    lha: ["laporan"],
  };
  const eligibleTemplates = templates.filter(
    (tpl) => tpl.is_active === 1 && (TEMPLATE_KINDS[docType] ?? []).includes(tpl.kind)
  );

  function applyAutoContent(typeOverride?: string, assignmentOverride?: string) {
    const tpl = templates.find((t) => t.id === templateId);
    const konten = tpl ? tpl.konten : (AUTO_TEMPLATES[typeOverride ?? docType] ?? AUTO_TEMPLATES.berita_acara);
    setContent(renderTemplateContent(konten, assignmentOverride));
    setContentAuto(true);
  }

  function changeDocType(next: string) {
    setDocType(next);
    setTemplateId("");
    if (contentAuto || !content.trim()) applyAutoContent(next);
  }

  function renderTemplateContent(konten: string, assignmentOverride?: string): string {
    const assignment = assignments.find((a) => a.id === (assignmentOverride ?? assignmentId));
    const vars: Record<string, string> = {
      perusahaan: branding.company_name || branding.app_name,
      kota: branding.company_city || "",
      nomor_surat: assignment?.nomor_surat ?? "",
      judul: assignment?.judul ?? "",
      area_audit: assignment?.area_audit ?? "",
      tanggal_mulai: assignment?.tanggal_mulai ?? "",
      tanggal_selesai: assignment?.tanggal_selesai ?? "",
      auditor: assignment?.auditor_nama ?? "",
      tim: assignment?.team_nama ?? "",
      pkpt: assignment?.pkpt_nama ?? "",
      tanggal: new Date().toISOString().slice(0, 10),
    };
    return konten.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
      Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
    );
  }

  function applyTemplate(tid: string) {
    setTemplateId(tid);
    const tpl = templates.find((t) => t.id === tid);
    if (!tpl) { applyAutoContent(); return; }
    try {
      const slots = JSON.parse(tpl.signers_json || "[]") as Array<{ jabatan?: string }>;
      if (slots.length) setSignerRows(slots.map((s) => ({ user_id: "", jabatan: s.jabatan || "" })));
    } catch {
      /* template tanpa slot penandatangan */
    }
    // Selalu sinkronkan isi dengan template terpilih + data penugasan aktif.
    setContent(renderTemplateContent(tpl.konten));
    setContentAuto(true);
    if (!title.trim()) {
      const assignment = assignments.find((a) => a.id === assignmentId);
      setTitle(`${DOC_TYPE_LABELS[docType] || docType}${assignment ? ` ${assignment.nomor_surat}` : ""}`);
    }
    if (content.trim()) notify.info("Isi dokumen diperbarui dari template.");
  }

  function changeAssignment(id: string) {
    setAssignmentId(id);
    if (contentAuto || !content.trim()) applyAutoContent(docType, id);
    const assignment = assignments.find((a) => a.id === id);
    if (assignment && !title.trim()) setTitle(`${DOC_TYPE_LABELS[docType] || docType} ${assignment.nomor_surat}`);
    // Tanpa template eksplisit: signer diambil otomatis dari tim penugasan.
    if (!templateId && assignment) {
      const ids = [assignment.auditor_id, ...String(assignment.team_ids || "").split(",").map((v) => v.trim()).filter(Boolean)];
      const unique = [...new Set(ids)];
      setSignerRows(unique.map((uid) => {
        const cand = candidates.find((c) => c.id === uid);
        return { user_id: uid, jabatan: cand?.jabatan || "Tim Pemeriksa" };
      }));
    }
  }

  async function submitForm(e: FormEvent) {
    e.preventDefault();
    if (!title.trim() || !content.trim()) {
      notify.error("Judul dan isi dokumen wajib diisi");
      return;
    }
    if (signerRows.some((s) => !s.user_id)) {
      notify.error("Setiap baris penandatangan harus memilih pengguna (atau hapus barisnya)");
      return;
    }
    setSaving(true);
    try {
      const body = {
        doc_type: docType,
        title: title.trim(),
        content,
        assignment_id: assignmentId || undefined,
        template_id: templateId || undefined,
        signers: signerRows.map((s) => ({ user_id: s.user_id, jabatan: s.jabatan.trim() || undefined })),
      };
      if (editId) {
        await api(`/api/signatures/documents/${editId}`, { method: "PUT", body: JSON.stringify(body) });
        notify.success("Dokumen tanda tangan diperbarui");
      } else {
        await api("/api/signatures/documents", { method: "POST", body: JSON.stringify(body) });
        notify.success("Dokumen dibuat. Penandatangan pertama sudah dinotifikasi.");
      }
      setFormOpen(false);
      resetForm();
      await loadDocs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menyimpan dokumen tanda tangan");
    } finally {
      setSaving(false);
    }
  }

  async function doSign() {
    if (!detail) return;
    if (!/^\d{6,12}$/.test(pin)) {
      notify.error("PIN harus 6–12 digit angka");
      return;
    }
    setSignBusy(true);
    try {
      const res = await api<{ message?: string; document_hash?: string }>(`/api/signatures/documents/${detail.id}/sign`, {
        method: "POST",
        body: JSON.stringify({ pin }),
      });
      notify.success(res.message || "Tanda tangan tersimpan");
      if (res.document_hash) notify.info(`Dokumen dikunci. SHA-256: ${res.document_hash.slice(0, 16)}…`);
      setSignOpen(false);
      setPin("");
      await openDetail(detail.id);
      await loadDocs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menandatangani");
    } finally {
      setSignBusy(false);
    }
  }

  async function doReject() {
    if (!detail) return;
    if (rejectReason.trim().length < 3) {
      notify.error("Alasan penolakan minimal 3 karakter");
      return;
    }
    setRejectBusy(true);
    try {
      const res = await api<{ message?: string }>(`/api/signatures/documents/${detail.id}/reject`, {
        method: "POST",
        body: JSON.stringify({ reason: rejectReason }),
      });
      notify.success(res.message || "Penolakan tercatat");
      setRejectOpen(false);
      setRejectReason("");
      await openDetail(detail.id);
      await loadDocs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menolak tanda tangan");
    } finally {
      setRejectBusy(false);
    }
  }

  async function confirmRevise() {
    if (!reviseTarget || reviseBusy) return;
    setReviseBusy(true);
    try {
      const res = await api<{ id: string; message?: string }>(`/api/signatures/documents/${reviseTarget.id}/revise`, {
        method: "POST",
        body: JSON.stringify({}),
      });
      notify.success(res.message || "Versi baru dibuat");
      setReviseTarget(null);
      await loadDocs();
      await openDetail(res.id);
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal membuat versi baru");
    } finally {
      setReviseBusy(false);
    }
  }

  async function confirmDelete() {
    if (!deleteTarget || deleteBusy) return;
    setDeleteBusy(true);
    try {
      await api(`/api/signatures/documents/${deleteTarget.id}`, { method: "DELETE" });
      notify.success("Dokumen tanda tangan dihapus");
      setDeleteTarget(null);
      if (detail?.id === deleteTarget.id) setDetail(null);
      await loadDocs();
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal menghapus dokumen");
    } finally {
      setDeleteBusy(false);
    }
  }

  function printSigned() {
    if (!detail) return;
    const signed = (detail.signers ?? []).filter((s) => s.status === "signed");
    const signatureBlocks = signed.map((s) => `
      <div class="sig">
        ${signatureImages[s.id] ? `<img src="${signatureImages[s.id]}" alt="">` : ""}
        <div class="sig-name">${esc(s.user_nama || "")}</div>
        <div class="sig-meta">${esc(s.jabatan || "Penandatangan")}</div>
        <div class="sig-meta">${esc(formatTanggal(s.signed_at))}</div>
      </div>`).join("");
    const verifyUrl = detail.verify_token ? `${window.location.origin}/verify/${detail.verify_token}` : "";
    const verifyBlock = detail.status === "signed_all"
      ? `<div class="verify">${qrDataUrl ? `<img src="${qrDataUrl}" alt="QR verifikasi">` : ""}
          <div>Pindai QR untuk verifikasi dokumen.<br>${esc(verifyUrl)}
          ${detail.document_hash ? `<div class="hash">SHA-256: ${esc(detail.document_hash)}</div>` : ""}</div></div>`
      : "";
    printDocument({
      title: detail.title,
      companyName: branding.company_name || branding.app_name,
      subtitle: branding.app_subtitle,
      logoUrl,
      content: detail.content,
      extraHtml: `<div class="sig-grid">${signatureBlocks}</div>${verifyBlock}`,
    });
  }

  const navigate = useNavigate();
  const visibleDocs = onlyMine ? docs.filter((d) => d.my_turn) : docs;
  const candidatesForRow = (rowUserId: string) =>
    candidates.filter((c) => c.id === rowUserId || !signerRows.some((r) => r.user_id === c.id));

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">Tanda Tangan Online Internal</h2>
            <p className="mt-1 max-w-3xl text-sm leading-relaxed text-slate-500">
              Surat Tugas, Berita Acara, Tanggapan Manajemen, dan Laporan Hasil Audit ditandatangani berurutan.
              Setelah semua tanda tangan lengkap, dokumen dikunci dengan hash SHA-256 dan QR verifikasi.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {canManage && (
              <button type="button" className="btn-primary px-4" onClick={() => { if (formOpen) { setFormOpen(false); resetForm(); } else { resetForm(); setFormOpen(true); } }}>
                {formOpen ? "Tutup Form" : "Buat Dokumen"}
              </button>
            )}
            <button type="button" className={`btn-secondary px-4 ${onlyMine ? "border-teal-600 text-teal-800" : ""}`} onClick={() => setOnlyMine((v) => !v)} aria-pressed={onlyMine}>
              Menunggu Saya ({docs.filter((d) => d.my_turn).length})
            </button>
          </div>
        </div>
        <p className="mt-2 text-xs text-slate-500">
          Tanda tangan &amp; PIN dibuat di menu profil (kanan atas → Edit Profil).
          {myStatus && (
            <span className={`ml-2 font-bold ${myStatus.has_signature && myStatus.has_pin ? "text-emerald-700" : "text-amber-800"}`}>
              {myStatus.has_signature && myStatus.has_pin ? "Siap menandatangani." : "Tanda tangan/PIN belum lengkap."}
            </span>
          )}
        </p>

        {formOpen && canManage && (
          <form onSubmit={submitForm} className="mt-4 space-y-3 rounded-2xl border border-slate-200 bg-slate-50/50 p-4">
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div>
                <label htmlFor="sig-type" className="field-label">Jenis Dokumen *</label>
                <select id="sig-type" className="field select-chevron" value={docType} onChange={(e) => changeDocType(e.target.value)}>
                  {DOC_TYPES.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="sig-title" className="field-label">Judul Dokumen *</label>
                <input id="sig-title" className="field" required maxLength={250} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contoh: Berita Acara Pemeriksaan Persediaan Q4" />
              </div>
              <div>
                <label htmlFor="sig-assignment" className="field-label">Terkait Penugasan</label>
                <select id="sig-assignment" className="field select-chevron" value={assignmentId} onChange={(e) => changeAssignment(e.target.value)}>
                  <option value="">— Tidak terkait —</option>
                  {assignments.map((a) => <option key={a.id} value={a.id}>{a.nomor_surat} — {a.judul}</option>)}
                </select>
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="sig-template" className="field-label">Template (slot penandatangan)</label>
                <select id="sig-template" className="field select-chevron" value={templateId} onChange={(e) => applyTemplate(e.target.value)}>
                  <option value="">Template otomatis sistem</option>
                  {eligibleTemplates.map((t) => <option key={t.id} value={t.id}>{t.nama}</option>)}
                </select>
                <p className="mt-1 text-xs text-slate-500">Tanpa template = template otomatis sistem sesuai jenis dokumen dan data penugasan.</p>
              </div>
              <div className="lg:col-span-2">
                <label htmlFor="sig-content" className="field-label">Isi Dokumen *</label>
                <textarea id="sig-content" className="field font-mono text-xs leading-relaxed" rows={8} required value={content} onChange={(e) => { setContent(e.target.value); setContentAuto(false); }} placeholder="Tempel isi surat tugas / berita acara / tanggapan manajemen / LHA di sini…" />
              </div>
            </div>

            <div>
              <div className="flex items-center justify-between gap-2">
                <span className="field-label">Penandatangan (berurutan) *</span>
                <button type="button" className="btn-secondary px-3" onClick={() => setSignerRows([...signerRows, { user_id: "", jabatan: "" }])}>
                  + Tambah Penandatangan
                </button>
              </div>
              <div className="space-y-2">
                {signerRows.map((row, idx) => (
                  <div key={idx} className="grid gap-2 rounded-lg border border-slate-900/10 bg-surface p-2 sm:grid-cols-[40px_minmax(0,1fr)_minmax(0,1fr)_auto]">
                    <span className="flex items-center justify-center text-sm font-bold text-slate-500">{idx + 1}</span>
                    <select
                      aria-label={`Pengguna penandatangan ${idx + 1}`}
                      className="field select-chevron"
                      value={row.user_id}
                      onChange={(e) => setSignerRows(signerRows.map((r, i) => (i === idx ? { ...r, user_id: e.target.value } : r)))}
                    >
                      <option value="">Pilih pengguna…</option>
                      {candidatesForRow(row.user_id).map((cand) => (
                        <option key={cand.id} value={cand.id}>{cand.nama} ({CANONICAL_ROLE_LABELS[canonicalRole({ role: cand.role as never, job_level: cand.job_level, canonical_role: cand.canonical_role })]})</option>
                      ))}
                    </select>
                    <input
                      aria-label={`Jabatan penandatangan ${idx + 1}`}
                      className="field"
                      value={row.jabatan}
                      maxLength={120}
                      placeholder="Jabatan (mis. Manager Operasional)"
                      onChange={(e) => setSignerRows(signerRows.map((r, i) => (i === idx ? { ...r, jabatan: e.target.value } : r)))}
                    />
                    <button type="button" className="btn-ghost px-2 text-red-700" disabled={signerRows.length === 1} onClick={() => setSignerRows(signerRows.filter((_, i) => i !== idx))}>
                      Hapus
                    </button>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <button type="submit" className="btn-primary px-4" disabled={saving}>
                {saving ? "Menyimpan…" : editId ? "Simpan Perubahan" : "Buat Dokumen & Kirim ke Penandatangan Pertama"}
              </button>
              <button type="button" className="btn-secondary px-4" onClick={() => { setFormOpen(false); resetForm(); }}>
                Batal
              </button>
            </div>
          </form>
        )}

        <div className="mt-5 rounded-2xl border border-teal-700/20 bg-teal-50/40 p-4" aria-label="Inbox tanda tangan terpusat">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-800">Inbox TTD Lintas Entitas</h3>
            <span className="text-xs font-semibold text-slate-500">{inbox.length} menunggu</span>
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-600">
            Permintaan TTD lintas entitas (temuan, action plan, laporan, dst.) yang menunggu giliran Anda.
          </p>
          {inbox.length === 0 ? (
            <p className="mt-2 text-xs italic text-slate-500">Tidak ada permintaan TTD untuk Anda.</p>
          ) : (
            <ul className="mt-2 divide-y divide-slate-900/10">
              {inbox.map((item) => (
                <li key={item.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{CENTRAL_ENTITY_LABELS[item.entity_type] || item.entity_type}</p>
                    <p className="text-xs text-slate-500">
                      {item.signer_role}{item.slot ? ` · slot ${item.slot}` : ""}{item.document_version ? ` · versi ${item.document_version}` : ""} · {formatTanggal(item.created_at)}
                    </p>
                  </div>
                  <button type="button" className="btn-primary px-4" onClick={() => navigate(centralTarget(item))}>
                    Buka untuk TTD
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        {loading ? (
          <div className="flex items-center justify-center gap-2 p-8 font-medium text-slate-600"><Spinner className="h-5 w-5 text-teal-700" />Memuat dokumen tanda tangan…</div>
        ) : visibleDocs.length === 0 ? (
          <EmptyState
            icon="check"
            title={onlyMine ? "Tidak ada dokumen yang menunggu tanda tangan Anda." : "Belum ada dokumen tanda tangan."}
            desc={canManage ? "Buat dokumen pertama dengan tombol Buat Dokumen." : "Anda akan melihat dokumen di sini bila ditunjuk sebagai penandatangan."}
          />
        ) : (
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm text-left">
              <thead className="border-b border-slate-900/10 bg-slate-900/[0.04]">
                <tr>
                  <th scope="col" className="th">Dokumen</th>
                  <th scope="col" className="th">Jenis</th>
                  <th scope="col" className="th">Versi</th>
                  <th scope="col" className="th">Penandatangan</th>
                  <th scope="col" className="th">Status</th>
                  <th scope="col" className="th text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-900/10">
                {visibleDocs.map((doc) => (
                  <tr key={doc.id} className={`hover:bg-slate-900/5 ${doc.my_turn ? "bg-teal-50/60" : ""}`}>
                    <td className="px-4 py-2.5">
                      <span className="font-medium text-slate-800">{doc.title}</span>
                      <span className="block text-xs text-slate-500">{formatTanggal(doc.created_at)}{doc.created_by_nama ? ` · ${doc.created_by_nama}` : ""}</span>
                    </td>
                    <td className="px-4 py-2.5 text-slate-600">{DOC_TYPE_LABELS[doc.doc_type] || doc.doc_type}</td>
                    <td className="px-4 py-2.5 tabular-nums text-slate-600">v{doc.version}</td>
                    <td className="px-4 py-2.5 text-slate-600">
                      {doc.signer_signed ?? 0}/{doc.signer_total ?? 0}
                      {doc.my_turn && <span className="ml-1 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-bold text-amber-800">Giliran Anda</span>}
                    </td>
                    <td className="px-4 py-2.5">
                      <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-bold ${STATUS_STYLE[doc.status] || STATUS_STYLE.superseded}`}>
                        {STATUS_LABELS[doc.status] || doc.status}
                      </span>
                    </td>
                    <td className="px-4 py-2.5 text-right">
                      <button type="button" className="inline-flex min-h-[44px] items-center rounded-lg px-2.5 text-sm font-bold text-teal-700 hover:bg-teal-50 lg:min-h-[32px]" onClick={() => void openDetail(doc.id)}>
                        Buka
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* Detail dokumen */}
      {detail && (
        <div className="fixed inset-0 z-[120] flex flex-col bg-app" role="dialog" aria-modal="true" aria-label="Detail dokumen tanda tangan">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-900/10 bg-surface px-4 py-3 shadow-sm sm:px-6">
            <div className="min-w-0">
              <h3 className="truncate text-base font-bold text-slate-900 sm:text-lg">{detail.title}</h3>
              <p className="text-xs text-slate-500">
                {DOC_TYPE_LABELS[detail.doc_type] || detail.doc_type} · versi {detail.version} · dibuat {formatTanggal(detail.created_at)}
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-secondary px-3" onClick={printSigned}>Cetak / Simpan PDF</button>
              {detail.my_turn && (
                <>
                  <button type="button" className="btn-primary px-4" onClick={() => setSignOpen(true)}>Tanda Tangan</button>
                  <button type="button" className="btn-warning px-4" onClick={() => setRejectOpen(true)}>Tolak</button>
                </>
              )}
              {canManage && detail.status === "in_progress" && !(detail.signers ?? []).some((s) => s.status !== "pending") && (
                <button type="button" className="btn-secondary px-3" onClick={() => startEdit(detail)}>Edit</button>
              )}
              {(detail.status === "rejected" || detail.status === "signed_all") && canManage && (
                <button type="button" className="btn-secondary px-3" onClick={() => setReviseTarget(detail)}>Revisi (Versi Baru)</button>
              )}
              {user.role === "Admin" && (
                <button type="button" className="btn-danger px-3" onClick={() => setDeleteTarget(detail)}>Arsipkan</button>
              )}
              {isAdminSystem(user) && (
                <button
                  type="button"
                  className="btn-danger px-3"
                  onClick={() => {
                    void (async () => {
                      if (await confirmPermanentDelete(`dokumen TTD "${detail.title}"`, `/api/admin/permanent/signature-documents/${detail.id}`)) {
                        setDetail(null);
                        await loadDocs();
                      }
                    })();
                  }}
                >
                  Hapus Permanen
                </button>
              )}
              <button type="button" className="btn-ghost px-3" onClick={() => setDetail(null)}>Tutup</button>
            </div>
          </header>

          <div className="flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-5xl space-y-4 p-4 sm:p-6">
              <div className="flex flex-wrap gap-2 text-xs">
                <span className={`rounded-full border px-2.5 py-1 font-bold ${STATUS_STYLE[detail.status] || STATUS_STYLE.superseded}`}>{STATUS_LABELS[detail.status] || detail.status}</span>
                <span className="rounded-full border border-slate-300 bg-slate-100 px-2.5 py-1 font-bold text-slate-700">
                  {detail.signers?.filter((s) => s.status === "signed").length ?? 0}/{detail.signers?.length ?? 0} tanda tangan
                </span>
                {detail.document_hash && (
                  <span className="rounded-full border border-emerald-200 bg-emerald-50 px-2.5 py-1 font-mono text-[11px] text-emerald-800">
                    SHA-256 {detail.document_hash.slice(0, 16)}…
                  </span>
                )}
              </div>

              <div className="document-paper rounded-2xl border border-slate-200 p-5 shadow-panel sm:p-8">
                <header className="flex items-start gap-4 border-b-2 border-slate-900/70 pb-3">
                  <img src={logoUrl} alt="" className="h-12 w-12 shrink-0 object-contain" onError={(e) => { e.currentTarget.style.display = "none"; }} />
                  <div>
                    <p className="font-bold text-slate-900">{branding.company_name || branding.app_name}</p>
                    <p className="text-xs font-bold uppercase tracking-[0.18em] text-slate-600">{branding.app_subtitle}</p>
                  </div>
                </header>
                <pre className="mt-4 whitespace-pre-wrap font-sans text-sm leading-relaxed text-slate-900">{detail.content}</pre>

                <div className="mt-6 grid gap-4 border-t border-slate-900/10 pt-4 sm:grid-cols-2 lg:grid-cols-3">
                  {(detail.signers ?? []).map((signer) => (
                    <div key={signer.id} className="rounded-lg border border-slate-900/10 p-3 text-center text-xs">
                      {signer.status === "signed" && signatureImages[signer.id] ? (
                        <img src={signatureImages[signer.id]} alt={`Tanda tangan ${signer.user_nama}`} className="mx-auto mb-1 h-14 w-auto max-w-[180px] object-contain" />
                      ) : (
                        <div className={`mb-2 flex h-14 items-center justify-center rounded border border-dashed text-[11px] ${signer.status === "rejected" ? "border-red-300 bg-red-50 text-red-700" : signer.status === "signed" ? "border-emerald-300 bg-emerald-50 text-emerald-700" : "border-slate-300 bg-slate-50 text-slate-500"}`}>
                          {signer.status === "signed" ? "Tertanda" : signer.status === "rejected" ? "Ditolak" : `Menunggu (#${signer.sign_order})`}
                        </div>
                      )}
                      <p className="font-bold text-slate-900 underline">{signer.user_nama}</p>
                      <p className="text-slate-600">{signer.jabatan || "Penandatangan"}</p>
                      <p className="text-slate-500">{signer.signed_at ? formatTanggal(signer.signed_at) : "Belum ditandatangani"}</p>
                      {signer.reject_reason && <p className="mt-1 text-red-700">Alasan: {signer.reject_reason}</p>}
                    </div>
                  ))}
                </div>

                {detail.status === "signed_all" && qrDataUrl && detail.verify_token && (
                  <div className="mt-5 flex flex-wrap items-center gap-3 border-t border-dashed border-slate-400 pt-3 text-xs text-slate-600">
                    <img src={qrDataUrl} alt="QR verifikasi dokumen" className="h-20 w-20" />
                    <div>
                      <p className="font-bold text-slate-800">Dokumen terkunci &amp; terverifikasi</p>
                      <p className="break-all">{window.location.origin}/verify/{detail.verify_token}</p>
                      {detail.document_hash && <p className="mt-1 break-all font-mono text-[10px]">SHA-256: {detail.document_hash}</p>}
                    </div>
                  </div>
                )}
              </div>

              {(detail.events ?? []).length > 0 && (
                <div className="rounded-xl border border-slate-900/10 bg-surface p-5">
                  <h4 className="text-sm font-bold text-slate-900">Jejak Aktivitas Dokumen</h4>
                  <ul className="mt-2 max-h-64 space-y-1.5 overflow-y-auto text-xs">
                    {(detail.events ?? []).map((ev) => (
                      <li key={ev.id} className="rounded-lg border border-slate-900/10 bg-slate-900/[0.02] px-3 py-2">
                        <span className="font-bold text-slate-800">{ev.action}</span>
                        <span className="text-slate-500"> · {formatTanggal(ev.created_at)}{ev.user_nama ? ` · ${ev.user_nama}` : ""}{ev.device ? ` · ${ev.device}` : ""}</span>
                        <span className="block text-slate-600">{ev.detail}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Modal PIN tanda tangan */}
      {signOpen && detail && (
        <div className="fixed inset-0 z-[130] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Masukkan PIN tanda tangan">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm" onClick={() => { if (!signBusy) setSignOpen(false); }} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-surface p-5 shadow-pop">
              <h3 className="text-base font-semibold text-slate-900">Konfirmasi Tanda Tangan</h3>
              <p className="mt-1 text-sm leading-relaxed text-slate-600">
                Anda akan menandatangani <strong>{detail.title}</strong> sebagai{" "}
                <strong>{detail.my_signer?.jabatan || "penandatangan"}</strong>. Masukkan PIN tanda tangan Anda.
              </p>
              {myStatus && (!myStatus.has_signature || !myStatus.has_pin) && (
                <div role="alert" className="mt-3 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
                  Tanda tangan atau PIN Anda belum lengkap. Atur dulu di menu profil (kanan atas → Edit Profil → Tanda Tangan &amp; PIN).
                </div>
              )}
              <label htmlFor="sign-pin" className="field-label mt-3">PIN Tanda Tangan</label>
              <input
                id="sign-pin"
                className="field text-center text-lg tracking-[0.5em]"
                type="password"
                inputMode="numeric"
                autoComplete="current-password"
                maxLength={12}
                placeholder="••••••"
                value={pin}
                onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))}
              />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn-secondary px-4" disabled={signBusy} onClick={() => setSignOpen(false)}>Batal</button>
                <button type="button" className="btn-primary px-5" disabled={signBusy} onClick={() => void doSign()}>
                  {signBusy ? "Menandatangani…" : "Tanda Tangan Sekarang"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Modal tolak tanda tangan */}
      {rejectOpen && detail && (
        <div className="fixed inset-0 z-[130] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Tolak tanda tangan">
          <div className="fixed inset-0 bg-slate-900/45 backdrop-blur-sm" onClick={() => { if (!rejectBusy) setRejectOpen(false); }} />
          <div className="flex min-h-full items-center justify-center p-4">
            <div className="relative w-full max-w-md rounded-2xl border border-slate-200 bg-surface p-5 shadow-pop">
              <h3 className="text-base font-semibold text-slate-900">Tolak Menandatangani</h3>
              <p className="mt-1 text-sm text-slate-600">Alasan wajib diisi dan akan dikirim ke pembuat dokumen. Dokumen berstatus ditolak; revisi harus versi baru.</p>
              <label htmlFor="reject-reason" className="field-label mt-3">Alasan Penolakan *</label>
              <textarea id="reject-reason" className="field" rows={3} maxLength={1000} value={rejectReason} onChange={(e) => setRejectReason(e.target.value)} placeholder="Contoh: Isi laporan perlu diperbaiki pada bagian rekomendasi." />
              <div className="mt-4 flex justify-end gap-2">
                <button type="button" className="btn-secondary px-4" disabled={rejectBusy} onClick={() => setRejectOpen(false)}>Batal</button>
                <button type="button" className="btn-warning px-5" disabled={rejectBusy || rejectReason.trim().length < 3} onClick={() => void doReject()}>
                  {rejectBusy ? "Memproses…" : "Tolak Tanda Tangan"}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      <ConfirmDialog
        open={reviseTarget !== null}
        title="Buat Versi Baru?"
        message={reviseTarget ? `Dokumen "${reviseTarget.title}" akan direvisi menjadi versi ${reviseTarget.version + 1}. Dokumen lama tetap tersimpan, tetapi semua penandatangan harus menandatangani ulang.` : ""}
        confirmLabel="Ya, Buat Versi Baru"
        tone="warning"
        busy={reviseBusy}
        onCancel={() => { if (!reviseBusy) setReviseTarget(null); }}
        onConfirm={() => void confirmRevise()}
      />
      <ConfirmDialog
        open={deleteTarget !== null}
        title="Arsipkan Dokumen Tanda Tangan"
        message={deleteTarget ? `Arsipkan "${deleteTarget.title}"? Dokumen, tanda tangan, dan riwayatnya tetap tersimpan untuk retensi audit.` : ""}
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={deleteBusy}
        onCancel={() => { if (!deleteBusy) setDeleteTarget(null); }}
        onConfirm={() => void confirmDelete()}
      />
      {detailBusy && (
        <div className="fixed bottom-4 right-4 z-[140] rounded-full border border-slate-900/10 bg-surface px-4 py-2 text-sm font-semibold text-slate-700 shadow-pop">
          Memuat dokumen…
        </div>
      )}
    </div>
  );
}
