import { useRef, useState } from "react";
import { Link } from "react-router-dom";
import type { User } from "../types";
import SignatureSlotPanel, { type SignatureSlotHandle } from "../components/SignatureSlotPanel";
import ReportBlockEditor, { type ReportBlockHandle } from "../components/ReportBlockEditor";
import ReportTemplateCard from "../components/ReportTemplateCard";
import { isManagerUser, isReadOnly, isSupervisorUser } from "../lib/roles";
import { notify } from "../lib/toast";

/**
 * Halaman konfigurasi FORMAT saja: slot TTD, blok laporan, dan teks default.
 * Pembuatan/penandatanganan laporan nyata ada di /laporan dan /laporan/:id.
 */
export default function ReportFormat({ user }: { user: User }) {
  const slotRef = useRef<SignatureSlotHandle>(null);
  const blockRef = useRef<ReportBlockHandle>(null);
  const [busy, setBusy] = useState<null | "save" | "approve">(null);
  const canEdit = (isSupervisorUser(user) || isManagerUser(user)) && !isReadOnly(user);
  const canApprove = isManagerUser(user) && !isReadOnly(user);

  async function saveDraft() {
    if (busy) return;
    setBusy("save");
    try {
      const [slotsOk, blocksOk] = await Promise.all([
        slotRef.current?.save() ?? Promise.resolve(true),
        blockRef.current?.save() ?? Promise.resolve(true),
      ]);
      if (slotsOk && blocksOk) notify.success("Draf format laporan tersimpan");
      else notify.error("Sebagian konfigurasi gagal disimpan; periksa pesan di panel.");
    } finally {
      setBusy(null);
    }
  }

  async function approveFormat() {
    if (busy) return;
    setBusy("approve");
    try {
      const [slotsOk, blocksOk] = await Promise.all([
        slotRef.current?.approve() ?? Promise.resolve(true),
        blockRef.current?.approve() ?? Promise.resolve(true),
      ]);
      if (slotsOk && blocksOk) notify.success("Format laporan disetujui dan aktif");
      else notify.error("Sebagian konfigurasi gagal disetujui; periksa pesan di panel.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6" aria-label="Konfigurasi format laporan">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">Konfigurasi</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">Format Laporan Audit</h2>
          </div>
          <div className="flex flex-wrap gap-2">
            {canEdit && (
              <button type="button" className="btn-secondary px-4" disabled={busy !== null} onClick={() => void saveDraft()}>
                {busy === "save" ? "Menyimpan…" : "Simpan Draf"}
              </button>
            )}
            {canApprove && (
              <button type="button" className="btn-primary px-4" disabled={busy !== null} onClick={() => void approveFormat()}>
                {busy === "approve" ? "Menyetujui…" : "Setujui Format"}
              </button>
            )}
          </div>
        </div>

        <p role="note" className="mt-4 rounded-xl border border-teal-700/20 bg-teal-50/40 px-4 py-3 text-sm leading-relaxed text-slate-700 dark:border-teal-500/30 dark:bg-teal-500/10 dark:text-slate-200">
          <strong>Halaman ini hanya untuk mengatur format.</strong> Untuk membuat laporan nyata, buka menu Laporan → Buat Laporan Baru.
          {" "}<Link to="/laporan" className="font-bold text-teal-700 underline hover:text-teal-800 dark:text-teal-300">Ke daftar laporan</Link>
        </p>

        {!canEdit && (
          <p className="mt-3 rounded-xl border border-slate-900/10 bg-slate-900/[0.03] px-4 py-3 text-xs leading-relaxed text-slate-600 dark:border-white/[0.1] dark:bg-white/[0.04] dark:text-slate-300">
            {isReadOnly(user)
              ? "Akun Manajemen bersifat read-only. Anda dapat melihat konfigurasi format, tetapi tidak mengubahnya."
              : "Anda melihat konfigurasi format. Buat/edit laporan di menu Laporan (/laporan)."}
          </p>
        )}
      </section>

      <SignatureSlotPanel ref={slotRef} user={user} showActions={false} />
      <ReportBlockEditor ref={blockRef} user={user} showActions={false} />
      <ReportTemplateCard />
    </div>
  );
}
