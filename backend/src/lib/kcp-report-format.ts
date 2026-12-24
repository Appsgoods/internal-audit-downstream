// KCP Report Format Builder for IA-DS
// Menghasilkan struktur format KCP 100% dari data laporan

export interface AssignmentData {
  id: string;
  pkpt_id: string;
  nomor_surat: string;
  judul: string;
  area_audit: string;
  auditor_id: string;
  tanggal_mulai: string;
  tanggal_selesai: string;
  status: string;
  template_id: string | null;
  surat_tugas_text: string;
  created_by: string;
  created_at: string;
  updated_at: string;
  group_name?: string;
  pt_name?: string;
  pt_code?: string;
  plant_name?: string;
  plant_code?: string;
  audit_kind?: string;
  report_no?: string;
  inspection_date?: string;
  inspection_period?: string;
  team_json?: string;
  penanggung_jawab_nama?: string;
  penanggung_jawab_jabatan?: string;
  scope_items_json?: string;
  purpose_items_json?: string;
  technique_items_json?: string;
  background_narrative?: string;
  overview_narrative?: string;
  overview_tables_json?: string;
  tembusan_json?: string;
  penanggung_jawab?: string;
  team_leader?: string;
  anggota?: string[];
}

export interface FindingData {
  id: string;
  finding_key: string;
  title: string;
  risk_level: string;
  risk: string;  // alias for risk_level, for KCP format compatibility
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
  point_no?: number;
  narrative?: string;
  cause_bullets_json?: string;
  risk_bullets_json?: string;
  recommendation_narrative?: string;
  detail_tables_json?: string;
}

export interface CollabSnapshot {
  report_status: string;
  report_version: number;
  signers_draft: any[];
  sections: any[];
  drafts_total: number;
  drafts_complete: number;
  review_notes: any[];
  signers_summary: any[];
  activity: any[];
}

export interface KCPReportFormat {
  // HALAMAN 1: COVER
  cover: {
    group_name: string;
    tagline: string;
    pt_name: string;
    audit_kind: string;
    plant_name: string;
    department: string;
    report_no: string;
    inspection_date: string;
    inspection_period: string;
    logo_url: string;
  };

  // HALAMAN 2: EXECUTIVE SUMMARY (MEMO)
  exec_summary: {
    place: string;
    date: string;
    kepada: string[];
    dari: string;
    perihal: string;
    intro: string;
    findings_summary: any[];
    other_findings_text: string;
    closing: string;
    signature: {
      name: string;
      title: string;
      signed_at: string;
    };
  };

  // DETAIL REPORT
  detail_report: {
    report_no: string;
    team: {
      penanggung_jawab: string;
      team_leader: string;
      anggota: string[];
    };
    inspection_date: string;
    inspection_period: string;
    sections: {
      a_dasar: string;
      b_scope: string[];
      c_tujuan: string[];
      d_teknik: string;
      e_latar_belakang: string;
      f_overview_narrative: string;
      f_overview_tables: {
        title: string;
        columns: string[];
        rows: any[];
        footnote: string;
      }[];
    };
    findings_detail: any[];
  };

  // SIGNATURES
  signatures: {
    slot: string;
    signers: {
      name: string;
      role: string;
      signed_at: string;
      method: string;
      acting: string | null;
    }[];
  }[];

  // META
  meta: {
    document_version: number;
    status: string;
    classification: string;
  };
}

// Helper: extract assignment data from DB row
export function extractAssignment(row: any): AssignmentData {
  return {
    id: row.id,
    pkpt_id: row.pkpt_id,
    nomor_surat: row.nomor_surat,
    judul: row.judul,
    area_audit: row.area_audit,
    auditor_id: row.auditor_id,
    tanggal_mulai: row.tanggal_mulai,
    tanggal_selesai: row.tanggal_selesai,
    status: row.status,
    template_id: row.template_id,
    surat_tugas_text: row.surat_tugas_text,
    created_by: row.created_by,
    created_at: row.created_at,
    updated_at: row.updated_at,
    group_name: row.group_name,
    pt_name: row.pt_name,
    pt_code: row.pt_code,
    plant_name: row.plant_name,
    plant_code: row.plant_code,
    audit_kind: row.audit_kind,
    report_no: row.report_no,
    inspection_date: row.inspection_date,
    inspection_period: row.inspection_period,
    team_json: row.team_json,
    penanggung_jawab_nama: row.penanggung_jawab_nama,
    penanggung_jawab_jabatan: row.penanggung_jawab_jabatan,
    scope_items_json: row.scope_items_json,
    purpose_items_json: row.purpose_items_json,
    technique_items_json: row.technique_items_json,
    background_narrative: row.background_narrative,
    overview_narrative: row.overview_narrative,
    overview_tables_json: row.overview_tables_json,
    tembusan_json: row.tembusan_json,
    penanggung_jawab: row.penanggung_jawab,
    team_leader: row.team_leader,
    anggota: row.anggota,
  };
}

