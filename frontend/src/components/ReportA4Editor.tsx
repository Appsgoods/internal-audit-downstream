import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { EditorContent, useEditor } from "@tiptap/react";
import type { Editor } from "@tiptap/core";
import StarterKit from "@tiptap/starter-kit";
import Underline from "@tiptap/extension-underline";
import TextAlign from "@tiptap/extension-text-align";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import Placeholder from "@tiptap/extension-placeholder";
import { CommentMark } from "../lib/commentMark";
import { api, saveBlob } from "../lib/api";
import { notify } from "../lib/toast";
import { buildDocxFromTiptap } from "../lib/exportDocx";

// Langkah 1: editor A4 satu pengguna. Draft disimpan di localStorage sebagai
// TipTap JSON ({ version, contentJson, updatedAt }) dan belum menyentuh D1.

const STORAGE_VERSION = 1;

const TEMPLATE_HTML = `
<h1>LAPORAN HASIL AUDIT</h1>
<table>
  <tbody>
    <tr><th>PT</th><td>[Nama PT]</td></tr>
    <tr><th>Plant / Area</th><td>[Plant / Area]</td></tr>
    <tr><th>Periode Audit</th><td>[Periode Audit]</td></tr>
    <tr><th>Auditor</th><td>[Auditor]</td></tr>
    <tr><th>Tanggal Report</th><td>[Tanggal Report]</td></tr>
  </tbody>
</table>
<h2>Temuan Audit</h2>
<p>[Uraian temuan audit]</p>
<h3>Faktor Penyebab</h3>
<p>[Faktor penyebab]</p>
<h3>Indikasi Risiko</h3>
<p>[Indikasi risiko]</p>
<h3>Rekomendasi</h3>
<p>[Rekomendasi]</p>
<h3>Tanggapan Manajemen</h3>
<p>[Tanggapan manajemen]</p>
<h3>Action Plan</h3>
<p>[Action plan, PIC, target selesai]</p>
`.trim();

type StoredDraft = { version: number; contentJson: unknown; updatedAt: string };

function readStored(key: string): StoredDraft | null {
  try {
    const parsed = JSON.parse(localStorage.getItem(key) || "null") as StoredDraft | null;
    if (parsed && parsed.version === STORAGE_VERSION && parsed.contentJson) return parsed;
  } catch {
    /* draft rusak diabaikan */
  }
  return null;
}

function countWords(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.split(/\s+/).length : 0;
}

function ToolButton({ onClick, active, disabled, label, children }: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[36px] shrink-0 rounded-lg px-2 text-xs font-bold transition-colors ${
        active
          ? "bg-teal-700 text-white"
          : "bg-slate-900/[0.05] text-slate-700 hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:text-slate-200 dark:hover:bg-white/[0.14]"
      } disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function Toolbar({ editor, onCreateComment }: { editor: Editor; onCreateComment?: (input: { anchorId: string; quotedText: string; body: string }) => void }) {
  return (
    <>
      <ToolButton label="Undo" disabled={!editor.can().undo()} onClick={() => editor.chain().focus().undo().run()}>↶</ToolButton>
      <ToolButton label="Redo" disabled={!editor.can().redo()} onClick={() => editor.chain().focus().redo().run()}>↷</ToolButton>
      <ToolButton label="Paragraf" active={editor.isActive("paragraph")} onClick={() => editor.chain().focus().setParagraph().run()}>Paragraf</ToolButton>
      {([1, 2, 3] as const).map((level) => (
        <ToolButton key={level} label={`Heading ${level}`} active={editor.isActive("heading", { level })} onClick={() => editor.chain().focus().toggleHeading({ level }).run()}>H{level}</ToolButton>
      ))}
      <ToolButton label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}>B</ToolButton>
      <ToolButton label="Italic" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><span className="italic">I</span></ToolButton>
      <ToolButton label="Underline" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}><span className="underline">U</span></ToolButton>
      <ToolButton label="Strikethrough" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><span className="line-through">S</span></ToolButton>
      <ToolButton label="Bullet list" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}>• List</ToolButton>
      <ToolButton label="Numbered list" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}>1. List</ToolButton>
      {(["left", "center", "right", "justify"] as const).map((align) => (
        <ToolButton key={align} label={`Rata ${align}`} active={editor.isActive({ textAlign: align })} onClick={() => editor.chain().focus().setTextAlign(align).run()}>
          {align === "left" ? "Kiri" : align === "center" ? "Tengah" : align === "right" ? "Kanan" : "Justify"}
        </ToolButton>
      ))}
      <ToolButton label="Sisipkan tabel" onClick={() => editor.chain().focus().insertTable({ rows: 3, cols: 3, withHeaderRow: true }).run()}>Tabel</ToolButton>
      {onCreateComment && (
        <ToolButton
          label="Komentar pada teks terpilih"
          disabled={editor.state.selection.empty}
          onClick={() => {
            const { from, to, empty } = editor.state.selection;
            if (empty) return;
            const quotedText = editor.state.doc.textBetween(from, to, " ").slice(0, 500);
            const body = window.prompt("Tulis komentar untuk teks terpilih:");
            if (!body?.trim()) return;
            const anchorId = crypto.randomUUID();
            editor.chain().focus().setMark("comment", { anchorId }).run();
            onCreateComment({ anchorId, quotedText, body: body.trim() });
          }}
        >
          Komentar
        </ToolButton>
      )}
      <ToolButton label="Hapus format" onClick={() => editor.chain().focus().unsetAllMarks().clearNodes().run()}>Bersihkan</ToolButton>
    </>
  );
}

