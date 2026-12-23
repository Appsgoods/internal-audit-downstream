import { useEffect, useRef, useState } from "react";
import { arrowHeadPoints, normalizeRect } from "../lib/photoAnnotation";

// Editor penandaan foto ala Word (kotak, panah, teks) di atas canvas.
// Hasil anotasi diekspor PNG lalu diunggah sebagai foto baru.

type Shape =
  | { kind: "rect"; x: number; y: number; w: number; h: number; color: string }
  | { kind: "arrow"; x1: number; y1: number; x2: number; y2: number; color: string }
  | { kind: "text"; x: number; y: number; text: string; color: string };

export default function PhotoAnnotator({
  src,
  onCancel,
  onSaved,
}: {
  src: string;
  onCancel: () => void;
  onSaved: (blob: Blob) => Promise<void>;
}) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [image, setImage] = useState<HTMLImageElement | null>(null);
  const [shapes, setShapes] = useState<Shape[]>([]);
  const [mode, setMode] = useState<"rect" | "arrow" | "text">("rect");
  const [color, setColor] = useState("#ef4444");
  const [text, setText] = useState("Catatan");
  const [start, setStart] = useState<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState<{ x: number; y: number } | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const img = new Image();
    img.onload = () => setImage(img);
    img.src = src;
  }, [src]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || !image) return;
    // Batasi resolusi agar tidak kehabisan memori di HP untuk foto besar.
    const cap = Math.min(1, 1600 / Math.max(image.naturalWidth, image.naturalHeight));
    canvas.width = Math.max(1, Math.round(image.naturalWidth * cap));
    canvas.height = Math.max(1, Math.round(image.naturalHeight * cap));
    draw();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [image, shapes, drag]);

  function draw() {
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx || !image) return;
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height);
    const scale = canvas.width / Math.max(1, canvas.getBoundingClientRect().width || canvas.width);
    ctx.lineWidth = 3 * scale;
    ctx.font = `${16 * scale}px Inter, Arial, sans-serif`;
    const all = drag && start
      ? [...shapes, mode === "rect"
        ? { kind: "rect" as const, x: start.x, y: start.y, w: drag.x - start.x, h: drag.y - start.y, color }
        : mode === "arrow"
          ? { kind: "arrow" as const, x1: start.x, y1: start.y, x2: drag.x, y2: drag.y, color }
          : null].filter(Boolean) as Shape[]
      : shapes;
    for (const shape of all) {
      ctx.strokeStyle = shape.color;
      ctx.fillStyle = shape.color;
      if (shape.kind === "rect") {
        const rect = normalizeRect({ x: shape.x, y: shape.y }, { x: shape.x + shape.w, y: shape.y + shape.h });
        ctx.strokeRect(rect.x, rect.y, rect.w, rect.h);
      } else if (shape.kind === "arrow") {
        ctx.beginPath();
        ctx.moveTo(shape.x1, shape.y1);
        ctx.lineTo(shape.x2, shape.y2);
        ctx.stroke();
        const head = arrowHeadPoints(shape.x1, shape.y1, shape.x2, shape.y2, 12 * scale);
        ctx.beginPath();
        ctx.moveTo(head[0].x, head[0].y);
        ctx.lineTo(head[1].x, head[1].y);
        ctx.lineTo(head[2].x, head[2].y);
        ctx.closePath();
        ctx.fill();
      } else {
        ctx.fillText(shape.text, shape.x, shape.y);
      }
    }
  }

  function point(event: React.PointerEvent<HTMLCanvasElement>) {
    const canvas = canvasRef.current;
    if (!canvas) return { x: 0, y: 0 };
    const rect = canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    };
  }

  function onDown(event: React.PointerEvent<HTMLCanvasElement>) {
    event.currentTarget.setPointerCapture?.(event.pointerId);
    const p = point(event);
    if (mode === "text") {
      setShapes((prev) => [...prev, { kind: "text", x: p.x, y: p.y, text, color }]);
      return;
    }
    setStart(p);
    setDrag(p);
  }

  async function save() {
    const canvas = canvasRef.current;
    if (!canvas || saving) return;
    setSaving(true);
    canvas.toBlob(async (blob) => {
      try {
        if (blob) await onSaved(blob);
      } finally {
        setSaving(false);
      }
    }, "image/png");
  }

  return (
    <div className="fixed inset-0 z-[140] overflow-y-auto" role="dialog" aria-modal="true" aria-label="Tandai foto">
      <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-sm" onClick={onCancel} />
      <div className="relative mx-auto my-6 w-[min(94vw,760px)] rounded-xl border border-slate-900/10 bg-surface p-4 shadow-pop dark:border-white/[0.1]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Tandai Foto</h3>
          <div className="flex flex-wrap gap-1">
            {(["rect", "arrow", "text"] as const).map((m) => (
              <button key={m} type="button" aria-pressed={mode === m} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${mode === m ? "bg-teal-700 text-white" : "bg-slate-900/[0.06] text-slate-600 dark:bg-white/[0.08] dark:text-slate-200"}`} onClick={() => setMode(m)}>
                {m === "rect" ? "Kotak" : m === "arrow" ? "Panah" : "Teks"}
              </button>
            ))}
            <input aria-label="Warna anotasi" type="color" className="h-8 w-10 rounded border" value={color} onChange={(e) => setColor(e.target.value)} />
            <button type="button" className="rounded-lg bg-slate-900/[0.06] px-2.5 py-1.5 text-xs font-bold text-slate-600 dark:bg-white/[0.08] dark:text-slate-200" disabled={!shapes.length} onClick={() => setShapes((prev) => prev.slice(0, -1))}>Undo</button>
          </div>
        </div>
        {mode === "text" && (
          <input aria-label="Teks anotasi" className="field mt-2 max-w-[280px]" value={text} onChange={(e) => setText(e.target.value)} placeholder="Teks penanda" />
        )}
        <div className="mt-3 overflow-auto rounded-lg border border-slate-900/10">
          {image ? (
            <canvas
              ref={canvasRef}
              className="block h-auto w-full cursor-crosshair"
              style={{ touchAction: "none" }}
              onPointerDown={onDown}
              onPointerMove={(e) => { if (start) setDrag(point(e)); }}
              onPointerCancel={() => { setStart(null); setDrag(null); }}
              onPointerUp={(event) => {
                const end = point(event);
                if (!start) { setStart(null); setDrag(null); return; }
                if (mode === "rect") setShapes((prev) => [...prev, { kind: "rect", x: start.x, y: start.y, w: end.x - start.x, h: end.y - start.y, color }]);
                else setShapes((prev) => [...prev, { kind: "arrow", x1: start.x, y1: start.y, x2: end.x, y2: end.y, color }]);
                setStart(null); setDrag(null);
              }}
            />
          ) : (
            <p className="p-8 text-center text-sm text-slate-500">Memuat gambar…</p>
          )}
        </div>
        <div className="mt-3 flex flex-wrap justify-end gap-2">
          <button type="button" className="btn-secondary px-4" onClick={onCancel}>Batal</button>
          <button type="button" className="btn-primary px-4" disabled={!image || saving} onClick={() => void save()}>{saving ? "Menyimpan…" : "Simpan Anotasi"}</button>
        </div>
      </div>
    </div>
  );
}
