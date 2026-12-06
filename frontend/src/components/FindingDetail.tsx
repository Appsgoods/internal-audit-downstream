import { FormEvent, useEffect, useState, useRef } from "react";
import { createPortal } from "react-dom";
import { api } from "../lib/api";
import type { User, Comment, Finding } from "../types";

const PLAN_STATUS: Record<string, { label: string; description: string; color: string }> = {
  "Belum Jalan": {
    label: "Belum dimulai",
    description: "PIC belum memulai tindak lanjut.",
    color: "border-slate-400/20 bg-slate-400/10 text-slate-200",
  },
  Jalan: {
    label: "Sedang dikerjakan",
    description: "PIC sedang menindaklanjuti temuan.",
    color: "border-cyan-400/20 bg-cyan-400/10 text-cyan-200",
  },
  Selesai: {
    label: "Menunggu pemeriksaan",
    description: "PIC sudah mengirim hasil untuk diperiksa auditor.",
    color: "border-violet-400/20 bg-violet-400/10 text-violet-200",
  },
  Terverifikasi: {
    label: "Selesai diverifikasi",
    description: "Auditor sudah menyetujui hasil tindak lanjut.",
    color: "border-emerald-400/20 bg-emerald-400/10 text-emerald-200",
  },
  "Perlu Perbaikan": {
    label: "Perlu perbaikan",
    description: "PIC perlu menindaklanjuti catatan auditor.",
    color: "border-amber-400/20 bg-amber-400/10 text-amber-200",
  },
};

