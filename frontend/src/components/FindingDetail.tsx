import { FormEvent, useEffect, useState, useRef } from "react";
import { api } from "../lib/api";
import type { User, Comment, Finding, ActionPlan } from "../types";

export default function FindingDetail({
  findingId,
  user,
  onClose,
}: {
  findingId: string;
  user: User;
  onClose: () => void;
}) {
  const [finding, setFinding] = useState<Finding | null>(null);
  const [comments, setComments] = useState<Comment[]>([]);
  const [loading, setLoading] = useState(true);
  const [newComment, setNewComment] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null); // Menyimpan ID action plan yang sedang di-upload
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [activePlanId, setActivePlanId] = useState<string | null>(null);

  async function loadData() {
    try {
      const [fRes, cRes] = await Promise.all([
        api<{ data: Finding }>(`/api/findings/${findingId}`),
        api<{ data: Comment[] }>(`/api/comments/${findingId}`),
      ]);
      setFinding(fRes.data);
      setComments(cRes.data);
    } catch (e) {
      console.error(e);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    loadData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [findingId]);

  async function submitComment(e: FormEvent) {
    e.preventDefault();
    if (!newComment.trim()) return;
    setSubmittingComment(true);
    try {
      await api(`/api/comments/${findingId}`, {
        method: "POST",
        body: JSON.stringify({ content: newComment }),
      });
      setNewComment("");
      loadData(); // Refresh komentar
    } catch (e) {
      alert(e instanceof Error ? e.message : "Gagal kirim komentar");
    } finally {
      setSubmittingComment(false);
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
      alert("Ukuran file maksimal 10MB");
      return;
    }

    setUploading(activePlanId);
    const formData = new FormData();
    formData.append("file", file);
    formData.append("finding_id", findingId);
    formData.append("action_plan_id", activePlanId);

    try {
      // Menggunakan fetch langsung karena FormData tidak butuh header JSON
      const token = localStorage.getItem("ia_ds_token");
      const res = await fetch(
        `${import.meta.env.VITE_API_URL || ""}/api/evidence/upload`,
        {
          method: "POST",
          headers: { Authorization: `Bearer ${token}` },
          body: formData,
        }
      );

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.message || "Gagal upload");
      }

      alert("Bukti berhasil diunggah!");
      loadData(); // Refresh data jika perlu
    } catch (err) {
      alert(err instanceof Error ? err.message : "Gagal upload file");
    } finally {
      setUploading(null);
      setActivePlanId(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function updateStatus(planId: string, newStatus: string) {
    try {
      await api(`/api/findings/${findingId}/action-plans/${planId}`, {
        method: "PATCH",
        body: JSON.stringify({ status: newStatus }),
      });
      loadData();
    } catch (e) {
      alert(e instanceof Error ? e.message : "Gagal update status");
    }
  }

  // Input file tersembunyi
  const hiddenInput = (
    <input
      type="file"
      ref={fileInputRef}
      className="hidden"
      accept=".pdf,.jpg,.jpeg,.png"
      onChange={handleFileUpload}
    />
  );

  return (
    <>
      {hiddenInput}
      <div className="fixed inset-0 bg-black/60 backdrop-blur-sm z-40 transition-opacity" onClick={onClose}></div>
      <div className="fixed inset-y-0 right-0 w-full max-w-2xl bg-[#0d1f2d]/95 backdrop-blur-xl border-l border-white/10 shadow-2xl z-50 flex flex-col animate-slideIn">
        
        {/* Header Drawer */}
        <div className="flex items-center justify-between p-6 border-b border-white/10 bg-white/5">
          <div>
            <div className="flex items-center gap-3 mb-1">
              <span className="font-mono text-teal-400 font-bold">{finding?.nomor || "LOADING..."}</span>
              <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold border ${
                finding?.prioritas === 'Tinggi' ? 'bg-red-500/20 text-red-300 border-red-500/30' :
                finding?.prioritas === 'Sedang' ? 'bg-amber-500/20 text-amber-300 border-amber-500/30' :
                'bg-emerald-500/20 text-emerald-300 border-emerald-500/30'
              }`}>
                {finding?.prioritas}
              </span>
            </div>
            <h2 className="text-xl font-black text-white">{finding?.judul}</h2>
          </div>
          <button onClick={onClose} className="w-10 h-10 rounded-full bg-white/5 hover:bg-white/20 text-white flex items-center justify-center transition-all">
            ✕
          </button>
        </div>

        {/* Body Drawer */}
        <div className="flex-1 overflow-y-auto p-6 space-y-8">
          {loading ? (
            <div className="text-center text-slate-400 py-10">Memuat detail...</div>
          ) : (
            <>
              {/* Info Temuan */}
              <section>
                <h3 className="text-xs font-bold text-teal-400 uppercase tracking-widest mb-2">Deskripsi Temuan</h3>
                <p className="text-sm text-slate-300 leading-relaxed bg-black/20 p-4 rounded-xl border border-white/5">
                  {finding?.deskripsi}
                </p>
              </section>

              {/* Action Plan */}
              <section>
                <h3 className="text-xs font-bold text-teal-400 uppercase tracking-widest mb-3">Action Plan PIC</h3>
                <div className="space-y-3">
                  {finding?.action_plans?.map((ap) => (
                    <div key={ap.id} className="glass-panel p-4 rounded-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
                      <div>
                        <div className="text-sm font-bold text-white mb-1">{ap.tindakan}</div>
                        <div className="text-xs text-slate-400">PIC: {ap.pic_nama} | Target: {ap.target_tanggal}</div>
                      </div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <select
                          value={ap.status}
                          onChange={(e) => updateStatus(ap.id, e.target.value)}
                          className="bg-black/40 border border-white/10 text-xs text-white rounded-lg px-2 py-1.5 focus:outline-none"
                        >
                          <option value="Belum Jalan">Belum Jalan</option>
                          <option value="Jalan">Jalan</option>
                          <option value="Selesai">Selesai</option>
                          {user.role !== "PIC" && <option value="Terverifikasi">Terverifikasi</option>}
                        </select>
                        <button
                          onClick={() => triggerUpload(ap.id)}
                          disabled={uploading === ap.id}
                          className="bg-teal-600 hover:bg-teal-500 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition-colors flex items-center gap-1"
                        >
                          {uploading === ap.id ? "Mengunggah..." : "📎 Upload Bukti"}
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              {/* Komentar */}
              <section>
                <h3 className="text-xs font-bold text-teal-400 uppercase tracking-widest mb-3">
                  Diskusi & Komentar ({comments.length})
                </h3>
                <div className="space-y-4 mb-4">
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
                            <span className="text-[10px] text-slate-500 ml-auto">
                              {new Date(c.created_at).toLocaleString("id-ID")}
                            </span>
                          </div>
                          <p className="text-sm text-slate-300">{c.content}</p>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </section>
            </>
          )}
        </div>

        {/* Input Komentar Baru */}
        <div className="p-4 border-t border-white/10 bg-[#0a111a]">
          <form onSubmit={submitComment} className="flex gap-2">
            <input
              type="text"
              placeholder="Tulis komentar atau instruksi perbaikan..."
              value={newComment}
              onChange={(e) => setNewComment(e.target.value)}
              className="flex-1 bg-black/40 border border-white/10 rounded-xl px-4 py-3 text-sm text-white placeholder-slate-500 focus:outline-none focus:border-teal-400"
            />
            <button
              type="submit"
              disabled={submittingComment || !newComment.trim()}
              className="bg-teal-600 hover:bg-teal-500 text-white font-bold px-5 py-3 rounded-xl disabled:opacity-50 transition-colors"
            >
              Kirim
            </button>
          </form>
        </div>
      </div>
    </>
  );
}
