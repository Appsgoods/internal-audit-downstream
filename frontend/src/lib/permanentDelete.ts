import { api } from "./api";
import { notify } from "./toast";

/**
 * Konfirmasi hapus permanen (khusus Admin Sistem). Berbeda dari arsip:
 * data dan turunannya benar-benar dihapus. Konfirmasi ketik dijaga di server;
 * UI meminta persetujuan eksplisit + alasan sebelum mengirim.
 */
export async function confirmPermanentDelete(label: string, path: string): Promise<boolean> {
  if (typeof window === "undefined") return false;
  const ok = window.confirm(`Hapus PERMANEN ${label}?\n\nTindakan ini tidak dapat dibatalkan (bukan arsip).`);
  if (!ok) return false;
  const reason = window.prompt("Alasan penghapusan permanen (opsional):", "") ?? "";
  try {
    const res = await api<{ message?: string }>(path, {
      method: "DELETE",
      body: JSON.stringify({ confirm: "HAPUS PERMANEN", reason }),
    });
    notify.success(res.message || `${label} dihapus permanen`);
    return true;
  } catch (e) {
    notify.error(e instanceof Error ? e.message : "Gagal menghapus permanen");
    return false;
  }
}
