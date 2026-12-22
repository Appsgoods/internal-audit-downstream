import test from "node:test";
import assert from "node:assert/strict";
import { buildReportPages, type ReportContext, type ReportOptions } from "./reportHtml.ts";

const baseTemplate: ReportContext["template"] = {
  executive: { title: "EXECUTIVE SUMMARY", opening: "", intro: "", closing_risk: "", closing_main: "", thanks: "" },
  audit: {
    title: "AUDIT REPORT",
    audit_title_prefix: "GENERAL AUDIT",
    labels: {
      no_ar: "No. AR", team: "Tim", penanggung_jawab: "Penanggung Jawab", team_leader: "Team Leader",
      anggota: "Anggota", tanggal: "Tanggal", periode: "Periode", dasar: "Dasar", scope: "Scope",
      scope_header: "Scope", tujuan: "Tujuan", teknik: "Teknik", latar: "Latar", hasil: "Hasil",
      overview: "Overview", sumber_data: "Sumber Data",
    },
    default_scope: [], default_tujuan: [], default_teknik: [],
  },
  finding: {
    confirmation_prefix: "Konfirmasi", faktor_label: "Faktor", indikasi_label: "Indikasi",
    kriteria_prefix: "Kriteria", rekomendasi_label: "Rekomendasi", action_label: "Action Plan",
  },
  signers: [],
};

const options: ReportOptions = {
  kota: "Jakarta", tanggal: "2026-01-05", kepada: "Direksi", tembusan: "", dari: "Manager Audit",
  nomor_laporan: "LHA-001", audit_title: "GENERAL AUDIT", tanggal_pemeriksaan: "2026-01-01",
  periode: "2026", dasar: "", scope: "", tujuan: "", teknik: "", latar: "", overview: "",
  overview_table: "", sumber_data: "",
};

test("halaman TTD laporan dirender dari document_signatures dengan status & hash", () => {
  const ctx: ReportContext = {
    template: baseTemplate,
    branding: { company_name: "PT Uji", company_city: "Jakarta", app_name: "IA", app_subtitle: "" },
    assignment: {
      id: "a-1", nomor_surat: "ST-1", judul: "Audit Uji", area_audit: "Keuangan",
      tanggal_mulai: null, tanggal_selesai: null, created_at: "2026-01-01", status: "Aktif",
    },
    team: {
      penanggung_jawab: { nama: "Manager Audit", jabatan: "Manager" },
      team_leader: { nama: "Supervisor Audit", jabatan: "Supervisor" },
      anggota: [],
    },
    findings: [],
    defaults: {
      nomor_laporan: "LHA-001", audit_title: "GENERAL AUDIT", periode: "2026",
      tanggal_pemeriksaan: "2026-01-01", dasar: [], scope: [], tujuan: [], teknik: [],
      latar: "", overview: "", sumber_data: "",
    },
    signatures: [
      {
        signer_name: "Ayu Manager", signer_role: "Manager", status: "signed",
        signed_at: "2026-01-02T00:00:00Z", signature_method: "digital",
        acting_as: "manager", delegation_id: "abcdefgh-1234",
      },
      { signer_name: "Budi Supervisor", signer_role: "Supervisor", status: "pending" },
    ],
    report_meta: { document_hash: "a".repeat(64), version: 3 },
  };

  const html = buildReportPages(ctx, options);
  assert.match(html, /Ayu Manager/);
  assert.match(html, /Budi Supervisor/);
  assert.match(html, /BELUM DITANDATANGANI/);
  assert.match(html, /Hash SHA-256/);
  assert.match(html, /Acting manager/);
  assert.match(html, /Versi dokumen 3/);
});

test("tanpa document_signatures, blok TTD diberi cap belum ditandatangani", () => {
  const ctx: ReportContext = {
    template: baseTemplate,
    branding: { company_name: "PT Uji", company_city: "Jakarta", app_name: "IA", app_subtitle: "" },
    assignment: {
      id: "a-1", nomor_surat: "ST-1", judul: "Audit Uji", area_audit: "Keuangan",
      tanggal_mulai: null, tanggal_selesai: null, created_at: "2026-01-01", status: "Aktif",
    },
    team: {
      penanggung_jawab: { nama: "Manager Audit", jabatan: "Manager" },
      team_leader: { nama: "Supervisor Audit", jabatan: "Supervisor" },
      anggota: [],
    },
    findings: [],
    defaults: {
      nomor_laporan: "LHA-001", audit_title: "GENERAL AUDIT", periode: "2026",
      tanggal_pemeriksaan: "2026-01-01", dasar: [], scope: [], tujuan: [], teknik: [],
      latar: "", overview: "", sumber_data: "",
    },
  };
  const html = buildReportPages(ctx, options);
  assert.match(html, /BELUM DITANDATANGANI/);
  assert.doesNotMatch(html, /Hash SHA-256/);
});
