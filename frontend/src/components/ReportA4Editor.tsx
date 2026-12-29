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
import TipTapLink from "@tiptap/extension-link";
import TipTapImage from "@tiptap/extension-image";
import Subscript from "@tiptap/extension-subscript";
import Superscript from "@tiptap/extension-superscript";
import Highlight from "@tiptap/extension-highlight";
import TextStyle from "@tiptap/extension-text-style";
import FontFamily from "@tiptap/extension-font-family";
import FontSize from "../lib/fontSize";
import AppIcon from "./icons";
import { CommentMark } from "../lib/commentMark";
import { api, apiPublicUrl, getToken, saveBlob } from "../lib/api";
import * as Y from "yjs";
import { Awareness } from "y-protocols/awareness";
import { ySyncPlugin, ySyncPluginKey, yCursorPlugin, yUndoPlugin, yUndoPluginKey, undo as yUndo, redo as yRedo, defaultDeleteFilter, defaultProtectedNodes } from "y-prosemirror";
import { Extension } from "@tiptap/core";
import { ReportCollabProvider } from "../lib/yProvider";
import { notify } from "../lib/toast";
import { fmtDateTime } from "../lib/format";
import { buildDocxFromTiptap } from "../lib/exportDocx";

// Langkah 1: editor A4 satu pengguna. Draft disimpan di localStorage sebagai
// TipTap JSON ({ version, contentJson, updatedAt }) dan belum menyentuh D1.

const STORAGE_VERSION = 1;

