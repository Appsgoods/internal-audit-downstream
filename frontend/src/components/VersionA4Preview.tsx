import { EditorContent, useEditor } from "@tiptap/react";
import StarterKit from "@tiptap/starter-kit";
import Table from "@tiptap/extension-table";
import TableRow from "@tiptap/extension-table-row";
import TableHeader from "@tiptap/extension-table-header";
import TableCell from "@tiptap/extension-table-cell";
import { CommentMark } from "../lib/commentMark";

/** Preview A4 read-only untuk snapshot versi lama (TipTap JSON). */
export default function VersionA4Preview({ contentJson }: { contentJson: unknown }) {
  const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] } }),
      Table.configure({ resizable: false }),
      TableRow,
      TableHeader,
      TableCell,
      CommentMark,
    ],
    content: contentJson as never,
    editable: false,
    editorProps: { attributes: { class: "report-editor-content focus:outline-none" } },
  });
  if (!editor) return <p className="p-4 text-xs text-slate-500">Memuat preview versi…</p>;
  return (
    <div className="overflow-x-auto rounded-xl bg-slate-100 p-2 dark:bg-white/[0.03] sm:p-4">
      <div className="mx-auto w-full max-w-[794px] rounded-md bg-white px-4 py-8 shadow-panel sm:min-h-[1123px] sm:px-16 sm:py-14">
        <EditorContent editor={editor} />
      </div>
    </div>
  );
}
