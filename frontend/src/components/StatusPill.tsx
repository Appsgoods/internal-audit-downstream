// Satu komponen pill status/prioritas untuk semua halaman tema terang.
// Palet disiplin: tiap status satu keluarga warna — latar -50, tepi -200, teks -800, titik -500.

type PillStyle = { pill: string; dot: string };

const STYLES: Record<string, PillStyle> = {
  red: { pill: "border-red-200 bg-red-50 text-red-800 dark:border-red-500/30 dark:bg-red-500/10 dark:text-red-200", dot: "bg-red-500" },
  amber: { pill: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-700/50 dark:bg-amber-900/20 dark:text-amber-200", dot: "bg-amber-500" },
  emerald: { pill: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-500/30 dark:bg-emerald-500/10 dark:text-emerald-200", dot: "bg-emerald-500" },
  blue: { pill: "border-blue-200 bg-blue-50 text-blue-800 dark:border-blue-500/30 dark:bg-blue-500/10 dark:text-blue-200", dot: "bg-blue-500" },
  sky: { pill: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200", dot: "bg-sky-500" },
  teal: { pill: "border-teal-200 bg-teal-50 text-teal-800 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-200", dot: "bg-teal-600" },
  slate: { pill: "border-slate-200 bg-slate-100 text-slate-700 dark:border-white/[0.1] dark:bg-white/[0.08] dark:text-white", dot: "bg-slate-400" },
};

const PRIORITY_COLOR: Record<string, string> = {
  Tinggi: "red",
  Menengah: "blue",
  Sedang: "blue",
  Rendah: "emerald",
  High: "red",
  Medium: "blue",
  Low: "emerald",
};

// Semantik status mengikuti alur kerja: netral (belum jalan) → steel/sky
// (berjalan) → petrol (selesai disubmit) → brass (menunggu verifikasi) →
// sage (terverifikasi/closed), dan brick khusus untuk yang perlu perbaikan.
const STATUS_COLOR: Record<string, string> = {
  Open: "blue",
  "In Progress": "sky",
  "Menunggu Verifikasi": "amber",
  "Perlu Perbaikan": "red",
  Closed: "emerald",
  "Belum Jalan": "slate",
  Jalan: "sky",
  Selesai: "teal",
  Terverifikasi: "emerald",
};

const ROLE_COLOR: Record<string, string> = {
  Admin: "teal",
  Auditor: "blue",
  PIC: "slate",
  Manajemen: "amber",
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
  const table = kind === "prioritas" ? PRIORITY_COLOR : kind === "role" ? ROLE_COLOR : STATUS_COLOR;
  const s = STYLES[table[text] ?? "slate"] ?? STYLES.slate;
  return (
    <span title={title} className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded-full border px-2.5 py-0.5 text-xs font-semibold ${s.pill}`}>
      <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${s.dot}`} />
      {text}
    </span>
  );
}
