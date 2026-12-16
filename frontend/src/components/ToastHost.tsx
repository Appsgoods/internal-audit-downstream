import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { TOAST_EVENT, type ToastPayload } from "../lib/toast";
import AppIcon, { type IconName } from "./icons";

type Toast = ToastPayload & { id: number };

// Latar SOLID pekat (bukan tint transparan): toast melayang di atas konten/foto apa pun,
// jadi teks harus selalu terbaca penuh tanpa bayang-bayang latar di belakangnya.
const STYLES: Record<string, string> = {
  success: "border-emerald-400/70 bg-emerald-950 text-emerald-50",
  error: "border-red-400/70 bg-red-950 text-red-50",
  info: "border-teal-400/60 bg-surface text-teal-50",
};

const ICONS: Record<string, IconName> = { success: "check", error: "alert", info: "info" };

export default function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const timersRef = useRef(new Map<number, number>());

  function dismiss(id: number) {
    const timer = timersRef.current.get(id);
    if (timer) window.clearTimeout(timer);
    timersRef.current.delete(id);
    setToasts((prev) => prev.filter((t) => t.id !== id));
  }

  function armTimer(id: number) {
    const existing = timersRef.current.get(id);
    if (existing) window.clearTimeout(existing);
    timersRef.current.set(id, window.setTimeout(() => dismiss(id), 6000));
  }

  useEffect(() => {
    function onToast(event: Event) {
      const detail = (event as CustomEvent<ToastPayload>).detail;
      if (!detail) return;
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { ...detail, id }]);
      armTimer(id);
    }
    window.addEventListener(TOAST_EVENT, onToast);
    return () => {
      window.removeEventListener(TOAST_EVENT, onToast);
      for (const timer of timersRef.current.values()) window.clearTimeout(timer);
      timersRef.current.clear();
    };
  }, []);

  // Portal ke <body> agar toast selalu di lapisan paling atas — tidak terperangkap
  // stacking context wrapper konten (animasi fadeIn) dan tidak tertutup drawer
  // Detail Temuan (portal z-100) maupun modal lain (maks. z-150).
  return createPortal(
    <div className="fixed top-4 right-4 z-[300] flex w-[min(92vw,380px)] flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          onMouseEnter={() => { const timer = timersRef.current.get(t.id); if (timer) window.clearTimeout(timer); }}
          onMouseLeave={() => armTimer(t.id)}
          className={`pointer-events-auto flex items-start gap-3 rounded-xl border py-2 pl-4 pr-1 text-sm shadow-pop animate-fadeIn ${STYLES[t.kind] ?? STYLES.info}`}
        >
          <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-white/15">
            <AppIcon name={ICONS[t.kind] ?? "info"} className="h-3.5 w-3.5" />
          </span>
          <span className="min-w-0 flex-1 break-words py-1 font-medium">{t.message}</span>
          <button
            type="button"
            onClick={() => dismiss(t.id)}
            className="-mr-1 flex h-11 w-11 shrink-0 items-center justify-center rounded-lg text-white/70 transition-colors hover:text-white"
            aria-label="Tutup notifikasi"
          >
            <AppIcon name="x" className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>,
    document.body
  );
}