// Helper: parse findings from JSON string
export function parseFindings(jsonStr: string): FindingData[] {
  try {
    return JSON.parse(jsonStr);
  } catch {
    return [];
  }
}

// Helper: build KCP report format
export function buildKCPReportFormat({
  report,
  assignment,
  findings,
  signatures,
  collab,
  user,
  canonicalRole,
}: {
  report: any;
  assignment: AssignmentData | null;
  findings: FindingData[];
  signatures: any[];
  collab: CollabSnapshot | null;
  user: any;
  canonicalRole: () => string;
}): KCPReportFormat {
  // 1. Ambil metadata dari penugasan + laporan
  const ptName = assignment?.pt_name || report.pt_name || "PT. ???";
  const ptCode = assignment?.pt_code || report.pt_code || "CBU";
  const plantName = assignment?.plant_name || report.plant_name || "KCP";
  const plantCode = assignment?.plant_code || report.plant_code || "KCP";
  const groupName = assignment?.group_name || "CITRA BORNEO INDAH GROUP";
  const auditKind = assignment?.audit_kind || report.audit_kind || "GENERAL AUDIT";
  const reportNo = assignment?.report_no || report.report_no || generateReportNo(ptCode, new Date().getFullYear());
  const inspectionDate = assignment?.inspection_date || report.inspection_date || "";
  const inspectionPeriod = assignment?.inspection_period || report.inspection_period || "";

  // 2. Tim pemeriksa dari assignment
  const team = assignment?.team_json
    ? JSON.parse(assignment.team_json)
    : { penanggung_jawab: null, team_leader: null, anggota: [] };

  // 3. Urutkan findings berdasarkan point_no, lalu berdasarkan sort_order
  const sortedFindings = [...findings]
    .filter((f: FindingData) => !f.already_exists)
    .sort((a: FindingData, b: FindingData) => {
      const an = a.point_no ?? b.sort_order ?? 99;
      const bn = b.point_no ?? a.sort_order ?? 99;
      return an - bn;
    });

  // 4. Bangun findings detail dengan data lengkap
  const findingsDetail = sortedFindings.map((f: FindingData) => ({
    point_no: f.point_no ?? sortedFindings.indexOf(f) + 1,
    title: f.title,
    risk: f.risk_level ?? "Menengah",
    narrative: f.narrative || "",
    cause_bullets: f.cause_bullets_json
      ? JSON.parse(f.cause_bullets_json)
      : (f.cause ? [f.cause] : []),
    risk_bullets: f.risk_bullets_json
      ? JSON.parse(f.risk_bullets_json)
      : (f.risk ? [f.risk] : []),
    recommendation: f.recommendation_narrative ?? (f.recommendation || ""),
    detail_tables: f.detail_tables_json ? JSON.parse(f.detail_tables_json) : [],
  }));

  // 5. Bangun exec summary findings
  const findingsSummary = sortedFindings.map((f: FindingData) => ({
    point_no: f.point_no ?? 0,
    title: f.title,
    risk: f.risk_level ?? "Menengah",
    narrative: f.narrative || "",
    cause_bullets: f.cause_bullets_json ? JSON.parse(f.cause_bullets_json) : [],
    risk_bullets: f.risk_bullets_json ? JSON.parse(f.risk_bullets_json) : [],
    recommendation: f.recommendation_narrative ?? (f.recommendation || ""),
  }));

  // 6. Tembusan default
  const tembusan = assignment?.tembusan_json
    ? JSON.parse(assignment.tembusan_json)
    : [
        "CFO PT. " + ptName,
        "CEO " + groupName,
      ];

  return {
    // HALAMAN 1: COVER
    cover: {
      group_name: groupName,
      tagline: "Karya Nyata Untuk Negeri",
      pt_name: ptName,
      audit_kind: auditKind,
      plant_name: plantName,
      department: "INTERNAL AUDIT DEPARTMENT",
      report_no: reportNo,
      inspection_date: inspectionDate,
      inspection_period: inspectionPeriod,
      logo_url: "/api/branding/logo",
    },

    // HALAMAN 2: EXECUTIVE SUMMARY (MEMO)
    exec_summary: {
      place: "Pangkalan Bun",
      date: new Date().toLocaleDateString("id-ID", {
        year: "numeric",
        month: "long",
        day: "numeric",
      }),
      kepada: [`CEO PT. ${ptName}`, "CFO PT. ${ptName}", "Group Head Internal Audit"],
      dari: `Head of Internal Audit PT. ${ptName}`,
      perihal: `Executive Summary - Audit Report No. ${reportNo} PT ${ptName}`,
      intro:
        "Kami telah melakukan pemeriksaan kinerja dan produktivitas " +
        plantName +
        " periode " +
        "01 Januari - 31 Juli 2026" +
        ". Pemeriksaan meliputi evaluasi dokumen, pengamatan lapangan, permintaan keterangan kepada pejabat terkait, serta berbagai pendekatan lain yang sistematis dan teratur yang kami pandang perlu untuk mengevaluasi data dan pengembangan informasi.",
      findings_summary: findingsSummary,
      other_findings_text:
        "Selain point-point di atas, masih terdapat " +
        (collab?.drafts_total ?? 0) +
        " temuan dengan indikasi risiko menengah dan " +
        Math.max(0, (collab?.drafts_total ?? 0) - 8) +
        " temuan dengan indikasi risiko rendah. Untuk lebih detail, dapat dilihat pada laporan general audit pemeriksaan PT " +
        ptName +
        ", Tbk pada " +
        plantCode +
        " Plant.",
      closing:
        "Demikian ikhtisar hasil pemeriksaan PT " +
        ptName +
        " Tbk yang dapat disampaikan. Kami harapkan tanggapan serta tindak lanjut atas rekomendasi pada Audit Report terlampir.",
      signature: {
        name:
          assignment?.penanggung_jawab_nama ||
          user?.nama ||
          "Trisnawan Partogi Buala Harefa",
        title:
          assignment?.penanggung_jawab_jabatan ||
          "Head of Internal Audit PT " + ptName + " Tbk",
        signed_at: new Date().toISOString().split("T")[0],
      },
    },

    // DETAIL REPORT
    detail_report: {
      report_no: reportNo,
      team: {
        penanggung_jawab: team.penanggung_jawab || "",
        team_leader: team.team_leader || "",
        anggota: team.anggota || [],
      },
      inspection_date:
        assignment?.tanggal_mulai && assignment?.tanggal_selesai
          ? assignment.tanggal_mulai + " s/d " + assignment.tanggal_selesai
          : inspectionPeriod,
      inspection_period: inspectionPeriod,
      sections: {
        a_dasar:
          assignment?.background_narrative ||
          "Surat tugas Internal Audit Head No.005/CBU/ST-IA/VII/2026",
        b_scope:
          assignment?.scope_items_json
            ? JSON.parse(assignment.scope_items_json).map((s: string) => s)
            : [
                "Perencanaan Produksi " + plantName,
                "Proses Produksi " + plantName,
                "Cost Produksi",
                "Pengawasan Kualitas Produksi",
                "Pelaporan Hasil Produksi",
              ],
        c_tujuan:
          assignment?.purpose_items_json ||
          JSON.parse(
            assignment?.purpose_items_json ||
              '[{"id":"1","label":"Mengevaluasi pencapaian target yang telah ditetapkan Manajemen."},{"id":"2","label":"Mengevaluasi kelayakan sistem, prosedur, data dan laporan..."},{"id":"3","label":"Menilai dan menjaga aset perusahaan."},{"id":"4","label":"Memberikan kesesuaian dengan kebijakan, prosedur, hukum..."},{"id":"5","label":"Meningkatkan efisiensi operasional perusahaan."},{"id":"6","label":"Memeriksa kesesuaian transaksi terhadap aturan..."}]'
          ),
        d_teknik:
          assignment?.technique_items_json ||
          JSON.parse(
            assignment?.technique_items_json ||
              '[{"id":"1","label":"Analisa Data"},{"id":"2","label":"Melakukan interview dengan pejabat terkait"},{"id":"3","label":"Pendekatan lain sistematis dan teratur"}]'
          ),
        e_latar_belakang: assignment?.background_narrative || "Kernel Crushing Plant (KCP) PT " + ptName,
        f_overview_narrative:
          assignment?.overview_narrative ||
          "Dari hasil review produksi KCP Plant, ditemukan beberapa area yang memerlukan perhatian dari manajemen mengenai pencapaian target, efisiensi operasional, serta kepatuhan prosedur standar.",
        f_overview_tables: [],
      },
      findings_detail: findingsDetail,
    },

    // SIGNATURES
    signatures: [
      {
        slot: "prepared",
        signers: signatures.length > 0 ? signatures : [
          {
            name: user?.nama || "Auditor",
            role: user?.role || "Staff Auditor",
            signed_at: new Date().toISOString().split("T")[0],
            method: "digital",
            acting: null,
          },
        ],
      },
      {
        slot: "reviewed",
        signers: [],
      },
      {
        slot: "approved",
        signers: [],
      },
      {
        slot: "received",
        signers: [],
      },
    ],

    // META
    meta: {
      document_version: 1,
      status: collab?.report_status || "draft",
      classification: "RAHASIA",
    },
  };
}

// Helper: generate report number
export function generateReportNo(ptCode: string, year: number): string {
  const romanNumerals = ["", "I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX"];
  const roman = romanNumerals[1] || "I";
  return `001/${ptCode}/AR-IR/${roman}/${year}`;
}