import { forwardRef, useEffect, useImperativeHandle, useState } from "react";
import { api } from "../lib/api";
import { notify } from "../lib/toast";
import { isManagerUser, isReadOnly, isSupervisorUser } from "../lib/roles";
import type { ReportTemplateConfig } from "../lib/reportHtml";
import type { User } from "../types";

// Editor urutan & visibilitas blok laporan (block library). Template disimpan
// sebagai konfigurasi JSON; setiap block dapat disembunyikan/diurutkan.

export type ReportBlockId = "cover" | "executive_summary" | "audit_report" | "findings" | "signature" | "distribution";

const BLOCK_LABELS: Record<ReportBlockId, string> = {
  cover: "Cover (tanpa TTD)",
  executive_summary: "Executive Summary (memo + TTD Manager)",
  audit_report: "Metadata & Audit Report",
  findings: "Uraian Temuan (5C+)",
  signature: "Lembar Tanda Tangan",
  distribution: "Lembar Distribusi",
};

const BLOCK_IDS = Object.keys(BLOCK_LABELS) as ReportBlockId[];

type TemplateWithMeta = ReportTemplateConfig & {
  meta?: { version?: number; approved_by?: string | null; approved_at?: string | null; drafted_by?: string | null };
};

export type ReportBlockHandle = { save: () => Promise<boolean>; approve: () => Promise<boolean> };

const ReportBlockEditor = forwardRef<ReportBlockHandle, { user: User; onSaved?: () => void; showActions?: boolean }>(
function ReportBlockEditor({ user, onSaved, showActions = true }, ref) {
  const [template, setTemplate] = useState<TemplateWithMeta | null>(null);
  const [blocks, setBlocks] = useState<Array<{ id: ReportBlockId; visible: boolean }>>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const canEdit = (isSupervisorUser(user) || isManagerUser(user)) && !isReadOnly(user);
  const canApprove = isManagerUser(user) && !isReadOnly(user);

  async function load() {
    setLoading(true);
    try {
      const res = await api<{ data: TemplateWithMeta }>("/api/report-format/template");
      setTemplate(res.data);
      const raw = Array.isArray(res.data?.blocks) ? res.data.blocks : [];
      const normalized = raw
        .map((b) => ({ id: String(b.id) as ReportBlockId, visible: b.visible !== false }))
        .filter((b) => BLOCK_IDS.includes(b.id));
      const missing = BLOCK_IDS.filter((id) => !normalized.some((b) => b.id === id))
        .map((id) => ({ id, visible: id !== "distribution" }));
      setBlocks([...normalized, ...missing]);
    } catch {
      setBlocks(BLOCK_IDS.map((id) => ({ id, visible: id !== "distribution" })));
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { void load(); }, []);

  function move(id: ReportBlockId, direction: -1 | 1) {
    setBlocks((prev) => {
      const index = prev.findIndex((b) => b.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function save(): Promise<boolean> {
    if (!template || busy) return false;
    setBusy(true);
    try {
      await api("/api/report-format/template", {
        method: "PUT",
        body: JSON.stringify({ ...template, blocks }),
      });
      notify.success("Urutan & visibilitas blok disimpan sebagai draf");
      await load();
      onSaved?.();
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan blok laporan");
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function approve(): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    try {
      await api("/api/report-format/template/approve", { method: "POST", body: JSON.stringify({}) });
      notify.success("Format laporan disetujui");
      await load();
      onSaved?.();
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyetujui format laporan");
      return false;
    } finally {
      setBusy(false);
    }
  }

  useImperativeHandle(ref, () => ({ save, approve }));

  return (
    <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Blok laporan">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Blok Laporan (urutan &amp; tampil)</h3>
          <p className="mt-1 max-w-3xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">
            Setiap blok dapat ditampilkan/disembunyikan dan diurutkan. Cover selalu tanpa TTD; TTD hanya muncul di blok memo dan lembar tanda tangan.
            Versi {template?.meta?.version ?? "-"} · {template?.meta?.approved_at ? "sudah disetujui Manager" : "belum disetujui"}.
          </p>
        </div>
        {showActions && canEdit && (
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" disabled={busy || loading} onClick={() => void save()}>{busy ? "Menyimpan…" : "Simpan Blok"}</button>
            {canApprove && <button type="button" className="btn-primary px-3" disabled={busy || loading} onClick={() => void approve()}>Setujui Format</button>}
          </div>
        )}
      </div>

      {loading ? (
        <p className="mt-3 text-sm text-slate-500 dark:text-slate-400">Memuat blok laporan…</p>
      ) : (
        <ol className="mt-3 space-y-2">
          {blocks.map((block, index) => (
            <li key={block.id} className="flex flex-wrap items-center gap-2 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] px-3 py-2 dark:border-white/[0.1] dark:bg-white/[0.04]">
              <span className="flex h-6 w-6 items-center justify-center rounded-full bg-slate-900/[0.06] text-xs font-bold text-slate-600 dark:bg-white/[0.08] dark:text-slate-300">{index + 1}</span>
              <label className="flex min-h-[44px] flex-1 cursor-pointer items-center gap-2 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  className="h-4 w-4 accent-teal-700 dark:accent-teal-400"
                  checked={block.visible}
                  disabled={!canEdit}
                  onChange={(e) => setBlocks((prev) => prev.map((b) => (b.id === block.id ? { ...b, visible: e.target.checked } : b)))}
                />
                {BLOCK_LABELS[block.id]}
              </label>
              <button type="button" className="btn-secondary min-h-[36px] px-2" disabled={!canEdit || index === 0} onClick={() => move(block.id, -1)} aria-label={`Naikkan ${BLOCK_LABELS[block.id]}`}>↑</button>
              <button type="button" className="btn-secondary min-h-[36px] px-2" disabled={!canEdit || index === blocks.length - 1} onClick={() => move(block.id, 1)} aria-label={`Turunkan ${BLOCK_LABELS[block.id]}`}>↓</button>
            </li>
          ))}
        </ol>
      )}
    </section>
  );
});

export default ReportBlockEditor;
