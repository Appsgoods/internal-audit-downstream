import { useEffect, useState } from "react";
import { TOAST_EVENT, type ToastPayload } from "../lib/toast";
import AppIcon, { type IconName } from "./icons";

type Toast = ToastPayload & { id: number };

const STYLES: Record<string, string> = {
  success: "border-emerald-500/40 bg-emerald-500/10 text-emerald-100",
  error: "border-red-500/40 bg-red-500/10 text-red-100",
  info: "border-teal-500/40 bg-teal-500/10 text-teal-100",
};

const ICONS: Record<string, IconName> = { success: "check", error: "alert", info: "info" };

export default function ToastHost() {
  const [toasts, setToasts] = useState<Toast[]>([]);

  useEffect(() => {
    function onToast(event: Event) {
      const detail = (event as CustomEvent<ToastPayload>).detail;
      if (!detail) return;
      const id = Date.now() + Math.random();
      setToasts((prev) => [...prev, { ...detail, id }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4200);
    }
    window.addEventListener(TOAST_EVENT, onToast);
    return () => window.removeEventListener(TOAST_EVENT, onToast);
  }, []);

  return (
    <div className="fixed top-4 right-4 z-[200] flex w-[min(92vw,380px)] flex-col gap-2 pointer-events-none">
      {toasts.map((t) => (
        <div
          key={t.id}
          role="status"
          className={`pointer-events-auto flex items-start gap-3 rounded-xl border px-4 py-3 text-sm shadow-2xl backdrop-blur-xl animate-fadeIn ${STYLES[t.kind] ?? STYLES.info}`}
        >
          <span className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full bg-white/15">
            <AppIcon name={ICONS[t.kind] ?? "info"} className="h-3.5 w-3.5" />
          </span>
          <span className="flex-1 break-words font-medium">{t.message}</span>
          <button
            type="button"
            onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
            className="text-white/60 hover:text-white"
            aria-label="Tutup"
          >
            <AppIcon name="x" className="h-4 w-4" />
          </button>
        </div>
      ))}
    </div>
  );
}
