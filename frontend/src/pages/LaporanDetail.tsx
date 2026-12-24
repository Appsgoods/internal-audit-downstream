import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, apiFetchBlob, saveBlob } from "../lib/api";
import { useBranding } from "../lib/branding";
import { fmtDateTime } from "../lib/format";
import { notify } from "../lib/toast";
import { CANONICAL_ROLE_LABELS, canAuditContent, canonicalRole, isAdminSystem, isManagerUser, isReadOnly, isSupervisorUser, type CanonicalRole } from "../lib/roles";
import { confirmPermanentDelete } from "../lib/permanentDelete";
import AppIcon, { Spinner } from "../components/icons";
import EmptyState from "../components/EmptyState";
import type { User } from "../types";
import type { ReportContext } from "../lib/reportHtml";
import { REPORT_CSS } from "../lib/reportHtml";
import ReportA4Editor, { FindingDraftPanel } from "../components/ReportA4Editor";
import { generateHTML, type Editor } from "@tiptap/core";
import { buildSeedHtmlFromHeader, type ReportSeedHeader } from "../lib/reportSeed";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import TipTapLink from "@tiptap/extension-link";
import TipTapImage from "@tiptap/extension-image";
import { CommentMark } from "../lib/commentMark";
import { printHtmlDocument } from "../lib/printHtml";
import VersionA4Preview from "../components/VersionA4Preview";
import { diffLines, type DiffLine } from "../lib/textDiff";
import { syncSignatureTableDoc, type SignatureTableSignature } from "../lib/signatureTable";

const TIP_TAP_PREVIEW_EXTENSIONS = [
  StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
  Underline,
  TextAlign.configure({ types: ["heading", "paragraph"] }),
  Table.configure({ resizable: false }),
  TableRow,
  TableHeader,
  TableCell,
  TipTapLink.configure({ openOnClick: false }),
  TipTapImage.configure({ inline: false }),
  CommentMark,
];

type CollabSection = {
  section_key: string;
  status: string;
  version: number;
  owner_user_id: string | null;
  owner_name: string | null;
  owner_role?: string | null;
  owner_job_level?: string | null;
  owner_canonical?: string | null;
  lock_user_id: string | null;
  lock_name: string | null;
  lock_role?: string | null;
  lock_job_level?: string | null;
  lock_canonical?: string | null;
  lock_expires_at: string | null;
  updated_by_name: string | null;
  updated_at: string | null;
};

type CollabData = {
  content_version: number;
  locked_by_review: boolean;
  report_status: string;
  report_version: number;
  signers_locked: boolean;
  signers_draft: Array<{ slot: string; user_id?: string; signer_name?: string; signature_method?: string }>;
  sections: CollabSection[];
  review_notes: { open: number; blocker: number };
  drafts_total: number;
  drafts_complete: number;
  signers_summary: Array<{ slot: string | null; status: string; n: number }>;
  activity: Array<{
    user_nama: string; user_role?: string; action: string; details: string;
    section_key: string | null; entity_version: number | null; acting_as: string | null; created_at: string;
    actor_canonical_role?: string | null; actor_job_level?: string | null; actor_role_now?: string | null;
  }>;
};

