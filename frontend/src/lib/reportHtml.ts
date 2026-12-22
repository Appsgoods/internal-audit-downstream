// Render dokumen Report resmi (Executive Summary, Audit Report, temuan,
// halaman tanda tangan) sebagai HTML A4. Preview di web dan PDF hasil cetak
// memakai fungsi dan CSS yang SAMA sehingga hasilnya identik.
//
// Semua identitas (perusahaan, logo, orang, jabatan, kota, tanggal) berasal
// dari Pengaturan Admin dan data penugasan; tidak ada yang di-hardcode.

export type ReportTemplateConfig = {
  executive: { title: string; opening: string; intro: string; closing_risk: string; closing_main: string; thanks: string };
  audit: {
    title: string;
    audit_title_prefix: string;
    labels: {
      no_ar: string; team: string; penanggung_jawab: string; team_leader: string; anggota: string;
      tanggal: string; periode: string; dasar: string; scope: string; scope_header: string;
      tujuan: string; teknik: string; latar: string; hasil: string; overview: string; sumber_data: string;
    };
    default_scope: string[];
    default_tujuan: string[];
    default_teknik: string[];
  };
  finding: { confirmation_prefix: string; faktor_label: string; indikasi_label: string; kriteria_prefix: string; rekomendasi_label: string; action_label: string };
  signers: Array<{ jabatan: string }>;
};

export type ReportPlan = { id: string; tindakan: string; target_tanggal: string; status: string; pic_nama: string; pic_jabatan: string; pic_id?: string | null };

export type ReportFinding = {
  id: string; nomor: string; no_laporan: string | null; judul: string; deskripsi: string;
  kriteria: string | null; faktor_penyebab: string | null; indikasi_risiko: string | null;
  rekomendasi: string | null; action_plan: string | null; prioritas: string; risk_level: string | null;
  tipe_risiko: string; nama_pt: string | null; periode: string | null; management_response: string | null;
  created_at: string; indikasi_label: string; plans: ReportPlan[];
  sub_temuan?: Array<{ judul: string; isi: string }>;
  data_table?: { headers: string[]; rows: string[][] };
  sumber_data?: string | null;
  sumber_foto?: string | null;
  foto?: string[];
  konfirmasi_nama?: string | null;
  konfirmasi_jabatan?: string | null;
  konfirmasi_isi?: string | null;
};

export type ReportSignature = {
  id?: string;
  signer_user_id?: string | null;
  sign_order?: number;
  signer_name: string;
  signer_role: string;
  status: string;
  signed_at?: string | null;
  signature_method?: string | null;
  acting_as?: string | null;
  delegation_id?: string | null;
  note?: string | null;
};

export type ReportContext = {
  template: ReportTemplateConfig;
  branding: { company_name: string; company_city: string; app_name: string; app_subtitle: string };
  assignment: { id: string; nomor_surat: string; judul: string; area_audit: string; tanggal_mulai: string | null; tanggal_selesai: string | null; created_at: string; status: string };
  team: {
    penanggung_jawab: { nama: string; jabatan: string | null };
    team_leader: { nama: string; jabatan: string | null };
    anggota: Array<{ nama: string; jabatan: string | null; departemen: string | null }>;
  };
  findings: ReportFinding[];
  defaults: {
    nomor_laporan: string; audit_title: string; periode: string; tanggal_pemeriksaan: string;
    dasar: string[]; scope: string[]; tujuan: string[]; teknik: string[]; latar: string; overview: string; sumber_data: string;
  };
  signatures?: ReportSignature[];
  report_meta?: { document_hash?: string | null; version?: number };
};

export type ReportOptions = {
  kota: string;
  tanggal: string;
  kepada: string;
  tembusan: string;
  dari: string;
  nomor_laporan: string;
  audit_title: string;
  tanggal_pemeriksaan: string;
  periode: string;
  dasar: string;
  scope: string;
  tujuan: string;
  teknik: string;
  latar: string;
  overview: string;
  overview_table: string;
  sumber_data: string;
};

const BULAN_ID = ["Januari", "Februari", "Maret", "April", "Mei", "Juni", "Juli", "Agustus", "September", "Oktober", "November", "Desember"];

export function formatTanggalId(value: string | null | undefined): string {
  if (!value) return "-";
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value));
  if (!match) return String(value);
  return `${Number(match[3])} ${BULAN_ID[Number(match[2]) - 1] ?? match[2]} ${match[1]}`;
}

