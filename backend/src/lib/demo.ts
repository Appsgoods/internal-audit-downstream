import { hashPassword } from "./password";
import { writeLog } from "./audit";
import { createNotification } from "./notifications";
import { deriveFindingStatus } from "./finding-status";
import { dashboardStatsStatement } from "./dashboard-stats";

// Mode Demo Portofolio: data contoh fiktif yang terpisah dari data asli
// (penanda is_demo pada findings/users). Sengaja memakai namaPT fiktif dan
// akun demo khusus portofolio.local agar tidak pernah tertukar dengan data
// nyata, dan bisa dihapus sekali klik dari panel Admin.

export type DemoModeState = { active: boolean; activated_at?: string; activated_by?: string };

export type DemoCounts = {
  users: number;
  findings: number;
  action_plans: number;
  evidence: number;
  analytics_imports: number;
  comments: number;
};

export type DemoStatus = {
  active: boolean;
  has_artifacts: boolean;
  counts: DemoCounts;
};

async function saveAppSetting(db: D1Database, key: string, value: unknown, updatedBy: string) {
  await db.prepare(
    `INSERT INTO app_settings (key, value, updated_by, updated_at) VALUES (?, ?, ?, ?)
     ON CONFLICT(key) DO UPDATE SET value = excluded.value, updated_by = excluded.updated_by, updated_at = excluded.updated_at`
  ).bind(key, JSON.stringify(value), updatedBy, new Date().toISOString()).run();
}

export async function getDemoMode(db: D1Database): Promise<DemoModeState> {
  const row = await db.prepare("SELECT value FROM app_settings WHERE key = 'demo_mode'")
    .first<{ value: string }>();
  if (!row) return { active: false };
  try {
    const parsed = JSON.parse(row.value) as Partial<DemoModeState>;
    return { active: parsed.active === true, activated_at: parsed.activated_at, activated_by: parsed.activated_by };
  } catch {
    return { active: false };
  }
}

export async function setDemoMode(db: D1Database, state: DemoModeState, updatedBy: string): Promise<void> {
  await saveAppSetting(db, "demo_mode", state, updatedBy);
}

export function generateTempPassword(length = 12): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => alphabet[b % alphabet.length]).join("");
}

type Actor = { id: string; nama: string; role: string };

const DEMO_PIC_EMAIL = "pic.demo@portofolio.local";
const DEMO_AUDITOR_EMAIL = "auditor.demo@portofolio.local";

async function ensureDemoUser(
  db: D1Database,
  email: string,
  nama: string,
  role: "PIC" | "Auditor",
  departemen: string
): Promise<{ id: string; password: string }> {
  const existing = await db.prepare("SELECT id, is_demo FROM users WHERE email = ?")
    .bind(email).first<{ id: string; is_demo: number }>();
  if (existing && existing.is_demo !== 1) {
    throw new Error(`Email demo ${email} sudah dipakai akun asli. Ganti email akun asli atau hubungi pengembang.`);
  }
  const password = generateTempPassword(12);
  const hash = await hashPassword(password);
  const now = new Date().toISOString();
  if (existing) {
    // Rotasi kata sandi demo setiap aktivasi agar kredensial yang dibagikan
    // saat demo selalu yang terbaru dan hanya tampil sekali di respons ini.
    // Role/mode akses dinormalkan agar akun demo tidak pernah menjadi Admin
    // atau Manajemen read-only karena perubahan manual sebelumnya.
    await db.prepare(
      `UPDATE users SET password_hash = ?, nama = ?, role = ?, departemen = ?, is_active = 1,
         access_mode = 'normal', session_version = session_version + 1 WHERE id = ?`
    ).bind(hash, nama, role, departemen, existing.id).run();
    return { id: existing.id, password };
  }
  const id = crypto.randomUUID();
  await db.prepare(
    "INSERT INTO users (id, nama, email, password_hash, role, departemen, is_active, is_demo, created_at) VALUES (?, ?, ?, ?, ?, ?, 1, 1, ?)"
  ).bind(id, nama, email, hash, role, departemen, now).run();
  return { id, password };
}

function datePlus(days: number): string {
  const d = new Date(Date.now() + days * 24 * 60 * 60 * 1000);
  return d.toISOString().slice(0, 10);
}

function isoOffset(days: number, minutes = 0): string {
  return new Date(Date.now() + days * 86400000 + minutes * 60000).toISOString();
}

type DemoPlan = {
  tindakan: string;
  jenis: string;
  status: string;
  targetOffsetDays: number;
  evidence?: { kind: "pdf" | "png"; fileName: string };
};

type DemoComment = { role: "PIC" | "Auditor"; content: string; offsetDays: number };

type DemoFinding = {
  judul: string;
  kondisi: string;
  sebab: string;
  akibat: string;
  rekomendasi: string;
  prioritas: string;
  nilai: number;
  riskLevel: "High" | "Medium" | "Low";
  tipeRisiko: string;
  closed?: boolean;
  plans: DemoPlan[];
  comments?: DemoComment[];
};