const TEMPLATE_HTML = `
<!-- COVER PAGE (Halaman 1) -->
<div class="report-page" style="padding: 0; margin: 0;">
  <!-- Logo CBI Group kiri atas (30mm x 30mm) -->
  <div style="position: absolute; left: 15mm; top: 15mm; width: 30mm; height: 30mm; background: #003366; color: white; font-size: 10pt; display: flex; align-items: center; justify-content: center;">
    [Logo CBI Group]
  </div>
  <div style="margin-top: 10pt; text-align: center; font-style: italic;">
    Karya Nyata Untuk Negeri
  </div>
  <div style="margin-top: 22pt; text-align: center; font-weight: bold;">
    CITRA BORNEO UTAMA
  </div>
  <div style="margin-top: 18mm; text-align: center; text-transform: uppercase; letter-spacing: 1mm; font-size: 14pt; font-weight: bold;">
    GENERAL AUDIT
  </div>
  <div style="margin-top: 8mm; text-align: center; text-transform: uppercase; font-size: 13pt;">
    KERNEL CRUSHING PLANT
  </div>
  <div style="margin-top: 2mm; text-align: center; text-transform: uppercase; font-size: 26pt; font-weight: bold;">
    AUDIT REPORT
  </div>
  <div style="margin-top: 18mm; text-align: center; text-transform: uppercase; font-size: 11pt;">
    INTERNAL AUDIT DEPARTMENT
  </div>
  <div style="margin-top: 14mm; text-align: center; font-size: 10pt;">
    No. 005/CBU/AR-IR/X/2026
  </div>
  <div style="margin-top: 10pt; text-align: center; font-size: 10pt;">
    Tanggal Pemeriksaan : 18 Agustus - 16 Sept 2026
  </div>
  <div style="margin-top: 10pt; text-align: center; font-size: 10pt;">
    Periode Pemeriksaan : 01 Januari 2025 - 31 Jul 2026
  </div>
  <div style="margin-top: 22mm; text-align: center; text-transform: uppercase; font-size: 10pt; font-weight: bold; letter-spacing: 1mm;">
    RAHASIA
  </div>
</div>
<!-- END COVER PAGE -->

<!-- EXECUTIVE SUMMARY (Halaman 2) -->
<div class="report-page">
  <!-- Logo PT CBU kecil kanan atas (±20×20mm) -->
  <div style="position: absolute; right: 15mm; top: 10mm; width: 20mm; height: 20mm; background: #003366; color: white; font-size: 8pt; display: flex; align-items: center; justify-content: center; border-radius: 50%;">
    PT CBU
  </div>
  <div style="margin-top: 16mm; text-align: center; font-size: 12pt; font-weight: bold; letter-spacing: 1mm;">
    EXECUTIVE SUMMARY
  </div>
  <div style="margin-top: 8pt; text-align: center; font-size: 9pt;">
    Pangkalan Bun, 01 Oktober 2026
  </div>
  <!-- Memo: Kepada / Tembusan / Dari / Perihal -->
  <div style="margin-top: 8pt; font-size: 9pt;">
    <div style="font-weight: bold;">Kepada Yth,</div>
    <div style="margin-left: 8mm;">CEO PT. Citra Borneo Utama, Tbk</div>
    <div style="margin-top: 6pt; font-weight: bold;">Tembusan :</div>
    <div style="margin-left: 8mm;">- CEO CBI Group</div>
    <div style="margin-left: 8mm;">- CEO PT. Sawit Sumbermas Sarana, Tbk</div>
    <div style="margin-left: 8mm;">- GM PT CBU Tbk</div>
    <div style="margin-left: 8mm;">- FC PT CBU Tbk</div>
    <div style="margin-left: 8mm;">- Group Head Internal Audit</div>
    <div style="margin-left: 8mm;">- File</div>
    <table style="margin-top: 6pt; border-collapse: collapse; font-size: 9pt; width: 100%;">
      <tbody>
        <tr>
          <td style="width: 26mm; padding: 0.3mm 0; vertical-align: top;">Dari</td>
          <td style="width: 4mm; padding: 0.3mm 0; vertical-align: top;">:</td>
          <td style="padding: 0.3mm 0; vertical-align: top;">Head of Internal Audit PT CBU Tbk</td>
        </tr>
        <tr>
          <td style="padding: 0.3mm 0; vertical-align: top;">Perihal</td>
          <td style="padding: 0.3mm 0; vertical-align: top;">:</td>
          <td style="padding: 0.3mm 0; vertical-align: top;">Executive Summary - Audit Report No. 005/CBU/AR-IR/X/2026 PT Citra Borneo Utama, Tbk</td>
        </tr>
      </tbody>
    </table>
  </div>
  <div style="margin-top: 8pt; font-size: 9pt; text-align: justify;">
    Dengan hormat,
  </div>
  <div style="margin-top: 4pt; font-size: 9pt; text-align: justify; line-height: 1.5;">
    Kami telah melakukan pemeriksaan kinerja dan produktivitas Kernel Crushing Plant (KCP) periode 01 Januari 2025 – 31 Juli 2026. Pemeriksaan meliputi evaluasi dokumen, pengamatan lapangan, permintaan keterangan kepada pejabat terkait, serta berbagai pendekatan lain yang sistematis dan teratur yang kami pandang perlu untuk mengevaluasi data dan pengembangan informasi.
  </div>
  <div style="margin-top: 6pt; font-size: 9pt; text-align: justify; line-height: 1.5;">
    Berdasarkan hasil pemeriksaan, terdapat beberapa permasalahan yang perlu ditindaklanjuti dan perlu menjadi perhatian semua pihak yaitu:
  </div>
  <!-- Tabel ringkasan: No 8% | RINGKASAN 92% -->
  <table class="report-table" style="width: 100%; border-collapse: collapse; margin-top: 6pt; font-size: 8.5pt; table-layout: fixed;">
    <thead>
      <tr>
        <th style="width: 8%; border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; font-weight: bold; background: #F2F2F2;">No</th>
        <th style="width: 92%; border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; font-weight: bold; background: #F2F2F2;">RINGKASAN</th>
      </tr>
    </thead>
    <tbody>
      <tr>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; vertical-align: top;">1</td>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: justify; vertical-align: top;">
          <div style="font-weight: bold; margin-bottom: 1.2mm;">Kapasitas Olah KCP Periode Januari 2025 s.d. Juli 2026 Sebesar 301 MT/Hari atau 75% Dari Targetnya 400 MT/Hari (Indikasi Risiko : Tinggi)</div>
          <div>Kapasitas olah KCP belum mencapai target karena keterbatasan pasokan bahan baku dan gangguan operasional lini produksi.</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Faktor Penyebab :</div>
          <div style="margin-left: 6mm;">• Keterbatasan pasokan bahan baku TBS</div>
          <div style="margin-left: 6mm;">• Gangguan operasional lini produksi</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Indikasi Risiko :</div>
          <div style="margin-left: 6mm;">• Tinggi</div>
        </td>
      </tr>
      <tr>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; vertical-align: top;">2</td>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: justify; vertical-align: top;">
          <div style="font-weight: bold; margin-bottom: 1.2mm;">Adanya kerusakan Gearbox pada periode Januari s.d. Agustus 2025 yang memerlukan ganti bagian major (Indikasi Risiko : Tinggi)</div>
          <div>Kerusakan Gearbox memerlukan penggantian bagian major yang berdampak pada waktu henti produksi.</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Faktor Penyebab :</div>
          <div style="margin-left: 6mm;">• Belum ditetapkannya minimum stok dan re-order point sparepart</div>
          <div style="margin-left: 6mm;">• Pemeriksaan kondisi gearbox belum terjadwal</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Indikasi Risiko :</div>
          <div style="margin-left: 6mm;">• Tinggi</div>
        </td>
      </tr>
      <tr>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; vertical-align: top;">3</td>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: justify; vertical-align: top;">
          <div style="font-weight: bold; margin-bottom: 1.2mm;">Penerapan half-line menurunkan kapasitas produksi KCP (Indikasi Risiko : Sedang)</div>
          <div>Penerapan half-line pada lini produksi menurunkan kapasitas produksi KCP.</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Faktor Penyebab :</div>
          <div style="margin-left: 6mm;">• Keterbatasan peralatan pendukung lini produksi</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Indikasi Risiko :</div>
          <div style="margin-left: 6mm;">• Sedang</div>
        </td>
      </tr>
      <tr>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; vertical-align: top;">4</td>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: justify; vertical-align: top;">
          <div style="font-weight: bold; margin-bottom: 1.2mm;">Kenaikan harga CPKO berdampak pada kenaikan biaya operasional KCP (Indikasi Risiko : Tinggi)</div>
          <div>Fluktuasi harga pasar CPKO mempengaruhi biaya operasional KCP.</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Faktor Penyebab :</div>
          <div style="margin-left: 6mm;">• Fluktuasi harga pasar CPKO</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Indikasi Risiko :</div>
          <div style="margin-left: 6mm;">• Tinggi</div>
        </td>
      </tr>
      <tr>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: center; vertical-align: top;">5</td>
        <td style="border: 0.5pt solid #000; padding: 1.2mm 1.5mm; text-align: justify; vertical-align: top;">
          <div style="font-weight: bold; margin-bottom: 1.2mm;">Tim Maintenance dan Tim Produksi belum menetapkan minimum stok dan re-order point sparepart (Indikasi Risiko : Sedang)</div>
          <div>Belum ditetapkannya minimum stok dan re-order point sparepart berpotensi menimbulkan kerusakan lebih lanjut.</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Faktor Penyebab :</div>
          <div style="margin-left: 6mm;">• Belum tersedianya prosedur pengadaan sparepart yang tegas</div>
          <div style="font-weight: bold; margin-top: 1.5mm;">Indikasi Risiko :</div>
          <div style="margin-left: 6mm;">• Sedang</div>
        </td>
      </tr>
    </tbody>
  </table>
  <div style="margin-top: 8pt; font-size: 9pt; text-align: justify; line-height: 1.5;">
    Demikian Executive Summary ini kami sampaikan. Atas perhatian dan kerja sama Bapak/Ibu, kami ucapkan terima kasih.
  </div>
  <!-- Best Regards + area TTD 3-4 cm, rata kanan -->
  <div style="margin-top: 10pt; text-align: right; font-size: 9pt;">
    Best Regards,
  </div>
  <div style="margin-top: 4pt; text-align: right;">
    <div style="height: 30mm; width: 70mm; border: 0.5pt dashed #9ca3af; margin-left: auto;"></div>
  </div>
  <div style="margin-top: 4pt; text-align: right; font-size: 9pt;">
    <div style="font-weight: bold; text-decoration: underline;">Trisnawan Partogi</div>
  </div>
  <div style="margin-top: 2pt; text-align: right; font-size: 9pt;">
    Head of Internal Audit
  </div>
  <div style="margin-top: 2pt; text-align: right; font-size: 9pt;">
    PT CBU Tbk
  </div>
</div>
<!-- END EXECUTIVE SUMMARY -->

<!-- SECTION A-F: Audit Report Detail (Halaman 3+) -->
<!-- 6.1 Header halaman pertama Detail -->
<!-- Logo PT CBU kecil di kanan atas -->
<!-- AUDIT REPORT ← 11pt bold uppercase, underline -->
<!-- PT CITRA BORNEO UTAMA, TBK ← 11pt bold uppercase -->
<!-- GENERAL AUDIT KCP PLANT ← 10pt bold uppercase -->
<!-- No. AR : 005/CBU/AR-IA/X/2026 ← 9pt, 2 kolom: label | value -->
<!-- Tim Pemeriksa : Penanggung Jawab : Trisnawan -->
<!-- Team Leader : Handrofo -->
<!-- Anggota : Hendrik Simbolon -->
<!-- : Anniy Nurin Najma -->
<!-- : Yuda Tri Utomo -->
<!-- Tanggal Pemeriksaan : 18 Agustus s/d 16 September 2026 -->
<!-- Periode Pemeriksaan : 01 Januari 2025 s/d 31 Juli 2026 -->

<!-- text -->
<!-- - Layout 2 kolom: label kiri 38mm, colon 4mm, value kanan -->
<!-- - Tim Pemeriksa multi-baris: Anggota pakai indentasi 6mm pada baris ke-2 dst -->
<!-- - Setelah metadata → langsung ke section A -->

<!-- 6.2 Struktur section A-F -->
<!-- A. DASAR PEMERIKSAAN ← 11pt bold underline uppercase -->
<!-- Surat tugas Internal Audit Head No.005/CBU/ST-IA/VII/2026 ← 9pt regular -->
<!-- atau dalam list: -->
<!-- Surat Tugas No. ... -->
<!-- ... -->

<!-- B. SCOPE PEMERIKSAAN ← 11pt bold underline uppercase -->
<!-- Scope pemeriksaan sebagai berikut: -->
<!-- ┌────┬────────────────────────────────────────────────┐ -->
<!-- │ No │ Scope Pemeriksaan │ ← tabel 2 kolom -->
<!-- ├────┼────────────────────────────────────────────────┤ -->
<!-- │ 1 │ Perencanaan Produksi KCP Plant │ -->
<!-- │ 2 │ Proses Produksi KCP Plant │ -->
<!-- │ 4 │ Cost Produksi │ -->
<!-- │ 5 │ Pengawasan Kualitas Produksi │ -->
<!-- │ 6 │ Pelaporan Hasil Produksi │ -->
<!-- └────┴────────────────────────────────────────────────┘ -->

<!-- C. TUJUAN PEMERIKSAAN ← 11pt bold underline uppercase -->
<!-- Mengevaluasi pencapaian target yang telah ditetapkan ← bullet dengan dash "-" -->
<!-- Manajemen. -->
<!-- Mengevaluasi kelayakan sistem, prosedur, data dan laporan serta memberikan rekomendasi perbaikan... -->
<!-- Menilai dan menjaga aset perusahaan. -->
<!-- Memberikan kesesuaian dengan kebijakan, prosedur, hukum dan aturan lainnya. -->
<!-- Meningkatkan efisiensi operasional perusahaan. -->
<!-- Memeriksa kesesuaian transaksi terhadap aturan yang ditetapkan perusahaan. -->

<!-- D. TEKNIK PEMERIKSAAN ← 11pt bold underline uppercase -->
<!-- Analisa Data -->
<!-- Melakukan interview dengan pejabat terkait -->
<!-- Pendekatan lain sistematis dan teratur -->

<!-- E. LATAR BELAKANG ← 11pt bold underline uppercase -->
<!-- Kernel Crushing Plant (KCP) PT. Citra Borneo Utama, Tbk ← paragraf 9pt justified -->
<!-- (PT CBU) adalah Plant yang mengolah Palm Kernel (PK) menjadi Crude Palm Kernel Oil (CPKO) serta memiliki -->
<!-- by product yaitu Palm Kernel Expeller (PKE).... -->
<!-- [opsional] tabel data produksi baseline: -->
<!-- ┌─────────┬────┬──────┬────────┬───────────┐ -->
<!-- │ Periode │ PK │ Jam │ Hari │ Kapasitas │ -->
<!-- │ │Feed│ Olah│ Olah │ Aktual │ -->
<!-- └─────────┴────┴──────┴────────┴───────────┘ -->
<!-- Sumber data : Daily Production dan COGS KCP Plant -->

<!-- F. HASIL PEMERIKSAAN ← 11pt bold underline uppercase -->
<!-- Overview ← 9.5pt bold (bukan underline) -->
<!-- Dari hasil review produksi dan biaya diketahui ← paragraf 9pt justified -->
<!-- bahwa realisasi produksi CPKO tahun 2025 -->
<!-- mencapai 49,56% dari budget 58.480 ton dan todate -->
<!-- Juli 2026 mencapai 59,33% dengan rincian berikut: -->

<!-- [TABLE: Budget vs Aktual multi-header] -->
<!-- ┌──────────┬─────┬──────────────────────────────┐ -->
<!-- │ Parameter│ UoM │ Januari - Desember 2025 │ -->
<!-- │ │ │ Aktual │ Budget │ % Pencapaian│ ← sub-header -->
<!-- │ │ │ │ │ │ -->
<!-- ├──────────┼─────┼──────────────────────────────┤ -->
<!-- │ PK Olah │ MT │ 68.891 │ 136.000│ 50,66% │ -->
<!-- │ CPKO Prod│ MT │ 28.983 │ 58.480 │ 49,56% │ -->
<!-- │ Yield CPKO│ % │ 42,24% │ 43,00% │ -0,76% │ -->
<!-- │ PKE Prod │ MT │ 37.098 │ 72.080 │ 51,47% │ -->
<!-- │ ... │ ... │ ... │ ... │ ... │ -->
<!-- └──────────┴─────┴──────────────────────────────┘ -->
<!-- Sumber data : Daily Production dan COGS KCP Plant -->

<!-- Dari hasil pemeriksaan biaya dan operasional, ← paragraf transisi -->
<!-- ditemukan terdapat beberapa hal yang perlu -->
<!-- menjadi perhatian dari manajemen yang dibahas -->
<!-- pada berikut ini: -->

<!-- Kapasitas Olah KCP Periode Januari 2025 s.d Juli 2026 Sebesar 301 MT/Hari atau 75% Dari -->
<!-- Targetnya Budget 400 MT/Hari (Indikasi Risiko : Tinggi) -->
<!-- Berdasarkan hasil pemeriksaan terhadap data --> -->
<!-- produksi periode tahun 2025 sampai dengan Juli -->
<!-- 2026, diketahui bahwa realisasi kapasitas -->
<!-- produksi Kernel Crushing Plant (KCP) belum -->
<!-- mencapai target yang ditetapkan sebesar 400 -->
<!-- MT/hari secara konsisten. -->

<!-- [TABLE data per bulan — dari findings.detail_tables] -->
<!-- ┌─────────┬─────────┬──────────┬────────────┬──────────────┐ -->
<!-- │ Periode │ PK Feed │ Jam Olah │ Hari Olah │ Kap Aktual │ -->
<!-- │ │ (MT) │ (Jam/Hari)│ (Hari) │ (MT/Hari) │ -->
<!-- │ (a) │ (b) │ (c) │ (d) │ (e) │ -->
<!-- ├─────────┼─────────┼──────────┼────────────┼──────────────┤ -->
<!-- │ Jan-25 │ 4.368,07│ 707 │ 29 │ 148 │ -->
<!-- │ Feb-25 │ 3.057,33│ 499 │ 21 │ 147 │ -->
<!-- │ ... │ ... │ ... │ ... │ ... │ -->
<!-- │ Total │ 68.611 │ 6.251 │ 261 │ 263 │ -->
<!-- └─────────┴─────────┴──────────┴────────────┴──────────────┘ -->
<!-- Sumber Data : Daily Report Production KCP Plant -->

<!-- text -->

<!-- ### 6.4 Tabel multi-header (rowspan/colspan) -->
<!-- Contoh Budget vs Aktual: -->
<!-- ┌─────────┬─────────┬──────────┬────────────┬──────────────┐ -->
<!-- │ Periode │ PK Feed │ Jam Olah │ Hari Olah │ Kap Aktual │ -->
<!-- │ │ (MT) │ (Jam/Hari)│ (Hari) │ (MT/Hari) │ -->
<!-- │ (a) │ (b) │ (c) │ (d) │ (e) │ -->
<!-- ├─────────┼─────────┼──────────┼────────────┼──────────────┤ -->
<!-- │ Jan-25 │ 4.368,07│ 707 │ 29 │ 148 │ -->
<!-- │ Feb-25 │ 3.057,33│ 499 │ 21 │ 147 │ -->
<!-- │ ... │ ... │ ... │ ... │ ... │ -->
<!-- │ Total │ 68.611 │ 6.251 │ 261 │ 263 │ -->
<!-- └─────────┴─────────┴──────────┴────────────┴──────────────┘ -->
<!-- Sumber Data : Daily Report Production KCP Plant -->

<!-- text -->
<div class="report-doc">
  <!-- Setiap halaman wrapper -->
  <div class="report-page">
    <placeholder />
  </div>
</div>
`;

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

