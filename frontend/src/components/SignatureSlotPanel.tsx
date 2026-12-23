import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { isManagerUser, isReadOnly, isSupervisorUser } from "../lib/roles";
import type { User } from "../types";

// Konfigurasi slot tanda tangan format laporan (Supervisor susun, Manager setujui).
// Posisi cover/header/footer/tabel/paragraf tidak tersedia di pilihan posisi.

type SlotRow = {
  id: string;
  document_type: string;
  slot: string;
  signer_role: string;
  label: string;
  min_signers: number;
  max_signers: number;
  allowed_roles_json: string;
  layout: string;
  position: string;
  column_span?: number;
  signature_width_mm?: number;
  signature_height_mm?: number;
  alignment?: string;
  sort_order: number;
};

type SlotsMeta = { approved_by: string | null; approved_at: string | null; version: number };

const DOC_LABELS: Record<string, string> = {
  laporan: "Laporan Hasil Audit (LHA)",
  berita_acara: "Berita Acara",
  executive_summary: "Executive Summary",
};

function allowedText(json: string): string {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.join(", ") : "-";
  } catch {
    return "-";
  }
}

export type SignatureSlotHandle = { save: () => Promise<boolean>; approve: () => Promise<boolean> };

const SignatureSlotPanel = forwardRef<SignatureSlotHandle, { user: User; showActions?: boolean }>(function SignatureSlotPanel({ user, showActions = true }, ref) {
  const [rows, setRows] = useState<SlotRow[]>([]);
  const [meta, setMeta] = useState<SlotsMeta | null>(null);
  const [activeDocType, setActiveDocType] = useState("laporan");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const canEdit = (isSupervisorUser(user) || isManagerUser(user)) && !isReadOnly(user);
  const canApprove = isManagerUser(user) && !isReadOnly(user);

  async function load() {
    setLoading(true);
    try {
      const res = await api<{ data: SlotRow[]; meta: SlotsMeta }>("/api/laporan/signature-slots");
      setRows(res.data ?? []);
      setMeta(res.meta ?? null);
    } catch {
      setRows([]);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  function patch(id: string, patch: Partial<SlotRow>) {
    setRows((prev) => prev.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }

  async function save(): Promise<boolean> {
    setBusy(true);
    try {
      await api("/api/laporan/signature-slots", { method: "PUT", body: JSON.stringify({ slots: rows }) });
      notify.success("Konfigurasi slot disimpan sebagai draf");
      await load();
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan konfigurasi slot");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function approve(): Promise<boolean> {
    setBusy(true);
    try {
      await api("/api/laporan/signature-slots/approve", { method: "POST", body: JSON.stringify({}) });
      notify.success("Konfigurasi slot TTD disetujui");
      await load();
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyetujui konfigurasi slot");
      return false;
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({ save, approve }));

  const groups = ["laporan", "berita_acara", "executive_summary"]
    .map((docType) => ({ docType, slots: rows.filter((r) => r.document_type === docType).sort((a, b) => a.sort_order - b.sort_order) }))
    .filter((g) => g.slots.length);

  return (
    <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Konfigurasi slot tanda tangan">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Slot Tanda Tangan Format</h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Supervisor menyusun, Manager menyetujui. TTD hanya di akhir memo/dokumen — tidak di cover, header, footer, tabel, atau paragraf.
            Versi konfigurasi {meta?.version ?? "-"} · {meta?.approved_by ? "sudah disetujui Manager" : "belum disetujui"}.
          </p>
        </div>
        {showActions && canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" disabled={busy} onClick={() => void save()}>{busy ? "Menyimpan…" : "Simpan Draf Slot"}</button>
            {canApprove && <button type="button" className="btn-primary px-3" disabled={busy} onClick={() => void approve()}>Setujui Slot</button>}
          </div>
        )}
      </div>

      {loading ? (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Memuat konfigurasi slot…</p>
      ) : rows.length === 0 ? (
        <p className="mt-3 text-sm italic text-slate-500 dark:text-slate-400">Belum ada konfigurasi slot.</p>
      ) : (
        <>
          <div className="mt-4 space-y-4">
            <div className="flex flex-wrap gap-1" role="tablist" aria-label="Jenis laporan">
              {groups.map((group) => (
                <button
                  key={group.docType}
                  type="button"
                  role="tab"
                  aria-selected={activeDocType === group.docType}
                  className={`min-h-[44px] rounded-lg px-3 text-xs font-bold lg:min-h-[32px] ${activeDocType === group.docType ? "bg-teal-700 text-white" : "bg-slate-900/[0.05] text-slate-600 dark:bg-white/[0.08] dark:text-slate-200"}`}
                  onClick={() => setActiveDocType(group.docType)}
                >
                  {DOC_LABELS[group.docType] ?? group.docType}
                </button>
              ))}
            </div>
            {groups.filter((group) => group.docType === activeDocType).map((group) => (
              <div key={group.docType}>
                <h4 className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">{DOC_LABELS[group.docType] ?? group.docType}</h4>
                <div className="mt-2 overflow-x-auto">
                  <table className="w-full min-w-[900px] text-left text-sm">
                    <thead>
                      <tr className="border-b border-slate-900/10 dark:border-white/[0.1] text-xs text-slate-500 dark:text-slate-400">
                        <th scope="col" className="th">Label</th>
                        <th scope="col" className="th">Min</th>
                        <th scope="col" className="th">Max</th>
                        <th scope="col" className="th">Peran diizinkan</th>
                        <th scope="col" className="th">Layout</th>
                        <th scope="col" className="th">Posisi</th>
                        <th scope="col" className="th">Kolom</th>
                        <th scope="col" className="th">Ukuran (mm)</th>
                        <th scope="col" className="th">Rata</th>
                      </tr>
                    </thead>
                    <tbody>
                      {group.slots.map((slot) => (
                        <tr key={slot.id} className="border-b border-slate-900/[0.06] dark:border-white/[0.08]">
                          <td className="px-2 py-1.5">
                            <input aria-label={`Label slot ${slot.slot}`} className="field" disabled={!canEdit} value={slot.label} onChange={(e) => patch(slot.id, { label: e.target.value })} />
                            <span className="mt-0.5 block text-[10px] text-slate-400">{slot.slot}</span>
                          </td>
                          <td className="px-2 py-1.5"><input aria-label="Min signer" type="number" min={0} max={10} className="field w-20" disabled={!canEdit} value={slot.min_signers} onChange={(e) => patch(slot.id, { min_signers: Number(e.target.value) })} /></td>
                          <td className="px-2 py-1.5"><input aria-label="Max signer" type="number" min={0} max={10} className="field w-20" disabled={!canEdit} value={slot.max_signers} onChange={(e) => patch(slot.id, { max_signers: Number(e.target.value) })} /></td>
                          <td className="px-2 py-1.5 text-xs text-slate-500 dark:text-slate-400">{allowedText(slot.allowed_roles_json)}</td>
                          <td className="px-2 py-1.5">
                            <select aria-label={`Layout ${slot.slot}`} className="field select-chevron" disabled={!canEdit} value={slot.layout} onChange={(e) => patch(slot.id, { layout: e.target.value })}>
                              <option value="4col">4 kolom</option>
                              <option value="2x2">2×2</option>
                              <option value="memo">Memo (kanan)</option>
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <select aria-label={`Posisi ${slot.slot}`} className="field select-chevron" disabled={!canEdit} value={slot.position} onChange={(e) => patch(slot.id, { position: e.target.value })}>
                              <option value="akhir_dokumen">Akhir dokumen</option>
                              <option value="sebelum_lampiran">Sebelum lampiran</option>
                              <option value="akhir_memo">Akhir memo</option>
                            </select>
                          </td>
                          <td className="px-2 py-1.5">
                            <input aria-label={`Lebar kolom ${slot.slot}`} type="number" min={1} max={4} className="field w-16" disabled={!canEdit} value={slot.column_span ?? 1} onChange={(e) => patch(slot.id, { column_span: Number(e.target.value) })} />
                          </td>
                          <td className="px-2 py-1.5">
                            <div className="flex items-center gap-1">
                              <input aria-label={`Lebar tanda tangan ${slot.slot}`} type="number" min={20} max={80} className="field w-16" disabled={!canEdit} value={slot.signature_width_mm ?? 40} onChange={(e) => patch(slot.id, { signature_width_mm: Number(e.target.value) })} />
                              <span className="text-xs text-slate-400">×</span>
                              <input aria-label={`Tinggi tanda tangan ${slot.slot}`} type="number" min={15} max={40} className="field w-16" disabled={!canEdit} value={slot.signature_height_mm ?? 25} onChange={(e) => patch(slot.id, { signature_height_mm: Number(e.target.value) })} />
                            </div>
                          </td>
                          <td className="px-2 py-1.5">
                            <select aria-label={`Perataan ${slot.slot}`} className="field select-chevron" disabled={!canEdit} value={slot.alignment ?? "center"} onChange={(e) => patch(slot.id, { alignment: e.target.value })}>
                              <option value="left">Kiri</option>
                              <option value="center">Tengah</option>
                              <option value="right">Kanan</option>
                            </select>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 rounded-xl border border-slate-900/10 dark:border-white/[0.1] bg-slate-900/[0.02] dark:bg-white/[0.04] p-3" aria-label="Pratinjau posisi tanda tangan">
            <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Pratinjau posisi TTD</p>
            <div className="mt-2 space-y-3">
              {groups.map((group) => (
                <div key={group.docType}>
                  <p className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">{DOC_LABELS[group.docType] ?? group.docType} — cover tanpa TTD</p>
                  <div className={`mt-1 grid gap-2 ${group.slots[0]?.layout === "memo" ? "grid-cols-1 justify-items-end" : group.slots[0]?.layout === "2x2" ? "grid-cols-2" : "grid-cols-2 sm:grid-cols-4"}`}>
                    {group.slots.map((slot) => (
                      <div key={slot.id} className="rounded-lg border border-dashed border-slate-400/60 bg-white/60 dark:bg-white/[0.06] px-2 py-2 text-center text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                        {slot.label}
                        <span className="block font-normal text-slate-400">{slot.min_signers}–{slot.max_signers} signer · {slot.position}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </>
      )}
    </section>
  );
});

export default SignatureSlotPanel;
