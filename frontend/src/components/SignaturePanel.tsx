import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "../lib/api";
import { fmtDateTime } from "../lib/format";
import { notify } from "../lib/toast";
import { canonicalRole } from "../lib/roles";
import type { User } from "../types";

// Panel TTD terpusat yang dipakai ulang di Format Laporan dan Arsip Dokumen.
// Urutan otomatis: Prepared by → Reviewed by → Approved by → Received by.
// Hanya giliran aktif yang dapat menandatangani; server tetap otoritatif.

export type SignatureRow = {
  id: string;
  signer_user_id: string | null;
  sign_order?: number;
  signer_name: string;
  signer_role: string;
  signer_type?: string;
  signature_method?: string | null;
  status: string;
  signed_at: string | null;
  acting_as?: string | null;
  delegation_id?: string | null;
  note?: string | null;
  document_version?: number;
};

type Candidate = {
  id: string;
  nama: string;
  role: string;
  jabatan?: string | null;
  job_level?: string | null;
  canonical_role?: string | null;
};

type Props = {
  user: User;
  entityType: string;
  entityId: string | null;
  documentVersion?: number;
  candidates?: Candidate[];
  title?: string;
  description?: string;
  canRequest?: boolean;
  onSignaturesChange?: (rows: SignatureRow[]) => void;
};

