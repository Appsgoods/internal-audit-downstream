import { useEffect, useRef, useState } from "react";
import { api, apiFetchBlob, apiUpload } from "../lib/api";
import { notify } from "../lib/toast";
import type { MySignatureStatus } from "../types";
import ConfirmDialog from "./ConfirmDialog";

const CANVAS_W = 640;
const CANVAS_H = 200;
const MAX_BYTES = 1024 * 1024;

/**
 * Tanda tangan pribadi: gambar di canvas (jari/mouse) atau unggah PNG
 * transparan, lalu buat PIN. Hanya pemilik yang bisa mengambil gambarnya;
 * Admin tidak pernah bisa memakai tanda tangan ini untuk mewakili orang lain
 * karena dokumen ditandatangani oleh pemilik akun dengan PIN-nya sendiri.
 */
export default function SignatureSetup() {
  const [status, setStatus] = useState<MySignatureStatus | null>(null);
  const [imageUrl, setImageUrl] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const drawingRef = useRef(false);
  const [hasStroke, setHasStroke] = useState(false);

  const [pin, setPin] = useState("");
  const [pinConfirm, setPinConfirm] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [pinBusy, setPinBusy] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);

  async function loadStatus() {
    const res = await api<{ data: MySignatureStatus }>("/api/signatures/me");
    setStatus(res.data ?? null);
    return res.data;
  }

  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    api<{ data: MySignatureStatus }>("/api/signatures/me")
      .then(async (res) => {
        if (!active) return;
        setStatus(res.data ?? null);
        if (res.data?.has_signature) {
          const blob = await apiFetchBlob("/api/signatures/me/image");
          if (!active) return;
          objectUrl = URL.createObjectURL(blob);
          setImageUrl(objectUrl);
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
      setImageUrl(null);
    };
  }, []);

  function canvasPoint(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * CANVAS_W,
      y: ((e.clientY - rect.top) / rect.height) * CANVAS_H,
    };
  }

  function onPointerDown(e: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setPointerCapture(e.pointerId);
    drawingRef.current = true;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const { x, y } = canvasPoint(e);
    ctx.beginPath();
    ctx.moveTo(x, y);
    setHasStroke(true);
  }

  function onPointerMove(e: React.PointerEvent<HTMLCanvasElement>) {
    if (!drawingRef.current) return;
    const ctx = canvasRef.current?.getContext("2d");
    if (!ctx) return;
    const { x, y } = canvasPoint(e);
    ctx.lineWidth = 2.6;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#1f2937";
    ctx.lineTo(x, y);
    ctx.stroke();
  }

  function onPointerUp() {
    drawingRef.current = false;
  }

  function clearCanvas() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height);
    setHasStroke(false);
  }

  async function saveSignature(blob: Blob) {
    if (!blob.size) {
      notify.error("Tanda tangan masih kosong");
      return;
    }
    if (blob.size > MAX_BYTES) {
      notify.error("Ukuran tanda tangan maksimal 1MB");
      return;
    }
    setBusy(true);
    try {
      const formData = new FormData();
      formData.append("file", new File([blob], "tanda-tangan.png", { type: "image/png" }));
      const res = await apiUpload<{ message?: string }>("/api/signatures/me/signature", formData, "PUT");
      notify.success(res.message || "Tanda tangan disimpan");
      clearCanvas();
      setImageUrl((old) => { if (old) URL.revokeObjectURL(old); return null; });
      const next = await loadStatus();
      if (next?.has_signature) {
        const img = await apiFetchBlob("/api/signatures/me/image");
        setImageUrl(URL.createObjectURL(img));
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan tanda tangan");
    } finally {
      setBusy(false);
    }
  }

  async function saveDrawn() {
    const canvas = canvasRef.current;
    if (!canvas || !hasStroke) {
      notify.error("Gambar tanda tangan terlebih dahulu");
      return;
    }
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob((b) => resolve(b), "image/png"));
    if (blob) await saveSignature(blob);
  }

  async function onUploadFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0] || null;
    e.target.value = "";
    if (!file) return;
    if (!["image/png", "image/webp"].includes(file.type)) {
      notify.error("Unggah PNG atau WebP transparan (bukan JPG/SVG)");
      return;
    }
    await saveSignature(file);
  }

  async function savePin() {
    if (!/^\d{6,12}$/.test(pin)) {
      notify.error("PIN harus 6–12 digit angka");
      return;
    }
    if (pin !== pinConfirm) {
      notify.error("Konfirmasi PIN tidak sama");
      return;
    }
    if (!status?.has_signature) {
      notify.error("Atur tanda tangan terlebih dahulu sebelum membuat PIN");
      return;
    }
    setPinBusy(true);
    try {
      const res = await api<{ message?: string }>("/api/signatures/me/pin", {
        method: "PUT",
        body: JSON.stringify(status.has_pin ? { pin, current_pin: currentPin } : { pin }),
      });
      notify.success(res.message || "PIN tanda tangan disimpan");
      setPin("");
      setPinConfirm("");
      setCurrentPin("");
      await loadStatus();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan PIN");
    } finally {
      setPinBusy(false);
    }
  }

  async function confirmDelete() {
    if (deleting) return;
    setDeleting(true);
    try {
      await api("/api/signatures/me/signature", { method: "DELETE" });
      notify.success("Tanda tangan dan PIN dihapus");
      setImageUrl((old) => { if (old) URL.revokeObjectURL(old); return null; });
      setDeleteOpen(false);
      await loadStatus();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus tanda tangan");
    } finally {
      setDeleting(false);
    }
  }

  return (
    <section className="rounded-2xl border border-slate-200/80 bg-surface p-5" aria-label="Tanda tangan pribadi">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h4 className="text-sm font-semibold text-slate-900">Tanda Tangan &amp; PIN</h4>
          <p className="mt-1 max-w-xl text-xs leading-relaxed text-slate-500">
            Dibuat sekali, dipakai untuk menandatangani dokumen internal. Gambar tersimpan privat dan hanya Anda yang bisa
            mengambilnya; Admin tidak dapat menandatangani atas nama Anda.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className={`soft-badge ${status?.has_signature ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            {status?.has_signature ? "Tanda tangan tersimpan" : "Belum ada tanda tangan"}
          </span>
          <span className={`soft-badge ${status?.has_pin ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-slate-200 bg-slate-50 text-slate-500"}`}>
            {status?.has_pin ? "PIN aktif" : "PIN belum dibuat"}
          </span>
        </div>
      </div>

      {imageUrl && (
        <div className="mt-4 flex items-center gap-3 rounded-xl border border-slate-200 bg-slate-50/60 p-3">
          <img src={imageUrl} alt="Tanda tangan Anda" className="h-16 w-auto max-w-[220px] object-contain" />
          <button type="button" className="btn-secondary ml-auto px-3 text-red-700 hover:bg-red-50 hover:text-red-800" onClick={() => setDeleteOpen(true)}>
            Hapus
          </button>
        </div>
      )}

      <div className="mt-4">
        <span className="field-label">Gambar tanda tangan (mouse / jari)</span>
        <div className="relative">
          <canvas
            ref={canvasRef}
            width={CANVAS_W}
            height={CANVAS_H}
            className="h-[150px] w-full cursor-crosshair touch-none rounded-xl border border-dashed border-slate-300 bg-surface shadow-inner"
            onPointerDown={onPointerDown}
            onPointerMove={onPointerMove}
            onPointerUp={onPointerUp}
            onPointerLeave={onPointerUp}
            aria-label="Area gambar tanda tangan"
          />
          {!hasStroke && (
            <span className="pointer-events-none absolute inset-0 flex items-center justify-center text-xs text-slate-400">
              Coret tanda tangan Anda di sini (bisa pakai jari di HP)
            </span>
          )}
        </div>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <button type="button" className="btn-secondary px-3" onClick={clearCanvas}>Hapus Coretan</button>
          <button type="button" className="btn-primary px-3" disabled={busy || !hasStroke} onClick={() => void saveDrawn()}>
            {busy ? "Menyimpan…" : "Simpan Gambar"}
          </button>
          <label className="btn-secondary cursor-pointer px-3">
            Unggah PNG Transparan
            <input type="file" accept="image/png,image/webp" className="hidden" disabled={busy} onChange={(e) => void onUploadFile(e)} />
          </label>
          <span className="text-[11px] text-slate-500">PNG/WebP transparan, maks. 1MB.</span>
        </div>
      </div>

      <div className="mt-5 border-t border-slate-200/80 pt-4">
        <p className="text-xs font-semibold text-slate-700">PIN Tanda Tangan</p>
        <div className="mt-2 grid gap-2 sm:grid-cols-3">
        {status?.has_pin && (
          <div className="sm:col-span-3">
            <label htmlFor="sig-current-pin" className="field-label">PIN Lama</label>
            <input id="sig-current-pin" className="field" type="password" inputMode="numeric" maxLength={12} value={currentPin} onChange={(e) => setCurrentPin(e.target.value.replace(/\D/g, ""))} autoComplete="current-password" />
          </div>
        )}
        <div>
          <label htmlFor="sig-pin" className="field-label">{status?.has_pin ? "PIN Baru" : "Buat PIN"} (6–12 digit)</label>
          <input id="sig-pin" className="field" type="password" inputMode="numeric" maxLength={12} value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, ""))} autoComplete="new-password" />
        </div>
        <div>
          <label htmlFor="sig-pin2" className="field-label">Ulangi PIN</label>
          <input id="sig-pin2" className="field" type="password" inputMode="numeric" maxLength={12} value={pinConfirm} onChange={(e) => setPinConfirm(e.target.value.replace(/\D/g, ""))} autoComplete="new-password" />
        </div>
        <div className="flex items-end">
          <button type="button" className="btn-primary w-full" disabled={pinBusy} onClick={() => void savePin()}>
            {pinBusy ? "Menyimpan…" : status?.has_pin ? "Ganti PIN" : "Simpan PIN"}
          </button>
        </div>
        </div>
      </div>

      <ConfirmDialog
        open={deleteOpen}
        title="Hapus Tanda Tangan & PIN"
        message="Tanda tangan dan PIN Anda akan dihapus. Dokumen yang sudah ditandatangani tidak berubah karena menyimpan snapshot. Anda perlu membuat ulang untuk menandatangani dokumen berikutnya."
        confirmLabel="Ya, Hapus"
        tone="danger"
        busy={deleting}
        onCancel={() => { if (!deleting) setDeleteOpen(false); }}
        onConfirm={() => void confirmDelete()}
      />
    </section>
  );
}
