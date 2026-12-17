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
      <span className="flex h-11 w-11 items-center justify-center rounded-full border border-slate-900/10 bg-slate-900/[0.04] text-slate-500">
        <AppIcon name={icon} className="h-5 w-5" />
      </span>
      <p className="text-sm font-medium text-slate-600">{title}</p>
      {desc && <p className="max-w-sm text-xs leading-relaxed text-slate-500">{desc}</p>}
      {children}
    </div>
  );
}

/** Skeleton baris pemuatan standar untuk area daftar/tabel. */
export function LoadingRows({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-2 p-4" aria-busy="true" aria-label="Memuat data">
      {[...Array(rows)].map((_, i) => (
        <div key={i} className="h-12 animate-pulse rounded-xl bg-slate-900/5" />
      ))}
    </div>
  );
}
