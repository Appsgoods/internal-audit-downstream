export type ActionPlanCounts = {
  total: number;
  verified: number | null;
  returned: number | null;
  waiting: number | null;
  in_progress: number | null;
};

/**
 * Menentukan status temuan berdasarkan rekap status Action Plan aktif.
 * Ketika seluruh Action Plan sudah Terverifikasi, status temuan tetap
 * "Menunggu Verifikasi" (kecuali sudah Closed) agar proses verifikasi & penutupan
 * di level temuan dapat dijalankan lewat tombol "Verifikasi & Tutup".
 */
export function deriveFindingStatus(
  counts: ActionPlanCounts | null | undefined,
  currentFindingStatus?: string | null
): string {
  if (counts && counts.total > 0 && (counts.verified ?? 0) === counts.total) {
    return currentFindingStatus === "Closed" ? "Closed" : "Menunggu Verifikasi";
  }
  if ((counts?.returned ?? 0) > 0) return "Perlu Perbaikan";
  if ((counts?.waiting ?? 0) > 0) return "Menunggu Verifikasi";
  if ((counts?.in_progress ?? 0) > 0 || (counts?.verified ?? 0) > 0) return "In Progress";
  return "Open";
}

export type ActionPlanNotificationKind = "SUBMISSION" | "VERIFIED" | "RETURNED" | null;

/**
 * Menentukan jenis notifikasi setelah pembaruan status Action Plan.
 * Perubahan status PIC ke "Jalan" tidak memicu notifikasi apa pun.
 */
export function getActionPlanNotificationKind(
  isPic: boolean,
  nextStatus: string
): ActionPlanNotificationKind {
  if (isPic && nextStatus === "Selesai") return "SUBMISSION";
  if (!isPic && nextStatus === "Terverifikasi") return "VERIFIED";
  if (!isPic && nextStatus === "Perlu Perbaikan") return "RETURNED";
  return null;
}
