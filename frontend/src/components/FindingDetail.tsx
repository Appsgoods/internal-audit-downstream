import { FormEvent, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, apiDownload, apiUpload } from "../lib/api";
import { notify } from "../lib/toast";
import type { Comment, Finding, FindingVersion, User } from "../types";
import ConfirmDialog from "./ConfirmDialog";
import StatusPill from "./StatusPill";
import AppIcon from "./icons";

const PRIORITY: Record<string, { badge: string; label: string; desc: string }> = {
  Tinggi: {
    badge: "bg-red-500/15 text-red-200 border-red-500/40",
    label: "Prioritas Tinggi",
    desc: "Perlu tindak lanjut segera. Berpotensi berdampak signifikan pada operasional, kepatuhan, atau keuangan.",
  },
  Sedang: {
    badge: "bg-amber-500/15 text-amber-200 border-amber-500/40",
    label: "Prioritas Sedang",
    desc: "Ditindaklanjuti sesuai target yang disepakati tanpa mengabaikan risiko yang ada.",
  },
  Rendah: {
    badge: "bg-emerald-500/15 text-emerald-200 border-emerald-500/40",
    label: "Prioritas Rendah",
    desc: "Dapat dijadwalkan pada siklus perbaikan berikutnya.",
  },
};

const STATUS_HELP: Record<string, string> = {
  Open: "Temuan baru dibuat dan menunggu PIC memulai tindak lanjut.",
  "In Progress": "PIC sedang mengerjakan tindak lanjut.",
  "Menunggu Verifikasi": "PIC telah mengirim tindak lanjut; menunggu verifikasi Auditor/Admin.",
  "Perlu Perbaikan": "Tindak lanjut dikembalikan untuk diperbaiki PIC.",
  Closed: "Temuan telah diverifikasi dan ditutup.",
};

const ACTIVITY_LABEL: Record<string, string> = {
  FINDING_CREATE: "Temuan dibuat",
  FINDING_EDIT: "Temuan diperbarui",
  FINDING_VERIFY: "Temuan diverifikasi",
  FINDING_CLOSE: "Temuan ditutup",
  FINDING_REVISION: "Revisi diminta",
  FINDING_RESTORE_VERSION: "Versi dipulihkan",
  PIC_PROGRESS: "PIC memproses",
  PIC_SUBMIT: "PIC kirim verifikasi",
  AUDITOR_VERIFY: "Auditor verifikasi",
  AUDITOR_RETURN: "Auditor kembalikan",
  AUDITOR_EDIT: "Auditor edit",
  EVIDENCE_UPLOAD: "Bukti diunggah",
  EVIDENCE_DELETE: "Bukti dihapus",
};

function activityDotClass(type: string): string {
  if (type.startsWith("PIC_")) return "border-cyan-400/60 bg-cyan-500/40";
  if (type.startsWith("AUDITOR_")) return "border-violet-400/60 bg-violet-500/40";
  if (type.startsWith("EVIDENCE_")) return "border-amber-400/60 bg-amber-500/40";
  return "border-teal-400/60 bg-teal-500/40";
}

function fmtDate(value?: string | null) {
  return value ? new Date(value).toLocaleString("id-ID") : "-";
}

