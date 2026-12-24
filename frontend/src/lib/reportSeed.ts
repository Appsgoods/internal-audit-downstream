// Seed HTML dokumen TipTap untuk laporan yang dibuat sebelum penanaman
// dokumen di server (belum ada konten a4) — dibangun dari header laporan
// yang sudah tersimpan agar isian pembuatan laporan langsung terhubung ke
// draft editor. Laporan baru ditanam server-side (buildTipTapDocFromPayload).

export type ReportSeedHeader = {
  audit_title?: string;
  nomor_laporan?: string;
  periode?: string;
  tanggal_pemeriksaan?: string;
  tanggal?: string;
  dari?: string;
  dasar?: string;
  scope?: string;
  tujuan?: string;
  teknik?: string;
  latar?: string;
  overview?: string;
  sumber_data?: string;
};

function escapeHtml(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function parasHtml(text: string): string {
  return String(text ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim().replace(/^[-•]\s*/, ""))
    .filter(Boolean)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join("");
}

export function buildSeedHtmlFromHeader(header: ReportSeedHeader | null | undefined): string {
  if (!header) return "";
  const infoRows: Array<[string, string | undefined]> = [
    ["Judul Audit", header.audit_title],
    ["No. Dokumen", header.nomor_laporan],
    ["Periode Audit", header.periode],
    ["Tanggal Pemeriksaan", header.tanggal_pemeriksaan],
    ["Tanggal Report", header.tanggal],
    ["Auditor", header.dari],
  ];
  const tableRows = infoRows
    .filter(([, v]) => String(v ?? "").trim())
    .map(([k, v]) => `<tr><th>${escapeHtml(k)}</th><td>${escapeHtml(String(v))}</td></tr>`)
    .join("");
  const narratives: Array<[string, string | undefined]> = [
    ["Dasar Pemeriksaan", header.dasar],
    ["Ruang Lingkup", header.scope],
    ["Tujuan Pemeriksaan", header.tujuan],
    ["Teknik Pemeriksaan", header.teknik],
    ["Latar Belakang", header.latar],
    ["Overview", header.overview],
    ["Sumber Data", header.sumber_data],
  ];
  const narrativeHtml = narratives
    .filter(([, v]) => String(v ?? "").trim())
    .map(([t, v]) => `<h2>${escapeHtml(t)}</h2>${parasHtml(String(v))}`)
    .join("");
  return [
    "<h1>LAPORAN HASIL AUDIT</h1>",
    '<p style="text-align: center; font-size: 9pt; letter-spacing: 0.2em; color: #64748b;">INTERNAL USE ONLY</p>',
    tableRows ? `<table><tbody>${tableRows}</tbody></table>` : "",
    narrativeHtml,
    "<h2>1. Temuan Audit</h2><p>[Uraian temuan audit]</p>",
    "<h2>2. Faktor Penyebab</h2><p>[Faktor penyebab]</p>",
    "<h2>3. Indikasi Risiko</h2><p>[Indikasi risiko]</p>",
    "<h2>4. Rekomendasi</h2><p>[Rekomendasi]</p>",
    "<h2>5. Tanggapan Manajemen</h2><p>[Tanggapan manajemen]</p>",
    "<h2>6. Action Plan</h2><table><thead><tr><th>No</th><th>Tindakan</th><th>PIC</th><th>Target Selesai</th><th>Status</th></tr></thead><tbody><tr><td>1</td><td>[Tindakan]</td><td>[PIC]</td><td>[Target selesai]</td><td>[Status]</td></tr></tbody></table>",
    "<table><tbody><tr><td>Disusun oleh</td><td>Diketahui oleh</td></tr><tr><td>[Nama Auditor]</td><td>[Nama Penyetuju]</td></tr></tbody></table>",
  ].join("");
}
