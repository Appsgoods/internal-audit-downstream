import test from "node:test";
import assert from "node:assert/strict";
import JSZip from "jszip";
import { DOMParser as XmlDOMParser } from "@xmldom/xmldom";
import { parseDocxReport, parseIndonesianDate, splitActionPlanText, isDocxFileName } from "./docxReport.ts";

const W = 'xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"';

function p(text: string): string {
  const safe = String(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  return `<w:p><w:r><w:t xml:space="preserve">${safe}</w:t></w:r></w:p>`;
}

function tbl(rows: string[][]): string {
  const trs = rows.map((row) => `<w:tr>${row.map((cell) => `<w:tc>${p(cell)}</w:tc>`).join("")}</w:tr>`).join("");
  return `<w:tbl>${trs}</w:tbl>`;
}

function documentXml(body: string[]): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><w:document ${W}><w:body>${body.join("")}</w:body></w:document>`;
}

async function makeDocx(body: string[]): Promise<Uint8Array> {
  const zip = new JSZip();
  zip.file("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>');
  zip.file("word/document.xml", documentXml(body));
  zip.file("word/media/image1.png", new Uint8Array([0x89, 0x50, 0x4e, 0x47]));
  return new Uint8Array(await zip.generateAsync({ type: "arraybuffer" }));
}

const BODY = [
  p("EXECUTIVE SUMMARY"),
  tbl([["No", "Ringkasan"], ["1", "Temuan ringkasan tidak boleh jadi temuan (Indikasi Risiko : Tinggi)"]]),
  p("AUDIT REPORT"),
  p("PT Fiktif Nusantara"),
  p("Plant Cikarang"),
  p("No. AR : 123/AR/2026"),
  p("Tim Pemeriksa : Ani Lestari, Budi Santoso"),
  p("Tanggal Pemeriksaan : 15 Desember 2026"),
  p("Periode Pemeriksaan : Januari - Desember 2026"),
  p("DASAR PEMERIKSAAN"),
  p("Surat tugas nomor 7 tahun 2026."),
  p("HASIL PEMERIKSAAN"),
  p("1. Kontrol persediaan gudang lemah (Indikasi Risiko : Tinggi)"),
  p("Berdasarkan hasil pemeriksaan, terdapat selisih pencatatan persediaan."),
  tbl([["Item", "Sistem", "Fisik"], ["Bearing", "100", "90"]]),
  p("Faktor Penyebab"),
  p("Pencatatan mutasi tidak konsisten."),
  p("Indikasi Risiko"),
  p("Kehilangan aset dan laporan keuangan tidak akurat."),
  p("Idealnya dilakukan stock opname berkala dan rekonsiliasi."),
  p("Rekomendasi Internal Audit"),
  p("Terapkan opname berkala."),
  p("Action Plan Management"),
  tbl([
    ["Action Plan", "PIC", "Due Date"],
    ["a. Susun jadwal opname\nb. Rekonsiliasi bulanan", "Manajer Gudang", "31 Januari 2027"],
  ]),
  p("2. Rekonsiliasi bank terlambat (Indikasi Risiko : Menengah)"),
  p("Dari hasil pemeriksaan, rekonsiliasi bank belum dilakukan tepat waktu."),
  p("Penyebab"),
  p("Beban kerja bagian keuangan tinggi."),
  p("Indikasi Risiko"),
  p("Saldo kas dapat tidak akurat."),
  p("Rekomendasi"),
  p("Buat jadwal rekonsiliasi mingguan."),
  p("Action Plan Management"),
  tbl([["Action Plan", "PIC", "Due Date"], ["Membuat jadwal rekonsiliasi", "Staf Keuangan", "28 Feb 2027"]]),
  p("3. Hak akses sistem berlebihan (Indikasi Risiko : Rendah)"),
  p("Hasil observasi menemukan akses lama masih aktif."),
  p("Indikasi Risiko"),
  p("Akses tidak sah terhadap data."),
  p("4. Temuan tanpa risiko (Indikasi Risiko : )"),
  p("Hasil observasi tanpa risiko tertulis."),
  p("LAMPIRAN"),
  p("Dokumen besar (Indikasi Risiko : Tinggi)"),
  tbl([["Keterangan"], ["Lampiran tidak boleh jadi temuan"]]),
];

test("parser docx: metadata, temuan, tabel data, action plan, risiko kosong, lampiran", async () => {
  const bytes = await makeDocx(BODY);
  const result = await parseDocxReport(bytes, { fileName: "laporan-audit-fiktif.docx", domParser: XmlDOMParser as never });
  assert.equal(result.parserVersion, "1.0.0");
  assert.equal(result.findings.length, 4, "hanya 4 temuan utama (executive summary & lampiran tidak dihitung)");
  assert.equal(result.metadata.nomorLaporan, "123/AR/2026");
  assert.equal(result.metadata.pt, "PT Fiktif Nusantara");
  assert.equal(result.metadata.plant, "Cikarang");
  assert.equal(result.metadata.tanggalPemeriksaan, "2026-12-15");
  assert.deepEqual(result.metadata.tim, ["Ani Lestari", "Budi Santoso"]);
  assert.match(result.metadata.dasar, /Surat tugas/);

  const [high, medium, low, noRisk] = result.findings;
  assert.equal(high.risk, "Tinggi");
  assert.match(high.title, /Kontrol persediaan/);
  assert.doesNotMatch(high.title, /Indikasi Risiko/i, "risiko dipisah dari judul");
  assert.match(high.cause, /mutasi/i);
  assert.match(high.indication, /Kehilangan aset/i);
  assert.match(high.criteria, /Idealnya/i);
  assert.match(high.recommendation, /opname berkala/i);
  assert.equal(high.actionPlans.length, 2, "sel action plan berisi a dan b dipecah");
  assert.equal(high.actionPlans[0].picText, "Manajer Gudang");
  assert.equal(high.actionPlans[0].dueDate, "2027-01-31");
  assert.ok(high.extraBlocks.some((b) => b.type === "table" && b.rows.some((row) => row.join(" ").includes("Bearing"))), "tabel data tengah uraian dipertahankan");

  assert.equal(medium.risk, "Menengah");
  assert.match(medium.cause, /Beban kerja/);
  assert.match(medium.recommendation, /rekonsiliasi mingguan/i);
  assert.equal(medium.actionPlans[0].dueDate, "2027-02-28");
  assert.equal(low.risk, "Rendah");
  assert.equal(noRisk.risk, "");
  assert.ok(noRisk.warnings.some((w) => /risiko/i.test(w)));
  assert.ok(result.warnings.some((w) => /gambar/i.test(w)));
  assert.ok(result.stats.images >= 1);
});

test("parser menolak file bukan docx dan file rusak", async () => {
  assert.equal(isDocxFileName("laporan.docx"), true);
  assert.equal(isDocxFileName("laporan.doc"), false);
  await assert.rejects(() => parseDocxReport(new Uint8Array([1, 2, 3, 4]), { fileName: "x.docx", domParser: XmlDOMParser as never }), /signature ZIP|docx/i);
  const notDocx = await (async () => {
    const zip = new JSZip();
    zip.file("hello.txt", "bukan word");
    return new Uint8Array(await zip.generateAsync({ type: "arraybuffer" }));
  })();
  await assert.rejects(() => parseDocxReport(notDocx, { fileName: "x.docx", domParser: XmlDOMParser as never }), /Struktur dokumen Word/i);
});

test("parseIndonesianDate dan splitActionPlanText", () => {
  assert.equal(parseIndonesianDate("31 Januari 2027"), "2027-01-31");
  assert.equal(parseIndonesianDate("28 Feb 2027"), "2027-02-28");
  assert.equal(parseIndonesianDate("2026-12-15"), "2026-12-15");
  assert.equal(parseIndonesianDate("31/02/2027"), "", "tanggal tidak valid tidak dikarang");
  assert.equal(parseIndonesianDate("segera"), "");
  assert.deepEqual(splitActionPlanText("a. Satu\nb. Dua"), ["Satu", "Dua"]);
  assert.deepEqual(splitActionPlanText("1. Satu 2. Dua"), ["Satu", "Dua"]);
  assert.deepEqual(splitActionPlanText("Satu aja"), ["Satu aja"]);
});