export function esc(value: unknown): string {
  return String(value ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function lines(value: string | null | undefined): string[] {
  return String(value ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
}

/** Pecah teks bebas menjadi poin-poin (baris baru, atau pemisah titik koma). */
export function toPoints(value: string | null | undefined): string[] {
  const raw = lines(value);
  if (raw.length > 1) return raw;
  const single = raw[0] ?? "";
  if (!single) return [];
  return single.split(/;\s+/).map((item) => item.replace(/[;]\s*$/, "").trim()).filter(Boolean);
}

function numbered(items: string[]): string {
  return `<ol class="report-ol">${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ol>`;
}

function bulleted(items: string[]): string {
  return `<ul class="report-ul">${items.map((item) => `<li>${esc(item)}</li>`).join("")}</ul>`;
}

function fill(text: string, vars: Record<string, string>): string {
  return text.replace(/\{\{\s*([a-zA-Z0-9_]+)\s*\}\}/g, (match, key: string) =>
    Object.prototype.hasOwnProperty.call(vars, key) ? vars[key] : match
  );
}

function riskChip(label: string): string {
  return `<span class="risk-chip risk-${label.toLowerCase()}">(Indikasi Risiko : ${esc(label)})</span>`;
}

function signatureStatusLabel(status: string | undefined): string {
  if (status === "signed") return "Ditandatangani";
  if (status === "rejected") return "Ditolak";
  return "Belum Ditandatangani";
}

function signatureMethodLabel(method: string | null | undefined): string {
  if (method === "upload_basah") return "Scan basah";
  if (method === "otp_email") return "OTP email";
  if (method === "digital") return "Digital";
  return "";
}

function managerSignatureBlock(ctx: ReportContext, kotaTanggal: string): string {
  const sig = (ctx.signatures ?? []).find((item) => /manager/i.test(item.signer_role));
  const status = signatureStatusLabel(sig?.status);
  return `<div class="exec-signature">
    <p>${esc(kotaTanggal)}</p>
    <p class="sig-role">Manager Audit</p>
    ${sig?.status !== "signed" ? `<div class="sig-stamp">${sig?.status === "rejected" ? "DITOLAK" : "BELUM DITANDATANGANI"}</div>` : ""}
    <div class="sig-space" aria-label="Ruang tanda tangan Manager"></div>
    <p class="sig-name">${esc(sig?.signer_name || "……………………………")}</p>
    <p class="sig-title">${esc(sig?.signer_role || "Manager Audit")}</p>
    <p class="sig-meta">${esc(status)}${sig?.signed_at ? ` · ${esc(formatTanggalId(sig.signed_at))}` : ""}${sig?.signature_method ? ` · ${esc(signatureMethodLabel(sig.signature_method))}` : ""}</p>
    ${sig?.acting_as ? `<p class="sig-meta">Acting ${esc(sig.acting_as)}${sig.delegation_id ? ` · Ref. Delegasi ${esc(sig.delegation_id.slice(0, 8))}` : ""}</p>` : ""}
  </div>`;
}

const summaryClamp = (text: string, max = 900): string => {
  const clean = String(text || "").replace(/\s+/g, " ").trim();
  return clean.length > max ? `${clean.slice(0, max - 1)}…` : clean;
};

const lowerFirst = (text: string): string => (text ? text.charAt(0).toLowerCase() + text.slice(1) : text);

function looksNumeric(value: string): boolean {
  const clean = String(value ?? "").trim();
  if (!clean || !/\d/.test(clean)) return false;
  return /^-?[\d.,\s%()Rp]+$/i.test(clean);
}

function dataTableHtml(table: { headers: string[]; rows: string[][] } | undefined, sumberData: string | null | undefined): string {
  if (!table || !table.rows.length) return "";
  const body = table.rows.map((row) => {
    const isTotal = /^(total|jumlah|grand total)/i.test(String(row[0] ?? "").trim());
    return `<tr class="${isTotal ? "row-total" : ""}">${row.map((cell) => `<td class="${looksNumeric(cell) ? "num-right" : ""}">${esc(cell)}</td>`).join("")}</tr>`;
  }).join("");
  return `<table class="report-table data-table">
    ${table.headers.length ? `<thead><tr>${table.headers.map((h) => `<th>${esc(h)}</th>`).join("")}</tr></thead>` : ""}
    <tbody>${body}</tbody>
  </table>
  <p class="source-note">Sumber Data : ${esc(sumberData || "-")}</p>`;
}

function photoGridHtml(photos: string[] | undefined, sumberFoto: string | null | undefined): string {
  const list = (photos ?? []).filter(Boolean).slice(0, 4);
  if (!list.length) return "";
  return `<div class="photo-grid">
    ${list.map((src) => `<figure><img src="${esc(src)}" alt="Foto evidence"></figure>`).join("")}
  </div>
  <p class="source-note">Sumber Foto : ${esc(sumberFoto || "-")}</p>`;
}

// --- Halaman 1: Executive Summary -----------------------------------------

function executiveSummary(ctx: ReportContext, opts: ReportOptions, page: number, total: number): string {
  const t = ctx.template.executive;
  const company = ctx.branding.company_name;
  const kotaTanggal = [opts.kota || ctx.branding.company_city, formatTanggalId(opts.tanggal)].filter(Boolean).join(", ");
  const vars = {
    area_audit: ctx.assignment.area_audit,
    periode: opts.periode,
    perusahaan: company,
    nomor_laporan: opts.nomor_laporan,
  };
  const rows = ctx.findings.map((f, index) => {
    const penyebab = toPoints(f.faktor_penyebab);
    const indikasi = toPoints(f.indikasi_risiko);
    return `<tr>
      <td class="cell-no">${index + 1}</td>
      <td>
        <p class="finding-summary-title"><strong>${esc(f.judul)}</strong> ${riskChip(f.indikasi_label)} <strong>(Point ${index + 1})</strong></p>
        <p>${esc(summaryClamp(f.deskripsi))}</p>
        <p class="label-line">Faktor Penyebab :</p>
        ${penyebab.length ? bulleted(penyebab) : "<p>-</p>"}
        <p class="label-line">Indikasi Risiko :</p>
        ${indikasi.length ? bulleted(indikasi) : `<p>${esc(f.indikasi_label)}</p>`}
        <p>${esc(f.rekomendasi || f.action_plan || "Mohon menindaklanjuti temuan ini sesuai action plan yang disepakati.")}</p>
      </td>
    </tr>`;
  }).join("");

  const hasMedium = ctx.findings.some((f) => f.indikasi_label === "Menengah");
  const body = `
    <h1 class="report-title">${esc(t.title)}</h1>
    <p>${esc(kotaTanggal)}</p>
    <div class="letter-meta">
      <p><strong>Kepada Yth,</strong></p>
      <p class="indent">${esc(opts.kepada)}</p>
      <p class="mt-2"><strong>Tembusan :</strong></p>
      ${lines(opts.tembusan).length
        ? lines(opts.tembusan).map((line) => `<p class="indent">- ${esc(line.replace(/^[-•]\s*/, ""))}</p>`).join("")
        : `<p class="indent">-</p>`}
      <table class="meta-table">
        <tr><td class="meta-label">Dari</td><td class="meta-colon">:</td><td>${esc(opts.dari)}</td></tr>
        <tr><td class="meta-label">Perihal</td><td class="meta-colon">:</td><td>${esc("Executive Summary - Audit Report No. " + opts.nomor_laporan + " " + company)}</td></tr>
      </table>
    </div>
    <p>Dengan hormat,</p>
    <p>${esc(fill(t.opening, vars))}</p>
    <p>${esc(t.intro)}</p>
    <table class="report-table">
      <colgroup><col style="width:8%"><col style="width:92%"></colgroup>
      <thead><tr><th>No</th><th>RINGKASAN</th></tr></thead>
      <tbody>${rows || `<tr><td class="cell-no">-</td><td>Belum ada temuan pada penugasan ini.</td></tr>`}</tbody>
    </table>
    ${hasMedium ? `<p>${esc(t.closing_risk)}</p>` : ""}
    <p>${esc(t.closing_main)}</p>
    <p>${esc(t.thanks)}</p>
    ${managerSignatureBlock(ctx, kotaTanggal)}
  `;
  return pageShell(body, page, total);
}

// --- Halaman 2: Audit Report ----------------------------------------------

function auditReport(ctx: ReportContext, opts: ReportOptions, page: number, total: number): string {
  const a = ctx.template.audit;
  const labels = a.labels;
  const team = ctx.team;
  const dasar = lines(opts.dasar);
  const scope = lines(opts.scope);
  const tujuan = lines(opts.tujuan);
  const teknik = lines(opts.teknik);
  const overviewRows = lines(opts.overview_table).map((line) => line.split("|").map((cell) => cell.trim()));

  const teamHtml = `
    <table class="info-table">
      <tr><td class="info-label">${esc(labels.team)}</td><td class="info-colon">:</td><td>
        <div>${esc(labels.penanggung_jawab)} : ${esc(team.penanggung_jawab.nama || "-")}</div>
        <div>${esc(labels.team_leader)} : ${esc(team.team_leader.nama || "-")}</div>
        <div>${esc(labels.anggota)} : ${esc(team.anggota[0]?.nama || "-")}</div>
        ${team.anggota.slice(1).map((member) => `<div class="team-indent">${esc(member.nama)}</div>`).join("")}
      </td></tr>
    </table>`;

  const body = `
    <h1 class="report-title no-underline">${esc(a.title)}</h1>
    <p class="report-company">${esc(ctx.branding.company_name)}</p>
    <p class="report-audit-title">${esc(opts.audit_title)}</p>
    <table class="info-table">
      <tr><td class="info-label">${esc(labels.no_ar)}</td><td class="info-colon">:</td><td>${esc(opts.nomor_laporan)}</td></tr>
    </table>
    ${teamHtml}
    <table class="info-table">
      <tr><td class="info-label">${esc(labels.tanggal)}</td><td class="info-colon">:</td><td>${esc(formatTanggalId(opts.tanggal_pemeriksaan))}</td></tr>
      <tr><td class="info-label">${esc(labels.periode)}</td><td class="info-colon">:</td><td>${esc(opts.periode)}</td></tr>
    </table>

    <h2 class="report-section-title">${esc(labels.dasar)}</h2>
    ${dasar.length ? numbered(dasar) : "<p>-</p>"}

    <h2 class="report-section-title">${esc(labels.scope)}</h2>
    <table class="report-table">
      <colgroup><col style="width:8%"><col style="width:92%"></colgroup>
      <thead><tr><th>No</th><th>${esc(labels.scope_header)}</th></tr></thead>
      <tbody>${scope.length ? scope.map((item, i) => `<tr><td class="cell-no">${i + 1}</td><td>${esc(item)}</td></tr>`).join("") : `<tr><td class="cell-no">-</td><td>-</td></tr>`}</tbody>
    </table>

    <h2 class="report-section-title">${esc(labels.tujuan)}</h2>
    ${tujuan.length ? numbered(tujuan) : "<p>-</p>"}

    <h2 class="report-section-title">${esc(labels.teknik)}</h2>
    ${teknik.length ? numbered(teknik) : "<p>-</p>"}

    <h2 class="report-section-title">${esc(labels.latar)}</h2>
    <p>${esc(opts.latar)}</p>

    <h2 class="report-section-title">${esc(labels.hasil)}</h2>
    <h3 class="report-subtitle">${esc(labels.overview)}</h3>
    <p>${esc(opts.overview)}</p>
    ${overviewRows.length ? `
      <table class="report-table">
        <thead><tr>${overviewRows[0].map((cell) => `<th>${esc(cell)}</th>`).join("")}</tr></thead>
        <tbody>${overviewRows.slice(1).map((row) => `<tr>${row.map((cell, i) => `<td class="${i === 0 ? "" : "num-right"}">${esc(cell)}</td>`).join("")}</tr>`).join("")}</tbody>
      </table>` : ""}
    <p class="source-note">${esc(labels.sumber_data)} : ${esc(opts.sumber_data)}</p>
    <p class="avoid-break">${ctx.findings.length} temuan diuraikan pada halaman berikut.</p>
  `;
  return pageShell(body, page, total);
}

// --- Halaman temuan -------------------------------------------------------

function findingBlock(ctx: ReportContext, finding: ReportFinding, index: number): string {
  const t = ctx.template.finding;
  const conditionPrefix = /^(Berdasarkan hasil pemeriksaan|Hasil observasi|Dari hasil pemeriksaan)/i.test(finding.deskripsi)
    ? ""
    : "Berdasarkan hasil pemeriksaan, ";
  const conditionText = conditionPrefix
    ? conditionPrefix + finding.deskripsi.charAt(0).toLowerCase() + finding.deskripsi.slice(1)
    : finding.deskripsi;
  const penyebab = toPoints(finding.faktor_penyebab);
  const indikasi = toPoints(finding.indikasi_risiko);
  const rekomendasi = toPoints(finding.rekomendasi || finding.action_plan);

  const actionRows = finding.plans.map((plan) => `<tr>
    <td>${esc(plan.tindakan)}</td>
    <td>${esc(plan.pic_jabatan || plan.pic_nama)}</td>
    <td class="cell-center">${esc(formatTanggalId(plan.target_tanggal))}</td>
  </tr>`).join("");

  const subHtml = (finding.sub_temuan ?? []).map((sub, i) => `
    <div class="sub-finding">
      <p class="sub-title">${i + 1}. ${esc(sub.judul)}</p>
      <p>${esc(sub.isi)}</p>
    </div>`).join("");
  const confirmationText = finding.konfirmasi_isi || finding.management_response || "";
  const confirmationHtml = confirmationText
    ? `<p>${esc(t.confirmation_prefix)} Bpk/Ibu ${esc(finding.konfirmasi_nama || "…")} (${esc(finding.konfirmasi_jabatan || "…")}) menjelaskan bahwa ${esc(lowerFirst(confirmationText))}</p>`
    : "";

  return `<div class="finding-block">
    <h3 class="finding-title">${index + 1}. ${esc(finding.judul)} ${riskChip(finding.indikasi_label)}</h3>
    <p>${esc(conditionText)}</p>
    ${subHtml}
    ${dataTableHtml(finding.data_table, finding.sumber_data)}
    ${photoGridHtml(finding.foto, finding.sumber_foto)}
    ${confirmationHtml}
    <p class="label-line">${esc(t.faktor_label)}</p>
    ${penyebab.length ? bulleted(penyebab) : "<p>-</p>"}
    <p class="label-line">${esc(t.indikasi_label)}</p>
    ${indikasi.length ? bulleted(indikasi) : `<p>${esc(finding.indikasi_label)}</p>`}
    ${finding.kriteria ? `<p>${esc(t.kriteria_prefix)} ${esc(finding.kriteria)}</p>` : ""}
    <p class="label-line">${esc(t.rekomendasi_label)}</p>
    ${rekomendasi.length ? bulleted(rekomendasi) : "<p>-</p>"}
    <p class="label-line">${esc(t.action_label)}</p>
    ${finding.plans.length ? `
      <table class="report-table action-plan-table">
        <colgroup><col style="width:60%"><col style="width:25%"><col style="width:15%"></colgroup>
        <thead><tr><th>Action Plan</th><th>PIC</th><th>Due Date</th></tr></thead>
        <tbody>${actionRows}</tbody>
      </table>` : `<p>-</p>`}
  </div>`;
}

// --- Halaman tanda tangan -------------------------------------------------

function signaturePage(ctx: ReportContext, opts: ReportOptions, page: number, total: number): string {
  type Slot = {
    nama: string;
    jabatan: string;
    status?: string;
    method?: string | null;
    signedAt?: string | null;
    acting?: string | null;
    delegation?: string | null;
  };
  let slots: Slot[] = [];
  const signatures = ctx.signatures ?? [];
  if (signatures.length) {
    // Sumber tunggal: document_signatures (bukan diketik manual di laporan).
    slots = signatures.slice(0, 8).map((sig) => ({
      nama: sig.signer_name,
      jabatan: sig.signer_role,
      status: sig.status,
      method: sig.signature_method,
      signedAt: sig.signed_at,
      acting: sig.acting_as,
      delegation: sig.delegation_id,
    }));
  } else {
    slots.push({ nama: ctx.team.penanggung_jawab.nama || "-", jabatan: ctx.team.penanggung_jawab.jabatan || ctx.template.signers[0]?.jabatan || "Penanggung Jawab" });
    slots.push({ nama: ctx.team.team_leader.nama || "-", jabatan: ctx.template.signers[1]?.jabatan || "Team Leader" });
    for (const member of ctx.team.anggota) {
      slots.push({ nama: member.nama, jabatan: member.jabatan || ctx.template.signers[2]?.jabatan || "Auditor" });
    }
    for (const extra of ctx.template.signers.slice(slots.length)) {
      slots.push({ nama: "……………………………", jabatan: extra.jabatan });
    }
    slots = slots.map((slot) => ({ ...slot, status: "pending" }));
  }
  const cellWidth = Math.max(16, Math.floor(100 / Math.min(4, Math.max(1, slots.length))));
  const rows: Slot[][] = [];
  for (let i = 0; i < slots.length; i += 4) rows.push(slots.slice(i, i + 4));
  const cells = rows.map((row) => `<tr>${row.map((slot) => {
    const status = signatureStatusLabel(slot.status);
    return `<td style="width:${cellWidth}%">
      <div class="sig-role">${esc(slot.jabatan)}</div>
      ${slot.status !== "signed" ? `<div class="sig-stamp">${slot.status === "rejected" ? "DITOLAK" : "BELUM DITANDATANGANI"}</div>` : ""}
      <div class="sig-space" aria-label="Ruang tanda tangan online"></div>
      <div class="sig-name">${esc(slot.nama)}</div>
      <div class="sig-title">${esc(slot.jabatan)}</div>
      <div class="sig-meta">${esc(status)}${slot.signedAt ? ` · ${esc(formatTanggalId(slot.signedAt))}` : ""}${slot.method ? ` · ${esc(signatureMethodLabel(slot.method))}` : ""}</div>
      ${slot.acting ? `<div class="sig-meta">Acting ${esc(slot.acting)}${slot.delegation ? ` · Ref. Delegasi ${esc(slot.delegation.slice(0, 8))}` : ""}</div>` : ""}
    </td>`;
  }).join("")}</tr>`).join("");

  const meta = ctx.report_meta;
  const body = `
    <h1 class="report-title">LEMBAR TANDA TANGAN</h1>
    <p><strong>${esc(ctx.branding.company_name)}</strong>${ctx.branding.company_city ? `, ${esc(ctx.branding.company_city)}` : ""} · ${esc(formatTanggalId(opts.tanggal))}</p>
    <p>Audit Report No. ${esc(opts.nomor_laporan)} · ${esc(ctx.assignment.judul)}</p>
    <table class="signature-table">${cells}</table>
    ${meta?.document_hash ? `<p class="signature-note mono">Hash SHA-256: ${esc(meta.document_hash)} · Versi dokumen ${meta.version ?? 1}</p>` : ""}
    <p class="signature-note">Tanda tangan dilakukan secara elektronik melalui modul Tanda Tangan aplikasi. Keaslian dokumen diverifikasi melalui QR code pada dokumen final.</p>
  `;
  return pageShell(body, page, total);
}

// --- Kerangka halaman & CSS ------------------------------------------------

function pageShell(body: string, page: number, total: number): string {
  return `<section class="report-page" data-page="${page}">
    <div class="report-body">${body}</div>
    <div class="report-footer">Halaman ${page} dari ${total}</div>
  </section>`;
}

export function buildReportPages(ctx: ReportContext, opts: ReportOptions): string {
  const findingPages = ctx.findings.map((f, i) => findingBlock(ctx, f, i)).join("");
  // Halaman temuan digabung dalam satu halaman panjang agar pemenggalan
  // alami mengikuti isi (A4 print tetap memenggal per halaman kertas).
  const rawPages: Array<(page: number, total: number) => string> = [
    (p, t) => executiveSummary(ctx, opts, p, t),
    (p, t) => auditReport(ctx, opts, p, t),
    (p, t) => pageShell(`<h1 class="report-title">HASIL PEMERIKSAAN</h1>${findingPages || "<p>Belum ada temuan.</p>"}`, p, t),
    (p, t) => signaturePage(ctx, opts, p, t),
  ];
  return rawPages.map((build, i) => build(i + 1, rawPages.length)).join("");
}

export const REPORT_CSS = `
.report-doc { font-family: Tahoma, "Segoe UI", Arial, sans-serif; /* dokumen formal tetap Tahoma */ font-size: 9pt; line-height: 1.12; color: #111; }
.report-doc * { box-sizing: border-box; }
.report-page { width: 210mm; min-height: 297mm; margin: 0 auto; padding: 15mm 15mm 15mm 18mm; background: #fff; display: flex; flex-direction: column; }
.report-body { flex: 1; }
.report-footer { margin-top: 5mm; text-align: center; font-size: 8pt; color: #111; }
.report-title { margin: 0 0 4mm; text-align: center; font-size: 11pt; font-weight: bold; text-transform: uppercase; text-decoration: underline; }
.report-title.no-underline { text-decoration: none; margin-bottom: 2mm; }
.report-company { margin: 0 0 1mm; text-align: center; font-size: 11pt; font-weight: bold; text-transform: uppercase; }
.report-audit-title { margin: 0 0 4mm; text-align: center; font-size: 10pt; font-weight: bold; text-transform: uppercase; }
.report-section-title { margin: 4mm 0 1.5mm; font-size: 11pt; font-weight: bold; text-transform: uppercase; text-decoration: underline; }
.report-subtitle { margin: 3mm 0 1mm; font-size: 9.5pt; font-weight: bold; }
.report-doc p { margin: 0 0 2mm; text-align: justify; }
.report-doc .indent { margin-left: 8mm; }
.report-doc .mt-2 { margin-top: 2mm; }
.report-doc .label-line { margin: 2mm 0 1mm; font-weight: bold; text-align: left; }
.report-doc .report-ol, .report-doc .report-ul { margin: 0 0 2mm 6mm; padding: 0; }
.report-doc .report-ol li, .report-doc .report-ul li { margin: 0 0 0.8mm; text-align: justify; }
.meta-table, .info-table { border-collapse: collapse; width: 100%; margin: 1mm 0 2mm; }
.meta-table td, .info-table td { padding: 0.3mm 0; vertical-align: top; font-size: 9pt; }
.meta-label, .info-label { width: 26mm; }
.meta-colon, .info-colon { width: 4mm; }
.info-label { width: 38mm; }
.team-indent { margin-left: 6mm; }
.report-table { width: 100%; border-collapse: collapse; margin: 2mm 0; font-size: 8.5pt; }
.report-table th, .report-table td { border: 0.5pt solid #000; padding: 1.2mm 1.5mm; vertical-align: top; }
.report-table th { text-align: center; font-weight: bold; background: #F2F2F2; }
.cell-no { width: 8%; text-align: center; }
.cell-center { text-align: center; }
.num-right { text-align: right; }
.finding-summary-title { margin-bottom: 1.2mm !important; }
.risk-chip { font-weight: bold; color: #111; }
.risk-tinggi, .risk-menengah, .risk-rendah { color: #111; }
.source-note { margin-top: 1mm !important; font-size: 8pt; text-align: left !important; }
.finding-block { margin-top: 5mm; page-break-inside: auto; }
.finding-title { margin: 0 0 2mm; font-size: 9.5pt; font-weight: bold; }
.action-plan-table { page-break-inside: auto; }
.row-total td { font-weight: bold; }
.sub-finding { margin: 1.5mm 0; }
.sub-title { font-weight: bold; margin: 0 0 0.8mm !important; text-align: left !important; }
.photo-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 4mm; margin: 3mm 0 1mm; }
.photo-grid figure { margin: 0; }
.photo-grid img { width: 100%; height: 45mm; object-fit: contain; border: 0.5pt solid #000; }
.photo-grid figcaption { margin-top: 0.8mm; text-align: center; font-size: 7.5pt; }
.signature-table { width: 100%; border-collapse: collapse; margin-top: 8mm; }
.signature-table td { border: none; width: 25%; padding: 2mm; text-align: center; vertical-align: top; font-size: 8.5pt; }
.sig-role { font-size: 8pt; text-transform: uppercase; letter-spacing: 0.4pt; margin-bottom: 1.5mm; }
.sig-space { height: 25mm; border: 0.5pt dashed #9ca3af; margin-bottom: 1.5mm; }
.sig-name { font-weight: bold; text-decoration: underline; }
.sig-title { margin-top: 0.5mm; }
.signature-note { margin-top: 6mm !important; font-size: 7.5pt; color: #374151; }
.sig-stamp { display: inline-block; margin: 0 0 1mm; padding: 0.5mm 2mm; border: 0.5pt solid #111; font-size: 7pt; font-weight: bold; letter-spacing: 0.5pt; }
.sig-meta { font-size: 7.5pt; color: #374151; margin-top: 0.5mm; }
.exec-signature { margin-top: 6mm; width: 70mm; margin-left: auto; page-break-inside: avoid; break-inside: avoid; text-align: left; }
.exec-signature .sig-space { height: 22mm; }
.signature-table td { break-inside: avoid; }
.mono { font-family: "Courier New", monospace; }
.avoid-break { page-break-inside: avoid; }
@media screen {
  .report-page { box-shadow: 0 1px 3px rgba(15, 23, 42, 0.10); }
}
@media print {
  @page { size: A4 portrait; margin: 0; }
  .report-page { margin: 0; page-break-after: always; box-shadow: none; }
  .report-page:last-child { page-break-after: auto; }
}
`;