export default function FindingDetail({ findingId, user, onClose }: { findingId: string; user: User; onClose: () => void; }) {
  const [finding, setFinding] = useState<Finding | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  
  const [newComment, setNewComment] = useState("");
  const [newCommentPlanId, setNewCommentPlanId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const creatingPlanRef = useRef(false);
  const submittingCommentRef = useRef(false);
  const [operationNotice, setOperationNotice] = useState<{ type: "error" | "success"; message: string } | null>(null);
  
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [archivingPlanId, setArchivingPlanId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);
  const [picOptions, setPicOptions] = useState<User[]>([]);
  const [newPlan, setNewPlan] = useState({ tindakan: "", pic_id: "", target_tanggal: "" });
  const [editingPlanId, setEditingPlanId] = useState<string | null>(null);
  const [editPlan, setEditPlan] = useState({ tindakan: "", pic_id: "", target_tanggal: "" });
  const [statusNotes, setStatusNotes] = useState<Record<string, string>>({});

  async function loadData() {
    try {
      const [fRes, cRes, pRes] = await Promise.all([
        api<{ data: Finding }>(`/api/findings/${findingId}`),
        api<{ data: Comment[] }>(`/api/comments/${findingId}`),
        user.role === "PIC" ? Promise.resolve({ data: [] as User[] }) : api<{ data: User[] }>("/api/findings/pics"),
      ]);
      setFinding(fRes.data);
      setPicOptions(pRes.data);
      setNewPlan((current) => ({ ...current, pic_id: current.pic_id || pRes.data[0]?.id || "" }));
      setNewCommentPlanId((current) =>
        fRes.data.action_plans?.some((plan) => plan.id === current)
          ? current
          : fRes.data.action_plans?.[0]?.id || ""
      );
      setComments(cRes.data || []);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Gagal memuat detail");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadData(); }, [findingId]);

  async function saveNewPlan(e: FormEvent) {
    e.preventDefault();
    if (creatingPlanRef.current) return;
    creatingPlanRef.current = true;
    setSubmitting(true);
    setOperationNotice(null);
    try {
      await api("/api/action-plans", {
        method: "POST",
        body: JSON.stringify({ finding_id: findingId, ...newPlan }),
      });
      setNewPlan((current) => ({ ...current, tindakan: "", target_tanggal: "" }));
      setOperationNotice({ type: "success", message: "Tindak lanjut berhasil ditambahkan." });
      await loadData();
    } catch (e) {
      setOperationNotice({ type: "error", message: e instanceof Error ? e.message : "Gagal menambahkan tindak lanjut" });
    } finally {
      creatingPlanRef.current = false;
      setSubmitting(false);
    }
  }

  async function updatePlan(planId: string, values: Record<string, string>) {
    setOperationNotice(null);
    try {
      await api(`/api/action-plans/${planId}`, {
        method: "PATCH",
        body: JSON.stringify(values),
      });
      setOperationNotice({ type: "success", message: "Tindak lanjut berhasil diperbarui." });
      setEditingPlanId(null);
      await loadData();
    } catch (e) {
      setOperationNotice({ type: "error", message: e instanceof Error ? e.message : "Gagal memperbarui tindak lanjut" });
    }
  }

  function statusChoices(status: string) {
    if (user.role === "PIC") {
      if (status === "Belum Jalan") return ["Jalan"];
      if (status === "Jalan") return ["Selesai"];
      if (status === "Perlu Perbaikan") return ["Jalan", "Selesai"];
      return [];
    }
    return status === "Selesai" ? ["Terverifikasi", "Perlu Perbaikan"] : [];
  }

  async function changePlanStatus(planId: string, status: string) {
    const verification_note = statusNotes[planId]?.trim() || "";
    if (status === "Perlu Perbaikan" && !verification_note) {
      setOperationNotice({ type: "error", message: "Jelaskan perbaikan yang dibutuhkan sebelum mengirim catatan." });
      return;
    }
    await updatePlan(planId, { status, verification_note });
  }

  async function archivePlan(planId: string) {
    if (!confirm("Batalkan tindak lanjut ini? Pilihan ini hanya tersedia sebelum PIC mulai bekerja dan sebelum ada bukti atau komentar. Riwayat audit tetap disimpan.")) return;
    setArchivingPlanId(planId);
    setOperationNotice(null);
    try {
      await api(`/api/action-plans/${planId}`, { method: "DELETE" });
      setOperationNotice({ type: "success", message: "Tindak lanjut dibatalkan. Histori audit tetap tersimpan." });
      await loadData();
    } catch (e) {
      setOperationNotice({ type: "error", message: e instanceof Error ? e.message : "Gagal membatalkan tindak lanjut" });
    } finally {
      setArchivingPlanId(null);
    }
  }

  function transitionLabel(status: string) {
    if (status === "Jalan") return "Mulai tindak lanjut";
    if (status === "Selesai") return user.role === "PIC" ? "Kirim ke auditor" : "Tandai selesai";
    if (status === "Terverifikasi") return "Setujui hasil";
    if (status === "Perlu Perbaikan") return "Minta perbaikan";
    return `Ubah ke ${status}`;
  }

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!newComment.trim() || submittingCommentRef.current) return;
    submittingCommentRef.current = true;
    setSubmitting(true);
    setOperationNotice(null);
    try {
      await api(`/api/comments/${findingId}`, {
        method: "POST",
        body: JSON.stringify({ content: newComment, action_plan_id: newCommentPlanId || null }),
      });
      setNewComment("");
      loadData(); 
    } catch (e) {
      setOperationNotice({ type: "error", message: e instanceof Error ? e.message : "Gagal kirim komentar" });
    } finally {
      submittingCommentRef.current = false;
      setSubmitting(false);
    }
  }

  function triggerUpload(planId: string) {
    setActivePlanId(planId);
    fileInputRef.current?.click();
  }

  async function handleFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file || !activePlanId) return;
    if (file.size > 10 * 1024 * 1024) {
      setOperationNotice({ type: "error", message: "Ukuran file maksimal 10MB" });
      e.target.value = "";
      return;
    }

    setUploading(activePlanId);
    setUploadProgress(0);
    setOperationNotice(null);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("finding_id", findingId);
    formData.append("action_plan_id", activePlanId);

    try {
      const token = localStorage.getItem("ia_ds_token");
      const baseUrl = import.meta.env.VITE_API_URL || "";
      await new Promise<void>((resolve, reject) => {
        const request = new XMLHttpRequest();
        request.open("POST", `${baseUrl}/api/evidence/upload`);
        if (token) request.setRequestHeader("Authorization", `Bearer ${token}`);
        request.upload.onprogress = (event) => {
          if (event.lengthComputable) {
            setUploadProgress(Math.round((event.loaded / event.total) * 100));
          }
        };
        request.onerror = () => reject(new Error("Koneksi terputus saat mengunggah bukti"));
        request.onabort = () => reject(new Error("Unggahan bukti dibatalkan"));
        request.onload = () => {
          let responseBody: { message?: string } = {};
          try {
            responseBody = JSON.parse(request.responseText) as { message?: string };
          } catch {
            responseBody = {};
          }
          if (request.status < 200 || request.status >= 300) {
            reject(new Error(responseBody.message || "Gagal mengunggah bukti"));
            return;
          }
          resolve();
        };
        request.send(formData);
      });
      setOperationNotice({ type: "success", message: "Bukti berhasil diunggah." });
      loadData();
    } catch (err) {
      setOperationNotice({ type: "error", message: err instanceof Error ? err.message : "Gagal mengunggah bukti" });
    }
    finally {
      setUploading(null); setUploadProgress(0); setActivePlanId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function openEvidenceFile(evidenceId: string) {
    const preview = window.open("about:blank", "_blank");
    if (!preview) {
      setOperationNotice({ type: "error", message: "Browser memblokir tab baru. Izinkan pop-up lalu coba lagi." });
      return;
    }

    preview.opener = null;
    try {
      const token = localStorage.getItem("ia_ds_token");
      const baseUrl = import.meta.env.VITE_API_URL || "";
      const response = await fetch(`${baseUrl}/api/evidence/${evidenceId}`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (!response.ok) {
        const body = await response.json().catch(() => ({}));
        throw new Error((body as { message?: string }).message || "Gagal mengunduh file");
      }

      const objectUrl = URL.createObjectURL(await response.blob());
      preview.location.replace(objectUrl);
      window.setTimeout(() => URL.revokeObjectURL(objectUrl), 60_000);
    } catch (e) {
      preview.close();
      setOperationNotice({
        type: "error",
        message: e instanceof Error ? e.message : "Gagal membuka file",
      });
    }
  }

  async function deleteEvidence(evidence: { id: string; file_name: string; action_plan_id: string }) {
    const plan = finding?.action_plans?.find((item) => item.id === evidence.action_plan_id);
    if (user.role !== "Admin" || !plan || !["Belum Jalan", "Jalan", "Perlu Perbaikan"].includes(plan.status)) return;
    const reason = window.prompt(`Alasan penghapusan evidence "${evidence.file_name}" (minimal 10 karakter):`);
    if (reason === null) return;
    if (reason.trim().length < 10) {
      setOperationNotice({ type: "error", message: "Alasan penghapusan minimal 10 karakter." });
      return;
    }
    if (!window.confirm(
      `Hapus permanen evidence "${evidence.file_name}" dari temuan "${finding?.judul}"? Tindakan ini tercatat pada audit trail.`
    )) return;

    setOperationNotice(null);
    try {
      const response = await api<{ message: string }>(`/api/evidence/${encodeURIComponent(evidence.id)}`, {
        method: "DELETE",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      setOperationNotice({ type: "success", message: response.message });
      await loadData();
    } catch (e) {
      setOperationNotice({ type: "error", message: e instanceof Error ? e.message : "Gagal menghapus evidence" });
    }
  }

  // Menggunakan createPortal agar panel melayang di atas segalanya (tidak terpotong sidebar)
  return createPortal(
    <>
      <input type="file" ref={fileInputRef} className="hidden" accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png" onChange={handleFileUpload} />
      
      {/* Backdrop Gelap */}
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm z-[100] transition-opacity" onClick={onClose}></div>
      
      {/* Panel Drawer (Full Height, Responsive Width) */}
      <div className="fixed inset-y-0 right-0 w-full md:w-[min(90vw,1100px)] bg-[#0d1f2d] border-l border-white/10 shadow-2xl z-[110] flex flex-col animate-slideIn">
        
        {/* Header Drawer */}
        <div className="p-5 border-b border-white/10 bg-white/5 flex justify-between items-start flex-shrink-0">
          <div>
            <div className="text-teal-400 font-mono font-bold text-xs mb-1">
              {finding?.no_laporan || "MEMUAT..."} | {finding?.nama_pt || ""}
            </div>
            <h2 className="text-xl font-black text-white leading-tight">{finding?.judul}</h2>
          </div>
          <button onClick={onClose} className="w-10 h-10 bg-white/5 hover:bg-white/20 rounded-full text-white flex items-center justify-center transition-colors">✕</button>
        </div>

        {/* Body Drawer (Scrollable) */}
        <div className="flex-1 overflow-y-auto p-5 space-y-6">
          {operationNotice && (
            <div
              role={operationNotice.type === "error" ? "alert" : "status"}
              className={`rounded-xl border p-3 text-sm ${
                operationNotice.type === "error"
                  ? "border-red-500/30 bg-red-500/10 text-red-200"
                  : "border-emerald-500/30 bg-emerald-500/10 text-emerald-200"
              }`}
            >
              {operationNotice.message}
            </div>
          )}
          {loading ? (
            <div className="text-center text-slate-400 py-10 font-bold animate-pulse">Memuat Detail Temuan...</div>
          ) : error ? (
            <div className="bg-red-500/10 text-red-300 p-4 rounded-xl border border-red-500/30">{error}</div>
          ) : (
            <>
              {/* Info Temuan */}
              <div>
                <h3 className="text-xs font-bold text-teal-400 uppercase tracking-widest mb-2">Deskripsi & Rekomendasi</h3>
                <div className="bg-black/30 p-4 rounded-xl border border-white/5 text-sm text-slate-300 space-y-3">
                  <p className="break-words whitespace-pre-wrap"><strong className="text-white">Temuan:</strong><br/>{finding?.deskripsi}</p>
                  <p className="break-words whitespace-pre-wrap"><strong className="text-white">Rekomendasi:</strong><br/>{finding?.action_plan}</p>
                  <div className="flex gap-4 text-xs mt-3 pt-3 border-t border-white/10 text-slate-400">
                    <span>Tipe: <strong className="text-slate-200">{finding?.tipe_risiko}</strong></span>
                    <span>Nilai: <strong className="text-slate-200">Rp {(finding?.nilai_temuan || 0).toLocaleString("id-ID")}</strong></span>
                  </div>
                </div>
              </div>

              {/* Daftar bukti yang sudah diunggah */}
              {finding?.evidence_files && finding.evidence_files.length > 0 && (
                <div className="mt-4">
                  <h4 className="text-xs font-bold text-slate-400 mb-2">File Bukti Terlampir:</h4>
                  <div className="space-y-2">
                    {finding.evidence_files.map((ev) => {
                      const plan = finding.action_plans?.find((item) => item.id === ev.action_plan_id);
                      const canDeleteEvidence = user.role === "Admin" && plan &&
                        ["Belum Jalan", "Jalan", "Perlu Perbaikan"].includes(plan.status);
                      return (
                        <div key={ev.id} className="flex flex-col justify-between gap-3 rounded-lg border border-white/5 bg-black/20 p-3 sm:flex-row sm:items-center">
                          <div className="flex min-w-0 items-start gap-2">
                            <span aria-hidden="true" className="text-teal-400">📎</span>
                            <div className="min-w-0">
                              <span className="block break-all text-sm text-slate-200">{ev.file_name}</span>
                              {plan && <span className="mt-1 block truncate text-[11px] text-slate-500">{plan.tindakan}</span>}
                              {user.role === "Admin" && !canDeleteEvidence && (
                                <span className="mt-1 block text-[10px] text-slate-500">Penghapusan dikunci setelah dikirim untuk verifikasi.</span>
                              )}
                            </div>
                          </div>
                          <div className="flex shrink-0 gap-2">
                            <button
                              onClick={() => void openEvidenceFile(ev.id)}
                              className="rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-bold text-white transition-colors hover:bg-teal-500"
                            >
                              Buka File
                            </button>
                            {canDeleteEvidence && (
                              <button
                                type="button"
                                onClick={() => void deleteEvidence(ev)}
                                className="rounded-lg border border-red-400/20 px-3 py-1.5 text-xs font-bold text-red-200 transition hover:bg-red-400/10"
                              >
                                Hapus
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}
              <div>
                <h3 className="mb-1 text-xs font-bold uppercase tracking-widest text-teal-400">Tindak Lanjut & Bukti</h3>
                <p className="mb-3 text-xs text-slate-400">PIC mengirim hasil saat selesai. Auditor memeriksa dan dapat menyetujui atau meminta perbaikan.</p>
                {user.role !== "PIC" && finding?.status !== "Closed" && (
                  <form onSubmit={saveNewPlan} className="mb-4 grid grid-cols-1 gap-2 rounded-xl border border-teal-400/15 bg-teal-400/[0.04] p-4 md:grid-cols-2">
                    <input
                      value={newPlan.tindakan}
                      maxLength={5000}
                      onChange={(e) => setNewPlan({ ...newPlan, tindakan: e.target.value })}
                      placeholder="Jelaskan tindakan yang perlu dilakukan"
                      required
                      className="md:col-span-2 bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                    />
                    <select
                      value={newPlan.pic_id}
                      onChange={(e) => setNewPlan({ ...newPlan, pic_id: e.target.value })}
                      required
                      className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                    >
                      <option value="">Pilih PIC</option>
                      {picOptions.map((pic) => <option key={pic.id} value={pic.id}>{pic.nama} · {pic.email}</option>)}
                    </select>
                    <input
                      type="date"
                      value={newPlan.target_tanggal}
                      onChange={(e) => setNewPlan({ ...newPlan, target_tanggal: e.target.value })}
                      required
                      className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                    />
                    <button
                      type="submit"
                      disabled={submitting || picOptions.length === 0}
                      className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white transition hover:bg-teal-500 disabled:opacity-50"
                    >
                      Tambahkan tindak lanjut
                    </button>
                  </form>
                )}
                <div className="space-y-3">
                  {(!finding?.action_plans || finding.action_plans.length === 0) ? (
                    <div className="rounded-xl border border-dashed border-white/10 p-4 text-sm text-slate-400">Belum ada tindak lanjut aktif untuk temuan ini.</div>
                  ) : (
                    finding.action_plans.map((ap) => (
                      <div key={ap.id} className="flex flex-col justify-between gap-4 rounded-xl border border-white/10 bg-white/[0.04] p-4 md:flex-row md:items-start">
                        <div>
                          <div className="mb-2 flex flex-wrap items-center gap-2">
                            <span className="rounded-full border border-teal-300/20 bg-teal-300/10 px-2.5 py-1 text-[10px] font-bold text-teal-200">Tindak Lanjut</span>
                            <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${PLAN_STATUS[ap.status]?.color || "border-white/10 bg-white/5 text-slate-200"}`}>
                              {PLAN_STATUS[ap.status]?.label || ap.status}
                            </span>
                          </div>
                          <p className="break-words whitespace-pre-wrap text-sm font-medium leading-6 text-slate-100">{ap.tindakan}</p>
                          <div className="mt-2 text-xs text-slate-300">PIC: <strong className="text-white">{ap.pic_nama}</strong></div>
                          {ap.pic_email ? (
                            <a href={`mailto:${ap.pic_email}`} className="mt-0.5 inline-block text-xs text-teal-300 hover:text-teal-200">{ap.pic_email}</a>
                          ) : (
                            <span className="mt-0.5 inline-block text-xs text-slate-500">Akun PIC sudah dihapus</span>
                          )}
                          <div className="mt-2 text-xs text-slate-400">Target: {new Date(`${ap.target_tanggal}T00:00:00Z`).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" })}</div>
                          <div className="mt-2 max-w-xl text-xs leading-5 text-slate-400">{PLAN_STATUS[ap.status]?.description || "Buka status untuk mengetahui langkah berikutnya."}</div>
                          {ap.verification_note && (
                            <div className="mt-3 rounded-lg border border-amber-400/20 bg-amber-400/[0.06] p-3 text-xs leading-5 text-amber-100">
                              <strong>Catatan auditor:</strong><br />{ap.verification_note}
                            </div>
                          )}
                          {user.role === "PIC" && ap.status !== "Terverifikasi" && ap.evidence_count === 0 && (
                            <p className="mt-3 text-xs text-amber-200">
                              Unggah minimal satu file evidence sebelum mengirim hasil ke auditor.
                            </p>
                          )}
                        </div>
                        <div className="flex shrink-0 flex-wrap items-center gap-2 md:max-w-[440px]">
                          {statusChoices(ap.status).length > 0 && (
                            <div className="flex items-center gap-2 flex-wrap">
                              {statusChoices(ap.status).includes("Perlu Perbaikan") && (
                                <input
                                  value={statusNotes[ap.id] || ""}
                                  maxLength={2000}
                                  onChange={(e) => setStatusNotes({ ...statusNotes, [ap.id]: e.target.value })}
                                  placeholder="Jelaskan perbaikan yang dibutuhkan"
                                  aria-label="Catatan verifikasi"
                                  className="w-full bg-black/40 border border-white/10 rounded-lg px-2 py-2 text-xs text-white md:w-48"
                                />
                              )}
                              {statusChoices(ap.status).map((nextStatus) => (
                                <button
                                  key={nextStatus}
                                  onClick={() => changePlanStatus(ap.id, nextStatus)}
                                  disabled={nextStatus === "Selesai" && ap.evidence_count === 0}
                                  className="rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white transition hover:bg-violet-600 disabled:cursor-not-allowed disabled:opacity-50"
                                >
                                  {transitionLabel(nextStatus)}
                                </button>
                              ))}
                            </div>
                          )}
                          {user.role !== "PIC" && ap.status !== "Terverifikasi" && (
                            <button
                              onClick={() => {
                                setEditingPlanId(editingPlanId === ap.id ? null : ap.id);
                                setEditPlan({
                                  tindakan: ap.tindakan,
                                  pic_id: ap.pic_id,
                                  target_tanggal: ap.target_tanggal,
                                });
                              }}
                              className="rounded-lg border border-white/10 bg-white/5 px-3 py-2 text-xs font-bold text-white transition hover:bg-white/10"
                            >
                              {editingPlanId === ap.id ? "Tutup edit" : "Perbaiki data"}
                            </button>
                          )}
                          <button
                            onClick={() => triggerUpload(ap.id)}
                            disabled={uploading === ap.id}
                            className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-bold text-white transition-colors hover:bg-teal-500 disabled:opacity-50"
                          >
                            {uploading === ap.id ? `Mengunggah ${uploadProgress}%…` : "📎 Tambah bukti"}
                          </button>
                          {user.role !== "PIC" && ap.can_archive === 1 && (
                            <button
                              onClick={() => void archivePlan(ap.id)}
                              disabled={archivingPlanId === ap.id}
                              className="rounded-lg border border-red-400/20 px-3 py-2 text-xs font-bold text-red-200 transition hover:bg-red-400/10 disabled:opacity-50"
                            >
                              {archivingPlanId === ap.id ? "Membatalkan…" : "Batalkan"}
                            </button>
                          )}
                        </div>
                        {editingPlanId === ap.id && (
                          <form
                            onSubmit={(e) => {
                              e.preventDefault();
                              void updatePlan(ap.id, editPlan);
                            }}
                            className="grid w-full grid-cols-1 gap-2 md:grid-cols-2"
                          >
                            <input
                              value={editPlan.tindakan}
                              maxLength={5000}
                              onChange={(e) => setEditPlan({ ...editPlan, tindakan: e.target.value })}
                              required
                              aria-label="Perbaiki deskripsi tindak lanjut"
                              className="md:col-span-2 bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                            />
                            <select
                              value={editPlan.pic_id}
                              onChange={(e) => setEditPlan({ ...editPlan, pic_id: e.target.value })}
                              aria-label="PIC tindak lanjut"
                              className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                            >
                              {picOptions.map((pic) => <option key={pic.id} value={pic.id}>{pic.nama} · {pic.email}</option>)}
                            </select>
                            <input
                              type="date"
                              value={editPlan.target_tanggal}
                              onChange={(e) => setEditPlan({ ...editPlan, target_tanggal: e.target.value })}
                              required
                              className="bg-black/40 border border-white/10 rounded-lg px-3 py-2 text-sm text-white"
                            />
                            <button type="submit" className="rounded-lg bg-teal-600 px-3 py-2 text-xs font-bold text-white hover:bg-teal-500">
                              Simpan perubahan
                            </button>
                          </form>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </div>

              {/* Komentar */}
              <div>
                <h3 className="text-xs font-bold text-teal-400 uppercase tracking-widest mb-3">Diskusi & Komentar</h3>
                <div className="space-y-3 mb-4">
                  {comments.length === 0 ? (
                    <div className="text-xs text-slate-500 italic">Belum ada komentar.</div>
                  ) : (
                    comments.map((c) => (
                      <div key={c.id} className="flex gap-3">
                        <div className="w-8 h-8 rounded-full bg-teal-900 border border-teal-500/50 flex items-center justify-center text-xs font-bold text-white flex-shrink-0">
                          {c.nama.charAt(0)}
                        </div>
                        <div className="flex-1 bg-white/5 border border-white/10 rounded-xl p-3 rounded-tl-none">
                          <div className="flex items-center gap-2 mb-1">
                            <span className="text-xs font-bold text-slate-200">{c.nama}</span>
                            <span className="text-[9px] bg-white/10 px-1.5 py-0.5 rounded text-slate-400 uppercase">{c.role}</span>
                            <span className="text-[10px] text-slate-500 ml-auto">{new Date(c.created_at).toLocaleString("id-ID")}</span>
                          </div>
                          <p className="text-sm text-slate-300">{c.content}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
            </>
          )}
        </div>

        {/* Input Komentar (Selalu di Bawah) */}
        <div className="p-4 border-t border-white/10 bg-[#0a111a] flex-shrink-0">
          <form onSubmit={submitComment} className="flex gap-2">
            {finding?.action_plans && finding.action_plans.length > 0 && (
              <select
                value={newCommentPlanId}
                onChange={(e) => setNewCommentPlanId(e.target.value)}
                className="max-w-48 bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                aria-label="Tindak lanjut untuk komentar"
              >
                {user.role !== "PIC" && <option value="">Komentar umum</option>}
                {finding.action_plans.map((plan) => (
                  <option key={plan.id} value={plan.id}>
                    {plan.pic_nama} · {plan.tindakan}
                  </option>
                ))}
              </select>
            )}
            <input
              type="text"
              placeholder="Tulis instruksi atau balasan..."
              value={newComment}
              maxLength={2000}
              onChange={(e) => setNewComment(e.target.value)}
              className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-teal-400"
            />
            <button type="submit" disabled={submitting || !newComment.trim()} className="bg-teal-600 hover:bg-teal-500 text-white font-bold px-6 py-3 rounded-xl disabled:opacity-50">
              Kirim
            </button>
          </form>
        </div>
      </div>
    </>,
    document.body // Dirender langsung di body agar tidak terpengaruh container lain
  );
}