function countChars(text: string): number {
  const trimmed = text.trim();
  return trimmed ? trimmed.length : 0;
}

function ToolButton({ onClick, active, disabled, label, title, children }: {
  onClick: () => void;
  active?: boolean;
  disabled?: boolean;
  label: string;
  title?: string;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={title ?? label}
      style={active ? { backgroundColor: "var(--brand)" } : undefined}
      aria-pressed={active}
      disabled={disabled}
      onClick={onClick}
      className={`min-h-[36px] shrink-0 rounded-lg px-2 text-xs font-bold transition-colors ${
        active
          ? "text-white"
          : "bg-slate-900/[0.05] text-slate-700 hover:bg-slate-900/[0.1] dark:bg-white/[0.08] dark:text-slate-200 dark:hover:bg-white/[0.14]"
      } disabled:opacity-40`}
    >
      {children}
    </button>
  );
}

function initialsOf(nama: string): string {
  return nama.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join("").toUpperCase() || "?";
}

function AlignGlyph({ align }: { align: "left" | "center" | "right" | "justify" }) {
  const d = align === "left"
    ? "M3 6h18M3 12h18M3 18h11"
    : align === "center"
      ? "M6 6h12M3 12h18M8 18h8"
      : align === "right"
        ? "M3 6h18M3 12h18M13 18h8"
        : "M3 6h18M3 12h18M3 18h18";
  return (
    <svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

function Toolbar({ editor, onCreateComment, onExportWord, onResetTemplate, onFullscreen }: {
  editor: Editor;
  onCreateComment?: (input: { anchorId: string; quotedText: string; body: string; onCommentSaved?: () => void }) => void;
  onExportWord?: () => void;
  onResetTemplate?: () => void;
  onFullscreen?: () => void;
}) {
  const headingLevel = ([1, 2, 3] as const).find((level) => editor.isActive("heading", { level }));
  const blockValue = headingLevel ? `h${headingLevel}` : "paragraph";
  const divider = <span aria-hidden="true" className="mx-1 h-6 w-px shrink-0 bg-slate-200 dark:bg-white/10" />;
  const yUndoState = (() => { try { return yUndoPluginKey.getState(editor.state) as { undoManager?: { canUndo?: () => boolean; canRedo?: () => boolean } } | undefined; } catch { return undefined; } })();
  const canYUndo = yUndoState?.undoManager?.canUndo ? yUndoState.undoManager.canUndo() : false;
  const canYRedo = yUndoState?.undoManager?.canRedo ? yUndoState.undoManager.canRedo() : false;
  const [isFullscreen, setIsFullscreen] = useState(false);

  const toggleFullscreen = () => {
    const next = !isFullscreen;
    setIsFullscreen(next);
    if (next) {
      const viewDom = editor.view.dom;
      viewDom.style.position = "fixed";
      viewDom.style.top = "0";
      viewDom.style.left = "0";
      viewDom.style.width = "100%";
      viewDom.style.height = "100%";
      viewDom.style.zIndex = "9999";
      document.body.style.overflow = "hidden";
    } else {
      const viewDom = editor.view.dom;
      viewDom.style.position = "";
      viewDom.style.top = "";
      viewDom.style.left = "";
      viewDom.style.width = "";
      viewDom.style.height = "";
      viewDom.style.zIndex = "";
      document.body.style.overflow = "";
    }
    onFullscreen?.();
  };
  
  return (
    <>
      <ToolButton label="Undo" disabled={!canYUndo} onClick={() => { yUndo(editor.state); editor.view.focus(); }}>{"\u21B6"}</ToolButton>
      <ToolButton label="Redo" disabled={!canYRedo} onClick={() => { yRedo(editor.state); editor.view.focus(); }}>{"\u21B7"}</ToolButton>
      <div className="flex items-center gap-1">
        <select
          aria-label="Font family"
          className="field min-h-[30px] w-[130px] shrink-0 !py-1 text-xs"
          onChange={(e) => {
            const fontFamily = e.target.value;
            editor.chain().focus().setFontFamily(fontFamily).run();
          }}
        >
          <option value="Times New Roman">Times New Roman</option>
          <option value="Arial">Arial</option>
          <option value="Aptos">Aptos</option>
          <option value="Segoe UI">Segoe UI</option>
          <option value="Tahoma">Tahoma</option>
          <option value="Arial Black">Arial Black</option>
        </select>
        <select
          aria-label="Font size"
          className="field min-h-[30px] w-[80px] shrink-0 !py-1 text-xs"
          onChange={(e) => {
            const fontSize = e.target.value;
            editor.chain().focus().setFontSize({ fontSize: fontSize.replace("pt", "") }).run();
          }}
        >
          <option value="8pt">8pt</option>
          <option value="9pt">9pt</option>
          <option value="10pt">10pt</option>
          <option value="11pt">11pt</option>
          <option value="12pt">12pt</option>
          <option value="14pt">14pt</option>
          <option value="16pt">16pt</option>
          <option value="18pt">18pt</option>
          <option value="20pt">20pt</option>
          <option value="22pt">22pt</option>
        </select>
      </div>
      <div className="flex items-center gap-2">
        <ToolButton label="Bold" active={editor.isActive("bold")} onClick={() => editor.chain().focus().toggleBold().run()}><span className="font-black">B</span></ToolButton>
        <ToolButton label="Italic" active={editor.isActive("italic")} onClick={() => editor.chain().focus().toggleItalic().run()}><span className="italic">I</span></ToolButton>
        <ToolButton label="Underline" active={editor.isActive("underline")} onClick={() => editor.chain().focus().toggleUnderline().run()}><span className="underline">U</span></ToolButton>
        <ToolButton label="Strike" active={editor.isActive("strike")} onClick={() => editor.chain().focus().toggleStrike().run()}><span className="strikethrough">S</span></ToolButton>
      </div>
      {divider}
      <ToolButton label="Bullet list" active={editor.isActive("bulletList")} onClick={() => editor.chain().focus().toggleBulletList().run()}><span aria-hidden="true">{"\u2022\u2261"}</span></ToolButton>
      <ToolButton label="Numbered list" active={editor.isActive("orderedList")} onClick={() => editor.chain().focus().toggleOrderedList().run()}><span aria-hidden="true">1{"\u2261"}</span></ToolButton>
      {divider}
      {(["left", "center", "right", "justify"] as const).map((align) => (
        <ToolButton key={align} label={`Rata ${align === "left" ? "kiri" : align === "center" ? "tengah" : align === "right" ? "kanan" : "rata kiri-kanan"}`} active={editor.isActive({ textAlign: align })} onClick={() => editor.chain().focus().setTextAlign(align).run()}>
          <AlignGlyph align={align} />
        </ToolButton>
      ))}
      {divider}
      <ToolButton label="Highlight" active={editor.isActive("highlight")} onClick={() => editor.chain().focus().toggleHighlight().run()}><span className="bg-slate-200 dark:bg-white/10 h-2 w-2 rounded">{/* Warna highlight */}</span></ToolButton>
      {divider}
      <ToolButton label="Subscript" active={editor.isActive("subscript")} onClick={() => editor.chain().focus().toggleSubscript().run()}><span aria-hidden="true">⁺</span></ToolButton>
      {divider}
      <ToolButton label="Superscript" active={editor.isActive("superscript")} onClick={() => editor.chain().focus().toggleSuperscript().run()}><span aria-hidden="true">⁺</span></ToolButton>
      {divider}
      <ToolButton label="Horiz. rule" onClick={() => editor.chain().focus().setHorizontalRule().run()}><span aria-hidden="true">{"─"}</span> HR</ToolButton>
      {divider}
      <ToolButton label="Sisipkan tautan" active={editor.isActive("link")} onClick={() => {
        const current = editor.getAttributes("link").href as string | undefined;
        const url = window.prompt("URL tautan (kosongkan untuk melepas tautan):", current ?? "");
        if (url === null) return;
        if (!url.trim()) { editor.chain().focus().unsetLink().run(); return; }
        const href = /^(https?:|mailto:)/i.test(url.trim()) ? url.trim() : `https://${url.trim()}`;
        if (editor.state.selection.empty) editor.chain().focus().insertContent(`<a href="${href}">${href}</a>`).run();
        else editor.chain().focus().extendMarkRange("link").setLink({ href }).run();
      }}
      >
        <AppIcon name="link" className="h-4 w-4" />
      </ToolButton>
      <ToolButton
        label="Sisipkan gambar dari URL"
        onClick={() => {
          const url = window.prompt("URL gambar (https://…):");
          if (url?.trim()) editor.chain().focus().setImage({ src: url.trim() }).run();
        }}
      >
        <AppIcon name="image" className="h-4 w-4" />
      </ToolButton>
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
      {onExportWord && <ToolButton label="Export .docx" onClick={onExportWord}>Export .docx</ToolButton>}
      {onResetTemplate && <ToolButton label="Reset ke template awal" onClick={onResetTemplate}>Reset Template</ToolButton>}
      <ToolButton
        label="Fullscreen"
        title={isFullscreen ? "Keluar fullscreen" : "Masuk fullscreen"}
        active={isFullscreen}
        onClick={toggleFullscreen}
      >
        {isFullscreen ? "\u25d4" : "\u25c6"}
      </ToolButton>
      <ToolButton label="Hapus format" onClick={() => { if (!window.confirm("Bersihkan akan menghapus semua format (teks menebal, daftar, tabel, dan elemen non-teks)? Konten teks tetap ada.")) return; editor.chain().focus().unsetAllMarks().clearNodes().run(); }}>Bersihkan</ToolButton>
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

const YSyncExtension = Extension.create({
  name: "ySync",
  addOptions() { return { fragment: null as unknown as Y.XmlFragment }; },
  addProseMirrorPlugins() { return [ySyncPlugin(this.options.fragment)]; },
});
const YCursorExtension = Extension.create({
  name: "yCursor",
  addOptions() { return { awareness: null as unknown as Awareness }; },
  addProseMirrorPlugins() { return [yCursorPlugin(this.options.awareness)]; },
});
const YUndoExtension = Extension.create({
  name: "yUndo",
  addOptions() { return { undoManager: null as unknown as Y.UndoManager }; },
  // UndoManager dibuat eksplisit per editor: init plugin undo tidak boleh
  // bergantung pada urutan plugin sinkronisasi (ystate.type bisa undefined
  // bila plugin undo ter-init lebih dulu oleh ExtensionManager TipTap).
  addProseMirrorPlugins() { return [yUndoPlugin({ undoManager: this.options.undoManager })]; },
});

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
  kategori: string;
  target_date: string;
  sort_order: number;
  already_exists?: boolean;
};

type PicOption = { id: string; nama: string };

import { applyDraftToDocJson, removeBlockFromDocJson } from "../lib/findingDocSync";
import { mergeDetectedDrafts } from "../lib/findingDraftMerge";

export function FindingDraftPanel({ reportId, editor, readOnly, onDraftsChanged }: { reportId: string; editor: Editor; readOnly?: boolean; onDraftsChanged?: () => void }) {
  const [drafts, setDrafts] = useState<FindingDraft[]>([]);
  const [pics, setPics] = useState<PicOption[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [loaded, setLoaded] = useState(false);
  const draftsRef = useRef<FindingDraft[]>([]);
  const writeTimersRef = useRef<Map<number, number>>(new Map());
  useEffect(() => { draftsRef.current = drafts; }, [drafts]);
  useEffect(() => {
    const timers = writeTimersRef.current;
    return () => { for (const t of timers.values()) window.clearTimeout(t); timers.clear(); };
  }, []);

  function syncDraftToDoc(index: number) {
    if (readOnly) return;
    const draft = draftsRef.current[index];
    if (!draft) return;
    const next = applyDraftToDocJson(editor.getJSON(), draft, index);
    if (next) editor.commands.setContent(next as never, true);
  }

  function scheduleWriteBack(index: number) {
    if (readOnly) return;
    const timers = writeTimersRef.current;
    const prev = timers.get(index);
    if (prev) window.clearTimeout(prev);
    timers.set(index, window.setTimeout(() => {
      timers.delete(index);
      syncDraftToDoc(index);
    }, 800));
  }

  function removeDraft(index: number) {
    if (readOnly) return;
    const timers = writeTimersRef.current;
    for (const t of timers.values()) window.clearTimeout(t);
    timers.clear();
    const next = removeBlockFromDocJson(editor.getJSON(), index);
    editor.commands.setContent(next as never, true);
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api<{ data: FindingDraft[] }>(`/api/laporan/${reportId}/finding-drafts`).catch(() => ({ data: [] as FindingDraft[] })),
      api<{ data: PicOption[] }>("/api/findings/pics").catch(() => ({ data: [] as PicOption[] })),
    ]).then(([draftsRes, picsRes]) => {
      if (!active) return;
      setDrafts((draftsRes.data ?? []).map((d) => ({ ...d, kategori: d.kategori ?? "" })));
      setPics(picsRes.data ?? []);
      setLoaded(true);
    });
    return () => { active = false; };
  }, [reportId]);

  function patch(index: number, next: Partial<FindingDraft>) {
    if (readOnly) return;
    setDrafts((prev) => prev.map((draft, i) => (i === index ? { ...draft, ...next } : draft)));
    scheduleWriteBack(index);
  }

  function resolvePicId(name?: string): string {
    const n = String(name ?? "").trim().toLowerCase();
    if (!n) return "";
    return pics.find((pic) => pic.nama.trim().toLowerCase() === n)?.id || "";
  }

  // Gabung hasil deteksi dokumen ke state panel: field dari dokumen menang,
  // nilai panel dipertahankan bila dokumen kosong untuk field itu. Draft
  // manual dicocokkan lewat posisi blok sehingga tidak terduplikasi.
  function mergeDetected(detected: FindingDraft[]): number {
    const result = mergeDetectedDrafts(draftsRef.current, detected, resolvePicId);
    draftsRef.current = result.drafts;
    setDrafts(result.drafts);
    return result.additions;
  }

  // Auto-deteksi: perubahan dokumen (ketikan di editor) menyegarkan panel
  // tanpa klik manual, dengan jeda agar tidak bertabrakan dengan write-back panel.
  useEffect(() => {
    if (readOnly) return;
    let cancelled = false;
    let timer = 0;
    const run = async () => {
      try {
        const res = await api<{ data: FindingDraft[] }>(`/api/laporan/${reportId}/finding-drafts/detect`, {
          method: "POST",
          body: JSON.stringify({ content_json: editor.getJSON() }),
        });
        if (cancelled) return;
        const detected = res.data ?? [];
        if (detected.length) {
          mergeDetected(detected);
          onDraftsChanged?.();
        }
      } catch { /* deteksi otomatis bersifat informatif */ }
    };
    const onUpdate = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => void run(), 1500);
    };
    editor.on("update", onUpdate);
    return () => { cancelled = true; window.clearTimeout(timer); editor.off("update", onUpdate); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, readOnly, pics, reportId]);

  async function detect() {
    if (busy || readOnly) return;
    setBusy("detect");
    setWarnings([]);
    try {
      const res = await api<{ data: FindingDraft[]; warnings?: string[] }>(`/api/laporan/${reportId}/finding-drafts/detect`, {
        method: "POST",
        body: JSON.stringify({ content_json: editor.getJSON() }),
      });
      const detected = res.data ?? [];
      const added = mergeDetected(detected);
      if (!detected.length) notify.info("Tidak ada temuan terbaca dari isi editor saat ini");
      else if (!added) notify.info("Draft temuan disegarkan dari isi editor");
      if (detected.length) onDraftsChanged?.();
      setWarnings(res.warnings ?? []);
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal mendeteksi temuan");
    } finally {
      setBusy(null);
    }
  }

  async function save() {
    if (busy || readOnly) return;
    for (const t of writeTimersRef.current.values()) window.clearTimeout(t);
    writeTimersRef.current.clear();
    draftsRef.current.forEach((_, i) => syncDraftToDoc(i));
    setBusy("save");
    try {
      const res = await api<{ data: FindingDraft[] }>(`/api/laporan/${reportId}/finding-drafts`, {
        method: "PUT",
        body: JSON.stringify({ drafts: drafts.map((draft, index) => ({ ...draft, sort_order: index })) }),
      });
      setDrafts(res.data ?? drafts);
      notify.success("Draft temuan disimpan");
      onDraftsChanged?.();
    } catch (e) {
      notify.error(e instanceof Error ? e.message : "Gagal menyimpan draft temuan");
    } finally {
      setBusy(null);
    }
  }

  function addManual() {
    if (readOnly) return;
    scheduleWriteBack(drafts.length);
    setDrafts((prev) => [...prev, {
      finding_key: `fk-manual-${crypto.randomUUID().slice(0, 8)}`,
      title: "Temuan manual baru", risk_level: "", cause: "", impact: "", recommendation: "",
      management_response: "", action_plan: "", pic_user_id: "", pic_name: "", target_date: "", kategori: "",
      sort_order: prev.length,
    }]);
  }

  return (
    <aside className="glass-panel h-fit rounded-xl p-3" aria-label="Panel temuan">
      <fieldset disabled={readOnly} className="m-0 min-w-0 border-0 p-0">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-bold text-slate-800 dark:text-white">Draft Temuan dari Editor ({drafts.length})</h3>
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
              <summary className="cursor-pointer">
                <span className="flex flex-wrap items-center justify-between gap-2 border-l-[3px] pl-2.5" style={{ borderColor: "var(--brand)" }}>
                  <span className="text-sm font-bold text-slate-800 dark:text-slate-100">Temuan {index + 1}</span>
                  {draft.risk_level ? (
                    <span className={`rounded-full border px-2 py-0.5 text-[10px] font-bold ${draft.risk_level === "Tinggi" ? "border-red-200 bg-red-50 text-red-700 dark:border-red-500/40 dark:bg-red-500/15 dark:text-red-200" : draft.risk_level === "Menengah" ? "border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-500/40 dark:bg-blue-500/15 dark:text-blue-200" : "border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"}`}>
                      {draft.risk_level === "Tinggi" ? "Risiko Tinggi" : draft.risk_level === "Menengah" ? "Risiko Menengah" : "Risiko Rendah"}
                    </span>
                  ) : (
                    <span className="rounded-full border border-amber-200 bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">Risiko belum dipilih</span>
                  )}
                </span>
                <span className="mt-1 block pl-3 text-xs font-semibold text-slate-600 dark:text-slate-300">{draft.title || "(tanpa judul)"}</span>
                <span className="mt-2 grid gap-1 pl-3 text-xs">
                  <span className="flex items-center justify-between gap-2">
                    <span className="text-slate-500 dark:text-slate-400">Kategori</span>
                    {draft.kategori?.trim()
                      ? <span className="font-semibold text-slate-700 dark:text-slate-200">{draft.kategori}</span>
                      : <span className="text-slate-400">—</span>}
                  </span>
                  {draft.pic_name && (
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">PIC</span>
                      <span className="flex items-center gap-1.5 font-semibold text-slate-700 dark:text-slate-200">
                        <span aria-hidden="true" className="flex h-6 w-6 items-center justify-center rounded-full text-[9px] font-bold text-white" style={{ backgroundColor: "var(--brand)" }}>{initialsOf(draft.pic_name)}</span>
                        {draft.pic_name}
                      </span>
                    </span>
                  )}
                  {draft.target_date && (
                    <span className="flex items-center justify-between gap-2">
                      <span className="text-slate-500 dark:text-slate-400">Target Selesai</span>
                      <span className="font-semibold text-slate-700 dark:text-slate-200">
                        {draft.target_date}
                        {(() => { const days = Math.ceil((Date.parse(draft.target_date) - Date.now()) / 86400000); return Number.isNaN(days) ? null : <span className="ml-2 font-bold text-red-600 dark:text-red-300">{days < 0 ? `Terlambat ${-days} hari` : `${days} hari lagi`}</span>; })()}
                      </span>
                    </span>
                  )}
                </span>
              </summary>
              <div className="mt-2 grid gap-1.5">
                <input aria-label="Judul temuan" className="field" value={draft.title} onChange={(e) => patch(index, { title: e.target.value })} />
                <input aria-label="Kategori temuan" className="field" placeholder="Kategori (mis. Operasional — Gudang)" value={draft.kategori ?? ""} onChange={(e) => patch(index, { kategori: e.target.value })} />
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
                <button type="button" className="btn-secondary justify-self-start px-2 text-xs text-red-700" onClick={() => { if (!window.confirm(`Hapus Temuan ${index + 1} dari panel dan dokumen?`)) return; removeDraft(index); }}>Hapus Temuan</button>
              </div>
            </details>
          ))}
        </div>
      )}
      <button type="button" className="btn-secondary mt-2 px-2 text-xs" onClick={addManual}>+ Tambah Manual</button>
      </fieldset>
    </aside>
  );
}

