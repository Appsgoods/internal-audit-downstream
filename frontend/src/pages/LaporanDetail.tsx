import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, useNavigate, useParams, useSearchParams } from "react-router-dom";
import { api, apiFetchBlob, apiUpload, saveBlob } from "../lib/api";
import { useBranding } from "../lib/branding";
import { fmtDateTime } from "../lib/format";
import { notify } from "../lib/toast";
import { CANONICAL_ROLE_LABELS, canAuditContent, canonicalRole, isAdminSystem, isManagerUser, isReadOnly, isSupervisorUser, type CanonicalRole } from "../lib/roles";
import { confirmPermanentDelete } from "../lib/permanentDelete";
import { compressImageFile } from "../lib/imageCompress";
import AppIcon, { Spinner } from "../components/icons";
import EmptyState from "../components/EmptyState";
import type { User } from "../types";
import { contextToDraft, draftToContext, emptyFinding, type ReportFindingData } from "../lib/reportDraft";
import type { ReportContext, ReportOptions } from "../lib/reportHtml";
import { REPORT_CSS, buildReportPages } from "../lib/reportHtml";
import PhotoAnnotator from "../components/PhotoAnnotator";
import ReportA4Editor, { FindingDraftPanel } from "../components/ReportA4Editor";
import { generateHTML, type Editor } from "@tiptap/core";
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
  status: string;
  signed_at: string | null;
  signature_method: string | null;
};

const DEFAULT_SECTIONS = ["overview", "dasar", "scope", "tujuan", "teknik", "latar", "conclusion"] as const;
const SLOT_RANK: Record<string, number> = { prepared: 1, reviewed: 2, verified: 2, approved: 3, received: 4, committed: 1, acknowledged: 4, issued: 1 };
const STANDARD_SUMMARY_COLUMNS = ["judul", "status", "prioritas", "pic", "due_date", "nilai_temuan"];
// Section yang juga tersimpan di header laporan (dipakai preview A4 & cetak).
const SECTION_HEADER_MAP: Record<string, keyof ReportOptions> = {
  overview: "overview",
  dasar: "dasar",
  scope: "scope",
  tujuan: "tujuan",
  teknik: "teknik",
  latar: "latar",
};
const REPORT_META_FIELDS: Array<{ key: keyof ReportOptions; label: string; type?: "date" }> = [
  { key: "kota", label: "Kota" },
  { key: "tanggal", label: "Tanggal Surat", type: "date" },
  { key: "kepada", label: "Kepada Yth" },
  { key: "tembusan", label: "Tembusan" },
  { key: "dari", label: "Dari" },
  { key: "nomor_laporan", label: "No. Laporan / No. AR" },
  { key: "audit_title", label: "Judul Audit" },
  { key: "tanggal_pemeriksaan", label: "Tanggal Pemeriksaan", type: "date" },
  { key: "periode", label: "Periode Pemeriksaan" },
];
const REPORT_NARRATIVE_FIELDS: Array<{ key: keyof ReportOptions; label: string }> = [
  { key: "dasar", label: "Dasar Pemeriksaan" },
  { key: "scope", label: "Ruang Lingkup" },
  { key: "tujuan", label: "Tujuan Pemeriksaan" },
  { key: "teknik", label: "Teknik Pemeriksaan" },
  { key: "latar", label: "Latar Belakang" },
  { key: "overview", label: "Overview" },
  { key: "sumber_data", label: "Sumber Data" },
];
const TAB_ITEMS: Array<{ key: string; label: string }> = [
  { key: "temuan", label: "Temuan" },
  { key: "komentar", label: "Komentar" },
  { key: "versi", label: "Versi" },
  { key: "info", label: "Info" },
];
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

function ReportPhoto({ photoKey, onRemove, onAnnotate }: { photoKey: string; onRemove: () => void; onAnnotate: (src: string) => void }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    let objectUrl: string | null = null;
    apiFetchBlob(`/api/report-format/photos/${encodeURIComponent(photoKey)}`)
      .then((blob) => {
        if (!active) return;
        objectUrl = URL.createObjectURL(blob);
        setUrl(objectUrl);
      })
      .catch(() => undefined);
    return () => {
      active = false;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [photoKey]);
  return (
    <figure className="relative">
      {url ? <img src={url} alt="Foto pendukung temuan" className="h-20 w-24 rounded-lg border border-slate-900/10 object-cover dark:border-white/[0.1]" />
        : <div className="flex h-20 w-24 items-center justify-center rounded-lg border border-dashed text-[10px] text-slate-400">memuat…</div>}
      <button type="button" aria-label="Hapus foto" className="absolute -right-1 -top-1 flex h-6 w-6 items-center justify-center rounded-full bg-red-600 text-xs font-bold text-white" onClick={onRemove}>×</button>
      {url && (
        <button type="button" className="mt-1 w-24 rounded-lg bg-slate-900/[0.06] px-1 py-1 text-[10px] font-bold text-slate-600 dark:bg-white/[0.08] dark:text-slate-200" onClick={() => onAnnotate(url)}>
          Tandai
        </button>
      )}
    </figure>
  );
}

type TableMerge = { r: number; c: number; rowspan: number; colspan: number };

