// Satu komponen pill status/prioritas untuk semua halaman tema terang,
// menggantikan definisi lokal yang warnanya tidak konsisten antar halaman.

const PRIORITY_STYLES: Record<string, string> = {
  Tinggi: "bg-red-500/20 text-red-800 border-red-500/40",
  Sedang: "bg-amber-500/20 text-amber-800 border-amber-500/40",
  Rendah: "bg-emerald-500/20 text-emerald-800 border-emerald-500/40",
};

const STATUS_STYLES: Record<string, string> = {
  Open: "bg-blue-500/20 text-blue-800 border-blue-500/40",
  "In Progress": "bg-cyan-500/20 text-cyan-800 border-cyan-500/40",
  "Menunggu Verifikasi": "bg-purple-500/20 text-purple-800 border-purple-500/40",
  "Perlu Perbaikan": "bg-amber-500/20 text-amber-800 border-amber-500/40",
  Closed: "bg-emerald-500/20 text-emerald-800 border-emerald-500/40",
  // Status action plan
  "Belum Jalan": "bg-slate-500/20 text-slate-700 border-slate-400/40",
  Jalan: "bg-cyan-500/20 text-cyan-800 border-cyan-500/40",
  Selesai: "bg-violet-500/20 text-violet-800 border-violet-500/40",
  Terverifikasi: "bg-emerald-500/20 text-emerald-800 border-emerald-500/40",
};

const ROLE_STYLES: Record<string, string> = {
  Admin: "bg-teal-500/20 text-teal-800 border-teal-500/40",
  Auditor: "bg-violet-500/20 text-violet-800 border-violet-500/40",
  PIC: "bg-slate-500/20 text-slate-700 border-slate-400/40",
};

export default function StatusPill({
  text,
  kind = "status",
  title,
}: {
  text: string;
  kind?: "prioritas" | "status" | "role";
  title?: string;
}) {
  const cls =
    kind === "prioritas"
      ? PRIORITY_STYLES[text] ?? "bg-slate-500/20 text-slate-700 border-slate-400/40"
      : kind === "role"
        ? ROLE_STYLES[text] ?? "bg-slate-500/20 text-slate-700 border-slate-400/40"
        : STATUS_STYLES[text] ?? "bg-slate-500/20 text-slate-700 border-slate-400/40";
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-bold ${cls}`}>
      <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-current opacity-75" />
      {text}
    </span>
  );
}