export default function FindingDetail({ findingId, user, onClose }: { findingId: string; user: User; onClose: () => void; }) {
  const [finding, setFinding] = useState<Finding | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [versions, setVersions] = useState<FindingVersion[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [newComment, setNewComment] = useState("");
  const [editingCommentId, setEditingCommentId] = useState<string | null>(null);
  const [discussionOpen, setDiscussionOpen] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const [uploading, setUploading] = useState<string | null>(null);
  const [evidenceBusy, setEvidenceBusy] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);

  const [activityFilter, setActivityFilter] = useState("semua");
  const [showActivities, setShowActivities] = useState(true);
  const [workflowBusy, setWorkflowBusy] = useState<string | null>(null);
  const [planBusy, setPlanBusy] = useState<string | null>(null);
  const [returnPlanId, setReturnPlanId] = useState<string | null>(null);
  const [returnNote, setReturnNote] = useState("");
  const [revisionOpen, setRevisionOpen] = useState(false);
  const [revisionNote, setRevisionNote] = useState("");
  const [versionBusy, setVersionBusy] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    tone: "danger" | "warning" | "primary";
    onConfirm: () => Promise<void>;
  } | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);

  const canReview = user.role === "Admin" || user.role === "Auditor";

  const loadSeqRef = useRef(0);

  async function loadData() {
    const seq = ++loadSeqRef.current;
    setLoading(true);
    try {
      const findingReq = api<{ data: Finding }>(`/api/findings/${findingId}`);
      const commentsReq = api<{ data: Comment[] }>(`/api/comments/${findingId}`);
      const versionsReq = user.role !== "PIC"
        ? api<{ data: FindingVersion[] }>(`/api/findings/${findingId}/versions`).catch(() => ({ data: [] as FindingVersion[] }))
        : Promise.resolve({ data: [] as FindingVersion[] });

      const [findingRes, commentsRes, versionsRes] = await Promise.all([findingReq, commentsReq, versionsReq]);
      if (loadSeqRef.current !== seq) return;
      setFinding(findingRes.data);
      setComments(commentsRes.data || []);
      setVersions(versionsRes.data || []);
      setError(null);
    } catch (e) {
      if (loadSeqRef.current !== seq) return;
      setError(e instanceof Error ? e.message : "Gagal memuat detail");
    } finally {
      if (loadSeqRef.current === seq) setLoading(false);
    }
  }

  async function refreshComments() {
    const seq = loadSeqRef.current;
    try {
      const res = await api<{ data: Comment[] }>(`/api/comments/${findingId}`);
      if (loadSeqRef.current === seq) setComments(res.data || []);
    } catch { /* diamkan polling error */ }
  }

  useEffect(() => {
    setActivityFilter("semua");
    setShowActivities(true);
    setFinding(null);
    setComments([]);
    setVersions([]);
    setError(null);
    setNewComment("");
    setEditingCommentId(null);
    setReturnPlanId(null);
    setReturnNote("");
    setRevisionOpen(false);
    setRevisionNote("");
    setConfirmState(null);
    loadData();
  }, [findingId]);

  // Sinkronisasi diskusi lewat polling hemat: tiap 60 detik, hanya saat tab terlihat.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") refreshComments();
    }, 60000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findingId]);

  // Tutup modal teratas atau drawer detail saat menekan Escape.
  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.key !== "Escape") return;
      if (confirmState) return;
      if (returnPlanId) {
        if (!planBusy) setReturnPlanId(null);
        return;
      }
      if (revisionOpen) {
        if (!workflowBusy) setRevisionOpen(false);
        return;
      }
      onClose();
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [confirmState, returnPlanId, planBusy, revisionOpen, workflowBusy, onClose]);

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!newComment.trim()) return;
    setSubmitting(true);
    try {
      if (editingCommentId) {
        await api("/api/comments/" + findingId + "/" + editingCommentId, { method: "PATCH", body: JSON.stringify({ content: newComment }) });
        notify.success("Komentar diperbarui");
      } else {
        await api("/api/comments/" + findingId, { method: "POST", body: JSON.stringify({ content: newComment }) });
        notify.success("Komentar terkirim");
      }
      setNewComment("");
      setEditingCommentId(null);
      await refreshComments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal kirim komentar");
    } finally { setSubmitting(false); }
  }

  async function updateActionPlan(planId: string, status: string, verification_note?: string) {
    if (planBusy) return;
    setPlanBusy(planId);
    try {
      await api(`/api/findings/${findingId}/action-plans/${planId}`, {
        method: "PATCH",
        body: JSON.stringify({ status, verification_note }),
      });
      notify.success("Action Plan diperbarui");
      setReturnPlanId(null);
      setReturnNote("");
      await loadData();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memperbarui Action Plan");
    } finally {
      setPlanBusy(null);
    }
  }

  async function runWorkflow(action: "verify" | "request_revision" | "close", note?: string) {
    setWorkflowBusy(action);
    try {
      const res = await api<{ message: string }>(`/api/findings/${findingId}/workflow`, {
        method: "POST",
        body: JSON.stringify({ action, note }),
      });
      notify.success(res.message || "Status temuan diperbarui");
      setRevisionOpen(false);
      setRevisionNote("");
      await loadData();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memperbarui status temuan");
    } finally {
      setWorkflowBusy(null);
    }
  }

  function triggerUpload(planId: string) {
    setActivePlanId(planId);
    fileInputRef.current?.click();
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activePlanId) return;
    if (file.size > 10 * 1024 * 1024) return notify.error("Maksimal 10MB");

    setUploading(activePlanId);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("finding_id", findingId);
    formData.append("action_plan_id", activePlanId);

    try {
      await apiUpload("/api/evidence/upload", formData);
      notify.success("Bukti berhasil diunggah");
      await loadData();
    } catch (err) { notify.error(err instanceof Error ? err.message : "Gagal upload file"); }
    finally {
      setUploading(null); setActivePlanId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function downloadEvidence(evId: string, fileName: string) {
    try {
      await apiDownload(`/api/evidence/${evId}`, fileName || "evidence");
    } catch (err) {
      notify.error(err instanceof Error ? err.message : "Gagal membuka file. Pastikan Anda memiliki akses.");
    }
  }

  function deleteEvidence(evId: string, fileName: string) {
    setConfirmState({
      title: "Hapus Bukti Permanen",
      message: `Hapus bukti "${fileName}" secara permanen? File akan dihapus dari penyimpanan R2.`,
      confirmLabel: "Hapus Bukti",
      tone: "danger",
      onConfirm: async () => {
        setEvidenceBusy(evId);
        try {
          await api(`/api/evidence/${evId}`, { method: "DELETE" });
          notify.success("Bukti dihapus dan penyimpanan R2 dibebaskan");
          await loadData();
        } catch (e) {
          notify.error(e instanceof Error ? e.message : "Gagal menghapus bukti");
        } finally {
          setEvidenceBusy(null);
        }
      },
    });
  }

  function restoreVersion(versionId: string) {
    setConfirmState({
      title: "Pulihkan Versi Temuan",
      message: "Pulihkan temuan ke versi ini? Perubahan saat ini akan disimpan sebagai versi baru terlebih dahulu.",
      confirmLabel: "Pulihkan Versi",
      tone: "warning",
      onConfirm: async () => {
        setVersionBusy(versionId);
        try {
          await api(`/api/findings/${findingId}/versions/${versionId}/restore`, { method: "PATCH" });
          notify.success("Versi temuan dipulihkan");
          await loadData();
        } catch (e) {
          notify.error(e instanceof Error ? e.message : "Gagal memulihkan versi");
        } finally {
          setVersionBusy(null);
        }
      },
    });
  }

  const plans = finding?.action_plans ?? [];
  const allVerified = plans.length > 0 && plans.every((p) => p.status === "Terverifikasi");
  const priority = finding ? PRIORITY[finding.prioritas] ?? PRIORITY.Sedang : PRIORITY.Sedang;
  const combinedActivities = [
    ...(finding?.finding_activities ?? []).map((a) => ({
      id: a.id, actor_nama: a.actor_nama, actor_role: a.actor_role,
      activity_type: a.activity_type, detail: a.detail, created_at: a.created_at,
    })),
    ...(finding?.activities ?? []).map((a) => ({
      id: a.id, actor_nama: a.actor_nama, actor_role: a.actor_role,
      activity_type: a.activity_type, detail: a.detail, created_at: a.created_at,
    })),
  ].sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
  const activityTypes = Array.from(new Set(combinedActivities.map((a) => a.activity_type)));
  const shownActivities = activityFilter === "semua"
    ? combinedActivities
    : combinedActivities.filter((a) => a.activity_type === activityFilter);

  return createPortal(
    <>
      <input type="file" ref={fileInputRef} className="hidden" accept=".pdf,.doc,.docx,.xls,.xlsx,.ppt,.pptx,.jpg,.jpeg,.png,.webp" onChange={handleFileUpload} />

      <div className="fixed inset-0 z-[100] flex flex-col bg-app" role="dialog" aria-modal="true" aria-label="Detail temuan">
        {/* Header layar penuh */}
        <header className="flex flex-shrink-0 items-start justify-between gap-4 border-b border-white/10 bg-white/5 px-4 py-3 lg:px-8">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-[11px] font-mono font-bold">
              <span className="text-teal-400">{finding?.no_laporan || "MEMUAT..."}</span>
              <span className="text-slate-400">|</span>
              <span className="text-slate-200">{finding?.nama_pt || ""}</span>
            </div>
            <h2 title={finding?.judul || undefined} className="mt-1 line-clamp-2 text-lg font-bold text-white leading-tight lg:text-2xl">{finding?.judul}</h2>
          </div>
          <div className="flex items-center gap-2">
            <button onClick={loadData} disabled={loading} className="flex h-10 items-center gap-2 rounded-xl border border-white/10 bg-white/5 px-3 sm:px-4 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50">
              <AppIcon name="refresh" className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
              <span className="hidden sm:inline">{loading ? "Memuat..." : "Muat ulang"}</span>
            </button>
            <button onClick={onClose} className="flex h-10 w-10 items-center justify-center rounded-full bg-white/5 text-white transition-colors hover:bg-white/20" aria-label="Tutup"><AppIcon name="x" className="h-5 w-5" /></button>
          </div>
        </header>

        {/* Sub-navigasi section */}
        <nav aria-label="Bagian detail temuan" className="flex shrink-0 gap-2 overflow-x-auto border-b border-white/10 bg-surface/60 px-4 py-2 lg:px-8">
          {[
            ["Ringkasan", "detail-ringkas"],
            ...(canReview ? [["Verifikasi", "detail-verifikasi"]] : []),
            ["Action Plan", "detail-actionplan"],
            ["Riwayat", "detail-riwayat"],
            ...(user.role !== "PIC" ? [["Versi", "detail-versi"]] : []),
            ["Diskusi", "detail-diskusi"],
          ].map(([label, id]) => (
            <button
              key={id}
              type="button"
              onClick={() => document.getElementById(id)?.scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" })}
              className="whitespace-nowrap rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] font-bold text-slate-200 transition-colors hover:bg-white/10"
            >
              {label}
            </button>
          ))}
        </nav>

        {/* Isi */}
        <div className="flex-1 overflow-y-auto">
          <div className="mx-auto grid max-w-[1400px] gap-6 p-4 lg:grid-cols-[minmax(0,1fr)_minmax(360px,440px)] lg:p-8">
            {/* KOLOM KIRI */}
            <div className="space-y-6">
              {loading && !finding ? (
                <div className="space-y-6" aria-busy="true" aria-label="Memuat detail temuan">
                  <div className="h-48 animate-pulse rounded-xl border border-white/10 bg-white/5" />
                  <div className="h-64 animate-pulse rounded-xl border border-white/10 bg-white/5" />
                  <div className="h-40 animate-pulse rounded-xl border border-white/10 bg-white/5" />
                </div>
              ) : error ? (
                <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-red-200">
                  <span>{error}</span>
                  <button type="button" onClick={loadData} className="rounded-lg border border-red-400/40 px-3 py-1.5 text-xs font-bold text-red-100 transition-colors hover:bg-red-500/20">Coba lagi</button>
                </div>
              ) : finding && (
                <>
                  {/* Ringkasan */}
                  <section id="detail-ringkas" className="scroll-mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5">
                    <div className="mb-4 flex flex-wrap items-center gap-2">
                      <StatusPill text={finding.prioritas} kind="prioritas" title={priority.desc} />
                      <StatusPill text={finding.status} title={STATUS_HELP[finding.status] ?? undefined} />
                      {finding.risk_level && (
                        <span className="inline-flex items-center whitespace-nowrap rounded-full border border-teal-500/40 bg-teal-500/10 px-3 py-1 text-[11px] font-bold text-teal-200">
                          Resiko: {finding.risk_level}
                        </span>
                      )}
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-slate-200">{finding.tipe_risiko}</span>
                      <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-[11px] text-slate-200">Nilai: Rp {(finding.nilai_temuan || 0).toLocaleString("id-ID")}</span>
                    </div>

                    <div className="mt-4 space-y-3 text-sm text-slate-200">
                      <div className="grid grid-cols-2 gap-3 rounded-xl border border-white/10 bg-black/30 p-4 lg:grid-cols-3">
                        {[
                          ["No. Laporan", finding.no_laporan],
                          ["Periode", finding.periode],
                          ["Nama PT", finding.nama_pt],
                          ["Tanggal Audit", finding.tanggal_audit || "-"],
                          ["Tipe Risiko", finding.tipe_risiko],
                          ["Nilai Temuan", `Rp ${(finding.nilai_temuan || 0).toLocaleString("id-ID")}`],
                        ].map(([label, value]) => (
                          <div key={label} className="min-w-0">
                            <div className="text-xs font-semibold text-slate-300">{label}</div>
                            <div className="mt-0.5 break-words text-slate-100">{value || "-"}</div>
                          </div>
                        ))}
                      </div>
                      {finding.faktor_penyebab && (
                        <div>
                          <strong className="text-white">Penyebab</strong>
                          <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">{finding.faktor_penyebab}</p>
                        </div>
                      )}
                      {finding.indikasi_risiko && (
                        <div>
                          <strong className="text-white">Dampak Resiko</strong>
                          <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">{finding.indikasi_risiko}</p>
                        </div>
                      )}
                      <div>
                        <strong className="text-white">Deskripsi Temuan</strong>
                        <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">{finding.deskripsi}</p>
                      </div>
                      <div>
                        <strong className="text-white">Action Plan / Rekomendasi</strong>
                        <p className="mt-1 whitespace-pre-wrap break-words text-slate-200">{finding.action_plan}</p>
                      </div>
                      {finding.revision_note && (
                        <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-100">
                          <strong className="font-bold">Catatan revisi terakhir:</strong> {finding.revision_note}
                        </div>
                      )}
                      {(finding.verified_at || finding.closed_at) && (
                        <p className="text-[11px] text-slate-400">
                          {finding.verified_at ? `Diverifikasi: ${fmtDate(finding.verified_at)}` : ""}
                          {finding.closed_at ? ` · Ditutup: ${fmtDate(finding.closed_at)}` : ""}
                        </p>
                      )}
                    </div>
                  </section>

                  {/* Panel alur kerja */}
                  {canReview && (
                    <section id="detail-verifikasi" className="scroll-mt-4 rounded-xl border border-teal-500/20 bg-teal-500/[0.04] p-5">
                      <h3 className="text-sm font-bold text-white">Verifikasi Temuan</h3>
                      <p className="mt-1 text-xs text-slate-300">
                        Gunakan panel ini untuk memverifikasi dan menutup temuan, meminta revisi, atau menutup secara manual (Admin).
                      </p>
                      <div className="mt-3 flex flex-wrap gap-2">
                        <button
                          type="button"
                          disabled={!allVerified || finding.status === "Closed" || workflowBusy !== null}
                          onClick={() => runWorkflow("verify")}
                          title={!allVerified ? "Semua Action Plan harus Terverifikasi sebelum menutup temuan" : ""}
                          className="rounded-xl bg-emerald-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-40"
                        >
                          {workflowBusy === "verify" ? "Memproses..." : "Verifikasi & Tutup"}
                        </button>
                        <button
                          type="button"
                          disabled={workflowBusy !== null}
                          onClick={() => { setRevisionNote(""); setRevisionOpen(true); }}
                          className="rounded-xl bg-amber-600 px-4 py-2.5 text-xs font-bold text-white transition-colors hover:bg-amber-500 disabled:opacity-40"
                        >
                          Minta Revisi
                        </button>
                        {user.role === "Admin" && (
                          <button
                            type="button"
                            disabled={workflowBusy !== null || finding.status === "Closed"}
                            onClick={() => setConfirmState({
                              title: "Tutup Temuan Manual",
                              message: "Tutup temuan ini secara manual? Status temuan akan langsung berubah menjadi Closed.",
                              confirmLabel: "Tutup Manual",
                              tone: "warning",
                              onConfirm: () => runWorkflow("close"),
                            })}
                            className="rounded-xl border border-white/15 bg-white/5 px-4 py-2.5 text-xs font-bold text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-40"
                          >
                            {workflowBusy === "close" ? "Memproses..." : "Tutup Manual"}
                          </button>
                        )}
                      </div>
                      {!allVerified && finding.status !== "Closed" && (
                        <p className="mt-2 text-[11px] text-amber-300/80">
                          Tombol "Verifikasi & Tutup" aktif setelah seluruh {plans.length} Action Plan berstatus Terverifikasi.
                        </p>
                      )}
                      {allVerified && finding.status !== "Closed" && (
                        <p className="mt-2 text-[11px] text-emerald-300/90">
                          Seluruh Action Plan sudah Terverifikasi. Klik "Verifikasi &amp; Tutup" untuk menyelesaikan temuan.
                        </p>
                      )}
                    </section>
                  )}

                  {/* Action Plan & bukti */}
                  <section id="detail-actionplan" className="scroll-mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5">
                    <h3 className="text-sm font-bold text-white">PIC, Tindak Lanjut & Bukti</h3>
                    {plans.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-slate-300"><AppIcon name="list" className="h-8 w-8 text-slate-400" />Belum ada action plan / PIC untuk temuan ini.</div>
                    ) : (
                      <div className="space-y-3">
                        {plans.map((ap) => (
                          <div key={ap.id} className="rounded-xl border border-white/10 bg-white/5 p-4">
                            <div className="flex flex-col justify-between gap-3 md:flex-row md:items-start">
                              <div className="min-w-0">
                                <div className="mb-1 text-sm font-bold text-white">PIC: {ap.pic_nama}</div>
                                <div className="flex flex-wrap items-center gap-2 text-xs text-slate-300">
                                  <span>Target: {ap.target_tanggal}</span>
                                  <StatusPill text={ap.status} />
                                </div>
                                <p className="mt-1 text-xs text-slate-300">{ap.tindakan}</p>
                                {ap.verification_note && <div className="mt-1 text-xs text-amber-300">Catatan auditor: {ap.verification_note}</div>}
                              </div>
                              <div className="flex flex-wrap items-center gap-2">
                                {finding.status !== "Closed" && user.role === "PIC" && ap.pic_id === user.id && ["Belum Jalan", "Jalan", "Perlu Perbaikan"].includes(ap.status) && (
                                  <>
                                    {ap.status !== "Jalan" && (
                                      <button
                                        type="button"
                                        disabled={planBusy !== null}
                                        onClick={() => updateActionPlan(ap.id, "Jalan")}
                                        className="inline-flex min-h-[40px] items-center rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 transition-colors hover:bg-white/10 disabled:opacity-50"
                                      >
                                        {planBusy === ap.id ? "Memproses..." : "Mulai / Proses"}
                                      </button>
                                    )}
                                    <button
                                      type="button"
                                      disabled={planBusy !== null}
                                      onClick={() => updateActionPlan(ap.id, "Selesai")}
                                      className="inline-flex min-h-[40px] items-center rounded-lg bg-teal-400 px-3 py-2 text-xs font-bold text-ink hover:bg-teal-300 disabled:opacity-50"
                                    >
                                      {planBusy === ap.id ? "Memproses..." : "Kirim Verifikasi"}
                                    </button>
                                  </>
                                )}
                                {canReview && ap.status === "Selesai" && ap.pic_id !== user.id && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={planBusy !== null}
                                      onClick={() => updateActionPlan(ap.id, "Terverifikasi")}
                                      className="inline-flex min-h-[40px] items-center rounded-lg bg-emerald-600 px-3 py-2 text-xs font-bold text-white hover:bg-emerald-500 disabled:opacity-50"
                                    >
                                      {planBusy === ap.id ? "Memproses..." : "Verifikasi"}
                                    </button>
                                    <button
                                      type="button"
                                      disabled={planBusy !== null}
                                      onClick={() => { setReturnNote(""); setReturnPlanId(ap.id); }}
                                      className="inline-flex min-h-[40px] items-center rounded-lg border border-amber-500/40 bg-transparent px-3 py-2 text-xs font-bold text-amber-200 transition-colors hover:bg-amber-500/10 disabled:opacity-50"
                                    >
                                      Kembalikan
                                    </button>
                                  </>
                                )}
                                {finding.status !== "Closed" && ap.status !== "Terverifikasi" && (user.role !== "PIC" || ap.pic_id === user.id) && (
                                  <button
                                    onClick={() => triggerUpload(ap.id)}
                                    disabled={uploading === ap.id}
                                    className="inline-flex min-h-[40px] items-center rounded-lg border border-teal-500/40 bg-transparent px-4 py-2 text-xs font-bold text-teal-200 transition-colors hover:bg-teal-500/10 disabled:opacity-50"
                                  >
                                    {uploading === ap.id ? "Mengunggah..." : "Upload Bukti"}
                                  </button>
                                )}
                              </div>
                            </div>

                            {/* Bukti untuk Action Plan ini */}
                            {(finding.evidence_files ?? []).filter((ev) => (ev as { action_plan_id?: string }).action_plan_id === ap.id).length > 0 && (
                              <div className="mt-3 space-y-2 border-t border-white/10 pt-3">
                                <div className="text-xs font-semibold text-slate-300">Bukti terlampir</div>
                                {(finding.evidence_files ?? [])
                                  .filter((ev) => (ev as { action_plan_id?: string }).action_plan_id === ap.id)
                                  .map((ev) => (
                                    <div key={ev.id} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/10 bg-black/20 p-2.5">
                                      <span className="flex min-w-0 items-center gap-2 text-sm text-slate-200">
                                        <AppIcon name="paperclip" className="h-4 w-4 shrink-0 text-teal-300" />
                                        <span className="min-w-0">
                                          <span className="block truncate" title={ev.file_name}>{ev.file_name}</span>
                                          <span className="block text-[11px] text-slate-300">
                                            {fmtDate(ev.created_at)}{ev.size_bytes ? ` · ${Math.max(1, Math.round(ev.size_bytes / 1024))} KB` : ""}
                                          </span>
                                        </span>
                                      </span>
                                      <div className="flex items-center gap-2">
                                        <button onClick={() => downloadEvidence(ev.id, ev.file_name)} className="inline-flex min-h-[36px] items-center rounded-lg bg-teal-400 px-3 py-2 text-xs font-bold text-ink hover:bg-teal-300">Buka</button>
                                        {canReview && finding.status !== "Closed" && ap.status !== "Terverifikasi" && ap.status !== "Selesai" && (
                                          <button
                                            onClick={() => deleteEvidence(ev.id, ev.file_name)}
                                            disabled={evidenceBusy === ev.id}
                                            className="inline-flex min-h-[36px] items-center rounded-lg border border-red-500/40 px-3 py-2 text-xs font-bold text-red-300 hover:bg-red-500/20 disabled:opacity-50"
                                          >
                                            {evidenceBusy === ev.id ? "..." : "Hapus"}
                                          </button>
                                        )}
                                      </div>
                                    </div>
                                  ))}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </section>

                  {/* Riwayat */}
                  <section id="detail-riwayat" className="scroll-mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5">
                    <div className="mb-3 flex flex-wrap items-center gap-2">
                      <h3 className="text-sm font-bold text-white">Riwayat Aktivitas</h3>
                      <span className="text-[11px] text-slate-400">({combinedActivities.length} aktivitas)</span>
                      <div className="ml-auto flex flex-wrap items-center gap-2">
                        <select
                          aria-label="Filter jenis aktivitas"
                          value={activityFilter}
                          onChange={(e) => setActivityFilter(e.target.value)}
                          className="min-h-[36px] rounded-lg border border-white/10 bg-black/30 px-2 py-2 text-xs text-slate-200 focus:outline-none focus:border-teal-400"
                        >
                          <option value="semua">Semua jenis</option>
                          {activityTypes.map((type) => (
                            <option key={type} value={type}>{ACTIVITY_LABEL[type] ?? type.replace(/_/g, " ")}</option>
                          ))}
                        </select>
                        <button
                          type="button"
                          onClick={() => setShowActivities((v) => !v)}
                          className="flex min-h-[36px] items-center rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 transition-colors hover:bg-white/10"
                        >
                          <span className="flex items-center gap-1.5">
                            {showActivities ? "Sembunyikan" : "Tampilkan"}
                            <span className={`transition-transform duration-200 ${showActivities ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-4 w-4" /></span>
                          </span>
                        </button>
                      </div>
                    </div>
                    {!showActivities ? (
                      <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-slate-300"><AppIcon name="history" className="h-8 w-8 text-slate-400" />Riwayat aktivitas disembunyikan. Klik "Tampilkan" untuk melihatnya ({shownActivities.length} sesuai filter).</div>
                    ) : combinedActivities.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-slate-300"><AppIcon name="history" className="h-8 w-8 text-slate-400" />Belum ada aktivitas.</div>
                    ) : shownActivities.length === 0 ? (
                      <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-slate-300"><AppIcon name="history" className="h-8 w-8 text-slate-400" />Tidak ada aktivitas untuk jenis ini. Coba filter lain, atau pilih "Semua jenis".</div>
                    ) : (
                      <ol className="relative space-y-3 border-l border-white/10 pl-4">
                        {shownActivities.map((activity) => (
                          <li key={activity.id} className="relative">
                            <span className={`absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full border ${activityDotClass(activity.activity_type)}`} />
                            <div className="flex flex-wrap items-center gap-2 text-[11px]">
                              <strong className="text-slate-200">{activity.actor_nama}</strong>
                              <span className="rounded bg-white/10 px-1.5 py-0.5 text-slate-300">{activity.actor_role}</span>
                              <span className="text-teal-300">{ACTIVITY_LABEL[activity.activity_type] ?? activity.activity_type.replace(/_/g, " ")}</span>
                              <time className="ml-auto text-slate-400">{fmtDate(activity.created_at)}</time>
                            </div>
                            {activity.detail && <p className="mt-0.5 text-xs text-slate-300">{activity.detail}</p>}
                          </li>
                        ))}
                      </ol>
                    )}
                  </section>

                  {/* Versi */}
                  {user.role !== "PIC" && (
                    <section id="detail-versi" className="scroll-mt-4 rounded-xl border border-white/10 bg-white/[0.03] p-5">
                      <h3 className="text-sm font-bold text-white">Riwayat Versi</h3>
                      <p className="mb-3 text-[11px] text-slate-400">Snapshot otomatis tersimpan setiap kali temuan diedit. Admin dapat memulihkan versi sebelumnya.</p>
                      {versions.length === 0 ? (
                        <div className="flex flex-col items-center gap-2 py-6 text-center text-sm text-slate-300"><AppIcon name="history" className="h-8 w-8 text-slate-400" />Belum ada versi tersimpan.</div>
                      ) : (
                        <div className="divide-y divide-white/5">
                          {versions.map((v) => (
                            <div key={v.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
                              <div className="min-w-0">
                                <div className="text-xs text-slate-200">{v.reason || "Perubahan temuan"}</div>
                                <div className="text-[11px] text-slate-400">{fmtDate(v.created_at)} · oleh {v.changed_by_nama || "sistem"}</div>
                              </div>
                              {user.role === "Admin" && (
                                <button
                                  onClick={() => restoreVersion(v.id)}
                                  disabled={versionBusy === v.id}
                                  className="inline-flex min-h-[36px] items-center rounded-lg border border-white/15 bg-white/5 px-3 py-2 text-xs font-bold text-slate-200 hover:bg-white/10 disabled:opacity-50"
                                >
                                  {versionBusy === v.id ? "Memulihkan..." : "Pulihkan"}
                                </button>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                    </section>
                  )}
                </>
              )}
            </div>

            {/* KOLOM KANAN: DISKUSI ala sosial media */}
            <aside id="detail-diskusi" className="scroll-mt-4 lg:sticky lg:top-6 lg:self-start">
              <div className="flex max-h-[70vh] flex-col overflow-hidden rounded-xl border border-white/10 bg-white/[0.03] lg:h-[calc(100vh-7rem)] lg:max-h-none">
                <div className="flex flex-shrink-0 items-center justify-between border-b border-white/10 bg-white/5 px-4 py-3">
                  <h3 className="text-sm font-bold text-white">Diskusi Temuan</h3>
                  <span className="flex items-center gap-2">
                    <span className="text-[11px] font-bold text-slate-300">{comments.length} komentar</span>
                    <button
                      type="button"
                      onClick={() => setDiscussionOpen(!discussionOpen)}
                      aria-expanded={discussionOpen}
                      aria-label={discussionOpen ? "Lipat diskusi" : "Buka diskusi"}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-white/10 bg-white/5 text-slate-200 transition-colors hover:bg-white/10 lg:hidden"
                    >
                      <span className={`transition-transform duration-200 ${discussionOpen ? "rotate-180" : ""}`}><AppIcon name="chevronDown" className="h-4 w-4" /></span>
                    </button>
                  </span>
                </div>

                <div className={`${discussionOpen ? "flex min-h-0 flex-1 flex-col" : "hidden"} lg:flex lg:min-h-0 lg:flex-1 lg:flex-col`}>
                <div className="flex-1 space-y-3 overflow-y-auto p-4">
                  {comments.length === 0 ? (
                    <div className="flex flex-col items-center gap-2 py-10 text-center text-sm text-slate-300"><AppIcon name="fileText" className="h-8 w-8 text-slate-400" />Belum ada komentar. Mulai diskusi di bawah.</div>
                  ) : (
                    comments.map((c) => (
                      <div key={c.id} className="flex gap-3">
                        <div className="flex h-9 w-9 flex-shrink-0 items-center justify-center rounded-full border border-teal-500/50 bg-teal-900 text-xs font-bold text-white">
                          {c.nama.charAt(0).toUpperCase()}
                        </div>
                        <div className="min-w-0 flex-1 rounded-xl rounded-tl-sm border border-white/10 bg-white/5 p-3">
                          <div className="mb-1 flex flex-wrap items-center gap-2">
                            <span className="text-xs font-bold text-slate-200">{c.nama}</span>
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[11px] uppercase text-slate-300">{c.role}</span>
                            <span className="ml-auto text-[11px] text-slate-400">{fmtDate(c.created_at)}</span>
                          </div>
                          <p className="whitespace-pre-wrap break-words text-sm text-slate-200">{c.content}</p>
                          {c.edited_at && <span className="text-[11px] text-slate-400"> • diedit</span>}
                          <div className="mt-1.5 flex gap-3">
                            {(c.user_id === user.id || user.role === "Admin") && (
                              <button type="button" onClick={() => { setEditingCommentId(c.id); setNewComment(c.content); }} className="inline-flex min-h-[36px] items-center px-2 text-[11px] font-bold text-amber-300">Edit</button>
                            )}
                            {(c.user_id === user.id || user.role === "Admin" || user.role === "Auditor") && (
                              <button
                                type="button"
                                onClick={() => setConfirmState({
                                  title: "Hapus Komentar",
                                  message: "Hapus komentar ini dari diskusi? Riwayat audit tetap disimpan.",
                                  confirmLabel: "Hapus Komentar",
                                  tone: "danger",
                                  onConfirm: async () => {
                                    try {
                                      await api("/api/comments/" + findingId + "/" + c.id, { method: "DELETE" });
                                      notify.success("Komentar dihapus");
                                      await refreshComments();
                                    } catch (err) {
                                      notify.error(err instanceof Error ? err.message : "Gagal menghapus komentar");
                                    }
                                  },
                                })}
                                className="inline-flex min-h-[36px] items-center px-2 text-[11px] font-bold text-red-300"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    ))
                  )}
                </div>

                <div className="flex-shrink-0 border-t border-white/10 bg-app p-3">
                  <form onSubmit={submitComment} className="flex items-end gap-2">
                    <textarea
                      rows={2}
                      maxLength={5000}
                      placeholder={editingCommentId ? "Edit komentar..." : "Tulis komentar atau balasan..."}
                      value={newComment}
                      onChange={(e) => setNewComment(e.target.value)}
                      className="flex-1 resize-y rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-sm text-white placeholder-slate-400 focus:border-teal-400 focus:outline-none"
                    />
                    <button type="submit" disabled={submitting || !newComment.trim()} className="rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-bold text-ink hover:bg-teal-300 disabled:opacity-50">
                      {editingCommentId ? "Simpan" : "Kirim"}
                    </button>
                    {editingCommentId && <button type="button" onClick={() => { setEditingCommentId(null); setNewComment(""); }} className="rounded-xl bg-white/10 px-3 py-2.5 text-xs text-slate-200">Batal</button>}
                  </form>
                </div>
                </div>
              </div>
            </aside>
          </div>
        </div>
      </div>

      {/* Modal kembalikan Action Plan */}
      {returnPlanId && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Kembalikan Action Plan">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!planBusy) setReturnPlanId(null); }} />
          <div className="relative w-full max-w-lg rounded-xl border border-white/10 bg-surface p-6">
            <h3 className="text-lg font-bold text-white">Kembalikan Action Plan</h3>
            <p className="mt-1 text-xs text-slate-300">Tuliskan catatan perbaikan untuk PIC agar tindak lanjut dapat segera disesuaikan.</p>
            <textarea
              rows={4}
              maxLength={2000}
              autoFocus
              value={returnNote}
              onChange={(e) => setReturnNote(e.target.value)}
              placeholder="Tuliskan catatan perbaikan untuk PIC..."
              className="mt-3 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white placeholder-slate-400 focus:border-teal-400 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button
                type="button"
                disabled={planBusy !== null}
                onClick={() => setReturnPlanId(null)}
                className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-white/20 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="button"
                disabled={!returnNote.trim() || planBusy !== null}
                onClick={() => updateActionPlan(returnPlanId, "Perlu Perbaikan", returnNote.trim())}
                className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                {planBusy === returnPlanId ? "Mengirim..." : "Kembalikan ke PIC"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal minta revisi */}
      {revisionOpen && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label="Minta Revisi Temuan">
          <div className="absolute inset-0 bg-black/70 backdrop-blur-sm" onClick={() => { if (!workflowBusy) setRevisionOpen(false); }} />
          <div className="relative w-full max-w-lg rounded-xl border border-white/10 bg-surface p-6">
            <h3 className="text-lg font-bold text-white">Minta Revisi Temuan</h3>
            <p className="mt-1 text-xs text-slate-300">Catatan ini akan dikirim ke PIC dan pembuat temuan, serta Action Plan yang menunggu akan dikembalikan.</p>
            <textarea
              rows={4}
              maxLength={2000}
              autoFocus
              value={revisionNote}
              onChange={(e) => setRevisionNote(e.target.value)}
              placeholder="Tuliskan hal yang harus diperbaiki..."
              className="mt-3 w-full resize-y rounded-xl border border-white/10 bg-black/30 px-3 py-2.5 text-sm text-white placeholder-slate-400 focus:border-teal-400 focus:outline-none"
            />
            <div className="mt-4 flex justify-end gap-2">
              <button type="button" disabled={workflowBusy !== null} onClick={() => setRevisionOpen(false)} className="rounded-xl bg-white/10 px-4 py-2.5 text-sm font-bold text-slate-200 hover:bg-white/20 disabled:opacity-50">Batal</button>
              <button
                type="button"
                disabled={!revisionNote.trim() || workflowBusy !== null}
                onClick={() => runWorkflow("request_revision", revisionNote.trim())}
                className="rounded-xl bg-amber-600 px-5 py-2.5 text-sm font-bold text-white hover:bg-amber-500 disabled:opacity-50"
              >
                {workflowBusy === "request_revision" ? "Mengirim..." : "Kirim Permintaan Revisi"}
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Modal konfirmasi aksi */}
      <ConfirmDialog
        open={confirmState !== null}
        title={confirmState?.title || ""}
        message={confirmState?.message || ""}
        confirmLabel={confirmState?.confirmLabel}
        tone={confirmState?.tone}
        busy={confirmBusy}
        onCancel={() => { if (!confirmBusy) setConfirmState(null); }}
        onConfirm={async () => {
          if (!confirmState) return;
          setConfirmBusy(true);
          try {
            await confirmState.onConfirm();
          } finally {
            setConfirmBusy(false);
            setConfirmState(null);
          }
        }}
      />
    </>,
    document.body
  );
}
