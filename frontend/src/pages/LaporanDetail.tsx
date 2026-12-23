import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api";
import { fmtDateTime } from "../lib/format";
import { notify } from "../lib/toast";
import { CANONICAL_ROLE_LABELS, canAuditContent, canonicalRole, isManagerUser, isReadOnly, isSupervisorUser, type CanonicalRole } from "../lib/roles";
import AppIcon, { Spinner } from "../components/icons";
import EmptyState from "../components/EmptyState";
import type { User } from "../types";

type CollabSection = {
  section_key: string;
  status: string;
  version: number;
  owner_user_id: string | null;
  owner_name: string | null;
  lock_user_id: string | null;
  lock_name: string | null;
  lock_expires_at: string | null;
  updated_by_name: string | null;
  updated_at: string | null;
};

type CollabData = {
  content_version: number;
  locked_by_review: boolean;
  report_status: string;
  report_version: number;
  sections: CollabSection[];
  review_notes: { open: number; blocker: number };
  signers_summary: Array<{ slot: string | null; status: string; n: number }>;
  activity: Array<{ user_nama: string; user_role?: string; action: string; details: string; section_key: string | null; entity_version: number | null; acting_as: string | null; created_at: string }>;
};

type ReviewNote = {
  id: string;
  section_key: string;
  parent_id: string | null;
  note: string;
  severity: string;
  status: string;
  reviewer_id: string;
  reviewer_name?: string | null;
  reviewer_role?: string | null;
  reviewer_job_level?: string | null;
  reviewer_canonical?: string | null;
  created_at: string;
};

type Candidate = { id: string; nama: string; role: string; job_level?: string | null; canonical_role?: string | null };

type SlotConfig = {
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
  sort_order: number;
};

type SignatureRow = {
  id: string;
  slot: string | null;
  sign_order: number;
  signer_user_id: string | null;
  signer_name: string;
  signer_role: string;
  acting_as?: string | null;
  status: string;
  signed_at: string | null;
  signature_method: string | null;
};

const DEFAULT_SECTIONS = ["overview", "dasar", "scope", "tujuan", "teknik", "latar", "conclusion"] as const;
const SLOT_RANK: Record<string, number> = { prepared: 1, reviewed: 2, approved: 3, received: 4 };
const STANDARD_SUMMARY_COLUMNS = ["judul", "status", "prioritas", "pic", "due_date", "nilai_temuan"];

function parseAllowed(json: string): string[] {
  try {
    const parsed = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === "string") : [];
  } catch {
    return [];
  }
}

function candidateCanonical(c: Candidate): CanonicalRole {
  return canonicalRole({ role: c.role as User["role"], job_level: c.job_level, canonical_role: c.canonical_role });
}

function remainingLabel(expiresAt: string | null, nowMs: number): string {
  if (!expiresAt) return "";
  const ms = Date.parse(expiresAt) - nowMs;
  if (ms <= 0) return "kedaluwarsa";
  const totalSec = Math.floor(ms / 1000);
  const mm = Math.floor(totalSec / 60);
  const ss = String(totalSec % 60).padStart(2, "0");
  return `${mm}:${ss}`;
}