export default function ReportA4Editor({ reportId, status, reportTitle, collaborators, onFinalize, finalizeBusy, finalizeReadiness, onEditorReady, collabUser, editable, realtimeEnabled, seedHtml, onCreateComment }: { reportId: string; status?: string; reportTitle?: string; collaborators?: Array<{ nama: string; online?: boolean }>; collabUser?: { name: string; color: string }; editable?: boolean; realtimeEnabled?: boolean; seedHtml?: string; onFinalize?: () => void; finalizeBusy?: boolean; finalizeReadiness?: { ready: boolean; errors: string[] } | null; onEditorReady?: (editor: Editor | null) => void; onCreateComment?: (input: { anchorId: string; quotedText: string; body: string }) => void }) {
  const storageKey = `ia_report_editor_${reportId}`;
  const initial = useMemo(() => readStored(storageKey), [storageKey]);
  const [initialContent] = useState<unknown>(() => initial?.contentJson ?? TEMPLATE_HTML);
  const [savedAt, setSavedAt] = useState<string | null>(initial?.updatedAt ?? null);
  const [savingStatus, setSavingStatus] = useState<"idle" | "saving" | "saved">(initial ? "saved" : "idle");
  const [wordCount, setWordCount] = useState(0);
  const [charCount, setCharCount] = useState(0);
  const [pageCount, setPageCount] = useState(1);
  const [serverVersion, setServerVersion] = useState<number | null>(null);
  const [syncState, setSyncState] = useState<"local" | "saving" | "saved" | "conflict">("local");
  const timerRef = useRef<number | undefined>(undefined);
  const timerServerRef = useRef<number | undefined>(undefined);
  const serverVersionRef = useRef<number | null>(null);
  const updateServerVersion = (value: number | null) => {
    serverVersionRef.current = value;
    setServerVersion(value);
  };
  const ydocRef = useRef<Y.Doc | null>(null);
  if (!ydocRef.current) ydocRef.current = new Y.Doc();
  const yFragmentRef = useRef<Y.XmlFragment | null>(null);
  if (!yFragmentRef.current) yFragmentRef.current = ydocRef.current.getXmlFragment("default");
  const awarenessRef = useRef<Awareness | null>(null);
  if (!awarenessRef.current) awarenessRef.current = new Awareness(ydocRef.current);
  const undoManagerRef = useRef<Y.UndoManager | null>(null);
  if (!undoManagerRef.current) {
    undoManagerRef.current = new Y.UndoManager(yFragmentRef.current as Y.XmlFragment, {
      trackedOrigins: new Set([ySyncPluginKey]),
      captureTransaction: (tr) => tr.meta.get("addToHistory") !== false,
      deleteFilter: (item) => defaultDeleteFilter(item, defaultProtectedNodes),
    });
  }
  const realtimeRef = useRef(true);
  const bridgeBusyRef = useRef(false);
  const bridgePendingRef = useRef<unknown>(null);
  const d1ContentRef = useRef<unknown>(null);
  const d1ReadyRef = useRef<Promise<void> | null>(null);
  const seedHtmlRef = useRef<string | undefined>(seedHtml);
  useEffect(() => { seedHtmlRef.current = seedHtml; }, [seedHtml]);
  const seedForDoc = () => d1ContentRef.current ?? (initial ? initialContent : (seedHtmlRef.current ?? initialContent));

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

  const wordExtensions = [
  TextStyle,
  FontFamily,
  FontSize,
  Highlight,
  Subscript,
  Superscript,
];

const editor = useEditor({
    extensions: [
      StarterKit.configure({ heading: { levels: [1, 2, 3] }, history: false }),
      Underline,
      TextAlign.configure({ types: ["heading", "paragraph"] }),
      Table.configure({ resizable: true }),
      TableRow,
      TableHeader,
      TableCell,
      Placeholder.configure({ placeholder: "Mulai menulis laporan…" }),
      TipTapLink.configure({ openOnClick: false, HTMLAttributes: { rel: "noopener noreferrer", target: "_blank" } }),
      TipTapImage.configure({ inline: false }),
      ...wordExtensions,
      CommentMark,
      // Urutan dibalik dari urutan init yang diinginkan (sync -> cursor -> undo)
      // karena ExtensionManager TipTap menginisialisasi plugin ekstensi dalam
      // urutan terbalik dari array; plugin cursor/undo membaca state sinkronisasi.
      YUndoExtension.configure({ undoManager: undoManagerRef.current as Y.UndoManager }),
      YCursorExtension.configure({ awareness: awarenessRef.current as Awareness }),
      YSyncExtension.configure({ fragment: yFragmentRef.current as Y.XmlFragment }),
    ],
    content: "",
    editable: editable ?? true,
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

  // D1 adalah cermin dokumen (preview/cetak/versi). Kontennya dimuat ke
  // referensi: dipakai menanam room realtime yang masih kosong, atau langsung
  // ke editor bila realtime tidak tersedia (fallback satu sesi).
  useEffect(() => {
    let active = true;
    const request = api<{ data: { content_json: unknown; version: number } | null; report_status: string }>(`/api/laporan/${reportId}/a4-content`)
      .then((res) => {
        if (!active) return;
        if (res.data?.content_json) {
          d1ContentRef.current = res.data.content_json;
          updateServerVersion(res.data.version);
        } else {
          updateServerVersion(0);
        }
      })
      .catch(() => { if (active) updateServerVersion(null); });
    d1ReadyRef.current = request.then(() => undefined, () => undefined);
    return () => { active = false; };
  }, [reportId]);

  // Realtime Yjs (Langkah 8): hubungkan provider; server yang mengarbitrase
  // siapa menanam dokumen kosong. Bila 4 detik belum tersinkron/tertanam,
  // jatuh ke mode lokal+D1 seperti sebelumnya.
  useEffect(() => {
    if (!editor) return;
    if (realtimeEnabled === false) {
      realtimeRef.current = false;
      let disposed = false;
      void d1ReadyRef.current?.then(() => {
        if (disposed) return;
        editor.commands.setContent(seedForDoc() as never, false);
        setWordCount(countWords(editor.getText()));
      });
      return () => { disposed = true; };
    }
    const ydoc = ydocRef.current as Y.Doc;
    const awareness = awarenessRef.current as Awareness;
    awareness.setLocalStateField("user", collabUser ?? { name: "Pengguna", color: "#2563eb" });
    const base = apiPublicUrl(`/api/laporan/${encodeURIComponent(reportId)}/realtime`);
    const absolute = new URL(base, window.location.origin).toString();
    const url = `${absolute.replace(/^http/, "ws")}${absolute.includes("?") ? "&" : "?"}token=${encodeURIComponent(getToken() ?? "")}`;
    let disposed = false;
    let fallbackTimer = 0;
    const wordCountSync = () => setWordCount(countWords(editor.getText()));
    const charCountSync = () => setCharCount(countChars(editor.getText()));
    const pageCountSync = () => {
      const text = editor.getText();
      // Estimasi halaman: setiap baris rata-rata 12px height
      // A4 height ~ 1123px, jadi ~93 baris per halaman
      // Hitung baris dari content
      const lines = text.split("\\n").length;
      const estimatedPages = Math.max(1, Math.ceil(lines / 93));
      setPageCount(estimatedPages);
    };
    ydoc.on("update", wordCountSync);
    ydoc.on("update", charCountSync);
    ydoc.on("update", pageCountSync);
    const provider = new ReportCollabProvider(ydoc, awareness, url, {
      onSynced: () => {
        if (disposed) return;
        if (yFragmentRef.current && yFragmentRef.current.length > 0) {
          realtimeRef.current = true;
          setSyncState("saved");
          window.clearTimeout(fallbackTimer);
        }
      },
      onSeedRequest: () => {
        void (async () => {
          await d1ReadyRef.current;
          if (disposed || !realtimeRef.current) return;
          editor.commands.setContent(seedForDoc() as never, true);
          provider.sendSeedDone();
          realtimeRef.current = true;
          setSyncState("saved");
          window.clearTimeout(fallbackTimer);
        })();
      },
    });
    fallbackTimer = window.setTimeout(() => {
      if (disposed) return;
      if (yFragmentRef.current && yFragmentRef.current.length === 0) {
        realtimeRef.current = false;
        provider.destroy();
        editor.commands.setContent(seedForDoc() as never, true);
        persist(editor.getJSON());
        setWordCount(countWords(editor.getText()));
      }
    }, 4000);
    provider.connect();
    return () => {
      disposed = true;
      window.clearTimeout(fallbackTimer);
      ydoc.off("update", wordCountSync);
      provider.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, reportId]);

  useEffect(() => { onEditorReady?.(editor); }, [editor, onEditorReady]);
  useEffect(() => { if (editor) editor.setEditable(editable ?? true); }, [editor, editable]);

  async function saveToServer(contentJson: unknown) {
    if (realtimeRef.current) {
      // Serialisasi: satu PUT berjalan pada satu waktu; panggilan berikutnya
      // menumpuk konten terbaru saja, menghindari 409 berebut versi.
      if (bridgeBusyRef.current) {
        bridgePendingRef.current = contentJson;
        return;
      }
      bridgeBusyRef.current = true;
      try {
        let current: unknown = contentJson;
        for (;;) {
          setSyncState("saving");
          try {
            const cur = await api<{ data: { version: number } | null }>(`/api/laporan/${reportId}/a4-content`);
            const version = cur.data?.version ?? 0;
            const res = await api<{ data: { version: number } }>(`/api/laporan/${reportId}/a4-content`, {
              method: "PUT",
              body: JSON.stringify({ content_json: current, expected_version: version }),
            });
            updateServerVersion(res.data.version);
            setSyncState("saved");
          } catch {
            setSyncState("saved");
          }
          const pending = bridgePendingRef.current;
          if (pending === null) break;
          bridgePendingRef.current = null;
          current = pending;
        }
      } finally {
        bridgeBusyRef.current = false;
      }
      return;
    }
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
    editor.commands.setContent((seedHtmlRef.current ?? TEMPLATE_HTML) as never);
    persist(editor.getJSON());
    void saveToServer(editor.getJSON());
  }

  if (!editor) {
    return <div className="rounded-xl border border-slate-900/10 bg-surface p-6 text-sm text-slate-500">Memuat editor…</div>;
  }

  const draftStatus = status === "draft" || !status;
  const finalizeAllowed = Boolean(onFinalize) && !finalizeBusy && !(finalizeReadiness && !finalizeReadiness.ready);

  return (
    <div aria-label="Editor A4">
      {onFinalize && finalizeReadiness && !finalizeReadiness.ready && (
        <p role="note" className="mb-3 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-xs font-semibold text-amber-900 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200">
          Finalisasi belum tersedia — {finalizeReadiness.errors.join("; ")}
        </p>
      )}
      <header className="flex flex-wrap items-start justify-between gap-3 pb-3">
        <div className="flex min-w-0 items-start gap-1">
          <Link to="/laporan" className="btn-ghost px-2 text-lg leading-none" aria-label="Kembali ke daftar laporan">{"\u2190"}</Link>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-lg font-bold leading-tight text-slate-900 dark:text-white">Buat Report</h3>
              <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-2 py-0.5 text-[10px] font-bold ${draftStatus ? "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/15 dark:text-amber-200" : "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/15 dark:text-emerald-200"}`}>
                <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${draftStatus ? "bg-amber-500" : "bg-emerald-500"}`} />
                {draftStatus ? "Draft" : status}
              </span>
            </div>
            <p className="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">
              {reportTitle?.trim() || reportId}
              {" \u00B7 "}
              {savedAt
                ? `Terakhir disimpan ${new Date(savedAt).toLocaleString("id-ID", { day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit" })}`
                : "Belum tersimpan"}
            </p>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {collaborators && collaborators.length > 0 && (
            <div className="flex items-center" aria-label={`${collaborators.length} kolaborator laporan`} title={collaborators.map((c) => c.nama).join(", ")}>
              <span className="flex -space-x-2">
                {collaborators.slice(0, 3).map((c) => (
                  <span key={c.nama} title={c.online ? `${c.nama} (online)` : c.nama} className="relative flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-surface text-[10px] font-bold text-white dark:border-deep" style={{ backgroundColor: "var(--brand)" }}>
                    {initialsOf(c.nama)}
                    {c.online && <span aria-hidden="true" className="absolute -bottom-0.5 -right-0.5 h-2.5 w-2.5 rounded-full border-2 border-surface bg-emerald-500 dark:border-deep" />}
                  </span>
                ))}
                {collaborators.length > 3 && (
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 border-surface bg-slate-200 text-[10px] font-bold text-slate-700 dark:border-deep dark:bg-white/20 dark:text-white">
                    +{collaborators.length - 3}
                  </span>
                )}
              </span>
              <span className="ml-2 hidden text-xs font-medium text-slate-500 dark:text-slate-400 lg:inline">{collaborators.some((c) => c.online) ? `${collaborators.filter((c) => c.online).length} online` : `${collaborators.length} kolaborator`}</span>
            </div>
          )}
          <button type="button" className="btn-secondary px-3" onClick={saveNow}>Simpan Draft</button>
          <button
            type="button"
            className="btn-primary px-3"
            disabled={!finalizeAllowed}
            title={!onFinalize
              ? "Finalisasi tersedia setelah laporan disetujui Manager dan seluruh tanda tangan selesai"
              : finalizeReadiness && !finalizeReadiness.ready
                ? `Finalisasi belum tersedia: ${finalizeReadiness.errors.join("; ")}`
                : "Finalisasi & kirim ke Temuan"}
            onClick={onFinalize}
          >
            {finalizeBusy ? "Memfinalisasi…" : "Finalisasi"}
          </button>
        </div>
      </header>

      <div className="sticky top-0 z-20 flex flex-wrap items-center gap-2 border-y border-slate-200/80 bg-surface/95 py-2 backdrop-blur dark:border-white/[0.08]">
        <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto">
          <Toolbar
            editor={editor}
            onCreateComment={onCreateComment}
            onResetTemplate={resetTemplate}
            onExportWord={() => {
              void buildDocxFromTiptap(editor.getJSON())
                .then((blob) => saveBlob(blob, `laporan-${reportId}.docx`))
                .catch(() => notify.error("Gagal membuat file Word"));
            }}
            onFullscreen={() => {}}
          />
        </div>
        <div className="flex shrink-0 items-center gap-1.5 pl-2 text-[11px] font-medium text-slate-500 dark:text-slate-400" aria-live="polite">
          <span className="font-bold" style={{ color: "var(--brand)" }}>A4</span>
          <span aria-hidden="true">{"\u00B7"}</span>
          <span>{wordCount.toLocaleString("id-ID")} kata</span>
          <span aria-hidden="true">{"·"}</span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">{charCount.toLocaleString("id-ID")} karakter</span>
          <span aria-hidden="true">{"·"}</span>
          <span className="text-[10px] text-slate-500 dark:text-slate-400">~{pageCount} halaman</span>
          <span aria-hidden="true">{"\u00B7"}</span>
          {syncState === "saved" ? (
            <span className="inline-flex items-center gap-1 font-semibold text-emerald-600 dark:text-emerald-300"><span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-emerald-500" />Tersimpan otomatis{savedAt ? ` · ${fmtDateTime(savedAt)}` : ""}</span>
          ) : syncState === "saving" ? (
            <span className="font-semibold">Menyimpan…</span>
          ) : syncState === "conflict" ? (
            <span className="font-semibold text-amber-700 dark:text-amber-300">Konflik versi</span>
          ) : (
            <span>Draft lokal</span>
          )}
        </div>
      </div>
      <TableControls editor={editor} />
      {syncState === "conflict" && (
        <div role="alert" className="mt-2 flex flex-wrap items-center gap-2 rounded-lg border border-amber-300 bg-amber-50 px-3 py-2 text-xs font-semibold text-amber-900">
          Versi server berubah. Muat versi server sebelum melanjutkan.
          <button type="button" className="btn-secondary px-2" onClick={() => void reloadServer()}>Muat Versi Server</button>
        </div>
      )}

      <div className="mt-3 overflow-x-auto rounded-xl bg-[#EEF1F5] p-3 dark:bg-white/[0.03] sm:p-6">
        <div className="mx-auto w-full max-w-[794px] rounded-[4px] bg-white px-5 py-10 shadow-[0_2px_16px_rgba(15,23,42,0.12)] dark:text-slate-900 sm:min-h-[1123px] sm:px-14 sm:py-12">
          {/* Indikator page break setiap 1123px (height A4) */}
          <div className="absolute inset-0 pointer-events-none opacity-30">
            {Array.from({length: Math.max(1, Math.ceil(pageCount))}).map((_, i) => (
              <div key={i} className="border-t border-slate-500/10 border-dashed w-full my-1123" style={{ marginTop: 1123 * (i + 1) }} />
            ))}
          </div>
          <EditorContent editor={editor} />
        </div>
      </div>
    </div>
  );
}