const DEMO_FINDINGS: DemoFinding[] = [
  {
    judul: "Selisih stok gudang belum terinvestigasi penuh",
    kondisi: "Hasil stock opname menunjukkan selisih antara catatan sistem dan fisik pada sebagian item.",
    sebab: "Mutasi barang antar-gudang belum selalu dicatat pada hari yang sama.",
    akibat: "Nilai persediaan berisiko tidak akurat dan menunda penutupan periode.",
    rekomendasi: "Lakukan investigasi selisih per item, perbaiki pencatatan mutasi, dan lakukan stock opname ulang terbatas.",
    prioritas: "Tinggi",
    nilai: 125000000,
    riskLevel: "High",
    tipeRisiko: "Operasional",
    closed: true,
    plans: [
      { tindakan: "Investigasi dan jurnal koreksi selisih stok", jenis: "Korektif", status: "Terverifikasi", targetOffsetDays: -20 },
      { tindakan: "Terapkan checklist mutasi harian antar-gudang", jenis: "Preventif", status: "Terverifikasi", targetOffsetDays: -10 },
    ],
    comments: [
      { role: "PIC", content: "Jurnal koreksi sudah diposting dan checklist mutasi sudah berjalan.", offsetDays: -8 },
      { role: "Auditor", content: "Sudah saya periksa, bukti lengkap. Temuan ditutup.", offsetDays: -7 },
    ],
  },
  {
    judul: "Piutang melewati batas umur kebijakan kredit",
    kondisi: "Sejumlah faktur jatuh tempo melewati batas umur piutang yang ditetapkan perusahaan contoh.",
    sebab: "Monitoring umur piutang belum dilakukan terjadwal dan tindak lanjut penagihan tidak terdokumentasi.",
    akibat: "Risiko piutang tak tertagih meningkat dan arus kas terganggu.",
    rekomendasi: "Susun aging piutang mingguan, tetapkan PIC penagihan per pelanggan, dan dokumentasikan setiap tindak lanjut.",
    prioritas: "Tinggi",
    nilai: 480000000,
    riskLevel: "High",
    tipeRisiko: "Keuangan",
    plans: [
      {
        tindakan: "Buat aging piutang dan rencana penagihan per pelanggan",
        jenis: "Korektif",
        status: "Selesai",
        targetOffsetDays: -3,
        evidence: { kind: "pdf", fileName: "aging-piutang-dan-rencana-penagihan.pdf" },
      },
    ],
    comments: [
      { role: "PIC", content: "Aging piutang sudah dibuat, mohon diperiksa untuk verifikasi.", offsetDays: -2 },
      { role: "Auditor", content: "Terima kasih, saya cek dulu kelengkapan lampirannya.", offsetDays: -1 },
    ],
  },
  {
    judul: "Lembur karyawan melebihi anggaran departemen",
    kondisi: "Realisasi biaya lembur beberapa bulan terakhir melampaui anggaran departemen terkait.",
    sebab: "Persetujuan lembur belum selalu dibandingkan dengan sisa anggaran sebelum dilaksanakan.",
    akibat: "Biaya operasional membengkak tanpa tambahan output yang sebanding.",
    rekomendasi: "Tambahkan kontrol persetujuan lembur berbasis sisa anggaran dan laporan bulanan ke manajemen.",
    prioritas: "Sedang",
    nilai: 35000000,
    riskLevel: "Medium",
    tipeRisiko: "SDM",
    plans: [
      { tindakan: "Rancang kontrol persetujuan lembur berbasis anggaran", jenis: "Preventif", status: "Jalan", targetOffsetDays: 14 },
    ],
  },
  {
    judul: "Dokumen pendukung transaksi tidak lengkap",
    kondisi: "Sebagian sampel transaksi belum memiliki dokumen pendukung yang lengkap pada arsipnya.",
    sebab: "Checklist kelengkapan dokumen belum dipakai konsisten oleh tim operasional.",
    akibat: "Penelusuran audit dan pertanggungjawaban transaksi menjadi lambat.",
    rekomendasi: "Lengkapi dokumen sampel yang kurang dan terapkan checklist sebelum pengajuan pembayaran.",
    prioritas: "Sedang",
    nilai: 15000000,
    riskLevel: "Medium",
    tipeRisiko: "Kepatuhan",
    plans: [
      {
        tindakan: "Lengkapi dokumen pendukung sampel temuan",
        jenis: "Korektif",
        status: "Perlu Perbaikan",
        targetOffsetDays: -5,
        evidence: { kind: "png", fileName: "bukti-checklist-kelengkapan-dokumen.png" },
      },
    ],
    comments: [
      { role: "Auditor", content: "Masih ada dua dokumen yang kurang, mohon dilengkapi.", offsetDays: -3 },
      { role: "PIC", content: "Baik, sedang kami lengkapi dari arsip keuangan.", offsetDays: -2 },
    ],
  },
  {
    judul: "Program insentif sales tidak sesuai ketentuan",
    kondisi: "Perhitungan insentif pada sampel menunjukkan pembayaran di luar kriteria program.",
    sebab: "Validasi kriteria program sebelum pembayaran belum dilakukan oleh fungsi terkait.",
    akibat: "Perusahaan membayar insentif yang tidak seharusnya dan menciptakan preseden yang keliru.",
    rekomendasi: "Hitung ulang sampel, pulihkan kelebihan pembayaran sesuai ketentuan, dan perkuat validasi sebelum pembayaran.",
    prioritas: "Tinggi",
    nilai: 210000000,
    riskLevel: "High",
    tipeRisiko: "Keuangan",
    plans: [
      { tindakan: "Hitung ulang insentif sampel dan susulkan koreksi", jenis: "Korektif", status: "Jalan", targetOffsetDays: 21 },
      { tindakan: "Buat lembar validasi kriteria sebelum pembayaran insentif", jenis: "Preventif", status: "Belum Jalan", targetOffsetDays: 40 },
    ],
    comments: [
      { role: "PIC", content: "Perhitungan ulang sedang berjalan untuk sampel bulan lalu.", offsetDays: -1 },
    ],
  },
  {
    judul: "Akses sistem pengguna pindah bagian tidak diperbarui",
    kondisi: "Akun sistem milik karyawan yang berpindah bagian masih memiliki akses lama.",
    sebab: "Mutasi karyawan belum selalu diteruskan ke pengelola akses sistem.",
    akibat: "Risiko akses tidak sah terhadap data pada bagian lama.",
    rekomendasi: "Tinjau seluruh akun hasil mutasi dan sesuaikan hak akses berdasarkan jabatan baru.",
    prioritas: "Rendah",
    nilai: 0,
    riskLevel: "Low",
    tipeRisiko: "Teknologi Informasi",
    plans: [
      { tindakan: "Tinjau dan sesuaikan hak akses hasil mutasi", jenis: "Korektif", status: "Belum Jalan", targetOffsetDays: 30 },
    ],
  },
];