export default function LaporanDetail({ user }: { user: User }) {
  const { id } = useParams<{ id: string }>();
  const reportId = id ?? "";
  const myCanonical = canonicalRole(user);
  const canCollab = canAuditContent(user) && !isReadOnly(user);
  const isSupervisorOrManager = isSupervisorUser(user) || isManagerUser(user);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [reportStatus, setReportStatus] = useState("");
  const [teamLine, setTeamLine] = useState("");
  const [collab, setCollab] = useState<CollabData | null>(null);
  const [notes, setNotes] = useState<ReviewNote[]>([]);
  const [noteFilter, setNoteFilter] = useState<"all" | "open" | "blocker" | "resolved">("all");
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [slotConfigs, setSlotConfigs] = useState<SlotConfig[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [nowMs, setNowMs] = useState(Date.now());

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [expectedVersion, setExpectedVersion] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ key: string; message: string } | null>(null);
  const [takeoverKey, setTakeoverKey] = useState<string | null>(null);
  const [takeoverReason, setTakeoverReason] = useState("");

  const [noteText, setNoteText] = useState<Record<string, string>>({});
  const [newNote, setNewNote] = useState("");
  const [newSeverity, setNewSeverity] = useState("info");
  const [newNoteSection, setNewNoteSection] = useState("overview");

  const [selection, setSelection] = useState<Array<{ slot: string; user_id?: string; signer_name?: string; signature_method?: string }>>([]);
  const [signerBusy, setSignerBusy] = useState(false);
  const [externalRefs, setExternalRefs] = useState<Record<string, string>>({});

  const [summaryColumns, setSummaryColumns] = useState<string[]>([...STANDARD_SUMMARY_COLUMNS]);
  const [summaryBusy, setSummaryBusy] = useState(false);

  const [narrativeTitle, setNarrativeTitle] = useState("");
  const [narrativeColumns, setNarrativeColumns] = useState("");
  const [narrativeRows, setNarrativeRows] = useState("");
  const [narrativeFootnote, setNarrativeFootnote] = useState("");
  const [narrativeBusy, setNarrativeBusy] = useState(false);

  const loadCollab = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: CollabData }>(`/api/laporan/${reportId}/collab`);
      setCollab(res.data);
    } catch { /* polling diam */ }
  }, [reportId]);

  const loadNotes = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: ReviewNote[] }>(`/api/laporan/${reportId}/review/notes`);
      setNotes(res.data ?? []);
    } catch { /* polling diam */ }
  }, [reportId]);

  const loadSignatures = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: SignatureRow[] }>(`/api/laporan/${reportId}/signers`);
      const rows = res.data ?? [];
      setSignatures(rows);
      setSelection((current) => {
        if (current.length) return current;
        return rows.map((r) => ({
          slot: r.slot ?? "prepared",
          user_id: r.signer_user_id ?? undefined,
          signer_name: r.signer_user_id ? undefined : r.signer_name,
          signature_method: r.signature_method ?? undefined,
        }));
      });
    } catch { /* polling diam */ }
  }, [reportId]);

  useEffect(() => {
    if (!canCollab || !reportId) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const reportRes = await api<{ data: { title?: string; status?: string; assignment_id?: string | null } }>(`/api/report-format/reports/${reportId}`);
        if (cancelled) return;
        setReportTitle(reportRes.data?.title ?? "Laporan");
        setReportStatus(reportRes.data?.status ?? "");
        const assignmentId = reportRes.data?.assignment_id;
        if (assignmentId) {
          api<{ data: { team?: { penanggung_jawab?: { nama?: string }; team_leader?: { nama?: string }; anggota?: Array<{ nama: string }> } } }>(`/api/report-format/context/${assignmentId}`)
            .then((ctx) => {
              const team = ctx.data?.team;
              if (!team || cancelled) return;
              const parts = [
                team.penanggung_jawab?.nama ? `Penanggung Jawab: ${team.penanggung_jawab.nama}` : null,
                team.team_leader?.nama ? `Team Leader: ${team.team_leader.nama}` : null,
                (team.anggota ?? []).map((a) => a.nama).join(", "),
              ].filter(Boolean);
              setTeamLine(parts.join(" · "));
            })
            .catch(() => undefined);
        }
        await Promise.all([
          loadCollab(),
          loadNotes(),
          loadSignatures(),
          api<{ data: SlotConfig[] }>("/api/laporan/signature-slots")
            .then((r) => { if (!cancelled) setSlotConfigs((r.data ?? []).filter((s) => s.document_type === "laporan")); })
            .catch(() => undefined),
          api<{ data: Candidate[] }>("/api/signatures/signers-candidates")
            .then((r) => { if (!cancelled) setCandidates(r.data ?? []); })
            .catch(() => undefined),
          api<{ data: { content_json?: { columns?: string[] } } }>(`/api/laporan/${reportId}/sections/summary_columns`)
            .then((r) => {
              const cols = r.data?.content_json?.columns;
              if (Array.isArray(cols) && cols.length && !cancelled) setSummaryColumns(cols);
            })
            .catch(() => undefined),
        ]);
        if (!cancelled) setError(null);
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "Gagal memuat laporan");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => { cancelled = true; };
  }, [canCollab, reportId, loadCollab, loadNotes, loadSignatures]);

  // Polling kolaborasi 30 detik hanya saat tab terlihat.
  useEffect(() => {
    if (!canCollab) return;
    const timer = window.setInterval(() => {
      if (document.visibilityState !== "visible") return;
      void loadCollab();
      void loadNotes();
    }, 30000);
    function onVisible() {
      if (document.visibilityState === "visible") { void loadCollab(); void loadNotes(); }
    }
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [canCollab, loadCollab, loadNotes]);

  // Tick 1 detik hanya untuk hitung mundur lock.
  useEffect(() => {
    const hasLock = (collab?.sections ?? []).some((s) => s.lock_expires_at && Date.parse(s.lock_expires_at) > Date.now());
    if (!hasLock) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [collab]);

  const sectionByKey = useMemo(() => {
    const map = new Map<string, CollabSection>();
    for (const s of collab?.sections ?? []) map.set(s.section_key, s);
    return map;
  }, [collab]);

  const displaySectionKeys = useMemo(() => {
    const extra = (collab?.sections ?? []).map((s) => s.section_key).filter((k) => !(DEFAULT_SECTIONS as readonly string[]).includes(k) && k !== "summary_columns");
    return [...DEFAULT_SECTIONS, ...extra];
  }, [collab]);

  async function startEdit(key: string) {
    if (busyKey) return;
    setBusyKey(key);
    try {
      const lockRes = await callLock(key);
      if (!lockRes.ok) {
        setConflict({ key, message: lockRes.message });
        return;
      }
      const section = await api<{ data: { version: number; content_json: unknown } }>(`/api/laporan/${reportId}/sections/${key}`);
      const content = section.data?.content_json;
      const text = typeof content === "string" ? content : ((content as { text?: string })?.text ?? "");
      setEditingKey(key);
      setDraftText(text);
      setExpectedVersion(section.data?.version ?? 1);
      setConflict(null);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka kunci section");
    } finally {
      setBusyKey(null);
    }
  }

  async function callLock(key: string): Promise<{ ok: boolean; message: string }> {
    try {
      await api(`/api/laporan/${reportId}/sections/${key}/lock`, { method: "POST", body: JSON.stringify({}) });
      return { ok: true, message: "" };
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Section terkunci";
      await loadCollab();
      return { ok: false, message: msg };
    }
  }

  async function saveSection(key: string) {
    if (busyKey) return;
    setBusyKey(`save:${key}`);
    try {
      await api(`/api/laporan/${reportId}/sections/${key}`, {
        method: "PUT",
        body: JSON.stringify({ content_json: { text: draftText }, expected_version: expectedVersion }),
      });
      notify.success(`Section ${key} disimpan`);
      setEditingKey(null);
      await api(`/api/laporan/${reportId}/sections/${key}/unlock`, { method: "POST", body: JSON.stringify({}) }).catch(() => undefined);
      await loadCollab();
    } catch (e) {
      const msg = e instanceof Error ? e.message : "Gagal menyimpan section";
      if (/berubah|versi/i.test(msg)) {
        setConflict({ key, message: msg });
      } else {
        notify.error(msg);
      }
    } finally {
      setBusyKey(null);
    }
  }

  async function setSectionStatus(key: string, status: string) {
    setBusyKey(`status:${key}`);
    try {
      await api(`/api/laporan/${reportId}/sections/${key}/status`, {
        method: "POST",
        body: JSON.stringify({ status }),
      });
      notify.success(`Status section ${key}: ${status}`);
      await loadCollab();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status section");
    } finally {
      setBusyKey(null);
    }
  }

  async function cancelEdit(key: string) {
    setEditingKey(null);
    await api(`/api/laporan/${reportId}/sections/${key}/unlock`, { method: "POST", body: JSON.stringify({}) }).catch(() => undefined);
    await loadCollab();
  }

  async function takeover(key: string) {
    const reason = takeoverReason.trim();
    if (!reason) { notify.error("Alasan takeover wajib diisi"); return; }
    setBusyKey(`take:${key}`);
    try {
      await api(`/api/laporan/${reportId}/sections/${key}/lock/takeover`, { method: "POST", body: JSON.stringify({ reason }) });
      setTakeoverKey(null);
      setTakeoverReason("");
      notify.success("Kunci diambil alih");
      await startEdit(key);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengambil alih kunci");
    } finally {
      setBusyKey(null);
    }
  }

  async function reloadConflict(key: string) {
    setConflict(null);
    setEditingKey(null);
    await loadCollab();
    notify.info("Konten terbaru dimuat. Perubahan Anda dibuang.");
  }

  async function createNote(parentId?: string, sectionKey?: string) {
    const text = parentId ? (noteText[parentId] ?? "").trim() : newNote.trim();
    const targetSection = sectionKey ?? newNoteSection;
    if (!text) { notify.error("Isi catatan wajib diisi"); return; }
    try {
      await api(`/api/laporan/${reportId}/review/notes`, {
        method: "POST",
        body: JSON.stringify({ section_key: targetSection, note: text, severity: parentId ? "info" : newSeverity, parent_id: parentId ?? undefined }),
      });
      if (parentId) setNoteText((prev) => ({ ...prev, [parentId]: "" }));
      else setNewNote("");
      await Promise.all([loadNotes(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat catatan");
    }
  }

  async function resolveNote(noteId: string) {
    try {
      await api(`/api/laporan/${reportId}/review/notes/${noteId}/resolve`, { method: "POST", body: JSON.stringify({}) });
      await Promise.all([loadNotes(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyelesaikan catatan");
    }
  }

  async function reopenNote(noteId: string) {
    try {
      await api(`/api/laporan/${reportId}/review/notes/${noteId}/reopen`, { method: "POST", body: JSON.stringify({}) });
      await Promise.all([loadNotes(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuka kembali catatan");
    }
  }

  async function reviewAction(mode: "start" | "return" | "complete") {
    try {
      await api(`/api/laporan/${reportId}/review/${mode}`, { method: "POST", body: JSON.stringify({}) });
      notify.success(mode === "start" ? "Sesi review dimulai" : mode === "return" ? "Laporan dikembalikan" : "Review selesai");
      await loadCollab();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menjalankan aksi review");
    }
  }

  const laporanSlots = useMemo(() => {
    const sorted = [...slotConfigs].sort((a, b) => a.sort_order - b.sort_order);
    if (sorted.length) return sorted;
    return [
      { id: "fb-prepared", document_type: "laporan", slot: "prepared", signer_role: "staff", label: "Prepared by", min_signers: 1, max_signers: 5, allowed_roles_json: '["staff_auditor","supervisor","manager"]', layout: "4col", position: "akhir_dokumen", sort_order: 1 },
      { id: "fb-reviewed", document_type: "laporan", slot: "reviewed", signer_role: "supervisor", label: "Reviewed by", min_signers: 1, max_signers: 2, allowed_roles_json: '["supervisor"]', layout: "4col", position: "akhir_dokumen", sort_order: 2 },
      { id: "fb-approved", document_type: "laporan", slot: "approved", signer_role: "manager", label: "Approved by", min_signers: 1, max_signers: 1, allowed_roles_json: '["manager"]', layout: "4col", position: "akhir_dokumen", sort_order: 3 },
      { id: "fb-received", document_type: "laporan", slot: "received", signer_role: "auditee_pic", label: "Received by", min_signers: 0, max_signers: 3, allowed_roles_json: '["auditee_pic","external"]', layout: "4col", position: "akhir_dokumen", sort_order: 4 },
    ] satisfies SlotConfig[];
  }, [slotConfigs]);

  function fillDefaultSigners() {
    const next: typeof selection = [];
    const byCanonical = (role: CanonicalRole) => candidates.filter((c) => candidateCanonical(c) === role);
    for (const staff of byCanonical("staff_auditor").slice(0, 5)) next.push({ slot: "prepared", user_id: staff.id });
    const spv = byCanonical("supervisor")[0];
    if (spv) next.push({ slot: "reviewed", user_id: spv.id });
    const mgr = candidates.find((c) => candidateCanonical(c) === "manager" && c.id !== user.id) ?? byCanonical("manager")[0];
    if (mgr) next.push({ slot: "approved", user_id: mgr.id });
    next.push({ slot: "received", signer_name: "PIC/Manajemen", signature_method: "otp_email" });
    setSelection(next);
  }

  async function submitSigners(lockAfter: boolean) {
    if (signerBusy) return;
    setSignerBusy(true);
    try {
      await api(`/api/laporan/${reportId}/signers`, { method: "PUT", body: JSON.stringify({ signers: selection }) });
      if (lockAfter) {
        await api(`/api/laporan/${reportId}/signers/lock`, { method: "POST", body: JSON.stringify({}) });
      }
      notify.success(lockAfter ? "Penandatangan ditetapkan dan dikunci" : "Penandatangan disimpan");
      await Promise.all([loadSignatures(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan penandatangan");
    } finally {
      setSignerBusy(false);
    }
  }

  const pendingSignatures = signatures.filter((s) => s.status === "pending");
  const minPendingRank = pendingSignatures.reduce((min, s) => Math.min(min, SLOT_RANK[s.slot ?? "prepared"] ?? 99), Number.POSITIVE_INFINITY);

  async function signRow(row: SignatureRow) {
    try {
      await api(`/api/signatures/${row.id}/sign`, { method: "POST", body: JSON.stringify({}) });
      notify.success("TTD tercatat");
      await Promise.all([loadSignatures(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menandatangani");
    }
  }

  async function recordExternal(row: SignatureRow) {
    const ref = (externalRefs[row.id] ?? "").trim();
    if (!ref) { notify.error("Referensi bukti penerimaan (OTP/scan) wajib diisi"); return; }
    try {
      await api(`/api/signatures/${row.id}/external`, {
        method: "POST",
        body: JSON.stringify({ signature_method: row.signature_method || "otp_email", signature_ref: ref }),
      });
      notify.success("Penerimaan eksternal dicatat");
      await Promise.all([loadSignatures(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mencatat penerimaan eksternal");
    }
  }

  async function saveSummaryColumns() {
    setSummaryBusy(true);
    try {
      await api(`/api/laporan/${reportId}/summary-columns`, { method: "POST", body: JSON.stringify({ columns: summaryColumns }) });
      notify.success("Kolom ringkasan disimpan");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan kolom ringkasan");
    } finally {
      setSummaryBusy(false);
    }
  }

  async function saveNarrative() {
    if (!narrativeTitle.trim() || !narrativeColumns.trim()) { notify.error("Judul dan kolom tabel naratif wajib diisi"); return; }
    setNarrativeBusy(true);
    try {
      const columns = narrativeColumns.split(",").map((c) => ({ label: c.trim(), type: "text" })).filter((c) => c.label);
      const rows = narrativeRows.split(/\r?\n/).filter((l) => l.trim()).map((line) => line.split("|").map((c) => c.trim()));
      await api(`/api/laporan/${reportId}/narrative-tables`, {
        method: "POST",
        body: JSON.stringify({
          table_key: narrativeTitle.trim().toLowerCase().replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "").slice(0, 64) || "tabel",
          title: narrativeTitle.trim(),
          columns,
          rows,
          footnote: narrativeFootnote.trim() || undefined,
        }),
      });
      notify.success("Tabel naratif disimpan");
      setNarrativeTitle(""); setNarrativeColumns(""); setNarrativeRows(""); setNarrativeFootnote("");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan tabel naratif");
    } finally {
      setNarrativeBusy(false);
    }
  }

  if (!canCollab) {
    return <EmptyState icon="lock" title="Akses terbatas" desc="Kolaborasi laporan tersedia untuk Staff Internal Audit, Supervisor, dan Manager Audit." />;
  }
  if (loading) {
    return <div className="flex items-center justify-center gap-2 p-10 text-slate-600 dark:text-slate-300"><Spinner className="h-5 w-5 text-teal-700 dark:text-teal-300" />Memuat kolaborasi laporan…</div>;
  }
  if (error) {
    return <div role="alert" className="rounded-xl border border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 p-4 text-sm text-red-900 dark:text-red-200">{error}</div>;
  }

  const filteredNotes = notes.filter((n) => {
    if (noteFilter === "open") return n.status === "open";
    if (noteFilter === "blocker") return n.status === "open" && n.severity === "blocker";
    if (noteFilter === "resolved") return n.status === "resolved";
    return true;
  });
  const signedCount = signatures.filter((s) => s.status === "signed").length;

  return (
    <div className="space-y-5 animate-fadeIn">
      <section className="glass-panel p-5 sm:p-6 print:hidden">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-wide text-teal-700 dark:text-teal-300">Kolaborasi Laporan</p>
            <h2 className="mt-1 text-xl font-semibold text-slate-900 dark:text-white">{reportTitle || "Laporan"}</h2>
            {teamLine && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{teamLine}</p>}
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Status dokumen: {reportStatus || "-"} · Versi konten {collab?.content_version ?? "-"} · TTD {signedCount}/{signatures.length}
            </p>
          </div>
          <Link to="/report-format" className="btn-secondary px-4"><AppIcon name="fileText" className="h-4 w-4" /> Format Laporan</Link>
        </div>
        {collab?.locked_by_review && (
          <p role="alert" className="mt-3 rounded-xl border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-200">
            Laporan sedang direview; pengeditan staff ditutup sementara.
          </p>
        )}
        {isSupervisorOrManager && (
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" onClick={() => void reviewAction("start")}>Mulai Review</button>
            <button type="button" className="btn-secondary px-3" onClick={() => void reviewAction("return")}>Kembalikan untuk Revisi</button>
            <button type="button" className="btn-primary px-3" onClick={() => void reviewAction("complete")}>Selesaikan Review</button>
          </div>
        )}
      </section>

      {conflict && (
        <div role="alert" className="rounded-xl border border-red-200 dark:border-red-500/40 bg-red-50 dark:bg-red-500/10 p-4 text-sm text-red-900 dark:text-red-200 print:hidden">
          <p className="font-bold">Konflik penyimpanan section {conflict.key}</p>
          <p className="mt-1">{conflict.message}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" onClick={() => void reloadConflict(conflict.key)}>Muat ulang konten terbaru</button>
            <button type="button" className="btn-secondary px-3" onClick={() => {
              void navigator.clipboard?.writeText(draftText).then(() => notify.success("Teks Anda disalin")).catch(() => notify.error("Gagal menyalin teks"));
            }}>Salin teks saya</button>
          </div>
        </div>
      )}

      <section className="space-y-3" aria-label="Section laporan">
        {displaySectionKeys.map((key) => {
          const meta = sectionByKey.get(key);
          const lockedByOther = Boolean(meta?.lock_user_id && meta.lock_user_id !== user.id && meta.lock_expires_at && Date.parse(meta.lock_expires_at) > nowMs);
          const isEditing = editingKey === key;
          return (
            <article key={key} className="glass-panel rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold capitalize text-slate-900 dark:text-white">{key}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {meta ? `v${meta.version} · ${meta.status}${meta.updated_by_name ? ` · diubah ${meta.updated_by_name}` : ""}` : "Belum dibuat"}
                    {meta?.owner_name ? ` · Pemilik: ${meta.owner_name}` : ""}
                  </p>
                  {lockedByOther && (
                    <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                      Dikunci oleh {meta?.lock_name ?? "pengguna lain"} · sisa {remainingLabel(meta?.lock_expires_at ?? null, nowMs)}
                    </p>
                  )}
                </div>
                <div className="flex flex-wrap gap-2">
                  {!isEditing && (
                    <button
                      type="button"
                      className="btn-primary px-3"
                      disabled={busyKey !== null || lockedByOther}
                      title={lockedByOther ? `Dikunci oleh ${meta?.lock_name ?? "pengguna lain"}` : undefined}
                      onClick={() => void startEdit(key)}
                    >
                      {busyKey === key ? "Membuka kunci…" : "Edit"}
                    </button>
                  )}
                  {lockedByOther && isSupervisorOrManager && takeoverKey !== key && (
                    <button type="button" className="btn-secondary px-3" onClick={() => setTakeoverKey(key)}>Ambil alih kunci</button>
                  )}
                </div>
              </div>

              {!isEditing && meta && (
                <div className="mt-2 flex flex-wrap gap-2">
                  {meta.status !== "ready_for_review" && meta.status !== "approved" && (
                    <button type="button" className="btn-secondary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "ready_for_review")}>Ajukan Review</button>
                  )}
                  {isSupervisorOrManager && meta.status !== "approved" && (
                    <button type="button" className="btn-primary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "approved")}>Setujui Section</button>
                  )}
                  {isSupervisorOrManager && meta.status !== "needs_revision" && (
                    <button type="button" className="btn-secondary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "needs_revision")}>Minta Revisi</button>
                  )}
                </div>
              )}

              {takeoverKey === key && (
                <div className="mt-3 flex flex-wrap items-end gap-2 rounded-xl border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 p-3">
                  <div className="min-w-[240px] flex-1">
                    <label htmlFor={`takeover-${key}`} className="field-label">Alasan takeover *</label>
                    <input id={`takeover-${key}`} className="field" value={takeoverReason} onChange={(e) => setTakeoverReason(e.target.value)} placeholder="Contoh: penulis berhalangan, review mendesak" />
                  </div>
                  <button type="button" className="btn-primary px-3" disabled={busyKey !== null} onClick={() => void takeover(key)}>Ambil Alih</button>
                  <button type="button" className="btn-secondary px-3" onClick={() => setTakeoverKey(null)}>Batal</button>
                </div>
              )}

              {isEditing && (
                <div className="mt-3">
                  <label htmlFor={`section-${key}`} className="field-label">Isi section {key} (versi {expectedVersion})</label>
                  <textarea
                    id={`section-${key}`}
                    className="field font-mono text-xs leading-relaxed"
                    rows={6}
                    value={draftText}
                    onChange={(e) => setDraftText(e.target.value)}
                    placeholder="Tulis isi section di sini…"
                  />
                  <div className="mt-2 flex flex-wrap gap-2">
                    <button type="button" className="btn-primary px-3" disabled={busyKey !== null} onClick={() => void saveSection(key)}>
                      {busyKey === `save:${key}` ? "Menyimpan…" : "Simpan Section"}
                    </button>
                    <button type="button" className="btn-secondary px-3" onClick={() => void cancelEdit(key)}>Batal & Lepas Kunci</button>
                  </div>
                </div>
              )}
            </article>
          );
        })}
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Penandatangan laporan">
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Penandatangan Laporan ({signedCount}/{signatures.length})</h3>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tambah/hapus signer saat draft & belum ada TTD. Tetapkan mengunci daftar.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" onClick={fillDefaultSigners}>Isi Default</button>
            <button type="button" className="btn-secondary px-3" disabled={signerBusy} onClick={() => void submitSigners(false)}>Simpan Pilihan</button>
            <button type="button" className="btn-primary px-3" disabled={signerBusy} onClick={() => void submitSigners(true)}>Tetapkan Penandatangan</button>
          </div>
        </div>

        <div className="mt-4 space-y-4">
          {laporanSlots.map((config) => {
            const allowed = parseAllowed(config.allowed_roles_json);
            const slotSelection = selection.filter((s) => s.slot === config.slot);
            const slotRows = signatures.filter((s) => s.slot === config.slot);
            const available = candidates.filter((cand) =>
              allowed.includes(candidateCanonical(cand)) && !selection.some((s) => s.user_id === cand.id)
            );
            return (
              <div key={config.id} className="rounded-xl border border-slate-900/10 dark:border-white/[0.1] bg-slate-900/[0.02] dark:bg-white/[0.04] p-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-sm font-bold text-slate-800 dark:text-slate-100">{config.label} <span className="font-normal text-slate-500 dark:text-slate-400">({config.min_signers}–{config.max_signers} signer)</span></h4>
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">{slotRows.filter((r) => r.status === "signed").length}/{slotRows.length} signed</span>
                </div>
                <ul className="mt-2 space-y-1">
                  {slotSelection.map((sel, idx) => {
                    const cand = sel.user_id ? candidates.find((c) => c.id === sel.user_id) : undefined;
                    const label = cand ? `${cand.nama} (${CANONICAL_ROLE_LABELS[candidateCanonical(cand)]})` : sel.signer_name ?? "Eksternal";
                    return (
                      <li key={`${config.slot}-${idx}`} className="flex items-center justify-between gap-2 text-sm">
                        <span className="text-slate-700 dark:text-slate-200">{label}</span>
                        {slotSelection.length > config.min_signers && (
                          <button
                            type="button"
                            aria-label={`Hapus signer ${label}`}
                            className="rounded-lg px-2 py-1 text-xs font-bold text-red-600 dark:text-red-300 hover:bg-red-50"
                            onClick={() => setSelection((prev) => prev.filter((_, i) => !(prev[i] === sel)))}
                          >
                            × Hapus
                          </button>
                        )}
                      </li>
                    );
                  })}
                  {slotSelection.length === 0 && <li className="text-xs italic text-slate-400">Belum ada signer pada slot ini.</li>}
                </ul>
                {slotSelection.length < config.max_signers && (
                  <div className="mt-2 flex flex-wrap gap-2">
                    <select
                      aria-label={`Tambah signer ${config.label}`}
                      className="field max-w-[280px]"
                      defaultValue=""
                      onChange={(e) => {
                        const uid = e.target.value;
                        if (uid) setSelection((prev) => [...prev, { slot: config.slot, user_id: uid }]);
                        e.target.value = "";
                      }}
                    >
                      <option value="">+ Tambah signer internal…</option>
                      {available.map((cand) => (
                        <option key={cand.id} value={cand.id}>{cand.nama} — {CANONICAL_ROLE_LABELS[candidateCanonical(cand)]}</option>
                      ))}
                    </select>
                    {allowed.includes("external") && (
                      <button
                        type="button"
                        className="btn-secondary px-3"
                        onClick={() => setSelection((prev) => [...prev, { slot: config.slot, signer_name: "PIC/Manajemen", signature_method: "otp_email" }])}
                      >
                        + Penerima eksternal (OTP)
                      </button>
                    )}
                  </div>
                )}
                {slotRows.length > 0 && (
                  <ul className="mt-3 divide-y divide-slate-900/[0.06] dark:divide-white/[0.08] border-t border-slate-900/[0.06] dark:border-white/[0.08] pt-1">
                    {slotRows.map((row) => {
                      const isTurn = row.status === "pending" && (SLOT_RANK[row.slot ?? "prepared"] ?? 99) === minPendingRank;
                      return (
                        <li key={row.id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                          <span className="text-slate-700 dark:text-slate-200">
                            {row.signer_name} — {row.signer_role}{" "}
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {row.status === "signed" ? `✓ ${row.signed_at ? fmtDateTime(row.signed_at) : ""}` : row.status === "rejected" ? "✕ Ditolak" : "… Menunggu"}
                            </span>
                          </span>
                          <span className="flex flex-wrap items-center gap-2">
                            {isTurn && row.signer_user_id === user.id && (
                              <button type="button" className="btn-primary px-3" onClick={() => void signRow(row)}>Tandatangani</button>
                            )}
                            {isTurn && row.signer_user_id === user.id && row.acting_as === "manager" && (
                              <span className="rounded-full border border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:text-amber-200">Acting Manager</span>
                            )}
                            {isTurn && !row.signer_user_id && (
                              <>
                                <input
                                  aria-label={`Referensi penerimaan ${row.signer_name}`}
                                  className="field max-w-[180px]"
                                  placeholder="Ref OTP/scan"
                                  value={externalRefs[row.id] ?? ""}
                                  onChange={(e) => setExternalRefs((prev) => ({ ...prev, [row.id]: e.target.value }))}
                                />
                                <button type="button" className="btn-secondary px-3" onClick={() => void recordExternal(row)}>Catat Diterima</button>
                              </>
                            )}
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            );
          })}
        </div>
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Catatan review">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Catatan Review ({collab?.review_notes.open ?? notes.filter((n) => n.status === "open").length} terbuka · {collab?.review_notes.blocker ?? 0} blocker)</h3>
          <div className="flex gap-1" role="group" aria-label="Filter catatan">
            {(["all", "open", "blocker", "resolved"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={noteFilter === f} className={`rounded-lg px-2.5 py-1.5 text-xs font-bold ${noteFilter === f ? "bg-teal-700 text-white" : "bg-slate-900/[0.05] text-slate-600"}`} onClick={() => setNoteFilter(f)}>
                {f === "all" ? "Semua" : f === "open" ? "Open" : f === "blocker" ? "Blocker" : "Resolved"}
              </button>
            ))}
          </div>
        </div>
        {isSupervisorOrManager && (
          <div className="mt-3 grid gap-2 rounded-xl border border-slate-900/10 dark:border-white/[0.1] bg-slate-900/[0.02] dark:bg-white/[0.04] p-3 sm:grid-cols-[160px_minmax(0,1fr)_140px_auto]">
            <select aria-label="Section catatan" className="field select-chevron" value={newNoteSection} onChange={(e) => setNewNoteSection(e.target.value)}>
              {displaySectionKeys.map((k) => <option key={k} value={k}>{k}</option>)}
            </select>
            <input aria-label="Isi catatan review" className="field" value={newNote} onChange={(e) => setNewNote(e.target.value)} placeholder="Tulis catatan review…" />
            <select aria-label="Severity catatan" className="field select-chevron" value={newSeverity} onChange={(e) => setNewSeverity(e.target.value)}>
              <option value="info">Info</option>
              <option value="minor">Minor</option>
              <option value="blocker">Blocker</option>
            </select>
            <button type="button" className="btn-primary px-3" onClick={() => void createNote()}>Buat Catatan</button>
          </div>
        )}
        {filteredNotes.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500 dark:text-slate-400">Tidak ada catatan pada filter ini.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {filteredNotes.map((note) => {
              const roleLabel = note.reviewer_canonical && CANONICAL_ROLE_LABELS[note.reviewer_canonical as CanonicalRole]
                ? CANONICAL_ROLE_LABELS[note.reviewer_canonical as CanonicalRole]
                : note.reviewer_role ?? "Pengguna";
              return (
                <li key={note.id} className="rounded-xl border border-slate-900/10 dark:border-white/[0.1] px-3 py-2">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span className={`rounded-full border px-2 py-0.5 font-bold ${note.severity === "blocker" ? "border-red-200 bg-red-50 text-red-700" : note.severity === "minor" ? "border-amber-200 bg-amber-50 text-amber-800" : "border-slate-300 bg-slate-100 text-slate-600"}`}>{note.severity}</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{note.reviewer_name ?? note.reviewer_id}</span>
                    <span className="rounded-full bg-teal-50 dark:bg-teal-500/15 px-2 py-0.5 font-bold text-teal-800 dark:text-teal-200">{roleLabel}</span>
                    <span className="text-slate-400">{note.section_key} · {fmtDateTime(note.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{note.note}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {note.status === "open" && (
                      <button type="button" className="btn-secondary px-3" onClick={() => void resolveNote(note.id)}>Tandai selesai</button>
                    )}
                    {note.status === "resolved" && isSupervisorOrManager && (
                      <button type="button" className="btn-secondary px-3" onClick={() => void reopenNote(note.id)}>Buka lagi</button>
                    )}
                    {isSupervisorOrManager && (
                      <>
                        <input
                          aria-label={`Balasan untuk catatan ${note.id}`}
                          className="field max-w-[260px]"
                          placeholder="Balasan…"
                          value={noteText[note.id] ?? ""}
                          onChange={(e) => setNoteText((prev) => ({ ...prev, [note.id]: e.target.value }))}
                        />
                        <button type="button" className="btn-secondary px-3" onClick={() => void createNote(note.id, note.section_key)}>Balas</button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="grid gap-5 lg:grid-cols-2 print:hidden">
        <div className="glass-panel rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Pilih Kolom Ringkasan Temuan</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Kolom yang tampil pada ringkasan laporan. Kolom ad-hoc yang masih pending tidak dapat dipilih (validasi server).</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {[...STANDARD_SUMMARY_COLUMNS, ...summaryColumns.filter((c) => !STANDARD_SUMMARY_COLUMNS.includes(c))].map((col) => (
              <label key={col} className="flex min-h-[44px] cursor-pointer items-center gap-2 rounded-xl border border-slate-900/10 dark:border-white/[0.1] bg-slate-900/[0.03] dark:bg-white/[0.05] px-3 text-sm font-semibold text-slate-700 dark:text-slate-200">
                <input
                  type="checkbox"
                  className="accent-teal-700"
                  checked={summaryColumns.includes(col)}
                  onChange={(e) => setSummaryColumns((prev) => e.target.checked ? [...prev, col] : prev.filter((c) => c !== col))}
                />
                {col}
              </label>
            ))}
          </div>
          <button type="button" className="btn-primary mt-3 px-3" disabled={summaryBusy} onClick={() => void saveSummaryColumns()}>
            {summaryBusy ? "Menyimpan…" : "Simpan Kolom Ringkasan"}
          </button>
        </div>

        <div className="glass-panel rounded-xl p-5">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">+ Tabel Naratif</h3>
          <div className="mt-3 grid gap-2">
            <input aria-label="Judul tabel naratif" className="field" value={narrativeTitle} onChange={(e) => setNarrativeTitle(e.target.value)} placeholder="Judul tabel (mis. Budget vs Aktual)" />
            <input aria-label="Kolom tabel naratif" className="field" value={narrativeColumns} onChange={(e) => setNarrativeColumns(e.target.value)} placeholder="Kolom, pisah koma: Pos, Budget, Aktual" />
            <textarea aria-label="Baris tabel naratif" className="field font-mono text-xs" rows={3} value={narrativeRows} onChange={(e) => setNarrativeRows(e.target.value)} placeholder={"Satu baris per baris | pisah kolom dengan |\nGaji | 1000 | 950"} />
            <input aria-label="Catatan kaki tabel naratif" className="field" value={narrativeFootnote} onChange={(e) => setNarrativeFootnote(e.target.value)} placeholder="Catatan kaki (opsional)" />
            <button type="button" className="btn-primary justify-self-start px-3" disabled={narrativeBusy} onClick={() => void saveNarrative()}>
              {narrativeBusy ? "Menyimpan…" : "Simpan Tabel Naratif"}
            </button>
          </div>
        </div>
      </section>

      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Aktivitas kolaborasi">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Aktivitas Terakhir</h3>
        {(collab?.activity ?? []).length === 0 ? (
          <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Belum ada aktivitas kolaborasi.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-900/[0.07] dark:divide-white/[0.08]">
            {(collab?.activity ?? []).map((a, i) => (
              <li key={`${a.created_at}-${i}`} className="py-2 text-sm">
                <span className="font-semibold text-slate-800 dark:text-slate-100">{a.user_nama}</span>{" "}
                <span className="text-slate-500 dark:text-slate-400">({a.user_role})</span> — {a.details}{" "}
                <span className="text-xs text-slate-400">{fmtDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