function TableEditor({ table, onChange }: {
  table: { headers: string[]; rows: string[][]; merges?: TableMerge[]; aligns?: string[]; widths?: number[] };
  onChange: (next: { headers: string[]; rows: string[][]; merges: TableMerge[]; aligns: string[]; widths: number[] }) => void;
}) {
  const [pasteText, setPasteText] = useState("");
  const [anchor, setAnchor] = useState<{ r: number; c: number } | null>(null);
  const [focus, setFocus] = useState<{ r: number; c: number } | null>(null);
  const width = Math.max(table.headers.length, ...table.rows.map((r) => r.length), 1);
  const headers = [...table.headers, ...Array(Math.max(0, width - table.headers.length)).fill("")];
  const rows = table.rows.map((row) => [...row, ...Array(Math.max(0, width - row.length)).fill("")]);
  const merges = table.merges ?? [];
  const aligns = table.aligns ?? [];
  const widths = table.widths ?? [];
  const emit = (patch: Partial<{ headers: string[]; rows: string[][]; merges: TableMerge[]; aligns: string[]; widths: number[] }>): void =>
    onChange({ headers, rows, merges, aligns, widths, ...patch });
  const origin = (r: number, c: number) => merges.find((m) => m.r === r && m.c === c);
  const covered = (r: number, c: number) => merges.some((m) =>
    !(m.r === r && m.c === c) && r >= m.r && r < m.r + m.rowspan && c >= m.c && c < m.c + m.colspan);
  const selected = (r: number, c: number) => {
    if (!anchor || !focus) return false;
    return r >= Math.min(anchor.r, focus.r) && r <= Math.max(anchor.r, focus.r)
      && c >= Math.min(anchor.c, focus.c) && c <= Math.max(anchor.c, focus.c);
  };
  function pick(r: number, c: number, shift: boolean) {
    if (shift && anchor) setFocus({ r, c });
    else { setAnchor({ r, c }); setFocus({ r, c }); }
  }
  function cellProps(r: number, c: number) {
    const merge = origin(r, c);
    return merge ? { rowSpan: merge.rowspan, colSpan: merge.colspan } : {};
  }
  function setCell(rowIndex: number, colIndex: number, value: string) {
    if (rowIndex < 0) {
      emit({ headers: headers.map((h, i) => (i === colIndex ? value : h)), rows, merges });
      return;
    }
    emit({ headers, rows: rows.map((row, r) => (r === rowIndex ? row.map((cell, ci) => (ci === colIndex ? value : cell)) : row)), merges });
  }
  function applyPaste() {
    const lines = pasteText.split(/\r?\n/).filter((line) => line.trim() !== "");
    if (!lines.length) return;
    const delimiter = lines[0].includes("\t") ? "\t" : lines[0].includes(";") ? ";" : ",";
    const parsed = lines.map((line) => line.split(delimiter));
    emit({ headers: parsed[0].map((h) => h.trim()), rows: parsed.slice(1), merges: [], aligns: [], widths: [] });
    setPasteText("");
  }
  function selectionRect() {
    if (!anchor || !focus) return null;
    return {
      r1: Math.min(anchor.r, focus.r), r2: Math.max(anchor.r, focus.r),
      c1: Math.min(anchor.c, focus.c), c2: Math.max(anchor.c, focus.c),
    };
  }
  function formatNumericCell(value: string): string {
    const text = value.trim();
    if (!text || !/^-?[\d.,]+$/.test(text)) return value;
    const normalized = /^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(text)
      ? text.replace(/\./g, "").replace(",", ".")
      : text.replace(/,/g, "");
    const number = Number(normalized);
    return Number.isFinite(number) ? number.toLocaleString("id-ID", { maximumFractionDigits: 2 }) : value;
  }

  function formatAllNumbers() {
    emit({ rows: rows.map((row) => row.map(formatNumericCell)) });
  }

  function mergeSelection() {
    const rect = selectionRect();
    if (!rect) return;
    // Header hanya boleh digabung horizontal (tidak melintasi ke body).
    const r1 = rect.r1;
    const r2 = rect.r1 === -1 ? -1 : rect.r2;
    const kept = merges.filter((m) => !(m.r <= r2 && m.r + m.rowspan - 1 >= r1 && m.c <= rect.c2 && m.c + m.colspan - 1 >= rect.c1));
    emit({ headers, rows, merges: [...kept, { r: r1, c: rect.c1, rowspan: r2 - r1 + 1, colspan: rect.c2 - rect.c1 + 1 }] });
  }
  function unmergeSelection() {
    const rect = selectionRect();
    if (!rect) return;
    emit({ headers, rows, merges: merges.filter((m) => !(m.r <= rect.r2 && m.r + m.rowspan - 1 >= rect.r1 && m.c <= rect.c2 && m.c + m.colspan - 1 >= rect.c1)) });
  }

  return (
    <div className="mt-3 rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Tabel Data (ala Excel)</p>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn-secondary px-2 text-xs" onClick={() => emit({ headers: [...headers, ""], rows: rows.map((row) => [...row, ""]), aligns: [...aligns, "left"], widths: [...widths, Math.round(100 / (width + 1))] })}>+ Kolom</button>
          <button type="button" className="btn-secondary px-2 text-xs" onClick={() => emit({ headers, rows: [...rows, Array(width).fill("")], merges })}>+ Baris</button>
          <button type="button" className="btn-secondary px-2 text-xs" disabled={width <= 1} onClick={() => {
            const nextWidth = Math.max(1, width - 1);
            const nextMerges = merges
              .filter((m) => m.c < nextWidth)
              .map((m) => ({ ...m, colspan: Math.max(1, Math.min(m.colspan, nextWidth - m.c)) }));
            emit({ headers: headers.slice(0, -1), rows: rows.map((row) => row.slice(0, -1)), merges: nextMerges });
          }}>− Kolom</button>
          <button type="button" className="btn-secondary px-2 text-xs" disabled={!rows.length} onClick={() => {
            const nextRowCount = Math.max(0, rows.length - 1);
            const nextMerges = merges
              .filter((m) => m.r === -1 || m.r < nextRowCount)
              .map((m) => (m.r === -1 ? m : { ...m, rowspan: Math.max(1, Math.min(m.rowspan, nextRowCount - m.r)) }));
            emit({ headers, rows: rows.slice(0, -1), merges: nextMerges });
          }}>− Baris</button>
          <button type="button" className="btn-primary px-2 text-xs" disabled={!anchor || !focus} onClick={mergeSelection}>Gabung</button>
          <button type="button" className="btn-secondary px-2 text-xs" disabled={!anchor || !focus} onClick={unmergeSelection}>Pisah</button>
          <button type="button" className="btn-secondary px-2 text-xs" onClick={formatAllNumbers}>Format Angka</button>
        </div>
      </div>
      <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">Klik sel lalu Shift+klik sel lain untuk memilih area, lalu Gabung.</p>
      <div className="mt-2 grid gap-1" style={{ gridTemplateColumns: `repeat(${width}, minmax(0, 1fr))` }}>
        {headers.map((_, colIndex) => (
          <div key={`layout-${colIndex}`} className="flex flex-col gap-1">
            <select aria-label={`Perataan kolom ${colIndex + 1}`} className="field text-[11px]" value={aligns[colIndex] ?? "left"} onChange={(e) => {
              const next = [...aligns];
              next[colIndex] = e.target.value;
              emit({ aligns: next });
            }}>
              <option value="left">Kiri</option>
              <option value="center">Tengah</option>
              <option value="right">Kanan</option>
            </select>
            <input aria-label={`Lebar kolom ${colIndex + 1} (%)`} type="number" min={5} max={100} className="field text-[11px]" value={widths[colIndex] ?? Math.round(100 / width)} onChange={(e) => {
              const next = [...widths];
              next[colIndex] = Number(e.target.value);
              emit({ widths: next });
            }} />
          </div>
        ))}
      </div>

      <div className="mt-2 overflow-x-auto">
        <table className="w-full min-w-[420px] border-collapse text-xs">
          <thead>
            <tr>
              {headers.map((header, colIndex) => covered(-1, colIndex) ? null : (
                <th key={colIndex} {...cellProps(-1, colIndex)} className={`border border-slate-900/10 p-1 dark:border-white/[0.1] ${selected(-1, colIndex) ? "bg-teal-100 dark:bg-teal-500/20" : ""}`} onClick={(e) => pick(-1, colIndex, e.shiftKey)}>
                  <input aria-label={`Header kolom ${colIndex + 1}`} className="w-full bg-transparent px-1 font-bold outline-none" value={header} onChange={(e) => setCell(-1, colIndex, e.target.value)} />
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, colIndex) => covered(rowIndex, colIndex) ? null : (
                  <td key={colIndex} {...cellProps(rowIndex, colIndex)} className={`border border-slate-900/10 p-1 dark:border-white/[0.1] ${selected(rowIndex, colIndex) ? "bg-teal-100 dark:bg-teal-500/20" : ""}`} onClick={(e) => pick(rowIndex, colIndex, e.shiftKey)}>
                    <input aria-label={`Baris ${rowIndex + 1} kolom ${colIndex + 1}`} className="w-full bg-transparent px-1 outline-none" value={cell} onChange={(e) => setCell(rowIndex, colIndex, e.target.value)} />
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="mt-2 flex flex-wrap items-end gap-2">
        <div className="min-w-[220px] flex-1">
          <label className="field-label" htmlFor="paste-excel">Tempel dari Excel / CSV</label>
          <textarea id="paste-excel" rows={2} className="field font-mono text-xs" placeholder="Salin sel Excel/CSV lalu tempel di sini…" value={pasteText} onChange={(e) => setPasteText(e.target.value)} />
        </div>
        <button type="button" className="btn-secondary px-3" disabled={!pasteText.trim()} onClick={applyPaste}>Terapkan</button>
      </div>
    </div>
  );
}

function blobToDataUrl(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

function tiptapPlainText(node: any): string {
  if (!node) return "";
  if (node.type === "text") return String(node.text ?? "");
  if (node.type === "hardBreak") return "\n";
  const inner = Array.isArray(node.content) ? node.content.map(tiptapPlainText).join("") : "";
  return node.type === "paragraph" || node.type === "heading" ? inner + "\n" : inner;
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
  const [reportUpdatedAt, setReportUpdatedAt] = useState("");
  const [reportHeader, setReportHeader] = useState<ReportOptions | null>(null);
  const [reportFindings, setReportFindings] = useState<ReportFindingData[]>([]);
  const [contextData, setContextData] = useState<ReportContext | null>(null);
  const [sourceMeta, setSourceMeta] = useState<{ id: string; file_name: string; size_bytes: number; created_at: string; uploaded_by_nama?: string | null; sha256?: string } | null>(null);
  const [finalizeBusy, setFinalizeBusy] = useState(false);
  const [annotateTarget, setAnnotateTarget] = useState<{ findingId: string; photoKey: string; src: string } | null>(null);
  const [photoUrls, setPhotoUrls] = useState<Record<string, string>>({});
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
    return () => { window.clearTimeout(timer); a4Editor.off("update", update); };
  }, [a4Editor]);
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
  // Kompatibilitas tautan lama: penandatangan/aktivitas → Info, catatan → Komentar.
  const tab = rawTab === "penandatangan" || rawTab === "aktivitas" ? "info"
    : rawTab === "catatan" ? "komentar"
    : rawTab === "konten" ? "temuan"
    : rawTab === "preview" ? "info"
    : rawTab;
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
  const [nowMs, setNowMs] = useState(Date.now());

  const [editingKey, setEditingKey] = useState<string | null>(null);
  const [draftText, setDraftText] = useState("");
  const [expectedVersion, setExpectedVersion] = useState(1);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [conflict, setConflict] = useState<{ key: string; message: string } | null>(null);
  const [takeoverKey, setTakeoverKey] = useState<string | null>(null);
  const [takeoverReason, setTakeoverReason] = useState("");

  const [noteText, setNoteText] = useState<Record<string, string>>({});
  const [revisionNotes, setRevisionNotes] = useState<Record<string, string>>({});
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
  const [narrativeTables, setNarrativeTables] = useState<Array<{ id: string; table_key: string; title: string; columns_json: Array<{ label: string }>; rows_json: unknown[][]; footnote?: string | null }>>([]);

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
    const keys = [...new Set(reportFindings.flatMap((finding) => finding.foto))];
    for (const key of keys) {
      if (photoUrls[key]) continue;
      apiFetchBlob(`/api/report-format/photos/${encodeURIComponent(key)}`)
        .then(async (blob) => {
          const dataUrl = await blobToDataUrl(blob);
          setPhotoUrls((prev) => ({ ...prev, [key]: dataUrl }));
        })
        .catch(() => undefined);
    }
  }, [reportFindings, photoUrls]);

  useEffect(() => {
    if (!canCollab || !reportId) { setLoading(false); return; }
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const reportRes = await api<{ data: { title?: string; status?: string; assignment_id?: string | null; header?: ReportOptions; findings?: ReportFindingData[]; updated_at?: string } }>(`/api/report-format/reports/${reportId}`);
        if (cancelled) return;
        setReportTitle(reportRes.data?.title ?? "Laporan");
        setReportStatus(reportRes.data?.status ?? "");
        setReportUpdatedAt(reportRes.data?.updated_at ?? "");
        setReportHeader(reportRes.data?.header ?? null);
        setReportFindings(reportRes.data?.findings ?? []);
        api<{ data: typeof sourceMeta }>(`/api/report-import/${reportId}/source/meta`)
          .then((r) => { if (!cancelled) setSourceMeta(r.data); })
          .catch(() => { if (!cancelled) setSourceMeta(null); });
        const assignmentId = reportRes.data?.assignment_id;
        if (assignmentId) {
          api<{ data: ReportContext }>(`/api/report-format/context/${assignmentId}`)
            .then((ctx) => {
              const team = ctx.data?.team;
              if (!ctx.data || cancelled) return;
              setContextData(ctx.data);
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
          api<{ data: typeof narrativeTables }>(`/api/laporan/${reportId}/narrative-tables`)
            .then((r) => { if (!cancelled) setNarrativeTables(r.data ?? []); })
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
      const rawText = typeof content === "string" ? content : ((content as { text?: string })?.text ?? "");
      const headerKey = SECTION_HEADER_MAP[key];
      const headerText = headerKey && reportHeader ? String(reportHeader[headerKey] ?? "") : "";
      setEditingKey(key);
      setDraftText(rawText || headerText);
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
      const headerKey = SECTION_HEADER_MAP[key];
      if (headerKey && reportHeader) {
        // Sumber tunggal untuk preview/cetak: simpan ke header laporan.
        const nextHeader = { ...reportHeader, [headerKey]: draftText };
        await api(`/api/report-format/reports/${reportId}`, {
          method: "PUT",
          body: JSON.stringify({ header: nextHeader, findings: reportFindings }),
        });
        setReportHeader(nextHeader);
      } else {
        await api(`/api/laporan/${reportId}/sections/${key}`, {
          method: "PUT",
          body: JSON.stringify({ content_json: { text: draftText }, expected_version: expectedVersion }),
        });
      }
      notify.success(`Section ${sectionLabel(key)} disimpan`);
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

  async function setSectionStatus(key: string, status: string, note?: string) {
    setBusyKey(`status:${key}`);
    try {
      await api(`/api/laporan/${reportId}/sections/${key}/status`, {
        method: "POST",
        body: JSON.stringify({ status, note }),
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
      const refreshed = await api<{ data: typeof narrativeTables }>(`/api/laporan/${reportId}/narrative-tables`).catch(() => null);
      if (refreshed) setNarrativeTables(refreshed.data ?? []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan tabel naratif");
    } finally {
      setNarrativeBusy(false);
    }
  }

  async function finalizeReport() {
    if (finalizeBusy || !reportHeader) return;
    const plans = reportFindings.reduce((n, f) => n + f.action_plans.length, 0);
    const unmapped = reportFindings.reduce((n, f) => n + f.action_plans.filter((plan) => !plan.pic_id).length, 0);
    const missingDue = reportFindings.reduce((n, f) => n + f.action_plans.filter((plan) => !plan.due_date).length, 0);
    const summary = [
      `Nomor laporan: ${reportHeader.nomor_laporan || "-"}`,
      `Judul audit: ${reportHeader.audit_title || "-"}`,
      `Temuan: ${reportFindings.length}`,
      `Action plan: ${plans}`,
      `PIC belum dipetakan: ${unmapped}`,
      `Due date kosong: ${missingDue}`,
      "",
      "Finalisasi akan mengunci laporan dan membuat findings/action plans. Lanjutkan?",
    ].join("\n");
    if (!window.confirm(summary)) return;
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
  const [distributionText, setDistributionText] = useState("");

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

  async function flushEditorToD1(): Promise<boolean> {
    if (!a4Editor) return true;
    try {
      const contentJson = a4Editor.getJSON();
      const cur = await api<{ data: { version: number } | null }>(`/api/laporan/${reportId}/a4-content`);
      await api(`/api/laporan/${reportId}/a4-content`, {
        method: "PUT",
        body: JSON.stringify({ content_json: contentJson, expected_version: cur.data?.version ?? 0 }),
      });
      return true;
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyelaraskan editor ke server");
      return false;
    }
  }

  async function createVersion() {
    try {
      if (!(await flushEditorToD1())) return;
      const res = await api<{ message?: string }>(`/api/laporan/${reportId}/versions`, { method: "POST", body: JSON.stringify({ label: versionLabel }) });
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
      if (!(await flushEditorToD1())) return;
      const res = await api<{ message?: string }>(`/api/laporan/${reportId}/versions/${versionId}/restore`, { method: "POST", body: JSON.stringify({}) });
      notify.success(res.message || "Versi dipulihkan");
      if (a4Editor) {
        try {
          const restored = await api<{ data: { content_json: unknown } | null }>(`/api/laporan/${reportId}/a4-content`);
          if (restored.data?.content_json) a4Editor.commands.setContent(restored.data.content_json as never, false);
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

  async function syncFindingsFromEditor() {
    if (!a4Editor || busyKey === "sync-editor") return;
    setBusyKey("sync-editor");
    try {
      type EditorDraft = { finding_key: string; title: string; risk_level: string; cause: string; impact: string; recommendation: string; management_response: string; action_plan: string; pic_user_id: string; pic_name: string; target_date: string; sort_order?: number };
      const existingRes = await api<{ data: EditorDraft[] }>(`/api/laporan/${reportId}/finding-drafts`).catch(() => ({ data: [] as EditorDraft[] }));
      const existingByKey = new Map((existingRes.data ?? []).map((d) => [d.finding_key, d]));
      const detectedRes = await api<{ data: EditorDraft[]; warnings?: string[] }>(`/api/laporan/${reportId}/finding-drafts/detect`, {
        method: "POST",
        body: JSON.stringify({ content_json: a4Editor.getJSON() }),
      });
      const detected = [...(detectedRes.data ?? [])].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
      if (!detected.length) {
        notify.info("Tidak ada temuan terbaca dari isi editor saat ini");
        return;
      }
      const mergedDrafts = detected.map((d) => {
        const prev = existingByKey.get(d.finding_key);
        return {
          ...d,
          pic_user_id: prev?.pic_user_id || d.pic_user_id || "",
          pic_name: prev?.pic_name || d.pic_name || "",
          target_date: prev?.target_date || d.target_date || "",
        };
      });
      await api(`/api/laporan/${reportId}/finding-drafts`, {
        method: "PUT",
        body: JSON.stringify({ drafts: mergedDrafts.map((d, i) => ({ ...d, sort_order: i })) }),
      });
      setReportFindings((prev) => {
        const byTitle = new Map(prev.map((f) => [f.judul.trim().toLowerCase(), f]));
        const mapped: ReportFindingData[] = mergedDrafts.map((d) => {
          const ex = byTitle.get((d.title || "").trim().toLowerCase());
          return {
            id: ex?.id ?? crypto.randomUUID(),
            finding_id: ex?.finding_id ?? null,
            judul: d.title || ex?.judul || "(tanpa judul)",
            indikasi: d.risk_level === "Tinggi" || d.risk_level === "Menengah" || d.risk_level === "Rendah" ? d.risk_level : ex?.indikasi ?? "Menengah",
            kondisi: ex?.kondisi || d.title || "",
            kriteria: ex?.kriteria ?? "",
            kategori: ex?.kategori ?? "",
            faktor: d.cause ? [d.cause] : ex?.faktor ?? [],
            indikasi_risiko: d.impact ? [d.impact] : ex?.indikasi_risiko ?? [],
            rekomendasi: d.recommendation ? [d.recommendation] : ex?.rekomendasi ?? [],
            konfirmasi_nama: ex?.konfirmasi_nama ?? "",
            konfirmasi_jabatan: ex?.konfirmasi_jabatan ?? "",
            konfirmasi_isi: d.management_response || ex?.konfirmasi_isi || "",
            sub_temuan: ex?.sub_temuan ?? [],
            data_table: ex?.data_table ?? { headers: [], rows: [] },
            sumber_data: ex?.sumber_data ?? "",
            sumber_foto: ex?.sumber_foto ?? "",
            foto: ex?.foto ?? [],
            action_plans: ex?.action_plans?.length
              ? ex.action_plans
              : d.action_plan || d.pic_user_id
                ? [{ id: crypto.randomUUID(), text: d.action_plan || "", pic_id: d.pic_user_id || null, pic_jabatan: "", due_date: d.target_date || "", created_action_plan_id: null }]
                : [],
          };
        });
        const mappedIds = new Set(mapped.map((f) => f.id));
        const orphanManual = prev.filter((f) => !mappedIds.has(f.id));
        return [...mapped, ...orphanManual];
      });
      notify.success(`${mergedDrafts.length} draft dari editor ditarik ke kartu temuan — klik Simpan Temuan untuk menyimpan`);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menarik temuan dari editor");
    } finally {
      setBusyKey(null);
    }
  }

  async function saveContent() {
    if (!reportHeader || busyKey) return;
    setBusyKey("save-content");
    try {
      const saved = await api<{ message?: string; updated_at?: string }>(`/api/report-format/reports/${reportId}`, {
        method: "PUT",
        body: JSON.stringify({ header: reportHeader, findings: reportFindings, expected_updated_at: reportUpdatedAt || undefined }),
      });
      if (saved.updated_at) setReportUpdatedAt(saved.updated_at);
      notify.success("Konten laporan disimpan");
      await loadCollab();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan konten laporan");
    } finally {
      setBusyKey(null);
    }
  }

  function patchReportFinding(id: string, patch: Partial<ReportFindingData>) {
    setReportFindings((prev) => prev.map((finding) => (finding.id === id ? { ...finding, ...patch } : finding)));
  }

  async function uploadReportPhoto(findingId: string, file: File) {
    // Kompres gambar di browser agar byte yang lewat Worker & disimpan di R2 kecil.
    const prepared = await compressImageFile(file);
    const formData = new FormData();
    formData.append("file", prepared);
    try {
      const res = await apiUpload<{ key: string; name: string }>("/api/report-format/photos", formData);
      // Functional update: beberapa upload paralel tidak saling menimpa.
      setReportFindings((prev) => prev.map((f) => (f.id === findingId ? { ...f, foto: [...f.foto, res.key] } : f)));
      notify.success("Foto diunggah — simpan temuan untuk menyimpan");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mengunggah foto");
    }
  }

  function moveReportFinding(id: string, direction: -1 | 1) {
    setReportFindings((prev) => {
      const index = prev.findIndex((f) => f.id === id);
      const target = index + direction;
      if (index < 0 || target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  }

  async function addFindingsFromAssignment() {
    if (!contextData || !reportHeader) return;
    const existing = new Set(reportFindings.map((f) => f.finding_id).filter(Boolean));
    const missing = contextData.findings.filter((f) => !existing.has(f.id));
    if (!missing.length) { notify.info("Semua temuan penugasan sudah ada di laporan"); return; }
    const addition = contextToDraft({ ...contextData, findings: missing }, reportHeader).findings;
    setReportFindings((prev) => [...prev, ...addition]);
    notify.success(`${addition.length} temuan ditambahkan ke daftar — simpan untuk menyimpan`);
  }

  const previewHtml = useMemo(() => {
    if (!contextData || !reportHeader) return "";
    const ctx = draftToContext(contextData, { header: reportHeader, findings: reportFindings }, (key) => photoUrls[key]);
    return buildReportPages(
      {
        ...ctx,
        branding: {
          ...ctx.branding,
          logo_url: logoUrl ? (logoUrl.startsWith("http") ? logoUrl : `${typeof window !== "undefined" ? window.location.origin : ""}${logoUrl}`) : undefined,
        },
        signatures: signatures as never,
        signature_layout: Object.fromEntries(slotConfigs.map((slot) => [slot.slot, {
          column_span: slot.column_span, signature_width_mm: slot.signature_width_mm,
          signature_height_mm: slot.signature_height_mm, alignment: slot.alignment,
        }])),
        report_meta: { document_hash: null, version: collab?.report_version ?? 1 },
      },
      reportHeader
    );
  }, [contextData, reportHeader, reportFindings, signatures, collab, slotConfigs, photoUrls, logoUrl]);

  function printPreview() {
    if (!previewHtml) { notify.error("Preview belum siap"); return; }
    const ok = printHtmlDocument(`Laporan ${reportTitle}`, REPORT_CSS, previewHtml);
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

  const sectionProgress = (() => {
    const secs = collab?.sections ?? [];
    if (!secs.length) return null;
    const done = secs.filter((x) => x.status === "approved").length;
    return { done, total: secs.length, pct: Math.round((done / secs.length) * 100) };
  })();
  const openCommentCount = reportComments.filter((c) => c.status === "open").length + notes.filter((n) => n.status === "open").length;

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
            onCreateComment={(input) => void createReportComment(input)}
          />

          {!reportHeader && <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Konten laporan belum termuat.</p>}
        </section>
      )}


        </div>
        <aside className="min-w-0 space-y-4 border-t border-slate-200/80 bg-surface px-4 pb-6 pt-3 dark:border-white/[0.08] xl:sticky xl:top-0 xl:h-screen xl:self-start xl:overflow-y-auto xl:border-l xl:border-t-0 xl:py-4">
      <nav className="sticky top-0 z-30 -mx-4 overflow-x-auto px-4 border-b border-slate-200/80 bg-surface/95 backdrop-blur dark:border-white/[0.08]" aria-label="Tab laporan">
        <div className="flex min-w-max gap-1" role="tablist">
          {TAB_ITEMS.map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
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
      {tab === "info" && (
        <section className="space-y-3" aria-label="Informasi dokumen">
          <div className="rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-3">
              <h2 className="text-base font-bold text-slate-900 dark:text-white">{reportTitle || "Laporan"}</h2>
              {sectionProgress && (
                <span className="inline-flex items-center gap-2 text-xs font-semibold text-slate-600 dark:text-slate-300" title={`${sectionProgress.done} dari ${sectionProgress.total} bagian disetujui`}>
                  <span aria-hidden="true" className="h-2 w-28 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                    <span className="block h-full rounded-full" style={{ width: `${sectionProgress.pct}%`, backgroundColor: "var(--brand)" }} />
                  </span>
                  Progres {sectionProgress.pct}% · {sectionProgress.done}/{sectionProgress.total} bagian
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
          <Link to="/report-format" className="btn-secondary px-4"><AppIcon name="fileText" className="h-4 w-4" /> Format Laporan</Link>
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
          {reportHeader ? (
            <details className="mt-3 rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
              <summary className="cursor-pointer text-sm font-bold text-slate-700 dark:text-slate-200">Metadata laporan &amp; narasi (klik untuk buka)</summary>

              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                {REPORT_META_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={`rep-${field.key}`} className="field-label">{field.label}</label>
                    <input id={`rep-${field.key}`} type={field.type ?? "text"} className="field" value={String(reportHeader[field.key] ?? "")} onChange={(e) => setReportHeader({ ...reportHeader, [field.key]: e.target.value })} />
                  </div>
                ))}
              </div>
              <div className="mt-3 grid gap-3">
                {REPORT_NARRATIVE_FIELDS.map((field) => (
                  <div key={field.key}>
                    <label htmlFor={`rep-${field.key}`} className="field-label">{field.label}</label>
                    <textarea id={`rep-${field.key}`} className="field" rows={3} value={String(reportHeader[field.key] ?? "")} onChange={(e) => setReportHeader({ ...reportHeader, [field.key]: e.target.value })} />
                  </div>
                ))}
              </div>
            </details>
          ) : (
            <p className="text-xs italic text-slate-500 dark:text-slate-400">Metadata laporan belum termuat.</p>
          )}
        </section>
      )}
      {tab === "temuan" && (
        <section className="glass-panel rounded-xl p-5" aria-label="Temuan laporan">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Temuan Laporan ({reportFindings.length})</h3>
            <div className="flex flex-wrap gap-2">
              <button type="button" className="btn-primary px-3" disabled={busyKey === "sync-editor" || !a4Editor} onClick={() => void syncFindingsFromEditor()}>{busyKey === "sync-editor" ? "Menarik…" : "Tarik dari Editor (TipTap)"}</button>
              <button type="button" className="btn-secondary px-3" onClick={() => setReportFindings((prev) => [...prev, emptyFinding()])}>+ Temuan Manual</button>
              <button type="button" className="btn-secondary px-3" disabled={!contextData || !reportHeader} onClick={() => void addFindingsFromAssignment()}>+ Dari Penugasan</button>
              <button type="button" className="btn-primary px-3" disabled={busyKey === "save-content"} onClick={() => void saveContent()}>{busyKey === "save-content" ? "Menyimpan…" : "Simpan Temuan"}</button>
            </div>
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            Kartu ini sumber findings resmi saat finalisasi. Isinya bisa ditarik langsung dari dokumen editor (Tarik dari Editor), ditambah manual, atau dari penugasan — lalu klik Simpan Temuan.
          </p>
          {reportFindings.length === 0 ? (
            <p className="mt-2 text-sm italic text-slate-500 dark:text-slate-400">Belum ada temuan pada laporan ini.</p>
          ) : (
            <div className="mt-3 space-y-3">
              {reportFindings.map((finding, index) => (
                <details key={finding.id} className="rounded-xl border border-slate-900/10 dark:border-white/[0.1] p-3">
                  <summary className="cursor-pointer">
                    <span className="flex flex-wrap items-center justify-between gap-2 border-l-[3px] pl-2.5" style={{ borderColor: "var(--brand)" }}>
                      <span className="text-sm font-bold text-slate-800 dark:text-slate-100">{index + 1}. {finding.judul || "(tanpa judul)"}</span>
                      {finding.indikasi && (
                        <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${finding.indikasi === "Tinggi" ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-200" : finding.indikasi === "Menengah" ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200" : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"}`}>
                          {finding.indikasi === "Tinggi" ? "Risiko Tinggi" : finding.indikasi === "Menengah" ? "Risiko Menengah" : "Risiko Rendah"}
                        </span>
                      )}
                    </span>
                    <span className="mt-2 grid gap-1 pl-3 text-xs">
                      <span className="flex items-center justify-between gap-2">
                        <span className="text-slate-500 dark:text-slate-400">Kategori</span>
                        {(finding.kategori ?? "").trim()
                          ? <span className="font-semibold text-slate-700 dark:text-slate-200">{finding.kategori}</span>
                          : <span className="text-slate-400">—</span>}
                      </span>
                      {candidates.find((c) => c.id === finding.action_plans[0]?.pic_id)?.nama && (
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">PIC</span>
                          <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                            <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ backgroundColor: "var(--brand)" }}>{(candidates.find((c) => c.id === finding.action_plans[0]?.pic_id)?.nama ?? "").split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase()}</span>
                            {candidates.find((c) => c.id === finding.action_plans[0]?.pic_id)?.nama}
                          </span>
                        </span>
                      )}
                      {finding.action_plans[0]?.due_date && (
                        <span className="flex items-center justify-between gap-2">
                          <span className="text-slate-500 dark:text-slate-400">Target Selesai</span>
                          <span className="font-semibold text-slate-700 dark:text-slate-200">
                            {finding.action_plans[0].due_date}
                            {(() => { const days = Math.ceil((Date.parse(finding.action_plans[0].due_date) - Date.now()) / 86400000); return Number.isNaN(days) ? null : <span className="ml-2 font-bold text-red-600 dark:text-red-300">{days < 0 ? `Terlambat ${-days} hari` : `${days} hari lagi`}</span>; })()}
                          </span>
                        </span>
                      )}
                      <span className="text-[11px] text-slate-500 dark:text-slate-400">{finding.action_plans.length} action plan</span>
                    </span>
                  </summary>
                  <div className="mt-3 grid gap-3 sm:grid-cols-2">
                    <div className="sm:col-span-2">
                      <label className="field-label" htmlFor={`rf-judul-${finding.id}`}>Judul Temuan</label>
                      <input id={`rf-judul-${finding.id}`} className="field" value={finding.judul} onChange={(e) => patchReportFinding(finding.id, { judul: e.target.value })} />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="field-label" htmlFor={`rf-kategori-${finding.id}`}>Kategori</label>
                      <input id={`rf-kategori-${finding.id}`} className="field" value={finding.kategori ?? ""} onChange={(e) => patchReportFinding(finding.id, { kategori: e.target.value })} placeholder="mis. Operasional — Gudang" />
                    </div>
                    <div>
                      <label className="field-label" htmlFor={`rf-indikasi-${finding.id}`}>Indikasi Risiko</label>
                      <select id={`rf-indikasi-${finding.id}`} className="field select-chevron" value={finding.indikasi} onChange={(e) => patchReportFinding(finding.id, { indikasi: e.target.value })}>
                        {["Tinggi", "Menengah", "Rendah"].map((r) => <option key={r} value={r}>{r}</option>)}
                      </select>
                    </div>
                    <div className="flex flex-wrap items-end gap-2">
                      <button type="button" className="btn-secondary px-2" disabled={index === 0} onClick={() => moveReportFinding(finding.id, -1)} aria-label="Naikkan temuan">↑</button>
                      <button type="button" className="btn-secondary px-2" disabled={index === reportFindings.length - 1} onClick={() => moveReportFinding(finding.id, 1)} aria-label="Turunkan temuan">↓</button>
                      <button type="button" className="btn-danger px-3" onClick={() => setReportFindings((prev) => prev.filter((f) => f.id !== finding.id))}>Hapus Temuan</button>
                    </div>
                    {([
                      ["kondisi", "Kondisi / Uraian"], ["kriteria", "Kriteria"], ["faktor", "Faktor Penyebab"],
                      ["indikasi_risiko", "Indikasi Risiko (uraian)"], ["rekomendasi", "Rekomendasi"],
                    ] as const).map(([key, label]) => (
                      <div key={key} className="sm:col-span-2">
                        <label className="field-label" htmlFor={`rf-${key}-${finding.id}`}>{label}</label>
                        <textarea
                          id={`rf-${key}-${finding.id}`}
                          className="field"
                          rows={2}
                          value={Array.isArray(finding[key]) ? (finding[key] as string[]).join("\n") : String(finding[key] ?? "")}
                          onChange={(e) => patchReportFinding(finding.id, Array.isArray(finding[key])
                            ? ({ [key]: e.target.value.split(/\r?\n/).map((v) => v.trim()).filter(Boolean) } as Partial<ReportFindingData>)
                            : ({ [key]: e.target.value } as Partial<ReportFindingData>))}
                        />
                      </div>
                    ))}
                  </div>
                  <div className="mt-3 rounded-xl border border-teal-700/20 bg-teal-50/40 p-3 dark:border-teal-500/30 dark:bg-teal-500/10">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Action Plan ({finding.action_plans.length})</p>
                      <button type="button" className="btn-secondary px-2" onClick={() => patchReportFinding(finding.id, { action_plans: [...finding.action_plans, { id: crypto.randomUUID(), text: "", pic_id: null, pic_jabatan: "", due_date: "", created_action_plan_id: null }] })}>+ Plan</button>
                    </div>
                    <ul className="mt-2 space-y-2">
                      {finding.action_plans.map((plan) => (
                        <li key={plan.id} className="grid gap-2 rounded-lg bg-white/70 p-2 dark:bg-white/[0.05] sm:grid-cols-[minmax(0,1fr)_180px_150px_auto]">
                          <input aria-label="Uraian action plan" className="field" value={plan.text} onChange={(e) => patchReportFinding(finding.id, { action_plans: finding.action_plans.map((pl) => pl.id === plan.id ? { ...pl, text: e.target.value } : pl) })} />
                          <select aria-label="PIC action plan" className="field select-chevron" value={plan.pic_id ?? ""} onChange={(e) => patchReportFinding(finding.id, { action_plans: finding.action_plans.map((pl) => pl.id === plan.id ? { ...pl, pic_id: e.target.value || null } : pl) })}>
                            <option value="">Pilih PIC…</option>
                            {candidates.filter((cand) => candidateCanonical(cand) === "auditee_pic").map((cand) => <option key={cand.id} value={cand.id}>{cand.nama}</option>)}
                          </select>
                          <input aria-label="Due date" type="date" className="field" value={plan.due_date} onChange={(e) => patchReportFinding(finding.id, { action_plans: finding.action_plans.map((pl) => pl.id === plan.id ? { ...pl, due_date: e.target.value } : pl) })} />
                          <button type="button" className="btn-secondary px-2 text-red-700" aria-label="Hapus action plan" onClick={() => patchReportFinding(finding.id, { action_plans: finding.action_plans.filter((pl) => pl.id !== plan.id) })}>×</button>
                        </li>
                      ))}
                    </ul>
                  </div>
                  {([
                    ["sumber_data", "Penjelasan / Sumber Tabel"],
                    ["sumber_foto", "Penjelasan / Sumber Foto"],
                    ["konfirmasi_nama", "Nama Pihak yang Dikonfirmasi"],
                    ["konfirmasi_jabatan", "Jabatan Pihak yang Dikonfirmasi"],
                    ["konfirmasi_isi", "Hasil Konfirmasi"],
                  ] as const).map(([key, label]) => (
                    <div key={key} className="sm:col-span-2">
                      <label className="field-label" htmlFor={`rf-${key}-${finding.id}`}>{label}</label>
                      <textarea id={`rf-${key}-${finding.id}`} className="field" rows={2} value={String(finding[key] ?? "")} onChange={(e) => patchReportFinding(finding.id, { [key]: e.target.value } as Partial<ReportFindingData>)} />
                    </div>
                  ))}
                  <TableEditor table={finding.data_table} onChange={(next) => patchReportFinding(finding.id, { data_table: next })} />
                  <div className="mt-3 rounded-xl border border-slate-900/10 p-3 dark:border-white/[0.1]">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">Foto Pendukung ({finding.foto.length})</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      {finding.foto.map((key) => (
                        <ReportPhoto key={key} photoKey={key} onAnnotate={(src) => setAnnotateTarget({ findingId: finding.id, photoKey: key, src })} onRemove={() => patchReportFinding(finding.id, { foto: finding.foto.filter((k) => k !== key) })} />
                      ))}
                    </div>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      multiple
                      aria-label="Unggah foto pendukung"
                      className="mt-2 block w-full text-xs text-slate-600 file:mr-2 file:rounded-lg file:border-0 file:bg-teal-700 file:px-3 file:py-2 file:text-xs file:font-bold file:text-white dark:text-slate-300"
                      onChange={(e) => {
                        const files = Array.from(e.target.files ?? []);
                        e.target.value = "";
                        for (const file of files) void uploadReportPhoto(finding.id, file);
                      }}
                    />
                    <div className="mt-2">
                      <label className="field-label" htmlFor={`rf-sumber-foto-${finding.id}`}>Catatan / Sumber Foto</label>
                      <input id={`rf-sumber-foto-${finding.id}`} className="field" value={finding.sumber_foto} onChange={(e) => patchReportFinding(finding.id, { sumber_foto: e.target.value })} placeholder="Contoh: Dokumentasi gudang, 23 Des 2026" />
                    </div>
                  </div>
                </details>
              ))}
            </div>
          )}
          <details className="mt-3 rounded-xl border border-slate-900/10 dark:border-white/[0.1]">
            <summary className="cursor-pointer px-3 py-2 text-xs font-bold text-slate-700 dark:text-slate-200">Draft temuan hasil deteksi dari editor (klik untuk buka)</summary>
            <div className="px-3 pb-3">{a4Editor && <FindingDraftPanel reportId={reportId} editor={a4Editor} />}</div>
          </details>
        </section>
      )}

      {tab === "info" && (
        <section aria-label="Preview A4" className="space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2 print:hidden">
            <p className="text-sm text-slate-500 dark:text-slate-400">Preview cetak resmi memakai renderer metadata; preview editor di bawah langsung dari dokumen TipTap.</p>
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
          {previewHtml ? (
            <>
              <style>{REPORT_CSS}</style>
              <div className="report-doc overflow-x-auto" dangerouslySetInnerHTML={{ __html: previewHtml }} />
            </>
          ) : (
            <p className="text-sm italic text-slate-500 dark:text-slate-400">Preview belum siap (konteks penugasan belum termuat).</p>
          )}
        </section>
      )}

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

      <section hidden={tab !== "info"} aria-hidden={tab !== "info"} className="space-y-3" aria-label="Section laporan">
        {displaySectionKeys.map((key) => {
          const meta = sectionByKey.get(key);
          const lockedByOther = Boolean(meta?.lock_user_id && meta.lock_user_id !== user.id && meta.lock_expires_at && Date.parse(meta.lock_expires_at) > nowMs);
          const isEditing = editingKey === key;
          return (
            <article key={key} className="glass-panel rounded-xl p-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-bold text-slate-900 dark:text-white">{sectionLabel(key)}</h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {meta
                      ? `v${meta.version} · ${SECTION_STATUS_LABELS[meta.status] ?? meta.status}${meta.updated_by_name ? ` · diubah ${meta.updated_by_name}` : ""}`
                      : SECTION_HEADER_MAP[key] && String(reportHeader?.[SECTION_HEADER_MAP[key]] ?? "").trim()
                        ? "Terisi dari header laporan"
                        : "Belum dibuat"}
                    {meta?.owner_name ? ` · Pemilik: ${meta.owner_name} · ${roleLabel({ role: meta.owner_role, job_level: meta.owner_job_level, canonical_role: meta.owner_canonical })}` : ""}
                  </p>
                  {lockedByOther && (
                    <p className="mt-1 text-xs font-semibold text-amber-800 dark:text-amber-200">
                      Dikunci oleh {meta?.lock_name ?? "pengguna lain"} ({roleLabel({ role: meta?.lock_role, job_level: meta?.lock_job_level, canonical_role: meta?.lock_canonical })}) · sisa {remainingLabel(meta?.lock_expires_at ?? null, nowMs)}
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
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  {["draft", "needs_revision"].includes(meta.status) && (meta.owner_user_id === user.id || isSupervisorOrManager) && (
                    <button type="button" className="btn-secondary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "ready_for_review")}>Ajukan Review</button>
                  )}
                  {meta.status === "ready_for_review" && isSupervisorOrManager && (
                    <button type="button" className="btn-primary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "in_review")}>Mulai Review</button>
                  )}
                  {meta.status === "in_review" && isSupervisorOrManager && (
                    <>
                      <input
                        aria-label={`Alasan revisi section ${key}`}
                        className="field max-w-[260px]"
                        placeholder="Alasan revisi (wajib untuk minta revisi)"
                        value={revisionNotes[key] ?? ""}
                        onChange={(e) => setRevisionNotes((prev) => ({ ...prev, [key]: e.target.value }))}
                      />
                      <button type="button" className="btn-primary px-3" disabled={busyKey !== null} onClick={() => void setSectionStatus(key, "approved")}>Setujui Section</button>
                      <button type="button" className="btn-secondary px-3" disabled={busyKey !== null || !(revisionNotes[key] ?? "").trim()} title={!(revisionNotes[key] ?? "").trim() ? "Alasan revisi wajib diisi" : undefined} onClick={() => void setSectionStatus(key, "needs_revision", revisionNotes[key])}>Minta Revisi</button>
                    </>
                  )}
                  {meta.status === "approved" && <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-300">✓ Section disetujui (terkunci)</span>}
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

      <section hidden={tab !== "info"} aria-hidden={tab !== "info"} className="glass-panel rounded-xl p-5 print:hidden" aria-label="Penandatangan laporan">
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

      <section hidden={tab !== "komentar"} aria-hidden={tab !== "komentar"} className="glass-panel rounded-xl p-5 print:hidden" aria-label="Komentar laporan">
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
        {(collab?.activity ?? []).length > 0 && (
          <div className="mt-4 border-t border-slate-900/[0.07] pt-3 dark:border-white/[0.08]">
            <h4 className="text-xs font-bold text-slate-800 dark:text-slate-100">Aktivitas Terakhir</h4>
            <ul className="mt-2 space-y-1.5">
              {(collab?.activity ?? []).slice(0, 5).map((a, i) => (
                <li key={`${a.created_at}-${i}`} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                  <span aria-hidden="true" className="mt-1.5 h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: "var(--brand)" }} />
                  <span><span className="font-semibold">{a.user_nama}</span> — {a.details} <span className="text-slate-400">{fmtDateTime(a.created_at)}</span></span>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>

      <section hidden={tab !== "komentar"} aria-hidden={tab !== "komentar"} className="glass-panel rounded-xl p-5 print:hidden" aria-label="Catatan review">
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
              {displaySectionKeys.map((k) => <option key={k} value={k}>{sectionLabel(k)}</option>)}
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

      <section hidden={tab !== "versi"} aria-hidden={tab !== "versi"} className="glass-panel rounded-xl p-5 print:hidden" aria-label="Riwayat versi laporan">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h3 className="text-sm font-bold text-slate-900 dark:text-white">Riwayat Versi ({versions.length})</h3>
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

      <section hidden={tab !== "info"} aria-hidden={tab !== "info"} className="glass-panel rounded-xl p-5 print:hidden" aria-label="Aktivitas kolaborasi">
        <h3 className="text-sm font-bold text-slate-900 dark:text-white">Aktivitas Terakhir</h3>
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

      {annotateTarget && (
        <PhotoAnnotator
          src={annotateTarget.src}
          onCancel={() => setAnnotateTarget(null)}
          onSaved={async (blob) => {
            const target = annotateTarget;
            await uploadReportPhoto(target.findingId, new File([blob], "anotasi.png", { type: "image/png" }));
            setAnnotateTarget(null);
            notify.success("Anotasi disimpan sebagai foto baru (foto asli tetap ada)");
          }}
        />
      )}

        </aside>
      </div>

      <footer className="sticky bottom-0 z-30 flex flex-wrap items-center justify-end gap-2 rounded-xl border border-slate-900/10 bg-surface/95 p-2 backdrop-blur dark:border-white/[0.1] dark:bg-surface/95 print:hidden" aria-label="Aksi laporan">
        {effectiveReportStatus === "draft" && (
          <>
            <button type="button" className="btn-secondary px-3" onClick={() => void saveContent()}>Simpan Metadata &amp; Temuan</button>
            <button type="button" className="btn-secondary px-3" onClick={() => void changeReportStatus("in_review")}>Ajukan Review</button>
          </>
        )}
        {effectiveReportStatus === "in_review" && (
          <>
            {isSupervisorOrManager && (
              <button type="button" className="btn-secondary px-3" onClick={() => { void (async () => { await reviewAction("return"); await changeReportStatus("draft"); })(); }}>Kembalikan untuk Revisi</button>
            )}
            {isSupervisorOrManager && (
              <button
                type="button"
                className="btn-secondary px-3"
                disabled={(collab?.review_notes.blocker ?? 0) > 0}
                title={(collab?.review_notes.blocker ?? 0) > 0 ? `${collab?.review_notes.blocker} blocker belum selesai` : undefined}
                onClick={() => void reviewAction("complete")}
              >
                Selesaikan Review
              </button>
            )}
            {isManagerUser(user) && (
              <button type="button" className="btn-primary px-3" onClick={() => void changeReportStatus("approved")}>Setujui Laporan</button>
            )}
          </>
        )}
        {["approved", "final"].includes(effectiveReportStatus) && (
          <>
            <button type="button" className="btn-primary px-3" disabled={finalizeBusy} title="Wajib semua section approved, laporan disetujui Manager, dan seluruh TTD selesai" onClick={() => void finalizeReport()}>{finalizeBusy ? "Memfinalisasi…" : "Finalisasi & Kirim ke Temuan"}</button>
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