export default function SignaturePanel({
  user,
  entityType,
  entityId,
  documentVersion = 1,
  candidates,
  title = "Tanda Tangan",
  description = "Urutan otomatis: Prepared by → Reviewed by → Approved by → Received by. Hanya giliran aktif yang dapat menandatangani.",
  canRequest = true,
  onSignaturesChange,
}: Props) {
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [loadedCandidates, setLoadedCandidates] = useState<Candidate[]>([]);
  const onChangeRef = useRef(onSignaturesChange);
  onChangeRef.current = onSignaturesChange;

  const loadSignatures = useCallback(async () => {
    if (!entityId) {
      setSignatures([]);
      onChangeRef.current?.([]);
      return;
    }
    try {
      const res = await api<{ data: SignatureRow[] }>(`/api/signatures/entity/${entityType}/${entityId}`);
      const rows = res.data ?? [];
      setSignatures(rows);
      onChangeRef.current?.(rows);
    } catch {
      setSignatures([]);
      onChangeRef.current?.([]);
    }
  }, [entityType, entityId]);

  useEffect(() => { void loadSignatures(); }, [loadSignatures]);

  useEffect(() => {
    if (candidates) return;
    api<{ data: Candidate[] }>("/api/signatures/signers-candidates")
      .then((res) => setLoadedCandidates(res.data ?? []))
      .catch(() => setLoadedCandidates([]));
  }, [candidates]);

  const allCandidates = candidates ?? loadedCandidates;
  const myCanonical = canonicalRole(user);
  const candidateCanonical = (c: Candidate) =>
    canonicalRole({ role: c.role as never, job_level: c.job_level, canonical_role: c.canonical_role });
  const nextPendingOrder = signatures
    .filter((sig) => sig.status === "pending")
    .reduce((min, sig) => Math.min(min, sig.sign_order ?? 1), Number.POSITIVE_INFINITY);
  const hasPending = signatures.some((sig) => sig.status === "pending");

  async function requestSignatures() {
    if (!entityId || busy) return;
    setBusy("request");
    try {
      const signers: Array<{ user_id?: string; signer_name?: string; signer_role?: string; signature_method?: string; slot?: string }> = [];
      const seen = new Set<string>();
      const pushUser = (candidate: Candidate | null | undefined, roleLabel: string, slot: string) => {
        if (!candidate || seen.has(candidate.id)) return;
        seen.add(candidate.id);
        signers.push({ user_id: candidate.id, signer_role: roleLabel, slot });
      };
      const byCanonical = (role: string) => allCandidates.filter((c) => candidateCanonical(c) === role);
      // Hanya akun internal aktif; TTD tidak dikirim lewat email.
      const prepared = byCanonical("staff_auditor");
      if (myCanonical === "staff_auditor") {
        prepared.unshift({ id: user.id, nama: user.nama, role: user.role, job_level: user.job_level, canonical_role: user.canonical_role } as Candidate);
      }
      for (const staff of prepared.slice(0, 2)) pushUser(staff, "Prepared by", "prepared");
      if (!signers.length) pushUser({ id: user.id, nama: user.nama, role: user.role, job_level: user.job_level, canonical_role: user.canonical_role } as Candidate, "Prepared by", "prepared");
      pushUser(byCanonical("supervisor")[0], "Reviewed by", "reviewed");
      pushUser(byCanonical("manager")[0], "Approved by", "approved");
      pushUser(byCanonical("auditee_pic")[0], "Received by", "received");
      const res = await api<{ message?: string }>("/api/signatures/request", {
        method: "POST",
        body: JSON.stringify({
          entity_type: entityType,
          entity_id: entityId,
          document_version: documentVersion,
          signers,
        }),
      });
      notify.success(res.message || "Permintaan TTD dibuat");
      await loadSignatures();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengajukan TTD");
    } finally {
      setBusy(null);
    }
  }

  async function sign(id: string) {
    if (busy) return;
    setBusy(id);
    try {
      const pin = window.prompt("Masukkan PIN tanda tangan Anda (6–12 digit):");
      if (pin === null) return;
      const res = await api<{ message?: string }>(`/api/signatures/${id}/sign`, { method: "POST", body: JSON.stringify({ pin }) });
      notify.success(res.message || "TTD tercatat");
      await loadSignatures();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mencatat TTD");
    } finally {
      setBusy(null);
    }
  }

  if (!entityId) return null;

  return (
    <div className="rounded-xl border border-teal-700/20 dark:border-teal-500/30 bg-teal-50/40 dark:bg-teal-500/10 p-4" aria-label={title}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-sm font-bold text-slate-800 dark:text-slate-100">{title}</h3>
          <p className="mt-0.5 max-w-3xl text-xs leading-relaxed text-slate-600 dark:text-slate-300">{description}</p>
        </div>
        {canRequest && (
          <button
            type="button"
            className="btn-secondary px-3"
            disabled={busy !== null || hasPending}
            onClick={() => void requestSignatures()}
          >
            {busy === "request" ? "Menyiapkan…" : hasPending ? "TTD Berjalan" : "Ajukan TTD Berjenjang"}
          </button>
        )}
      </div>
      {signatures.length === 0 ? (
        <p className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">Belum ada permintaan TTD.</p>
      ) : (
        <ul className="mt-2 divide-y divide-slate-900/10 dark:divide-white/[0.08]">
          {signatures.map((sig) => {
            const isTurn = sig.status === "pending" && (sig.sign_order ?? 1) === nextPendingOrder;
            return (
              <li key={sig.id} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-slate-800 dark:text-slate-100">
                    {sig.sign_order ?? 1}. {sig.signer_role} — {sig.signer_name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {sig.status === "signed" ? "✓ Ditandatangani" : sig.status === "rejected" ? "✕ Ditolak" : "… Menunggu"}
                    {sig.signed_at ? ` · ${fmtDateTime(sig.signed_at)}` : ""}
                    {sig.acting_as ? ` · Acting ${sig.acting_as}` : ""}
                    {sig.signature_method ? ` · ${sig.signature_method}` : ""}
                  </p>
                  {sig.note && <p className="text-xs text-slate-600 dark:text-slate-300">{sig.note}</p>}
                </div>
                {isTurn && sig.signer_user_id === user.id && (
                  <button type="button" className="btn-primary px-3" disabled={busy !== null} onClick={() => void sign(sig.id)}>
                    {busy === sig.id ? "Menyimpan…" : "Tandatangani"}
                  </button>
                )}
                {isTurn && sig.signer_user_id !== user.id && (
                  <span className="text-xs italic text-slate-500 dark:text-slate-400">Menunggu {sig.signer_name}</span>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
