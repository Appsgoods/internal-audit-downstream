import test from "node:test";
import assert from "node:assert/strict";
import ExcelJS from "exceljs";
import { buildWorkbookBlob, loadWorkbook, parseCsvToRows, worksheetToAoa } from "./excelio.ts";

test("worksheetToAoa membaca primitif, tanggal, dan sel tergabung dari master cell", async () => {
  const workbook = new ExcelJS.Workbook();
  const ws = workbook.addWorksheet("Data");
  ws.addRow(["Header A", "Header B"]);
  ws.addRow(["Tergabung", null]);
  ws.addRow([42, true]);
  ws.addRow([new Date(Date.UTC(2026, 0, 31)), null]);
  ws.mergeCells("A2:B2");
  const buffer = await workbook.xlsx.writeBuffer();

  const loaded = await loadWorkbook(new Uint8Array(buffer as ArrayBuffer));
  const aoa = worksheetToAoa(loaded.worksheets[0]);
  assert.equal(aoa[1][0], "Tergabung");
  assert.equal(aoa[1][1], "Tergabung", "sel non-master mengambil nilai dari master merged cell");
  assert.equal(aoa[2][0], 42);
  assert.equal(aoa[2][1], true);
  assert.ok(aoa[3][0] instanceof Date);
  assert.equal((aoa[3][0] as Date).toISOString().slice(0, 10), "2026-01-31");
});

test("buildWorkbookBlob menghasilkan workbook valid yang bisa dibaca kembali", async () => {
  const blob = await buildWorkbookBlob([
    { name: "Data", rows: [["Nama", "Nilai"], ["Contoh", 10]] },
    { name: "Petunjuk", rows: [["Petunjuk pengisian"]] },
  ]);
  const loaded = await loadWorkbook(new Uint8Array(await blob.arrayBuffer()));
  assert.deepEqual(loaded.worksheets.map((ws) => ws.name), ["Data", "Petunjuk"]);
  assert.equal(loaded.worksheets[0].getCell("A2").value, "Contoh");
  assert.equal(loaded.worksheets[0].getCell("B2").value, 10);
});

test("parseCsvToRows mendukung kutip ganda, koma di dalam kutip, dan CRLF", () => {
  assert.deepEqual(parseCsvToRows("a,b\r\n\"1,5\",c\r\n"), [["a", "b"], ["1,5", "c"]]);
  assert.deepEqual(parseCsvToRows('x,"kutip ""ganda"""\n'), [["x", 'kutip "ganda"']]);
  assert.deepEqual(parseCsvToRows("\uFEFFnama,nilai\nA,1\n"), [["nama", "nilai"], ["A", "1"]]);
});