function TableControls({ editor }: { editor: Editor }) {
  if (!editor.isActive("table")) return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1 rounded-lg border border-teal-700/20 bg-teal-50/50 p-1 dark:border-teal-500/30 dark:bg-teal-500/10" aria-label="Kontrol tabel">
      <ToolButton label="Tambah baris di atas" onClick={() => editor.chain().focus().addRowBefore().run()}>+ Baris ↑</ToolButton>
      <ToolButton label="Tambah baris di bawah" onClick={() => editor.chain().focus().addRowAfter().run()}>+ Baris ↓</ToolButton>
      <ToolButton label="Hapus baris" onClick={() => editor.chain().focus().deleteRow().run()}>− Baris</ToolButton>
      <ToolButton label="Tambah kolom kiri" onClick={() => editor.chain().focus().addColumnBefore().run()}>+ Kolom ←</ToolButton>
      <ToolButton label="Tambah kolom kanan" onClick={() => editor.chain().focus().addColumnAfter().run()}>+ Kolom →</ToolButton>
      <ToolButton label="Hapus kolom" onClick={() => editor.chain().focus().deleteColumn().run()}>− Kolom</ToolButton>
      <ToolButton label="Toggle header row" onClick={() => editor.chain().focus().toggleHeaderRow().run()}>Header</ToolButton>
      <ToolButton label="Hapus tabel" onClick={() => editor.chain().focus().deleteTable().run()}>Hapus Tabel</ToolButton>
    </div>
  );
}

type FindingDraft = {
  finding_key: string;
  title: string;
  risk_level: string;
  cause: string;
  impact: string;
  recommendation: string;
  management_response: string;
  action_plan: string;
  pic_user_id: string;
  pic_name: string;
  target_date: string;
  sort_order: number;
  already_exists?: boolean;
};

type PicOption = { id: string; nama: string };

