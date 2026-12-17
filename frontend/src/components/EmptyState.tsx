import type { ReactNode } from "react";
import AppIcon, { type IconName } from "./icons";

/** Keadaan kosong standar aplikasi: ikon konteks, judul, deskripsi opsional, dan aksi opsional. */
export default function EmptyState({
  icon,
  title,
  desc,
  children,
  className = "",
}: {
  icon: IconName;
  title: string;
  desc?: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <div className={`flex flex-col items-center gap-2 py-8 text-center ${className}`}>
      <span className="flex h-11 w-11 items-center justify-center rounded-2xl border border-teal-200/70 bg-teal-500/10 text-teal-700 shadow-sm dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-teal-300">
        <AppIcon name={icon} className="h-5 w-5" />
      </span>
      <p className="text-sm font-semibold text-slate-700 dark:text-white">{title}</p>
      {desc && <p className="max-w-sm text-xs leading-relaxed text-slate-500 dark:text-slate-400">{desc}</p>}
      {children}
    </div>
  );
}

/** Skeleton baris pemuatan standar untuk area daftar/tabel. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true" aria-label="Memuat data">
      {[...Array(rows)].map((_, i) => (
        <div key={i} className="h-12 rounded-lg bg-slate-900/5 dark:bg-white/[0.06]" />
      ))}
    </div>
  );
}