type PlanRow = DemoPlan & { id: string; evidenceKey?: string };

type PreparedFinding = {
  finding: DemoFinding;
  id: string;
  nomor: string;
  status: string;
  plans: PlanRow[];
};

const DEMO_PDF_BYTES = new TextEncoder().encode(
  "%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 300 200]>>endobj\ntrailer<</Root 1 0 R>>\n%%EOF\n"
);

function demoPngBytes(): Uint8Array {
  const b64 = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  const binary = atob(b64);
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function planTimeline(status: string): Array<{ type: string; statusAfter: string; role: "PIC" | "Auditor"; detail: string }> {
  const timeline: Array<{ type: string; statusAfter: string; role: "PIC" | "Auditor"; detail: string }> = [
    { type: "PLAN_CREATED", statusAfter: "Belum Jalan", role: "Auditor", detail: "Action Plan dibuat dari hasil audit." },
  ];
  if (["Jalan", "Selesai", "Terverifikasi", "Perlu Perbaikan"].includes(status)) {
    timeline.push({ type: "PIC_PROGRESS", statusAfter: "Jalan", role: "PIC", detail: "PIC mulai mengerjakan tindak lanjut." });
  }
  if (["Selesai", "Terverifikasi", "Perlu Perbaikan"].includes(status)) {
    timeline.push({ type: "PIC_SUBMIT", statusAfter: "Selesai", role: "PIC", detail: "PIC mengirim tindak lanjut untuk diverifikasi." });
  }
  if (status === "Terverifikasi") {
    timeline.push({ type: "AUDITOR_VERIFY", statusAfter: "Terverifikasi", role: "Auditor", detail: "Auditor memverifikasi Action Plan." });
  }
  if (status === "Perlu Perbaikan") {
    timeline.push({ type: "AUDITOR_RETURN", statusAfter: "Perlu Perbaikan", role: "Auditor", detail: "Auditor meminta perbaikan Action Plan." });
  }
  return timeline;
}

export async function seedDemo(
  db: D1Database,
  bucket: R2Bucket,
  actor: Actor
): Promise<
  | { alreadyActive: true }
  | { alreadyActive: false; findingsCreated: number; credentials: { pic: { email: string; password: string }; auditor: { email: string; password: string } } }
> {
  const existingCount = await db.prepare("SELECT COUNT(*) AS c FROM findings WHERE is_demo = 1")
    .first<{ c: number }>();
  if ((existingCount?.c ?? 0) > 0) return { alreadyActive: true };

  // Cek bentrok email SEBELUM menulis apa pun agar aktivasi gagal bersih,
  // bukan meninggalkan separuh akun demo.
  const conflicts = await db.prepare("SELECT email, is_demo FROM users WHERE email IN (?, ?)")
    .bind(DEMO_PIC_EMAIL, DEMO_AUDITOR_EMAIL).all<{ email: string; is_demo: number }>();
  const conflicting = (conflicts.results ?? []).filter((row) => row.is_demo !== 1);
  if (conflicting.length) {
    throw new Error(`Email demo (${conflicting.map((row) => row.email).join(", ")}) sudah dipakai akun asli. Ubah email akun itu terlebih dahulu.`);
  }

  const pic = await ensureDemoUser(db, DEMO_PIC_EMAIL, "PIC Demo", "PIC", "Operasional (Demo)");
  const auditor = await ensureDemoUser(db, DEMO_AUDITOR_EMAIL, "Auditor Demo", "Auditor", "Internal Audit (Demo)");

  const now = new Date().toISOString();
  const stamp = now.slice(0, 10).replace(/-/g, "");

  // Siapkan id dan status konsisten dulu (status temuan diturunkan dari status
  // action plan, sama seperti alur nyata) sebelum menulis apa pun.
  const prepared: PreparedFinding[] = DEMO_FINDINGS.map((finding) => {
    const plans: PlanRow[] = finding.plans.map((plan) => ({ ...plan, id: crypto.randomUUID() }));
    const counts = {
      total: plans.length,
      verified: plans.filter((p) => p.status === "Terverifikasi").length,
      returned: plans.filter((p) => p.status === "Perlu Perbaikan").length,
      waiting: plans.filter((p) => p.status === "Selesai").length,
      in_progress: plans.filter((p) => p.status === "Jalan").length,
    };
    return {
      finding,
      id: crypto.randomUUID(),
      nomor: `DEMO-${stamp}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`,
      status: deriveFindingStatus(counts, finding.closed ? "Closed" : null),
      plans,
    };
  });

  // Unggah bukti contoh lebih dulu: bila R2 gagal, belum ada baris database
  // setengah jadi yang tertinggal.
  const uploadedKeys: string[] = [];
  try {
    for (const item of prepared) {
      for (const plan of item.plans) {
        if (!plan.evidence) continue;
        const isPdf = plan.evidence.kind === "pdf";
        const key = `evidence/${item.id}/${plan.id}/${crypto.randomUUID()}.${isPdf ? "pdf" : "png"}`;
        const bytes = isPdf ? DEMO_PDF_BYTES : demoPngBytes();
        const contentType = isPdf ? "application/pdf" : "image/png";
        await bucket.put(key, bytes, { httpMetadata: { contentType } });
        uploadedKeys.push(key);
        plan.evidenceKey = key;
      }
    }
  } catch (error) {
    await deleteR2Objects(bucket, uploadedKeys);
    throw error;
  }

  const statements: D1PreparedStatement[] = [];
  for (const item of prepared) {
    const f = item.finding;
    statements.push(
      db.prepare(
        `INSERT INTO findings
          (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, faktor_penyebab, indikasi_risiko, rekomendasi,
           action_plan, prioritas, risk_level, tipe_risiko, nilai_temuan, status, workflow_status, created_by, created_at, updated_at, is_demo)
         VALUES (?, ?, ?, 'Mode Demo Portofolio', 'PT Contoh Demo (Fiktif)', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
      ).bind(
        item.id, item.nomor, `DEMO-2026-${String(prepared.indexOf(item) + 1).padStart(3, "0")}`,
        f.judul, f.kondisi, f.sebab, f.akibat, f.rekomendasi, f.plans[0].tindakan,
        f.prioritas, f.riskLevel, f.tipeRisiko, f.nilai, item.status,
        item.status === "Closed" ? "closed" : item.status === "In Progress" ? "in_progress" : item.status === "Menunggu Verifikasi" ? "waiting_verification" : item.status === "Perlu Perbaikan" ? "needs_revision" : "open",
        auditor.id, isoOffset(-30), isoOffset(-1)
      )
    );
    for (const plan of item.plans) {
      const verified = plan.status === "Terverifikasi";
      statements.push(
        db.prepare(
          `INSERT INTO action_plans
            (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, verified_by, verified_at, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          plan.id, item.id, plan.tindakan, plan.jenis, pic.id, datePlus(plan.targetOffsetDays), plan.status,
          verified ? auditor.id : null, verified ? isoOffset(-5) : null, isoOffset(-30), isoOffset(-2)
        )
      );
      const timeline = planTimeline(plan.status);
      timeline.forEach((step, index) => {
        statements.push(
          db.prepare(
            `INSERT INTO action_plan_activities
              (id, action_plan_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            crypto.randomUUID(), plan.id, step.role === "PIC" ? pic.id : auditor.id, step.role,
            step.type, step.detail, step.statusAfter, isoOffset(-25 + index * 3, index * 15)
          )
        );
      });
      if (plan.evidenceKey) {
        const isPdf = plan.evidence?.kind === "pdf";
        const size = isPdf ? DEMO_PDF_BYTES.byteLength : demoPngBytes().byteLength;
        statements.push(
          db.prepare(
            `INSERT INTO evidence_files
              (id, action_plan_id, finding_id, uploaded_by, r2_key, file_name, content_type, size_bytes, created_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
          ).bind(
            crypto.randomUUID(), plan.id, item.id, pic.id, plan.evidenceKey,
            plan.evidence?.fileName || "bukti-demo", isPdf ? "application/pdf" : "image/png", size, isoOffset(-2)
          )
        );
      }
    }
    statements.push(
      db.prepare(
        `INSERT INTO finding_activities
          (id, finding_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
         VALUES (?, ?, ?, 'Auditor', 'FINDING_CREATE', ?, 'Open', ?)`
      ).bind(crypto.randomUUID(), item.id, auditor.id, `Temuan demo dibuat: ${f.judul}`, isoOffset(-30))
    );
    if (item.status === "Closed") {
      statements.push(
        db.prepare("UPDATE findings SET verified_by = ?, verified_at = ?, closed_by = ?, closed_at = ? WHERE id = ?")
          .bind(auditor.id, isoOffset(-7), auditor.id, isoOffset(-7), item.id)
      );
      statements.push(
        db.prepare(
          `INSERT INTO finding_activities
            (id, finding_id, actor_user_id, actor_role, activity_type, detail, status_after, created_at)
           VALUES (?, ?, ?, 'Auditor', 'FINDING_VERIFY', 'Temuan diverifikasi dan ditutup.', 'Closed', ?)`
        ).bind(crypto.randomUUID(), item.id, auditor.id, isoOffset(-7))
      );
    }
    for (const comment of f.comments ?? []) {
      statements.push(
        db.prepare(
          `INSERT INTO comments (id, finding_id, action_plan_id, user_id, content, created_at, updated_at)
           VALUES (?, ?, NULL, ?, ?, ?, ?)`
        ).bind(
          crypto.randomUUID(), item.id, comment.role === "PIC" ? pic.id : auditor.id,
          comment.content, isoOffset(comment.offsetDays), isoOffset(comment.offsetDays)
        )
      );
    }
  }
  statements.push(dashboardStatsStatement(db, 1));
  await db.batch(statements);

  // Notifikasi contoh agar lonceng dan daftar notifikasi terlihat hidup.
  const waiting = prepared.find((item) => item.status === "Menunggu Verifikasi");
  if (waiting) {
    await createNotification(db, {
      userId: auditor.id,
      findingId: waiting.id,
      actionPlanId: waiting.plans.find((plan) => plan.status === "Selesai")?.id ?? null,
      type: "SUBMISSION",
      title: "Tindak lanjut menunggu verifikasi",
      message: "PIC Demo mengirim Action Plan untuk diverifikasi.",
    });
  }
  const returned = prepared.find((item) => item.status === "Perlu Perbaikan");
  if (returned) {
    await createNotification(db, {
      userId: pic.id,
      findingId: returned.id,
      actionPlanId: returned.plans[0]?.id ?? null,
      type: "RETURNED",
      title: "Action Plan perlu perbaikan",
      message: "Silakan perbaiki Action Plan sesuai catatan auditor.",
    });
  }
  const inProgress = prepared.find((item) => item.status === "In Progress" && item.plans.some((plan) => plan.status === "Jalan"));
  if (inProgress) {
    await createNotification(db, {
      userId: pic.id,
      findingId: inProgress.id,
      actionPlanId: inProgress.plans.find((plan) => plan.status === "Jalan")?.id ?? null,
      type: "ASSIGNMENT",
      title: "Temuan baru ditugaskan",
      message: `${inProgress.finding.judul} (${inProgress.nomor})`,
    });
  }

  await setDemoMode(db, { active: true, activated_at: now, activated_by: actor.id }, actor.id);
  await writeLog(db, actor, "DEMO_ACTIVATED", `Mode Demo Portofolio diaktifkan (${prepared.length} temuan fiktif dibuat)`);
  return {
    alreadyActive: false,
    findingsCreated: prepared.length,
    credentials: {
      pic: { email: DEMO_PIC_EMAIL, password: pic.password },
      auditor: { email: DEMO_AUDITOR_EMAIL, password: auditor.password },
    },
  };
}

async function deleteR2Objects(bucket: R2Bucket, keys: string[]) {
  for (const key of keys) {
    await bucket.delete(key).catch((error) => console.error("R2 delete failed (cleanup manual bila perlu):", key, error));
  }
}

function collectReportPhotoKeys(findingsJson: string): string[] {
  const keys: string[] = [];
  try {
    const parsed = JSON.parse(findingsJson) as Array<{ foto?: unknown }>;
    for (const finding of parsed) {
      for (const key of Array.isArray(finding.foto) ? finding.foto : []) {
        if (typeof key === "string" && key) keys.push(`report-photos/${key}`);
      }
    }
  } catch {
    /* report lama tanpa JSON valid: tidak ada foto yang dikenali */
  }
  return keys;
}

/** Ringkasan artefak demo untuk panel Admin (aktif + sisa akun/data). */
export async function getDemoStatus(db: D1Database): Promise<DemoStatus> {
  const mode = await getDemoMode(db);
  const row = await db.prepare(`SELECT
      (SELECT COUNT(*) FROM users WHERE is_demo = 1) AS users,
      (SELECT COUNT(*) FROM findings WHERE is_demo = 1) AS findings,
      (SELECT COUNT(*) FROM action_plans
        WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)
           OR pic_id IN (SELECT id FROM users WHERE is_demo = 1)) AS action_plans,
      (SELECT COUNT(*) FROM evidence_files
        WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)
           OR uploaded_by IN (SELECT id FROM users WHERE is_demo = 1)) AS evidence,
      (SELECT COUNT(*) FROM analytics_imports
        WHERE created_by IN (SELECT id FROM users WHERE is_demo = 1)) AS analytics_imports,
      (SELECT COUNT(*) FROM comments
        WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)
           OR finding_id IN (SELECT id FROM findings WHERE is_demo = 1)) AS comments
    `).first<DemoCounts>();
  const counts: DemoCounts = {
    users: row?.users ?? 0,
    findings: row?.findings ?? 0,
    action_plans: row?.action_plans ?? 0,
    evidence: row?.evidence ?? 0,
    analytics_imports: row?.analytics_imports ?? 0,
    comments: row?.comments ?? 0,
  };
  const hasArtifacts = mode.active || Object.values(counts).some((n) => n > 0);
  return { active: mode.active, has_artifacts: hasArtifacts, counts };
}

/**
 * Hapus SELURUH jejak Mode Demo: akun demo, temuan/plan/bukti/komentar/
 * aktivitas/versi/notifikasi/log milik demo, import analitik, dokumen &
 * tanda tangan, report, perencanaan, dan objek R2 terkait. Aman dipanggil
 * walau demo sedang nonaktif (mis. sisa akun demo dari reset lama).
 */
export async function deleteDemoData(
  db: D1Database,
  bucket: R2Bucket,
  actor: Actor
): Promise<{ findingsDeleted: number; usersDeleted: number; evidenceDeleted: number }> {
  const demoUsers = "(SELECT id FROM users WHERE is_demo = 1)";
  const demoFindings = `(SELECT id FROM findings WHERE is_demo = 1 OR created_by IN ${demoUsers})`;
  const demoPlans = `(SELECT id FROM action_plans WHERE finding_id IN ${demoFindings} OR pic_id IN ${demoUsers})`;
  const demoAssignments = `(SELECT id FROM audit_assignments WHERE created_by IN ${demoUsers} OR auditor_id IN ${demoUsers})`;
  const demoPrograms = `(SELECT id FROM audit_programs WHERE assignment_id IN ${demoAssignments} OR created_by IN ${demoUsers})`;
  const demoReports = `(SELECT id FROM audit_reports WHERE created_by IN ${demoUsers})`;
  const demoSignatureDocs = `(SELECT id FROM signature_documents WHERE created_by IN ${demoUsers})`;

  const findingsRow = await db.prepare(`SELECT COUNT(*) AS n FROM findings WHERE id IN ${demoFindings}`).first<{ n: number }>();
  const usersRow = await db.prepare(`SELECT COUNT(*) AS n FROM users WHERE is_demo = 1`).first<{ n: number }>();

  // Kumpulkan seluruh objek R2 milik demo SEBELUM baris database dihapus.
  const [evidenceRows, signedRows, userSigRows, reportRows, versionRows, reportVersionRows] = await Promise.all([
    db.prepare(`SELECT r2_key FROM evidence_files
      WHERE finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans} OR uploaded_by IN ${demoUsers}`).all<{ r2_key: string }>(),
    db.prepare(`SELECT signature_key FROM signature_signers
      WHERE (document_id IN ${demoSignatureDocs} OR user_id IN ${demoUsers}) AND signature_key IS NOT NULL`).all<{ signature_key: string }>(),
    db.prepare(`SELECT r2_key FROM user_signatures WHERE user_id IN ${demoUsers}`).all<{ r2_key: string }>(),
    db.prepare(`SELECT findings_json FROM audit_reports WHERE id IN ${demoReports}`).all<{ findings_json: string }>(),
    db.prepare(`SELECT snapshot_r2_key FROM finding_versions
      WHERE snapshot_r2_key IS NOT NULL AND (finding_id IN ${demoFindings} OR changed_by IN ${demoUsers})`).all<{ snapshot_r2_key: string }>(),
    db.prepare(`SELECT content_key FROM report_versions WHERE report_id IN ${demoReports}`).all<{ content_key: string }>(),
  ]);
  const r2Keys = [...new Set([
    ...(evidenceRows.results ?? []).map((row) => row.r2_key),
    ...(signedRows.results ?? []).map((row) => row.signature_key),
    ...(userSigRows.results ?? []).map((row) => row.r2_key),
    ...(reportRows.results ?? []).flatMap((row) => collectReportPhotoKeys(row.findings_json)),
    ...(versionRows.results ?? []).map((row) => row.snapshot_r2_key),
    ...(reportVersionRows.results ?? []).map((row) => row.content_key),
  ])];
  await deleteR2Objects(bucket, r2Keys);

  await db.batch([
    // Lepaskan referensi dari data non-demo agar foreign key tidak menghalangi.
    db.prepare(`UPDATE audit_reports SET parent_id = NULL WHERE parent_id IN ${demoReports}`),
    db.prepare(`UPDATE signature_documents SET parent_id = NULL WHERE parent_id IN ${demoSignatureDocs}`),
    db.prepare(`UPDATE findings SET assignment_id = NULL WHERE assignment_id IN ${demoAssignments}`),
    db.prepare(`UPDATE audit_documents SET assignment_id = NULL WHERE assignment_id IN ${demoAssignments}`),
    db.prepare(`UPDATE audit_reports SET assignment_id = NULL WHERE assignment_id IN ${demoAssignments}`),
    db.prepare(`UPDATE signature_documents SET assignment_id = NULL WHERE assignment_id IN ${demoAssignments}`),
    db.prepare(`UPDATE audit_pkpt SET universe_id = NULL WHERE universe_id IN (SELECT id FROM audit_universe WHERE created_by IN ${demoUsers})`),
    db.prepare(`UPDATE audit_assignments SET pkpt_id = NULL WHERE pkpt_id IN (SELECT id FROM audit_pkpt WHERE created_by IN ${demoUsers})`),
    db.prepare(`UPDATE audit_assignments SET template_id = NULL WHERE template_id IN (SELECT id FROM audit_templates WHERE created_by IN ${demoUsers})`),
    db.prepare(`UPDATE audit_programs SET template_id = NULL WHERE template_id IN (SELECT id FROM audit_templates WHERE created_by IN ${demoUsers})`),
    db.prepare(`UPDATE signature_documents SET template_id = NULL WHERE template_id IN (SELECT id FROM audit_templates WHERE created_by IN ${demoUsers})`),
    db.prepare(`UPDATE audit_assignments SET auditor_id = ? WHERE auditor_id IN ${demoUsers}`).bind(actor.id),
    db.prepare(`UPDATE findings SET verified_by = NULL WHERE verified_by IN ${demoUsers}`),
    db.prepare(`UPDATE findings SET closed_by = NULL WHERE closed_by IN ${demoUsers}`),
    db.prepare(`UPDATE action_plans SET verified_by = NULL WHERE verified_by IN ${demoUsers}`),
    db.prepare(`UPDATE comments SET deleted_by = NULL WHERE deleted_by IN ${demoUsers}`),
    db.prepare(`UPDATE audit_checklist_items SET is_done = 0, done_by = NULL, done_at = NULL WHERE done_by IN ${demoUsers}`),
    // Referensi baru dari fondasi RBAC/TTD (migrasi 0026).
    db.prepare(`DELETE FROM action_plan_updates
      WHERE finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans} OR updated_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM document_signatures
      WHERE signer_user_id IN ${demoUsers} OR entity_id IN ${demoFindings} OR entity_id IN ${demoPlans}
         OR entity_id IN ${demoReports} OR entity_id IN ${demoAssignments}
         OR delegation_id IN (SELECT id FROM delegations WHERE delegator_id IN ${demoUsers} OR delegate_id IN ${demoUsers})`),
    db.prepare(`DELETE FROM report_review_notes WHERE report_id IN ${demoReports} OR reviewer_id IN ${demoUsers} OR resolved_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM report_sections WHERE report_id IN ${demoReports} OR owner_user_id IN ${demoUsers} OR lock_user_id IN ${demoUsers} OR updated_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM report_narrative_tables WHERE report_id IN ${demoReports}`),
    db.prepare(`DELETE FROM assignment_custom_fields WHERE assignment_id IN ${demoAssignments}`),
    ...["reviewed_by", "approved_by", "plan_committed_by", "plan_reviewed_by", "plan_approved_by",
      "verification_submitted_by", "closure_recommended_by", "closure_approved_by", "reopened_by"]
      .map((column) => db.prepare(`UPDATE findings SET ${column} = NULL WHERE ${column} IN ${demoUsers}`)),
    ...["issued_by", "received_by", "auditee_ack_by", "team_leader_id"]
      .map((column) => db.prepare(`UPDATE audit_assignments SET ${column} = NULL WHERE ${column} IN ${demoUsers}`)),
    ...["prepared_by", "reviewed_by", "approved_by", "received_by"]
      .map((column) => db.prepare(`UPDATE audit_reports SET ${column} = NULL WHERE ${column} IN ${demoUsers}`)),
    db.prepare(`UPDATE audit_reports SET delegation_id = NULL
      WHERE delegation_id IN (SELECT id FROM delegations WHERE delegator_id IN ${demoUsers} OR delegate_id IN ${demoUsers})`),
    ...["drafted_by", "reviewed_by", "approved_by"]
      .map((column) => db.prepare(`UPDATE audit_templates SET ${column} = NULL WHERE ${column} IN ${demoUsers}`)),
    db.prepare(`DELETE FROM delegations WHERE delegator_id IN ${demoUsers} OR delegate_id IN ${demoUsers}`),
    // Hapus data demo dari yang paling anak ke induk.
    db.prepare(`DELETE FROM notifications WHERE user_id IN ${demoUsers} OR finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM comments WHERE user_id IN ${demoUsers} OR finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM finding_versions WHERE changed_by IN ${demoUsers} OR finding_id IN ${demoFindings}`),
    db.prepare(`DELETE FROM finding_activities WHERE actor_user_id IN ${demoUsers} OR finding_id IN ${demoFindings}`),
    db.prepare(`DELETE FROM monthly_cutoff_items WHERE pic_id IN ${demoUsers} OR finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM action_plan_activities WHERE actor_user_id IN ${demoUsers} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM evidence_files WHERE uploaded_by IN ${demoUsers} OR finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM audit_report_followups WHERE report_id IN ${demoReports} OR finding_id IN ${demoFindings} OR action_plan_id IN ${demoPlans}`),
    db.prepare(`DELETE FROM signature_events WHERE user_id IN ${demoUsers} OR document_id IN ${demoSignatureDocs}`),
    db.prepare(`DELETE FROM signature_signers WHERE user_id IN ${demoUsers} OR document_id IN ${demoSignatureDocs}`),
    db.prepare(`DELETE FROM user_signatures WHERE user_id IN ${demoUsers}`),
    db.prepare(`DELETE FROM signature_documents WHERE id IN ${demoSignatureDocs}`),
    db.prepare(`DELETE FROM action_plans WHERE id IN ${demoPlans}`),
    db.prepare(`DELETE FROM audit_logs WHERE user_id IN ${demoUsers} OR finding_id IN ${demoFindings}`),
    db.prepare(`DELETE FROM findings WHERE id IN ${demoFindings}`),
    db.prepare(`DELETE FROM report_versions WHERE report_id IN ${demoReports}`),
    db.prepare(`DELETE FROM audit_reports WHERE id IN ${demoReports}`),
    db.prepare(`DELETE FROM audit_documents WHERE created_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM analytics_imports WHERE created_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM audit_checklist_items WHERE program_id IN ${demoPrograms}`),
    db.prepare(`DELETE FROM audit_programs WHERE id IN ${demoPrograms}`),
    db.prepare(`DELETE FROM audit_assignment_auditors WHERE assignment_id IN ${demoAssignments} OR user_id IN ${demoUsers}`),
    db.prepare(`DELETE FROM audit_assignments WHERE id IN ${demoAssignments}`),
    db.prepare(`DELETE FROM audit_pkpt WHERE created_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM audit_universe WHERE created_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM audit_templates WHERE created_by IN ${demoUsers}`),
    db.prepare(`DELETE FROM user_presence WHERE user_id IN ${demoUsers}`),
    db.prepare(`DELETE FROM saved_views WHERE user_id IN ${demoUsers}`),
    db.prepare(`DELETE FROM password_reset_tokens WHERE user_id IN ${demoUsers}`),
    db.prepare("DELETE FROM login_attempts_v2 WHERE key LIKE '%demo@portofolio.local%'"),
    db.prepare(`DELETE FROM users WHERE is_demo = 1`),
    dashboardStatsStatement(db, 1),
    dashboardStatsStatement(db, 0),
  ]);

  await setDemoMode(db, { active: false }, actor.id);
  await writeLog(db, actor, "DEMO_DELETED",
    `Mode demo dibersihkan (${findingsRow?.n ?? 0} temuan fiktif, ${usersRow?.n ?? 0} akun demo, ${r2Keys.length} berkas R2)`);
  return {
    findingsDeleted: findingsRow?.n ?? 0,
    usersDeleted: usersRow?.n ?? 0,
    evidenceDeleted: r2Keys.length,
  };
}

export async function resetCompanyData(
  db: D1Database,
  bucket: R2Bucket,
  actor: Actor
): Promise<{ findingsDeleted: number; evidenceDeleted: number; demoUsersDeleted: number }> {
  // Bersihkan dunia demo lebih dulu (akun demo + jejaknya + objek R2-nya),
  // supaya aplikasi benar-benar siap dipakai dengan data asli.
  const demoStatus = await getDemoStatus(db);
  const demoResult = demoStatus.has_artifacts ? await deleteDemoData(db, bucket, actor) : null;

  const countRow = await db.prepare("SELECT COUNT(*) AS c FROM findings").first<{ c: number }>();
  const evidence = await db.prepare("SELECT r2_key FROM evidence_files").all<{ r2_key: string }>();
  // Snapshot tanda tangan pada dokumen ikut dibersihkan dari R2; tanda tangan
  // pribadi pengguna asli (profil) dipertahankan.
  const signedShots = await db.prepare("SELECT signature_key FROM signature_signers WHERE signature_key IS NOT NULL")
    .all<{ signature_key: string }>();
  // Foto evidence report tersimpan sebagai kunci di findings_json report.
  const reportRows = await db.prepare("SELECT findings_json FROM audit_reports")
    .all<{ findings_json: string }>();
  const reportPhotoKeys = (reportRows.results ?? []).flatMap((row) => collectReportPhotoKeys(row.findings_json));
  const versionRows = await db.prepare("SELECT snapshot_r2_key FROM finding_versions WHERE snapshot_r2_key IS NOT NULL")
    .all<{ snapshot_r2_key: string }>();
  const reportVersionRows = await db.prepare("SELECT content_key FROM report_versions")
    .all<{ content_key: string }>();
  await deleteR2Objects(bucket, [
    ...(evidence.results ?? []).map((r) => r.r2_key),
    ...(signedShots.results ?? []).map((r) => r.signature_key),
    ...reportPhotoKeys,
    ...(versionRows.results ?? []).map((r) => r.snapshot_r2_key),
    ...(reportVersionRows.results ?? []).map((r) => r.content_key),
  ]);
  // Hanya data audit operasional yang dihapus. Pengguna asli, master data,
  // branding/pengaturan, dan jejak audit dipertahankan.
  await db.prepare("UPDATE audit_reports SET parent_id = NULL").run();
  await db.batch([
    db.prepare("DELETE FROM document_signatures"),
    db.prepare("DELETE FROM report_review_notes"),
    db.prepare("DELETE FROM report_sections"),
    db.prepare("DELETE FROM report_narrative_tables"),
    db.prepare("DELETE FROM assignment_custom_fields"),
    db.prepare("DELETE FROM action_plan_updates"),
    db.prepare("DELETE FROM audit_report_followups"),
    db.prepare("DELETE FROM report_versions"),
    db.prepare("DELETE FROM audit_reports"),
    db.prepare("DELETE FROM notifications WHERE finding_id IS NOT NULL OR action_plan_id IS NOT NULL"),
    db.prepare("DELETE FROM comments"),
    db.prepare("DELETE FROM finding_versions"),
    db.prepare("DELETE FROM finding_activities"),
    db.prepare("DELETE FROM monthly_cutoff_items"),
    db.prepare("DELETE FROM monthly_cutoffs"),
    db.prepare("DELETE FROM action_plan_activities"),
    db.prepare("DELETE FROM evidence_files"),
    db.prepare("DELETE FROM action_plans"),
    db.prepare("DELETE FROM findings"),
    db.prepare("DELETE FROM audit_checklist_items WHERE program_id IN (SELECT id FROM audit_programs)"),
    db.prepare("DELETE FROM audit_programs"),
    db.prepare("DELETE FROM audit_documents"),
    db.prepare("DELETE FROM signature_events"),
    db.prepare("DELETE FROM signature_signers"),
    db.prepare("DELETE FROM signature_documents"),
    db.prepare("DELETE FROM audit_assignment_auditors"),
    db.prepare("DELETE FROM audit_assignments"),
    db.prepare("DELETE FROM audit_pkpt"),
    db.prepare("DELETE FROM audit_universe"),
    db.prepare("DELETE FROM analytics_imports"),
    dashboardStatsStatement(db, 0),
    dashboardStatsStatement(db, 1),
  ]);
  await setDemoMode(db, { active: false }, actor.id);
  await writeLog(db, actor, "COMPANY_DATA_RESET",
    `Reset data perusahaan: ${countRow?.c ?? 0} temuan dan ${(evidence.results ?? []).length} berkas bukti dihapus` +
    `${demoResult ? `, termasuk ${demoResult.usersDeleted} akun demo` : ""} (pengguna asli, master, dan pengaturan dipertahankan)`);
  return {
    findingsDeleted: countRow?.c ?? 0,
    evidenceDeleted: (evidence.results ?? []).length,
    demoUsersDeleted: demoResult?.usersDeleted ?? 0,
  };
}