function FindingDraftPanel({ reportId, editor }: { reportId: string; editor: Editor }) {
  const [drafts, setDrafts] = useState<FindingDraft[]>([]);
  const [pics, setPics] = useState<PicOption[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ data: FindingDraft[] }>(`/api/laporan/${reportId}/finding-drafts`).catch(() => ({ data: [] as FindingDraft[] })),
      api<{ data: PicOption[] }>("/api/findings/pics").catch(() => ({ data: [] as PicOption[] })),
    ]).then(([draftsRes, picsRes]) => {
      if (!active) return;
      setDrafts(draftsRes.data ?? []);
      setPics(picsRes.data ?? []);
      setLoaded(true);
    });
    return () => { active = false; };
  }, [reportId]);

  function patch(index: number, next: Partial<FindingDraft>) {
    setDrafts((prev) => prev.map((draft, i) => (i === index ? { ...draft, ...next } : draft)));
  }

  async function detect() {
    if (busy) return;
    setBusy("detect");
    setWarnings([]);
    try {
      const res = await api<{ data: FindingDraft[]; warnings?: string[] }>(`/api/laporan/${reportId}/finding-drafts/detect`, {
        method: "POST",
        body: JSON.stringify({ content_json: editor.getJSON() }),
      });
      const detected = res.data ?? [];
      setDrafts((prev) => {
        const byKey = new Map(prev.map((draft) => [draft.finding_key, draft]));
        let added = 0;
        for (const draft of detected) {
          if (byKey.has(draft.finding_key)) continue;
          byKey.set(draft.finding_key, { ...draft, pic_user_id: "", pic_name: "", target_date: "" });
          added++;
        }
        if (!added) notify.info("Tidak ada temuan baru dari editor");
        return [...byKey.values()].sort((a, b) => a.sort_order - b.sort_order);
      });
      setWarnings(res.warnings ?? []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mendeteksi temuan");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (busy) return;
    setBusy("save");
    try {
      const res = await api<{ data: FindingDraft[] }>(`/api/laporan/${reportId}/finding-drafts`, {
        method: "PUT",
        body: JSON.stringify({ drafts: drafts.map((draft, index) => ({ ...draft, sort_order: index })) }),
      });
      setDrafts(res.data ?? drafts);
      notify.success("Draft temuan disimpan");
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan draft temuan");
    } finally {
      setBusy(null);
    }
  }

  function addManual() {
    setDrafts((prev) => [...prev, {
      finding_key: `fk-manual-${crypto.randomUUID().slice(0, 8)}`,
      title: "Temuan manual baru", risk_level: "", cause: "", impact: "", recommendation: "",
      management_response: "", action_plan: "", pic_user_id: "", pic_name: "", target_date: "",
      sort_order: prev.length,
    }]);
  }

  return (
    <aside className="glass-panel h-fit rounded-xl p-3 xl:sticky xl:top-16" aria-label="Panel temuan">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-800 dark:text-white">Temuan Terstruktur ({drafts.length})</h3>
        <div className="flex flex-wrap gap-1">
          <button type="button" className="btn-secondary px-2 text-xs" disabled={busy !== null} onClick={() => void detect()}>{busy === "detect" ? "Mendeteksi…" : "Deteksi dari Editor"}</button>
          <button type="button" className="btn-primary px-2 text-xs" disabled={busy !== null || !loaded} onClick={() => void save()}>{busy === "save" ? "Menyimpan…" : "Simpan Draft Temuan"}</button>
        </div>
      </div>
      {warnings.length > 0 && (
        <ul className="mt-2 list-disc rounded-lg border border-amber-200 bg-amber-50 px-4 py-2 text-[11px] text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-200">
          {warnings.map((warning) => <li key={warning}>{warning}</li>)}
        </ul>
      )}
      {drafts.length === 0 ? (
        <p className="mt-2 text-xs italic text-slate-500 dark:text-slate-400">Belum ada draft temuan. Klik “Deteksi dari Editor” atau tambah manual.</p>
      ) : (
        <div className="mt-2 space-y-2">
          {drafts.map((draft, index) => (
            <details key={draft.finding_key} className="rounded-xl border border-slate-900/10 p-2 dark:border-white/[0.1]">
              <summary className="cursor-pointer text-xs font-bold text-slate-700 dark:text-slate-200">
                {index + 1}. {draft.title || "(tanpa judul)"} {draft.risk_level ? `· ${draft.risk_level}` : "· risiko belum dipilih"}
              </summary>
              <div className="mt-2 grid gap-1.5">
                <input aria-label="Judul temuan" className="field" value={draft.title} onChange={(e) => patch(index, { title: e.target.value })} />
                <select aria-label="Risiko" className="field select-chevron" value={draft.risk_level} onChange={(e) => patch(index, { risk_level: e.target.value })}>
                  <option value="">— Pilih risiko (wajib sebelum final) —</option>
                  <option value="Tinggi">Tinggi</option>
                  <option value="Menengah">Menengah</option>
                  <option value="Rendah">Rendah</option>
                </select>
                {([
                  ["cause", "Faktor Penyebab"], ["impact", "Indikasi Risiko"], ["recommendation", "Rekomendasi"],
                  ["management_response", "Tanggapan Manajemen"], ["action_plan", "Action Plan"],
                ] as const).map(([key, label]) => (
                  <textarea key={key} aria-label={label} className="field" rows={2} placeholder={label} value={draft[key]} onChange={(e) => patch(index, { [key]: e.target.value } as Partial<FindingDraft>)} />
                ))}
                <select aria-label="PIC temuan" className="field select-chevron" value={draft.pic_user_id} onChange={(e) => {
                  const pic = pics.find((item) => item.id === e.target.value);
                  patch(index, { pic_user_id: e.target.value, pic_name: pic?.nama ?? draft.pic_name });
                }}>
                  <option value="">{draft.pic_name ? `PIC Word: ${draft.pic_name}` : "Pilih PIC…"}</option>
                  {pics.map((pic) => <option key={pic.id} value={pic.id}>{pic.nama}</option>)}
                </select>
                <input aria-label="Target tanggal" type="date" className="field" value={draft.target_date} onChange={(e) => patch(index, { target_date: e.target.value })} />
                <button type="button" className="btn-secondary justify-self-start px-2 text-xs text-red-700" onClick={() => setDrafts((prev) => prev.filter((_, i) => i !== index))}>Hapus Temuan</button>
              </div>
            </details>
          ))}
        </div>
      )}
      <button type="button" className="btn-secondary mt-2 px-2 text-xs" onClick={addManual}>+ Tambah Manual</button>
    </aside>
  );
}

export default function ReportA4Editor({ reportId, status, onCreateComment }: { reportId: string; status?: string; onCreateComment?: (input: { anchorId: string; quotedText: string; body: string }) => void }) {
  const storageKey = `ia_report_editor_${reportId}`;
  const initial = useMemo(() => readStored(storageKey), [storageKey]);
  const [initialContent] = useState<unknown>(() => initial?.contentJson ?? TEMPLATE_HTML);
  const [savedAt, setSavedAt] = useState<string | null>(initial?.updatedAt ?? null);
  const [savingStatus, setSavingStatus] = useState<"idle" | "saving" | "saved">(initial ? "saved" : "idle");
  const [wordCount, setWordCount] = useState(0);
  const [serverVersion, setServerVersion] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<"local" | "saving" | "saved" | "conflict">("local");
  const timerRef = useRef<number | undefined>(undefined);
  const timerServerRef = useRef<number | undefined>(undefined);
  const serverVersionRef = useRef<number | null>(null);
  const updateServerVersion = (value: number | null) => {
    serverVersionRef.current = value;
    setServerVersion(value);
  };

  const persist = useCallback((contentJson: unknown) => {
    const updatedAt = new Date().toISOString();
    try {
      localStorage.setItem(storageKey, JSON.stringify({ version: STORAGE_VERSION, contentJson, updatedAt }));
      setSavedAt(updatedAt);
      setSavingStatus("saved");
    } catch {
      setSavingStatus("idle");
    }
  }, [storageKey]);

  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: "Mulai menulis laporan…" }),
      CommentMark,
    ],
    content: initialContent as never,
    editorProps: {
      attributes: { class: "report-editor-content focus:outline-none" },
    },
    onUpdate: ({ editor: current }) => {
      setWordCount(countWords(current.getText()));
      setSavingStatus("saving");
      if (timerRef.current) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => persist(current.getJSON()), 800);
      if (timerServerRef.current) window.clearTimeout(timerServerRef.current);
      timerServerRef.current = window.setTimeout(() => { void saveToServer(current.getJSON()); }, 1500);
    },
  });

  useEffect(() => {
    if (editor) setWordCount(countWords(editor.getText()));
    return () => {
      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (timerServerRef.current) window.clearTimeout(timerServerRef.current);
    };
  }, [editor]);

  // Langkah 2: D1 adalah sumber utama; localStorage hanya cadangan darurat.
  useEffect(() => {
    if (!editor) return;
    let active = true;
    api<{ data: { content_json: unknown; version: number } | null; report_status: string }>(`/api/laporan/${reportId}/a4-content`)
      .then((res) => {
        if (!active) return;
        if (res.data?.content_json) {
          editor.commands.setContent(res.data.content_json as never, false);
          updateServerVersion(res.data.version);
          setSyncState("saved");
        } else {
          updateServerVersion(0);
        }
      })
      .catch(() => { if (active) updateServerVersion(null); });
    return () => { active = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, reportId]);

  async function saveToServer(contentJson: unknown) {
    const version = serverVersionRef.current;
    if (version === null) return;
    setSyncState("saving");
    try {
      const res = await api<{ data: { version: number } }>(`/api/laporan/${reportId}/a4-content`, {
        method: "PUT",
        body: JSON.stringify({ content_json: contentJson, expected_version: version }),
      });
      updateServerVersion(res.data.version);
      setSyncState("saved");
    } catch (e) {
      setSyncState("conflict");
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan ke server");
    }
  }

  async function reloadServer() {
    try {
      const res = await api<{ data: { content_json: unknown; version: number } | null }>(`/api/laporan/${reportId}/a4-content`);
      if (res.data?.content_json && editor) {
        editor.commands.setContent(res.data.content_json as never, false);
        updateServerVersion(res.data.version);
        setSyncState("saved");
      }
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal memuat versi server");
    }
  }

  function saveNow() {
    if (!editor) return;
    if (timerRef.current) window.clearTimeout(timerRef.current);
    if (timerServerRef.current) window.clearTimeout(timerServerRef.current);
    const json = editor.getJSON();
    persist(json);
    void saveToServer(json);
  }

  function resetTemplate() {
    if (!editor) return;
    if (!window.confirm("Reset ke template awal? Draft lokal saat ini akan ditimpa.")) return;
    editor.commands.setContent(TEMPLATE_HTML);
    persist(editor.getJSON());
    void saveToServer(editor.getJSON());
  }

  if (!editor) {
    return <div className="rounded-xl border border-slate-900/10 bg-surface p-6 text-sm text-slate-500">Memuat editor…</div>;
  }

  return (
    <div className="space-y-3" aria-label="Editor A4">
      <header className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-900/10 bg-surface p-3 shadow-sm dark:border-white/[0.1]">
        <div className="flex min-w-0 items-center gap-2">
          <Link to="/laporan" className="btn-secondary px-2" aria-label="Kembali ke daftar laporan">←</Link>
          <div className="min-w-0">
            <h3 className="truncate text-sm font-bold text-slate-800 dark:text-white">Buat Report</h3>
            <p className="truncate text-[11px] text-slate-500 dark:text-slate-400">
              {reportId} · {savedAt ? `tersimpan ${new Date(savedAt).toLocaleString("id-ID")}` : "belum tersimpan"}
            </p>
          </div>
          <span className={`shrink-0 rounded-full border px-2 py-0.5 text-[10px] font-bold ${status === "draft" || !status ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200" : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"}`}>
            {status === "draft" || !status ? "Draft" : status}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <span className="rounded-md border border-slate-900/10 px-2 py-1 dark:border-white/[0.1]">A4</span>
          <span>{wordCount} kata</span>
          <span className={`rounded-md px-2 py-1 ${syncState === "saved" ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-200" : syncState === "conflict" ? "bg-amber-50 text-amber-800 dark:bg-amber-500/15 dark:text-amber-200" : "bg-slate-900/[0.05] text-slate-600 dark:bg-white/[0.08] dark:text-slate-300"}`}>
            {syncState === "saved" ? "Tersimpan otomatis" : syncState === "saving" ? "Menyimpan…" : syncState === "conflict" ? "Konflik versi" : "Draft lokal"}
          </span>
        </div>
      </header>
      <div className="rounded-xl border border-slate-900/10 bg-surface p-3 shadow-sm dark:border-white/[0.1]">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <p className="text-sm font-bold text-slate-800 dark:text-white">Editor A4 (draft lokal)</p>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Langkah 1: satu pengguna · tersimpan di perangkat ini (localStorage), belum ke database.</p>
          </div>
          <div className="flex flex-wrap gap-1">
            <button type="button" className="btn-secondary px-3" onClick={saveNow}>Simpan Draft</button>
            <button type="button" className="btn-secondary px-3" onClick={() => {
              void buildDocxFromTiptap(editor?.getJSON())
                .then((blob) => saveBlob(blob, `laporan-${reportId}.docx`))
                .catch(() => notify.error("Gagal membuat file Word"));
            }}>Export Word</button>
            <button type="button" className="btn-secondary px-3 text-red-700" onClick={resetTemplate}>Reset Template</button>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-1 overflow-x-auto rounded-lg border border-slate-900/10 p-1 dark:border-white/[0.1]">
          <Toolbar editor={editor} onCreateComment={onCreateComment} />
        </div>
        <TableControls editor={editor} />
        {syncState === "conflict" && (
          <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
            Versi server berubah. Muat versi server sebelum melanjutkan.
            <button type="button" className="btn-secondary px-2" onClick={() => void reloadServer()}>Muat Versi Server</button>
          </div>
        )}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_380px]">
        <div className="overflow-x-auto rounded-xl bg-slate-100 p-2 dark:bg-white/[0.03] sm:p-4">
          <div className="mx-auto w-full max-w-[794px] rounded-md bg-white px-4 py-8 shadow-panel sm:min-h-[1123px] sm:px-16 sm:py-14">
            <EditorContent editor={editor} />
          </div>
        </div>
        <FindingDraftPanel reportId={reportId} editor={editor} />
      </div>
    </div>
  );
}