function MentionInput({ value, onChange, candidates, placeholder, ariaLabel, inputClassName }: {
  value: string;
  onChange: (next: string) => void;
  candidates: Array<{ id: string; nama: string }>;
  placeholder?: string;
  ariaLabel: string;
  inputClassName?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const matches = open
    ? candidates.filter((cand) => cand.nama.toLowerCase().includes(query.toLowerCase())).slice(0, 6)
    : [];
  function change(next: string) {
    onChange(next);
    const match = /@([^@\s]*)$/.exec(next);
    if (match) { setQuery(match[1]); setOpen(true); } else { setOpen(false); }
  }
  function pick(nama: string) {
    onChange(value.replace(/@([^@\s]*)$/, `@${nama} `));
    setOpen(false);
  }
  return (
    <div className="relative min-w-0 flex-1">
      <input
        aria-label={ariaLabel}
        className={inputClassName ?? "field"}
        value={value}
        placeholder={placeholder}
        onChange={(e) => change(e.target.value)}
        aria-autocomplete="list"
        aria-expanded={open && matches.length > 0}
      />
      {open && matches.length > 0 && (
        <ul className="absolute z-20 mt-1 w-full overflow-hidden rounded-lg border border-slate-900/10 bg-surface shadow-pop dark:border-white/[0.1]" role="listbox" aria-label="Saran mention">
          {matches.map((cand) => (
            <li key={cand.id} role="option" aria-selected={false}>
              <button type="button" className="block w-full px-2 py-1.5 text-left text-xs font-semibold text-slate-700 hover:bg-teal-50 dark:text-slate-200 dark:hover:bg-teal-500/15" onClick={() => pick(cand.nama)}>
                @{cand.nama}
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

type ReportComment = {
  id: string;
  parent_id: string | null;
  author_id: string;
  author_nama?: string | null;
  author_role?: string | null;
  author_job_level?: string | null;
  author_canonical?: string | null;
  body: string;
  anchor_id: string | null;
  quoted_text: string | null;
  status: string;
  resolved_by_nama?: string | null;
  resolved_at: string | null;
  like_count?: number;
  liked_by_me?: number | boolean;
  created_at: string;
};

type ReportVersion = {
  id: string;
  version_no: number;
  label: string | null;
  reason: string | null;
  content_hash: string | null;
  created_at: string;
  created_by_nama?: string | null;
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
  column_span?: number;
  signature_width_mm?: number;
  signature_height_mm?: number;
  alignment?: string;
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
  delegation_id?: string | null;
  status: string;
  signed_at: string | null;
  signature_method: string | null;
};

const DEFAULT_SECTIONS = ["overview", "dasar", "scope", "tujuan", "teknik", "latar", "conclusion"] as const;
const SLOT_RANK: Record<string, number> = { prepared: 1, reviewed: 2, verified: 2, approved: 3, received: 4, committed: 1, acknowledged: 4, issued: 1 };
// Section yang juga tersimpan di header laporan (dipakai preview A4 & cetak).
const TAB_ITEMS: Array<{ key: string; label: string }> = [
  { key: "temuan", label: "Temuan" },
  { key: "ttd", label: "TTD" },
  { key: "komentar", label: "Komentar" },
  { key: "versi", label: "Versi" },
  { key: "aktivitas", label: "Aktivitas" },
];
// Alias tautan lama: penandatangan→ttd, catatan→komentar, info/preview/konten→temuan.
const TAB_KEYS = ["temuan", "ttd", "komentar", "versi", "aktivitas"] as const;
const LEGACY_TAB_ALIASES: Record<string, string> = {
  penandatangan: "ttd",
  catatan: "komentar",
  info: "temuan",
  preview: "temuan",
  konten: "temuan",
};
function resolveTabParam(raw: string | null | undefined): string {
  if (raw && (TAB_KEYS as readonly string[]).includes(raw)) return raw;
  return LEGACY_TAB_ALIASES[raw ?? ""] ?? "temuan";
}
const SECTION_LABELS: Record<string, string> = {
  overview: "Ringkasan / Overview",
  dasar: "Dasar Pemeriksaan",
  scope: "Ruang Lingkup",
  tujuan: "Tujuan Pemeriksaan",
  teknik: "Teknik Pemeriksaan",
  latar: "Latar Belakang",
  conclusion: "Kesimpulan",
  summary_columns: "Kolom Ringkasan",
  signer_selection: "Pilihan Penandatangan",
};
const COLUMN_LABELS: Record<string, string> = {
  judul: "Judul", status: "Status", prioritas: "Prioritas", pic: "PIC",
  due_date: "Target Tanggal", nilai_temuan: "Nilai Temuan",
};
const SECTION_STATUS_LABELS: Record<string, string> = {
  draft: "Draft", ready_for_review: "Siap Review", in_review: "Sedang Direview",
  needs_revision: "Perlu Revisi", approved: "Disetujui",
};
const sectionLabel = (key: string) => SECTION_LABELS[key] ?? key.split("_").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
const columnLabel = (key: string) => COLUMN_LABELS[key] ?? key;

function roleLabel(userLike: { role?: string | null; job_level?: string | null; canonical_role?: string | null } | null | undefined): string {
  return CANONICAL_ROLE_LABELS[canonicalRole({ role: (userLike?.role ?? "Auditor") as never, job_level: userLike?.job_level, canonical_role: userLike?.canonical_role })];
}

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

function tiptapPlainText(node: unknown): string {
  if (!node || typeof node !== "object") return "";
  const n = node as { type?: string; text?: string; content?: unknown[] };
  if (n.type === "text") return String(n.text ?? "");
  if (n.type === "hardBreak") return "\n";
  const inner = Array.isArray(n.content) ? n.content.map((c) => tiptapPlainText(c)).join("") : "";
  return n.type === "paragraph" || n.type === "heading" ? inner + "\n" : inner;
}

export default function LaporanDetail({ user }: { user: User }) {
  const { id } = useParams<{ id: string }>();
  const reportId = id ?? "";
  const myCanonical = canonicalRole(user);
  const { logoUrl } = useBranding();
  const canCollab = canAuditContent(user) && !isReadOnly(user);
  const isSupervisorOrManager = isSupervisorUser(user) || isManagerUser(user);

  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [reportTitle, setReportTitle] = useState("");
  const [reportStatus, setReportStatus] = useState("");
  const [seedHeader, setSeedHeader] = useState<ReportSeedHeader | null>(null);
  const [sourceMeta, setSourceMeta] = useState<{ id: string; file_name: string; size_bytes: number; created_at: string; uploaded_by_nama?: string | null; sha256?: string } | null>(null);
  const [finalizeBusy, setFinalizeBusy] = useState(false);
  const [a4Editor, setA4Editor] = useState<Editor | null>(null);
  const [tipTapJson, setTipTapJson] = useState<unknown>(null);
  useEffect(() => {
    if (!a4Editor) { setTipTapJson(null); return; }
    let timer = 0;
    const update = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setTipTapJson(a4Editor.getJSON()), 400);
    };
    update();
    a4Editor.on("update", update);
    a4Editor.on("transaction", update);
    return () => { window.clearTimeout(timer); a4Editor.off("update", update); a4Editor.off("transaction", update); };
  }, [a4Editor]);
  const seedHtml = useMemo(() => buildSeedHtmlFromHeader(seedHeader), [seedHeader]);
  const tipTapPreviewHtml = useMemo(() => {
    if (!tipTapJson) return "";
    try { return generateHTML(tipTapJson as never, TIP_TAP_PREVIEW_EXTENSIONS); } catch { return ""; }
  }, [tipTapJson]);
  const [onlineById, setOnlineById] = useState<Record<string, boolean>>({});
  useEffect(() => {
    let active = true;
    async function loadPresence() {
      if (document.visibilityState !== "visible") return;
      try {
        const res = await api<{ data: Array<{ id: string; online: boolean }> }>("/api/auth/presence?scope=all");
        if (!active) return;
        const map: Record<string, boolean> = {};
        for (const u of res.data || []) map[u.id] = u.online;
        setOnlineById(map);
      } catch { /* indikator online bersifat informatif */ }
    }
    void loadPresence();
    const timer = window.setInterval(() => { void loadPresence(); }, 60000);
    const onVisible = () => { void loadPresence(); };
    document.addEventListener("visibilitychange", onVisible);
    return () => { active = false; window.clearInterval(timer); document.removeEventListener("visibilitychange", onVisible); };
  }, []);
  const [collaborators, setCollaborators] = useState<Array<{ user_id: string; access_role: string; nama: string; jabatan?: string | null }>>([]);
  const [canManageCollab, setCanManageCollab] = useState(false);
  const [newCollabUser, setNewCollabUser] = useState("");
  const [newCollabRole, setNewCollabRole] = useState("editor");
  const [reportComments, setReportComments] = useState<ReportComment[]>([]);
  const [newCommentBody, setNewCommentBody] = useState("");
  const [commentReplies, setCommentReplies] = useState<Record<string, string>>({});
  const [commentReplyOpen, setCommentReplyOpen] = useState<Record<string, boolean>>({});
  const [versions, setVersions] = useState<ReportVersion[]>([]);
  const [versionLabel, setVersionLabel] = useState("");
  const [viewVersion, setViewVersion] = useState<{ id: string; version_no: number; content_json: unknown } | null>(null);
  const [versionDiff, setVersionDiff] = useState<DiffLine[] | null>(null);
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const rawTab = searchParams.get("tab") || "temuan";
  // Tautan lama dimetak (penandatangan→TTD, catatan→Komentar, info/preview/konten→Temuan).
  const tab = resolveTabParam(rawTab);
  const setTab = (next: string) => {
    const params = new URLSearchParams(searchParams);
    params.set("tab", next);
    setSearchParams(params, { replace: true });
  };
  const [teamLine, setTeamLine] = useState("");
  const [collab, setCollab] = useState<CollabData | null>(null);
  const [notes, setNotes] = useState<ReviewNote[]>([]);
  const [noteFilter, setNoteFilter] = useState<"all" | "open" | "blocker" | "resolved">("all");
  const [signatures, setSignatures] = useState<SignatureRow[]>([]);
  const [slotConfigs, setSlotConfigs] = useState<SlotConfig[]>([]);
  const [candidates, setCandidates] = useState<Candidate[]>([]);
  const [signersLocked, setSignersLocked] = useState(false);

  const [busyKey, setBusyKey] = useState<string | null>(null);

  const [noteText, setNoteText] = useState<Record<string, string>>({});
  const [revisionNotes, setRevisionNotes] = useState<Record<string, string>>({});
  const [newNote, setNewNote] = useState("");
  const [newSeverity, setNewSeverity] = useState("info");
  const [newNoteSection, setNewNoteSection] = useState("overview");

  const [selection, setSelection] = useState<Array<{ slot: string; user_id?: string; signer_name?: string; signature_method?: string }>>([]);
  const [signerBusy, setSignerBusy] = useState(false);
  const [externalRefs, setExternalRefs] = useState<Record<string, string>>({});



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
      const res = await api<{
        data: SignatureRow[];
        draft?: Array<{ slot: string; user_id?: string; signer_name?: string; signature_method?: string }>;
        locked?: boolean;
      }>(`/api/laporan/${reportId}/signers`);
      const rows = res.data ?? [];
      const locked = res.locked === true;
      setSignatures(rows);
      setSignersLocked(locked);
      setSelection((current) => {
        if (current.length) return current;
        if (!locked && Array.isArray(res.draft) && res.draft.length) return res.draft;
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
        const reportRes = await api<{ data: { title?: string; status?: string; assignment_id?: string | null; header?: ReportSeedHeader } }>(`/api/report-format/reports/${reportId}`);
        if (cancelled) return;
        setReportTitle(reportRes.data?.title ?? "Laporan");
        setReportStatus(reportRes.data?.status ?? "");
        setSeedHeader(reportRes.data?.header ?? null);
        api<{ data: typeof sourceMeta }>(`/api/report-import/${reportId}/source/meta`)
          .then((r) => { if (!cancelled) setSourceMeta(r.data); })
          .catch(() => { if (!cancelled) setSourceMeta(null); });
        const assignmentId = reportRes.data?.assignment_id;
        if (assignmentId) {
          api<{ data: ReportContext }>(`/api/report-format/context/${assignmentId}`)
            .then((ctx) => {
              const team = ctx.data?.team;
              if (!ctx.data || cancelled) return;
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
          api<{ data: Candidate[] }>(`/api/laporan/${reportId}/eligible-signers`)
            .then((r) => { if (!cancelled) setCandidates(r.data ?? []); })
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
    // Prepared by: staff tim. Manager tidak dimasukkan ke prepared kecuali memang staff.
    const preparedIds = byCanonical("staff_auditor").slice(0, 5).map((c) => c.id);
    if (!preparedIds.length && myCanonical === "staff_auditor") preparedIds.push(user.id);
    for (const id of preparedIds) next.push({ slot: "prepared", user_id: id });
    const spv = byCanonical("supervisor")[0];
    if (spv) next.push({ slot: "reviewed", user_id: spv.id });
    const mgr = candidates.find((c) => candidateCanonical(c) === "manager" && c.id !== user.id) ?? byCanonical("manager")[0];
    if (mgr) next.push({ slot: "approved", user_id: mgr.id });
    const picUser = byCanonical("auditee_pic")[0];
    if (picUser) next.push({ slot: "received", user_id: picUser.id });
    setSelection(next);
  }

  async function submitSigners(lockAfter: boolean) {
    if (signerBusy || signersLocked) return;
    setSignerBusy(true);
    try {
      if (lockAfter) {
        await api(`/api/laporan/${reportId}/signers`, { method: "PUT", body: JSON.stringify({ signers: selection }) });
        await api(`/api/laporan/${reportId}/signers/lock`, { method: "POST", body: JSON.stringify({}) });
        notify.success("Penandatangan ditetapkan dan dikunci");
      } else {
        await api(`/api/laporan/${reportId}/signers/draft`, { method: "PUT", body: JSON.stringify({ signers: selection }) });
        notify.success("Pilihan tersimpan (belum ditetapkan)");
      }
      await Promise.all([loadSignatures(), loadCollab()]);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan penandatangan");
    } finally {
      setSignerBusy(false);
    }
  }

  // Mapping tanda tangan untuk tabel TipTap dinamis (sumber: document_signatures).
  const signatureRowsForTable = useMemo<SignatureTableSignature[]>(() => signatures.map((r) => ({
    slot: r.slot ?? "prepared",
    sign_order: r.sign_order,
    signer_name: r.signer_name,
    signer_role: r.signer_role,
    status: r.status,
    signed_at: r.signed_at,
    signature_method: r.signature_method,
    acting_as: r.acting_as,
    delegation_id: r.delegation_id,
  })), [signatures]);
  const signatureSlotsForTable = useMemo(() => slotConfigs.map((c) => ({
    slot: c.slot,
    label: c.label,
    sort_order: c.sort_order,
    min_signers: c.min_signers,
    max_signers: c.max_signers,
  })), [slotConfigs]);

  // Ganti tabel tanda tangan statis (placeholder) di dokumen editor dengan
  // tabel dinamis dari data document_signatures; tidak menimpa konten lain.
  useEffect(() => {
    if (!a4Editor) return;
    if (!signatureRowsForTable.length && !signatureSlotsForTable.length) return;
    const apply = () => {
      const json = a4Editor.getJSON();
      const next = syncSignatureTableDoc(json, signatureRowsForTable, signatureSlotsForTable);
      if (next === json) return;
      a4Editor.commands.setContent(next as never, true);
    };
    apply();
    // Dokumen bisa dimuat setelah editor siap (seed/d1/localStorage);
    // sinkron ulang setiap perubahan agar tabel TTD tetap sesuai data.
    a4Editor.on("update", apply);
    return () => { a4Editor.off("update", apply); };
  }, [a4Editor, signatureRowsForTable, signatureSlotsForTable]);

  function slotTotal(slot: string): number {
    if (signersLocked) return signatures.filter((sig) => (sig.slot ?? "prepared") === slot).length;
    return selection.filter((item) => item.slot === slot).length;
  }
  function slotSigned(slot: string): number {
    return signatures.filter((sig) => (sig.slot ?? "prepared") === slot && sig.status === "signed").length;
  }
  const totalSignersAll = laporanSlots.reduce((sum, cfg) => sum + slotTotal(cfg.slot), 0);
  const signedSignersAll = laporanSlots.reduce((sum, cfg) => sum + slotSigned(cfg.slot), 0);

  const pendingSignatures = signatures.filter((s) => s.status === "pending");
  const minPendingRank = pendingSignatures.reduce((min, s) => Math.min(min, SLOT_RANK[s.slot ?? "prepared"] ?? 99), Number.POSITIVE_INFINITY);

  async function signRow(row: SignatureRow) {
    try {
      const pin = window.prompt("Masukkan PIN tanda tangan Anda (6–12 digit):");
      if (pin === null) return;
      await api(`/api/signatures/${row.id}/sign`, { method: "POST", body: JSON.stringify({ pin }) });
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

  async function finalizeReport() {
    if (finalizeBusy) return;
    if (!window.confirm(`Nomor laporan: ${reportTitle || "-"}\n\nFinalisasi akan mengunci laporan dan membuat findings/action plans dari draft temuan editor. Lanjutkan?`)) return;
    setFinalizeBusy(true);
    try {
      const res = await api<{ message?: string }>(`/api/report-format/reports/${reportId}/finalize`, { method: "POST", body: JSON.stringify({}) });
      notify.success(res.message || "Laporan difinalisasi");
      await loadCollab();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal finalisasi laporan");
    } finally {
      setFinalizeBusy(false);
    }
  }

  const effectiveReportStatus = collab?.report_status ?? reportStatus;
  const [finalizeReadiness, setFinalizeReadiness] = useState<{ ready: boolean; errors: string[] } | null>(null);
  const finalizeReady = finalizeReadiness ? finalizeReadiness.ready : null;
  const [distributionText, setDistributionText] = useState("");

  // Readiness finalisasi: laporan harus disetujui Manager + semua TTD selesai.
  useEffect(() => {
    if (!canCollab || !reportId) return;
    let cancelled = false;
    api<{ data: { ready: boolean; errors: string[] } }>(`/api/report-format/reports/${reportId}/finalize-readiness`)
      .then((res) => { if (!cancelled) setFinalizeReadiness(res.data ?? null); })
      .catch(() => { if (!cancelled) setFinalizeReadiness(null); });
    return () => { cancelled = true; };
  }, [canCollab, reportId, effectiveReportStatus]);

  const loadVersions = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: ReportVersion[] }>(`/api/laporan/${reportId}/versions`);
      setVersions(res.data ?? []);
    } catch {
      setVersions([]);
    }
  }, [reportId]);

  useEffect(() => { void loadVersions(); }, [loadVersions]);

  async function createVersion() {
    try {
      const res = await api<{ message?: string }>(`/api/laporan/${reportId}/versions`, { method: "POST", body: JSON.stringify({ label: versionLabel, content_json: a4Editor?.getJSON() }) });
      notify.success(res.message || "Versi dibuat");
      setVersionLabel("");
      await loadVersions();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membuat versi");
    }
  }

  async function openVersion(versionId: string) {
    try {
      const res = await api<{ data: { id: string; version_no: number; content_json: unknown } }>(`/api/laporan/${reportId}/versions/${versionId}`);
      setVersionDiff(null);
      setViewVersion({ id: res.data.id, version_no: res.data.version_no, content_json: res.data.content_json });
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat versi");
    }
  }

  async function compareVersion() {
    if (!viewVersion) return;
    try {
      const currentJson = a4Editor?.getJSON() ?? (await api<{ data: { content_json: unknown } | null }>(`/api/laporan/${reportId}/a4-content`)).data?.content_json;
      setVersionDiff(diffLines(tiptapPlainText(viewVersion.content_json), tiptapPlainText(currentJson)));
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal membandingkan versi");
    }
  }

  async function restoreVersion(versionId: string, versionNo: number) {
    if (!window.confirm(`Pulihkan versi ${versionNo}? Konten saat ini disimpan sebagai versi baru dulu.`)) return;
    try {
      const res = await api<{ message?: string }>(`/api/laporan/${reportId}/versions/${versionId}/restore`, { method: "POST", body: JSON.stringify({ content_json: a4Editor?.getJSON() }) });
      notify.success(res.message || "Versi dipulihkan");
      if (a4Editor) {
        try {
          const restored = await api<{ data: { content_json: unknown } | null }>(`/api/laporan/${reportId}/a4-content`);
          if (restored.data?.content_json) a4Editor.commands.setContent(restored.data.content_json as never, true);
        } catch { /* konten versi tetap bisa dimuat dengan menyegarkan halaman */ }
      }
      setViewVersion(null);
      await loadVersions();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memulihkan versi");
    }
  }

  const loadReportComments = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: ReportComment[] }>(`/api/laporan/${reportId}/comments`);
      setReportComments(res.data ?? []);
    } catch {
      setReportComments([]);
    }
  }, [reportId]);

  useEffect(() => { void loadReportComments(); }, [loadReportComments]);

  async function createReportComment(input: { body: string; anchorId?: string; quotedText?: string; parentId?: string; mentions?: string[] }) {
    try {
      await api(`/api/laporan/${reportId}/comments`, {
        method: "POST",
        body: JSON.stringify({
          body: input.body,
          anchor_id: input.anchorId,
          quoted_text: input.quotedText,
          parent_id: input.parentId,
          mentions: input.mentions?.length
            ? input.mentions
            : candidates.filter((cand) => input.body.toLowerCase().includes(`@${cand.nama.toLowerCase()}`)).map((cand) => cand.id),
        }),
      });
      notify.success("Komentar disimpan");
      await loadReportComments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan komentar");
    }
  }

  function focusCommentAnchor(anchorId: string | null) {
    if (!anchorId) { notify.info("Komentar ini tidak memiliki anchor teks"); return; }
    if (a4Editor) {
      let found: { from: number; to: number } | null = null;
      a4Editor.state.doc.descendants((node, pos) => {
        if (!found && node.isText && node.marks.some((m) => m.type.name === "comment" && (m.attrs as { anchorId?: string }).anchorId === anchorId)) {
          found = { from: pos, to: pos + node.nodeSize };
        }
        return true;
      });
      const target = found as { from: number; to: number } | null;
      if (target) {
        a4Editor.commands.setTextSelection({ from: target.from, to: target.to });
        a4Editor.view.dispatch(a4Editor.state.tr.scrollIntoView());
        a4Editor.commands.focus();
        return;
      }
    }
    const element = document.querySelector(`[data-anchor-id="${CSS.escape(anchorId)}"]`);
    if (!element) { notify.info("Teks anchor tidak ditemukan (mungkin sudah dihapus dari editor)"); return; }
    element.scrollIntoView({ behavior: "smooth", block: "center" });
    element.classList.add("report-comment-anchor-focus");
    window.setTimeout(() => element.classList.remove("report-comment-anchor-focus"), 2200);
  }

  function openKomentarTabAndFocus(anchorId: string | null) {
    if (!anchorId) return;
    // Switch sidebar to Komentar tab
    setTab("komentar");
    // Focus the mention/input area and scroll to it
    const input = document.querySelector('textarea[aria-label="Isi komentar laporan"]') as HTMLTextAreaElement | null;
    if (input) {
      input.focus();
      input.scrollIntoView({ behavior: "smooth", block: "center" });
    }
    // Optionally, we could also highlight the anchor in the editor
    if (a4Editor && anchorId) {
      a4Editor.state.doc.descendants((node, pos) => {
        if (node.isText && node.marks.some((m) => m.type.name === "comment" && (m.attrs as { anchorId?: string }).anchorId === anchorId)) {
          a4Editor.commands.setTextSelection({ from: pos, to: pos + node.nodeSize });
          a4Editor.view.dispatch(a4Editor.state.tr.scrollIntoView());
        }
        return true;
      });
    }
  }

  async function editReportComment(comment: ReportComment) {
    const next = window.prompt("Edit komentar:", comment.body);
    if (next === null || !next.trim() || next.trim() === comment.body) return;
    try {
      await api(`/api/laporan/${reportId}/comments/${comment.id}`, { method: "PATCH", body: JSON.stringify({ body: next.trim() }) });
      notify.success("Komentar diperbarui");
      await loadReportComments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengedit komentar");
    }
  }

  async function deleteReportComment(comment: ReportComment) {
    if (!window.confirm("Hapus komentar ini?")) return;
    try {
      await api(`/api/laporan/${reportId}/comments/${comment.id}`, { method: "DELETE" });
      notify.success("Komentar dihapus");
      await loadReportComments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus komentar");
    }
  }

  async function setReportCommentStatus(commentId: string, resolved: boolean) {
    try {
      await api(`/api/laporan/${reportId}/comments/${commentId}/${resolved ? "resolve" : "reopen"}`, { method: "POST", body: JSON.stringify({}) });
      await loadReportComments();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status komentar");
    }
  }

  const toggleReportCommentLike = async (comment: ReportComment) => {
    const wasLiked = Boolean(comment.liked_by_me);
    setReportComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, liked_by_me: wasLiked ? 0 : 1, like_count: Math.max(0, (c.like_count ?? 0) + (wasLiked ? -1 : 1)) } : c)));
    try {
      const res = await api<{ data: { liked: boolean; like_count: number } }>(`/api/laporan/${reportId}/comments/${comment.id}/like`, { method: "POST", body: JSON.stringify({}) });
      setReportComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, liked_by_me: res.data.liked ? 1 : 0, like_count: res.data.like_count } : c)));
    } catch (e) {
      setReportComments((prev) => prev.map((c) => (c.id === comment.id ? { ...c, liked_by_me: wasLiked ? 1 : 0, like_count: Math.max(0, (c.like_count ?? 0) + (wasLiked ? 1 : -1)) } : c)));
      notify.error(e instanceof Error ? e.message : "Gagal memberi like");
    }
  };

  const loadCollaborators = useCallback(async () => {
    if (!reportId) return;
    try {
      const res = await api<{ data: typeof collaborators; can_manage: boolean }>(`/api/laporan/${reportId}/collaborators`);
      setCollaborators(res.data ?? []);
      setCanManageCollab(res.can_manage === true);
    } catch {
      setCollaborators([]);
      setCanManageCollab(false);
    }
  }, [reportId]);

  useEffect(() => { void loadCollaborators(); }, [loadCollaborators]);

  async function addCollaborator() {
    if (!newCollabUser) { notify.error("Pilih pengguna terlebih dahulu"); return; }
    try {
      await api(`/api/laporan/${reportId}/collaborators`, {
        method: "POST",
        body: JSON.stringify({ user_id: newCollabUser, access_role: newCollabRole }),
      });
      notify.success("Kolaborator disimpan");
      setNewCollabUser("");
      await loadCollaborators();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menambah kolaborator");
    }
  }

  async function removeCollaborator(userId: string) {
    try {
      await api(`/api/laporan/${reportId}/collaborators/${userId}`, { method: "DELETE" });
      notify.success("Kolaborator dihapus");
      await loadCollaborators();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menghapus kolaborator");
    }
  }

  function printPreview() {
    if (!tipTapPreviewHtml) { notify.error("Preview editor belum siap"); return; }
    // Tabel tanda tangan sudah ikut preview editor (tabel TTD dinamis dari
    // document_signatures), jadi cetak memakai isi editor yang sama.
    const ok = printHtmlDocument(`Laporan ${reportTitle}`, REPORT_CSS, tipTapPreviewHtml);
    if (!ok) notify.error("Jendela cetak diblokir browser. Izinkan pop-up untuk mencetak.");
  }

  async function changeReportStatus(status: string, extra: Record<string, unknown> = {}) {
    try {
      await api(`/api/report-format/reports/${reportId}/status`, {
        method: "POST",
        body: JSON.stringify({ status, ...extra }),
      });
      notify.success(`Status laporan: ${status}`);
      await loadCollab();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengubah status laporan");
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

  const sectionProgress = collab && collab.drafts_total > 0
    ? { done: collab.drafts_complete, total: collab.drafts_total, pct: Math.round((collab.drafts_complete / collab.drafts_total) * 100) }
    : null;
  const openCommentCount = reportComments.filter((c) => c.status === "open").length + notes.filter((n) => n.status === "open").length;
  const canEditDrafts = effectiveReportStatus === "draft" && !collab?.locked_by_review;

  return (
    <div className="animate-fadeIn">
        {collab?.locked_by_review && (
          <p role="alert" className="mx-4 mt-4 rounded-xl border sm:mx-6 border-amber-200 dark:border-amber-500/40 bg-amber-50 dark:bg-amber-500/15 px-4 py-3 text-sm font-semibold text-amber-800 dark:text-amber-200">
            Laporan sedang direview; pengeditan staff ditutup sementara.
          </p>
        )}

      <div className="grid xl:grid-cols-[minmax(0,1fr)_360px]">
        <div className="min-w-0 px-3 pb-6 pt-3 sm:px-5 lg:px-6 lg:pt-4">
      {(
        <section aria-label="Konten laporan">
          <ReportA4Editor
            key={reportId}
            reportId={reportId}
            status={collab?.report_status ?? reportStatus}
            reportTitle={reportTitle}
            collaborators={collaborators.map((c) => ({ nama: c.nama, online: Boolean(onlineById[c.user_id]) }))}
            collabUser={{ name: user.nama, color: canonicalRole(user) === "manager" || canonicalRole(user) === "supervisor" ? "#7c3aed" : canonicalRole(user) === "auditee_pic" ? "#059669" : "#2563eb" }}
            onEditorReady={setA4Editor}
            onFinalize={["approved", "final"].includes(effectiveReportStatus) ? () => void finalizeReport() : undefined}
            finalizeBusy={finalizeBusy}
            finalizeReadiness={finalizeReadiness}
            editable={canEditDrafts}
            realtimeEnabled={canEditDrafts}
            seedHtml={seedHtml || undefined}
            onCreateComment={(input) => { void createReportComment(input); void openKomentarTabAndFocus(input.anchorId); }}
          />

        </section>
      )}


        </div>
        <aside className="min-w-0 space-y-4 border-t border-slate-200/80 bg-surface px-4 pb-6 pt-3 dark:border-white/[0.08] xl:sticky xl:top-0 xl:h-screen xl:self-start xl:overflow-y-auto xl:border-l xl:border-t-0 xl:py-4">
      <nav className="sticky top-0 z-30 -mx-4 overflow-x-auto px-4 border-b border-slate-200/80 bg-surface/95 backdrop-blur dark:border-white/[0.08]" aria-label="Tab laporan">
        <div className="flex min-w-max gap-2" role="tablist" aria-label="Tab laporan">
          {TAB_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              id={`tab-${item.key}`}
              aria-controls={`panel-${item.key}`}
              aria-selected={tab === item.key}
              style={tab === item.key ? { color: "var(--brand)", borderColor: "var(--brand)" } : undefined}
              className={`-mb-px inline-flex min-h-[44px] shrink-0 items-center gap-1.5 border-b-2 border-transparent px-3 text-sm font-semibold transition-colors ${tab === item.key ? "" : "text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white"}`}
              onClick={() => setTab(item.key)}
            >
              {item.label}
              {item.key === "komentar" && openCommentCount > 0 && (
                <span className="rounded-full px-1.5 py-0.5 text-[10px] font-bold leading-none" style={{ backgroundColor: "var(--brand-soft)", color: "var(--brand)" }}>{openCommentCount}</span>
              )}
            </button>
          ))}
        </div>
      </nav>
      <section id="panel-temuan" role="tabpanel" aria-labelledby="tab-temuan" hidden={tab !== "temuan"} aria-hidden={tab !== "temuan"} className="space-y-3">
        <section className="space-y-3" aria-label="Informasi dokumen">
          <div className="rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{reportTitle || "Laporan"}</h2>
              {sectionProgress && (
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300" title={`${sectionProgress.done} dari ${sectionProgress.total} draft temuan lengkap (risiko, PIC, target)`}>
                  <span aria-hidden="true" className="h-2 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                    <span className="block h-full rounded-full" style={{ width: `${sectionProgress.pct}%`, backgroundColor: "var(--brand)" }} />
                  </span>
                  Progres {sectionProgress.pct}% · {sectionProgress.done}/{sectionProgress.total} draft lengkap
                </span>
              )}
            </div>
            {teamLine && <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">{teamLine}</p>}
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Status dokumen: {reportStatus || "-"} · Versi konten {collab?.content_version ?? "-"} · TTD {totalSignersAll ? `${signedSignersAll}/${totalSignersAll}` : "Belum Ditetapkan"}
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              Sumber: {sourceMeta ? "Upload Word" : "Manual / aplikasi"}
              {sourceMeta ? ` · ${sourceMeta.file_name} · ${(sourceMeta.size_bytes / 1024).toFixed(0)} KB · ${fmtDateTime(sourceMeta.created_at)}${sourceMeta.uploaded_by_nama ? ` · oleh ${sourceMeta.uploaded_by_nama}` : ""}` : ""}
              {sourceMeta && (
                <> · <button type="button" className="font-bold underline" style={{ color: "var(--brand)" }} onClick={() => {
                  void (async () => {
                    try {
                      const blob = await apiFetchBlob(`/api/report-import/${reportId}/source`);
                      saveBlob(blob, sourceMeta.file_name || "laporan.docx");
                    } catch (e) {
                      notify.error(e instanceof Error ? e.message : "Gagal mengunduh file asli");
                    }
                  })();
                }}>Unduh file Word asli</button></>
              )}
            </p>
          </div>
          <div className="mt-3 pt-3 border-t border-slate-900/10 dark:border-white/[0.1]">
        <Link to="/report-format" className="btn-secondary px-4"><AppIcon name="fileText" className="h-4 w-4" /> Format Laporan</Link>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">Atur template manual, nomor sekertaris, dan pola laporan</p>
      </div>
        </div>
          </div>
          <div className="rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h4 className="text-xs font-bold text-slate-700 dark:text-slate-200">Kolaborator Laporan ({collaborators.length})</h4>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">editor = boleh mengubah isi · commenter = komentar · viewer = lihat</p>
            </div>
            {collaborators.length === 0 ? (
              <p className="mt-1 text-xs italic text-slate-500 dark:text-slate-400">Belum ada kolaborator tambahan.</p>
            ) : (
              <ul className="mt-2 divide-y divide-slate-900/[0.06] dark:divide-white/[0.08]">
                {collaborators.map((collab) => (
                  <li key={collab.user_id} className="flex flex-wrap items-center justify-between gap-2 py-1.5 text-sm">
                    <span className="text-slate-700 dark:text-slate-200">
                      {collab.nama} <span className="text-xs text-slate-500">· {collab.access_role}{collab.jabatan ? ` · ${collab.jabatan}` : ""}</span>
                    </span>
                    {canManageCollab && (
                      <button type="button" className="min-h-[36px] rounded-lg px-2 text-xs font-bold text-red-700 hover:bg-red-50 dark:text-red-300 dark:hover:bg-red-500/10" onClick={() => void removeCollaborator(collab.user_id)}>Hapus</button>
                    )}
                  </li>
                ))}
              </ul>
            )}
            {canManageCollab && (
              <div className="mt-2 flex flex-wrap items-center gap-2">
                <select aria-label="Pengguna kolaborator" className="field max-w-[240px]" value={newCollabUser} onChange={(e) => setNewCollabUser(e.target.value)}>
                  <option value="">+ Pilih pengguna…</option>
                  {candidates.filter((cand) => !collaborators.some((collab) => collab.user_id === cand.id)).map((cand) => (
                    <option key={cand.id} value={cand.id}>{cand.nama}</option>
                  ))}
                </select>
                <select aria-label="Peran kolaborator" className="field max-w-[140px]" value={newCollabRole} onChange={(e) => setNewCollabRole(e.target.value)}>
                  <option value="editor">Editor</option>
                  <option value="commenter">Commenter</option>
                  <option value="viewer">Viewer</option>
                </select>
                <button type="button" className="btn-secondary px-3" onClick={() => void addCollaborator()}>Undang</button>
              </div>
            )}
          </div>

        </section>
        <section className="glass-panel rounded-xl p-5" aria-label="Temuan laporan">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Temuan Laporan</h3>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Draft temuan terdeteksi langsung dari dokumen editor (TipTap). Lengkapi risiko, kategori, PIC, dan target pada tiap kartu lalu klik Simpan Draft Temuan — draft inilah yang menjadi temuan resmi saat finalisasi.
          </p>
          {a4Editor ? (
            <div className="mt-3"><FindingDraftPanel reportId={reportId} editor={a4Editor} readOnly={!canEditDrafts} onDraftsChanged={() => void loadCollab()} /></div>
          ) : (
            <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Editor belum siap.</p>
          )}
        </section>
        <section aria-label="Preview A4" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-sm text-slate-500 dark:text-slate-400">Preview langsung dari dokumen editor (TipTap). Cetak memakai isi editor yang sama.</p>
            <button type="button" className="btn-primary px-4" onClick={printPreview}>Cetak / Simpan PDF</button>
          </div>
          {tipTapPreviewHtml && (
            <div className="print:hidden">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Preview Editor (TipTap) — isi dokumen saat ini</p>
              <div className="mt-2 overflow-x-auto rounded-xl bg-[#EEF1F5] p-3 dark:bg-white/[0.03] sm:p-4">
                <div className="report-editor-content mx-auto w-full max-w-[794px] rounded-[4px] bg-white px-5 py-8 shadow-panel dark:text-slate-900 sm:px-12" style={{ minHeight: "auto" }} dangerouslySetInnerHTML={{ __html: tipTapPreviewHtml }} />
              </div>
            </div>
          )}
          
        </section>
      </section>

      <section id="panel-ttd" role="tabpanel" aria-labelledby="tab-ttd" hidden={tab !== "ttd"} aria-hidden={tab !== "ttd"}>
        <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Penandatangan laporan">
        {effectiveReportStatus !== "approved" && (
          <p role="note" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
            Tanda tangan baru dapat dilakukan setelah laporan disetujui Manager (review Supervisor selesai).
          </p>
        )}
        <div className="flex flex-wrap items-start justify-between gap-2">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">Penandatangan Laporan ({totalSignersAll ? `${signedSignersAll}/${totalSignersAll}` : "Belum Ditetapkan"})</h3>
              <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${signersLocked ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200" : "border-slate-300 bg-slate-100 text-slate-600 dark:border-white/20 dark:bg-white/10 dark:text-slate-300"}`}>
                {signersLocked ? "Ditetapkan (Terkunci)" : "Belum Ditetapkan"}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Tambah/hapus signer saat draft & belum ada TTD. Tetapkan mengunci daftar.</p>
          </div>
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-secondary px-3" disabled={signerBusy || signersLocked} onClick={fillDefaultSigners}>Isi Default</button>
            <button type="button" className="btn-secondary px-3" disabled={signerBusy || signersLocked} onClick={() => void submitSigners(false)}>Simpan Pilihan</button>
            <button type="button" className="btn-primary px-3" disabled={signerBusy || signersLocked} onClick={() => void submitSigners(true)}>Tetapkan Penandatangan</button>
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
                  <span className="text-xs font-semibold text-slate-500 dark:text-slate-400">
                  {slotSigned(config.slot)}/{slotTotal(config.slot)} signed
                  {slotSigned(config.slot) > 0 && slotSigned(config.slot) < slotTotal(config.slot) ? " · Partial" : ""}
                </span>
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
                            className="min-h-[44px] rounded-lg px-3 py-1 text-xs font-bold text-red-600 dark:text-red-300 hover:bg-red-50 dark:hover:bg-red-500/10 lg:min-h-[32px]"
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
                      disabled={available.length === 0}
                      title={available.length === 0 ? (candidates.length ? "Semua kandidat sudah dipilih" : "Belum ada anggota tim lain") : undefined}
                      onChange={(e) => {
                        const uid = e.target.value;
                        if (uid) setSelection((prev) => [...prev, { slot: config.slot, user_id: uid }]);
                        e.target.value = "";
                      }}
                    >
                      <option value="">{available.length === 0 ? (candidates.length ? "Semua kandidat sudah dipilih" : "Belum ada anggota tim lain") : "+ Tambah signer internal…"}</option>
                      {available.map((cand) => (
                        <option key={cand.id} value={cand.id}>{cand.nama} — {CANONICAL_ROLE_LABELS[candidateCanonical(cand)]}</option>
                      ))}
                    </select>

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
      </section>

      <section id="panel-komentar" role="tabpanel" aria-labelledby="tab-komentar" hidden={tab !== "komentar"} aria-hidden={tab !== "komentar"}>
        <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Komentar laporan">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Komentar Laporan ({reportComments.length})</h3>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Blok teks yang dikomentari ditandai kuning di editor. Balas atau selesaikan komentar di sini.</p>
        {reportComments.length === 0 ? (
          <p className="mt-3 text-sm italic text-slate-500 dark:text-slate-400">Belum ada komentar laporan.</p>
        ) : (
          <ul className="mt-3 space-y-2">
            {reportComments.filter((comment) => !comment.parent_id).map((comment) => {
              const replies = reportComments.filter((reply) => reply.parent_id === comment.id);
              const authorCanonical = canonicalRole({ role: (comment.author_role ?? "Auditor") as never, job_level: comment.author_job_level, canonical_role: comment.author_canonical });
              const roleLabelText = CANONICAL_ROLE_LABELS[authorCanonical];
              const roleBadgeClass = authorCanonical === "manager" || authorCanonical === "supervisor" ? "bg-purple-50 text-purple-700 dark:bg-purple-500/15 dark:text-purple-200" : authorCanonical === "auditee_pic" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200" : "bg-blue-50 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200";
              return (
                <li key={comment.id} className="rounded-xl border border-slate-900/10 px-3 py-2 dark:border-white/[0.1]">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <span aria-hidden="true" className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white" style={{ backgroundColor: authorCanonical === "manager" || authorCanonical === "supervisor" ? "#7c3aed" : authorCanonical === "auditee_pic" ? "#059669" : "var(--brand)" }}>{(comment.author_nama ?? "?").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                    <span className="font-semibold text-slate-700 dark:text-slate-200">{comment.author_nama ?? comment.author_id}</span>
                    <span className={`rounded-full px-2 py-0.5 font-bold ${roleBadgeClass}`}>{roleLabelText}</span>
                    <span className={`rounded-full px-2 py-0.5 font-bold ${comment.status === "resolved" ? "bg-emerald-50 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-200" : "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200"}`}>{comment.status === "resolved" ? "Selesai" : "Terbuka"}</span>
                    <span className="ml-auto text-slate-400">{fmtDateTime(comment.created_at)}</span>
                  </div>
                  {comment.quoted_text && (
                    <button type="button" className="mt-1 block border-l-2 border-amber-300 pl-2 text-left text-xs italic text-slate-500 hover:text-amber-700 dark:text-slate-400" onClick={() => focusCommentAnchor(comment.anchor_id)}>
                      “{comment.quoted_text}” · lihat teks
                    </button>
                  )}
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-200 whitespace-pre-wrap break-words">{comment.body}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-2">
                    {comment.status === "open"
                      ? <button type="button" className="min-h-[36px] w-full rounded-lg border border-emerald-600/40 px-2 text-xs font-bold text-emerald-700 hover:bg-emerald-50 dark:text-emerald-300 dark:hover:bg-emerald-500/10" onClick={() => void setReportCommentStatus(comment.id, true)}>Tandai selesai</button>
                      : <button type="button" className="min-h-[36px] rounded-lg px-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300" onClick={() => void setReportCommentStatus(comment.id, false)}>Buka lagi</button>}
                    {comment.author_id === user.id && (
                      <>
                        <button type="button" className="min-h-[36px] rounded-lg px-2 text-xs font-bold text-slate-600 hover:bg-slate-100 dark:text-slate-300" onClick={() => void editReportComment(comment)}>Edit</button>
                        <button type="button" className="min-h-[36px] rounded-lg px-2 text-xs font-bold text-red-600 hover:bg-red-50 dark:text-red-300" onClick={() => void deleteReportComment(comment)}>Hapus</button>
                      </>
                    )}
                    <button type="button" className="inline-flex min-h-[36px] items-center gap-1 rounded-lg px-2 text-xs font-bold text-slate-500 hover:bg-slate-900/[0.05] dark:text-slate-300 dark:hover:bg-white/[0.06]" style={comment.liked_by_me ? { color: "var(--brand)" } : undefined} aria-pressed={Boolean(comment.liked_by_me)} aria-label={comment.liked_by_me ? "Batalkan suka komentar" : "Suka komentar"} onClick={() => void toggleReportCommentLike(comment)}>
                      <AppIcon name="thumbsUp" className="h-4 w-4" />
                      {(comment.like_count ?? 0) > 0 && <span>{comment.like_count}</span>}
                    </button>
                    <button type="button" className="min-h-[36px] px-1 text-xs font-bold hover:underline" style={{ color: "var(--brand)" }} aria-expanded={Boolean(commentReplyOpen[comment.id])} onClick={() => setCommentReplyOpen((prev) => ({ ...prev, [comment.id]: !prev[comment.id] }))}>Balas</button>
                    {commentReplyOpen[comment.id] && (
                      <>
                        <div className="max-w-[260px] flex-1">
                          <MentionInput
                            ariaLabel="Balas komentar"
                            candidates={candidates}
                            placeholder="Balas… (@ mention)"
                            value={commentReplies[comment.id] ?? ""}
                            onChange={(next) => setCommentReplies((prev) => ({ ...prev, [comment.id]: next }))}
                          />
                        </div>
                        <button type="button" className="btn-primary px-2 text-xs" disabled={!(commentReplies[comment.id] ?? "").trim()} onClick={() => {
                          void createReportComment({ body: (commentReplies[comment.id] ?? "").trim(), parentId: comment.id });
                          setCommentReplies((prev) => ({ ...prev, [comment.id]: "" }));
                        }}>Kirim</button>
                      </>
                    )}
                  </div>
                  {replies.length > 0 && (
                    <ul className="mt-2 space-y-1 border-l border-slate-900/10 pl-3 dark:border-white/[0.1]">
                      {replies.map((reply) => (
                        <li key={reply.id} className="text-xs text-slate-600 dark:text-slate-300">
                          <span className="font-semibold">{reply.author_nama ?? reply.author_id}</span> · {fmtDateTime(reply.created_at)}: {reply.body}
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              );
            })}
          </ul>
        )}
        <div className="mt-3 flex items-center gap-2 rounded-xl border border-slate-900/10 bg-slate-900/[0.02] p-3 dark:border-white/[0.1] dark:bg-white/[0.04]">
          <MentionInput ariaLabel="Isi komentar laporan" candidates={candidates} placeholder="Tulis komentar… (@ untuk mention)" value={newCommentBody} onChange={setNewCommentBody} />
          <button type="button" className="btn-secondary px-2" aria-label="Sisipkan mention" title="Mention: ketik @ lalu nama" onClick={() => setNewCommentBody((prev) => `${prev}@`)}>@</button>
          <button type="button" className="btn-secondary px-2" aria-label="Sisipkan emoji" title="Sisipkan emoji" onClick={() => setNewCommentBody((prev) => `${prev}\uD83D\uDE42`)}><AppIcon name="smile" className="h-4 w-4" /></button>
          <button type="button" className="btn-primary px-3" disabled={!newCommentBody.trim()} onClick={() => {
            void createReportComment({ body: newCommentBody.trim() });
            setNewCommentBody("");
          }}>Kirim</button>
        </div>
      </section>
      <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Catatan review">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Catatan Review ({collab?.review_notes.open ?? notes.filter((n) => n.status === "open").length} terbuka · {collab?.review_notes.blocker ?? 0} blocker)</h3>
          <div className="flex gap-1" role="group" aria-label="Filter catatan">
            {(["all", "open", "blocker", "resolved"] as const).map((f) => (
              <button key={f} type="button" aria-pressed={noteFilter === f} className={`min-h-[44px] rounded-lg px-3 py-1.5 text-xs font-bold lg:min-h-[32px] ${noteFilter === f ? "bg-teal-700 text-white" : "bg-slate-900/[0.05] text-slate-600 dark:bg-white/[0.08] dark:text-slate-200"}`} onClick={() => setNoteFilter(f)}>
                {f === "all" ? "Semua" : f === "open" ? "Open" : f === "blocker" ? "Blocker" : "Resolved"}
              </button>
            ))}
          </div>
        </div>
        {!isSupervisorOrManager && (
          <p className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">Hanya Supervisor/Manager yang dapat membuat catatan baru; Anda dapat membalas dan menandai selesai.</p>
        )}
        {isSupervisorOrManager && (
          <div className="mt-3 grid gap-2 rounded-xl border border-slate-900/10 dark:border-white/[0.1] bg-slate-900/[0.02] dark:bg-white/[0.04] p-3 sm:grid-cols-[160px_minmax(0,1fr)_140px_auto]">
            <select aria-label="Section catatan" className="field select-chevron" value={newNoteSection} onChange={(e) => setNewNoteSection(e.target.value)}>
              {DEFAULT_SECTIONS.map((k) => <option key={k} value={k}>{sectionLabel(k)}</option>)}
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
                    <span className="text-slate-400">{sectionLabel(note.section_key)} · {fmtDateTime(note.created_at)}</span>
                  </div>
                  <p className="mt-1 text-sm text-slate-700 dark:text-slate-200">{note.note}</p>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    {note.status === "open" && (
                      <button type="button" className="btn-secondary px-3" onClick={() => void resolveNote(note.id)}>Tandai selesai</button>
                    )}
                    {note.status === "resolved" && isSupervisorOrManager && (
                      <button type="button" className="btn-secondary px-3" onClick={() => void reopenNote(note.id)}>Buka lagi</button>
                    )}
                    {canCollab && (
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
      </section>

      <section id="panel-versi" role="tabpanel" aria-labelledby="tab-versi" hidden={tab !== "versi"} aria-hidden={tab !== "versi"}>
        <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Riwayat versi laporan">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Versi ({versions.length})</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Catat perubahan dan versi laporan</p>
          <div className="flex flex-wrap items-end gap-2">
            <input aria-label="Label versi" className="field max-w-[240px]" placeholder="Label versi (opsional)" value={versionLabel} onChange={(e) => setVersionLabel(e.target.value)} />
            <button type="button" className="btn-primary px-3" onClick={() => void createVersion()}>Simpan Versi Sekarang</button>
          </div>
        </div>
        {versions.length === 0 ? (
          <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Belum ada versi tersimpan.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-900/[0.07] dark:divide-white/[0.08]">
            {versions.map((version) => (
              <li key={version.id} className="flex flex-wrap items-center justify-between gap-2 py-2 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">v{version.version_no}{version.label ? ` · ${version.label}` : ""}</span>
                  <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{version.created_by_nama ?? "-"} · {fmtDateTime(version.created_at)}{version.reason ? ` · ${version.reason}` : ""}</span>
                </span>
                <span className="flex gap-2">
                  <button type="button" className="btn-secondary px-2 text-xs" onClick={() => void openVersion(version.id)}>Lihat</button>
                  {reportStatus === "draft" && <button type="button" className="btn-secondary px-2 text-xs" onClick={() => void restoreVersion(version.id, version.version_no)}>Pulihkan</button>}
                </span>
              </li>
            ))}
          </ul>
        )}
        {viewVersion && (
          <div className="mt-3 rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Versi {viewVersion.version_no} (read-only)</p>
              <div className="flex gap-2">
                {reportStatus === "draft" && <button type="button" className="btn-secondary px-2 text-xs" onClick={() => void restoreVersion(viewVersion.id, viewVersion.version_no)}>Pulihkan Versi Ini</button>}
                <button type="button" className="btn-secondary px-2 text-xs" onClick={() => setViewVersion(null)}>Tutup</button>
              </div>
            </div>
            <button type="button" className="btn-secondary mt-2 px-2 text-xs" onClick={() => void compareVersion()}>Bandingkan dengan sekarang</button>
            <div className="mt-2">
              <VersionA4Preview contentJson={viewVersion.content_json} />
            </div>
            {versionDiff && (
              <div className="mt-2 max-h-[40vh] overflow-auto rounded-lg border border-slate-900/10 font-mono text-[11px] dark:border-white/[0.1]">
                {versionDiff.map((line, index) => (
                  <div key={index} className={line.type === "add" ? "bg-emerald-50 text-emerald-800" : line.type === "remove" ? "bg-red-50 text-red-800" : "text-slate-600 dark:text-slate-300"}>
                    {line.type === "add" ? "+" : line.type === "remove" ? "-" : " "} {line.text || " "}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>
      </section>

      <section id="panel-aktivitas" role="tabpanel" aria-labelledby="tab-aktivitas" hidden={tab !== "aktivitas"} aria-hidden={tab !== "aktivitas"}>
        <section className="glass-panel rounded-xl p-5 print:hidden" aria-label="Aktivitas kolaborasi">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Aktivitas Terakhir</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">Catatan aktivitas kolaborasi realtime</p>
        {(collab?.activity ?? []).length === 0 ? (
          <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Belum ada aktivitas kolaborasi.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-900/[0.07] dark:divide-white/[0.08]">
            {(collab?.activity ?? []).map((a, i) => (
              <li key={`${a.created_at}-${i}`} className="py-2 text-sm">
                <span className="font-semibold text-slate-800 dark:text-slate-100">{a.user_nama}</span>{" "}
                <span className="text-slate-500 dark:text-slate-400">({roleLabel({ role: a.actor_role_now ?? a.user_role, job_level: a.actor_job_level, canonical_role: a.actor_canonical_role })})</span> — {a.details}{" "}
                <span className="text-xs text-slate-400">{fmtDateTime(a.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </section>
      </section>

        </aside>
      </div>

      <footer className="sticky bottom-0 z-30 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-900/10 bg-surface/95 p-2 backdrop-blur dark:border-white/[0.1] dark:bg-surface/95 print:hidden" aria-label="Aksi laporan">
        {effectiveReportStatus === "draft" && (
          <button type="button" className="btn-secondary px-3" onClick={() => void changeReportStatus("in_review")}>Ajukan Review</button>
        )}
        {effectiveReportStatus === "in_review" && isSupervisorOrManager && (
          <>
            <button type="button" className="btn-secondary px-3" onClick={() => { void (async () => { await reviewAction("return"); await changeReportStatus("draft"); })(); }}>Kembalikan untuk Revisi</button>
            <button
              type="button"
              className="btn-secondary px-3"
              disabled={(collab?.review_notes.blocker ?? 0) > 0}
              title={(collab?.review_notes.blocker ?? 0) > 0 ? `${(collab?.review_notes.blocker ?? 0)} blocker belum selesai` : undefined}
              onClick={() => void reviewAction("complete")}
            >
              Selesaikan Review
            </button>
          </>
        )}
        {effectiveReportStatus === "in_review" && isManagerUser(user) && (
          <button type="button" className="btn-primary px-3" onClick={() => void changeReportStatus("approved")}>Setujui Laporan</button>
        )}
        {["approved", "final"].includes(effectiveReportStatus) && (
          <>
            <button type="button" className="btn-primary px-3" disabled={finalizeBusy || finalizeReady === false} title={finalizeReady === false ? `Finalisasi belum tersedia: ${finalizeReadiness?.errors.join("; ")}` : "Wajib semua section approved, laporan disetujui Manager, dan seluruh TTD selesai"} onClick={() => void finalizeReport()}>{finalizeBusy ? "Memfinalisasi…" : "Finalisasi & Kirim ke Temuan"}</button>
            <input aria-label="Penerima distribusi" className="field max-w-[260px]" placeholder="Penerima, pisah koma" value={distributionText} onChange={(e) => setDistributionText(e.target.value)} />
            <button type="button" className="btn-primary px-3" onClick={() => {
              const recipients = distributionText.split(",").map((n) => ({ nama: n.trim(), metode: "email" })).filter((r) => r.nama);
              if (!recipients.length) { notify.error("Isi penerima distribusi terlebih dahulu"); return; }
              void changeReportStatus("distributed", { recipients });
            }}>Distribusikan</button>
          </>
        )}
        {effectiveReportStatus === "distributed" && isManagerUser(user) && (
          <button type="button" className="btn-secondary px-3" onClick={() => void changeReportStatus("archived")}>Arsipkan</button>
        )}
        {["approved", "final", "distributed", "archived"].includes(effectiveReportStatus) && (
          <button type="button" className="btn-secondary px-3" onClick={printPreview}>Cetak / Simpan PDF</button>
        )}
        {isAdminSystem(user) && (
          <button
            type="button"
            className="btn-danger px-3"
            onClick={() => {
              void (async () => {
                if (await confirmPermanentDelete(`laporan "${reportTitle}"`, `/api/admin/permanent/reports/${reportId}`)) {
                  navigate("/laporan");
                }
              })();
            }}
          >
            Hapus Permanen
          </button>
        )}
      </footer>
    </div>
  );
}
