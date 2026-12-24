import { toPoints, type ReportContext, type ReportFinding, type ReportOptions } from "./reportHtml";

// Bentuk payload draft report (sama dengan yang disimpan backend).
export type ReportHeaderData = ReportOptions;

export type ReportActionPlanData = {
  id: string;
  text: string;
  pic_id: string | null;
  pic_jabatan: string;
  due_date: string;
  created_action_plan_id?: string | null;
};

export type ReportFindingData = {
  id: string;
  finding_id: string | null;
  judul: string;
  indikasi: string;
  kondisi: string;
  kriteria: string;
  kategori: string;
  faktor: string[];
  indikasi_risiko: string[];
  rekomendasi: string[];
  konfirmasi_nama: string;
  konfirmasi_jabatan: string;
  konfirmasi_isi: string;
  sub_temuan: Array<{ judul: string; isi: string }>;
  data_table: { headers: string[]; rows: string[][]; merges?: Array<{ r: number; c: number; rowspan: number; colspan: number }>; aligns?: string[]; widths?: number[] };
  sumber_data: string;
  sumber_foto: string;
  foto: string[];
  action_plans: ReportActionPlanData[];
};

export type ReportPayload = { header: ReportHeaderData; findings: ReportFindingData[] };

export type ReportSummary = {
  id: string;
  assignment_id: string | null;
  parent_id: string | null;
  version: number;
  status: string;
  title: string;
  nomor_laporan: string;
  findings_count: number;
  document_hash: string | null;
  created_at: string;
  updated_at: string;
  locked_at: string | null;
};

export type ReportFollowup = {
  id: string;
  finding_id: string;
  action_plan_id: string;
  finding_judul: string;
  tindakan: string;
  target_tanggal: string;
  pic_nama: string;
};

const newId = (): string => crypto.randomUUID();

/** Konversi konteks penugasan menjadi payload draft awal yang bisa diedit. */
export function contextToDraft(ctx: ReportContext, header: ReportHeaderData): ReportPayload {
  return {
    header,
    findings: ctx.findings.map((finding) => ({
      id: newId(),
      finding_id: finding.id,
      judul: finding.judul,
      indikasi: finding.indikasi_label,
      kondisi: finding.deskripsi,
      kriteria: finding.kriteria || "",
      kategori: finding.tipe_risiko || "",
      faktor: toPoints(finding.faktor_penyebab),
      indikasi_risiko: toPoints(finding.indikasi_risiko),
      rekomendasi: toPoints(finding.rekomendasi || finding.action_plan),
      konfirmasi_nama: "",
      konfirmasi_jabatan: "",
      konfirmasi_isi: finding.management_response || "",
      sub_temuan: [],
      data_table: { headers: [], rows: [], merges: [], aligns: [], widths: [] },
      sumber_data: "",
      sumber_foto: "",
      foto: [],
      action_plans: finding.plans.map((plan) => ({
        id: newId(),
        text: plan.tindakan,
        pic_id: plan.pic_id ?? null,
        pic_jabatan: plan.pic_jabatan,
        due_date: plan.target_tanggal,
        created_action_plan_id: null,
      })),
    })),
  };
}

/**
 * Konversi payload draft kembali ke konteks preview (renderer A4 yang sama).
 * `resolvePhoto` mengubah kunci foto R2 menjadi data URL yang sudah dimuat
 * (endpoint foto butuh Authorization, jadi tidak bisa dipakai langsung di src).
 */
export function draftToContext(
  ctx: ReportContext,
  payload: ReportPayload,
  resolvePhoto?: (key: string) => string | undefined
): ReportContext {
  const findings: ReportFinding[] = payload.findings.map((finding) => ({
    id: finding.id,
    nomor: "",
    no_laporan: payload.header.nomor_laporan || null,
    judul: finding.judul,
    deskripsi: finding.kondisi,
    kriteria: finding.kriteria || null,
    faktor_penyebab: finding.faktor.join("\n") || null,
    indikasi_risiko: finding.indikasi_risiko.join("\n") || null,
    rekomendasi: finding.rekomendasi.join("\n") || null,
    action_plan: finding.action_plans[0]?.text || null,
    prioritas: finding.indikasi,
    risk_level: null,
    tipe_risiko: "",
    nama_pt: null,
    periode: null,
    management_response: finding.konfirmasi_isi || null,
    created_at: "",
    indikasi_label: finding.indikasi,
    sub_temuan: finding.sub_temuan,
    data_table: finding.data_table,
    sumber_data: finding.sumber_data,
    sumber_foto: finding.sumber_foto,
    foto: resolvePhoto
      ? finding.foto.map((key) => resolvePhoto(key)).filter((src): src is string => Boolean(src))
      : finding.foto,
    konfirmasi_nama: finding.konfirmasi_nama,
    konfirmasi_jabatan: finding.konfirmasi_jabatan,
    konfirmasi_isi: finding.konfirmasi_isi,
    plans: finding.action_plans.map((plan) => ({
      id: plan.id,
      tindakan: plan.text,
      target_tanggal: plan.due_date,
      status: "",
      pic_nama: "",
      pic_jabatan: plan.pic_jabatan,
    })),
  }));
  return { ...ctx, findings };
}

export function emptyFinding(): ReportFindingData {
  return {
    id: newId(), finding_id: null, judul: "", indikasi: "Menengah", kondisi: "", kriteria: "", kategori: "",
    faktor: [], indikasi_risiko: [], rekomendasi: [], konfirmasi_nama: "", konfirmasi_jabatan: "",
    konfirmasi_isi: "", sub_temuan: [], data_table: { headers: [], rows: [], merges: [], aligns: [], widths: [] }, sumber_data: "",
    sumber_foto: "", foto: [], action_plans: [],
  };
}

export function emptyPlan(): ReportActionPlanData {
  return { id: newId(), text: "", pic_id: null, pic_jabatan: "", due_date: "", created_action_plan_id: null };
}
