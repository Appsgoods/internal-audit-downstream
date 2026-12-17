import { hashPassword } from "./password";
import { writeLog } from "./audit";

// Mode Demo Portofolio: data contoh fiktif yang terpisah dari data asli
// (penanda is_demo pada findings/users). Sengaja memakai namaPT fiktif dan
// akun demo khusus portofolio.local agar tidak pernah tertukar dengan data
// nyata, dan bisa dihapus sekali klik dari panel Admin.

export type DemoModeState = { active: boolean; activated_at?: string; activated_by?: string };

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
    await db.prepare(
      "UPDATE users SET password_hash = ?, nama = ?, departemen = ?, is_active = 1, session_version = session_version + 1 WHERE id = ?"
    ).bind(hash, nama, departemen, existing.id).run();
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

type DemoFinding = {
  judul: string;
  kondisi: string;
  sebab: string;
  akibat: string;
  rekomendasi: string;
  prioritas: string;
  nilai: number;
  status: string;
  plans: Array<{ tindakan: string; jenis: string; status: string; targetOffsetDays: number }>;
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
    status: "Closed",
    plans: [
      { tindakan: "Investigasi dan jurnal koreksi selisih stok", jenis: "Korektif", status: "Terverifikasi", targetOffsetDays: -20 },
      { tindakan: "Terapkan checklist mutasi harian antar-gudang", jenis: "Preventif", status: "Terverifikasi", targetOffsetDays: -10 },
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
    status: "Menunggu Verifikasi",
    plans: [
      { tindakan: "Buat aging piutang dan rencana penagihan per pelanggan", jenis: "Korektif", status: "Selesai", targetOffsetDays: -3 },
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
    status: "Open",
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
    status: "Perlu Perbaikan",
    plans: [
      { tindakan: "Lengkapi dokumen pendukung sampel temuan", jenis: "Korektif", status: "Perlu Perbaikan", targetOffsetDays: -5 },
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
    status: "In Progress",
    plans: [
      { tindakan: "Hitung ulang insentif sampel dan susulkan koreksi", jenis: "Korektif", status: "Jalan", targetOffsetDays: 21 },
      { tindakan: "Buat lembar validasi kriteria sebelum pembayaran insentif", jenis: "Preventif", status: "Belum Jalan", targetOffsetDays: 40 },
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
    status: "Open",
    plans: [
      { tindakan: "Tinjau dan sesuaikan hak akses hasil mutasi", jenis: "Korektif", status: "Belum Jalan", targetOffsetDays: 30 },
    ],
  },
];

export async function seedDemo(
  db: D1Database,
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
  let created = 0;
  const insertedIds: string[] = [];
  for (let i = 0; i < DEMO_FINDINGS.length; i++) {
    const f = DEMO_FINDINGS[i];
    const findingId = crypto.randomUUID();
    const nomor = `DEMO-${stamp}-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
    await db.prepare(
      `INSERT INTO findings
        (id, nomor, no_laporan, periode, nama_pt, judul, deskripsi, faktor_penyebab, indikasi_risiko, rekomendasi,
         action_plan, prioritas, tipe_risiko, nilai_temuan, status, created_by, created_at, updated_at, is_demo)
       VALUES (?, ?, ?, 'Mode Demo Portofolio', 'PT Contoh Demo (Fiktif)', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)`
    ).bind(
      findingId, nomor, `DEMO-2026-${String(i + 1).padStart(3, "0")}`,
      f.judul, f.kondisi, f.sebab, f.akibat, f.rekomendasi, f.plans[0].tindakan,
      f.prioritas, "Operasional", f.nilai, f.status, actor.id, now, now
    ).run();
    insertedIds.push(findingId);
    for (const plan of f.plans) {
      await db.prepare(
        `INSERT INTO action_plans (id, finding_id, tindakan, jenis, pic_id, target_tanggal, status, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(crypto.randomUUID(), findingId, plan.tindakan, plan.jenis, pic.id, datePlus(plan.targetOffsetDays), plan.status, now).run();
    }
    created++;
  }
  // Dua komentar contoh agar diskusi terlihat hidup saat demo.
  const sample = await db.prepare("SELECT id FROM findings WHERE is_demo = 1 ORDER BY created_at DESC LIMIT 1")
    .first<{ id: string }>();
  if (sample) {
    await db.batch([
      db.prepare("INSERT INTO comments (id, finding_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), sample.id, pic.id, "Data pendukung sudah kami siapkan, mohon diperiksa untuk verifikasi.", now),
      db.prepare("INSERT INTO comments (id, finding_id, user_id, content, created_at) VALUES (?, ?, ?, ?, ?)")
        .bind(crypto.randomUUID(), sample.id, auditor.id, "Terima kasih, akan kami periksa. Mohon lengkapi bukti pada action plan terkait.", now),
    ]);
  }
  await setDemoMode(db, { active: true, activated_at: now, activated_by: actor.id }, actor.id);
  await writeLog(db, actor, "DEMO_ACTIVATED", `Mode Demo Portofolio diaktifkan (${created} temuan fiktif dibuat)`);
  return {
    alreadyActive: false,
    findingsCreated: created,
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

export async function deleteDemoData(db: D1Database, bucket: R2Bucket, actor: Actor): Promise<{ findingsDeleted: number }> {
  const evidence = await db.prepare("SELECT r2_key FROM evidence_files WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)")
    .all<{ r2_key: string }>();
  await deleteR2Objects(bucket, (evidence.results ?? []).map((r) => r.r2_key));
  const countRow = await db.prepare("SELECT COUNT(*) AS c FROM findings WHERE is_demo = 1").first<{ c: number }>();
  const demoPlans = "(SELECT id FROM action_plans WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1))";
  await db.batch([
    db.prepare(`DELETE FROM notifications WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1) OR action_plan_id IN ${demoPlans} OR user_id IN (SELECT id FROM users WHERE is_demo = 1)`),
    db.prepare("DELETE FROM comments WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM finding_versions WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM finding_activities WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM monthly_cutoff_items WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare(`DELETE FROM action_plan_activities WHERE action_plan_id IN ${demoPlans}`),
    db.prepare("DELETE FROM evidence_files WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM action_plans WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM audit_logs WHERE finding_id IN (SELECT id FROM findings WHERE is_demo = 1)"),
    db.prepare("DELETE FROM findings WHERE is_demo = 1"),
    db.prepare("DELETE FROM user_presence WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)"),
    db.prepare("DELETE FROM saved_views WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)"),
    db.prepare("DELETE FROM password_reset_tokens WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)"),
    db.prepare("DELETE FROM comments WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)"),
    db.prepare("DELETE FROM notifications WHERE user_id IN (SELECT id FROM users WHERE is_demo = 1)"),
    db.prepare("DELETE FROM users WHERE is_demo = 1"),
  ]);
  await setDemoMode(db, { active: false }, actor.id);
  await writeLog(db, actor, "DEMO_DELETED", `Data Mode Demo Portofolio dihapus (${countRow?.c ?? 0} temuan fiktif)`);
  return { findingsDeleted: countRow?.c ?? 0 };
}

export async function resetCompanyData(db: D1Database, bucket: R2Bucket, actor: Actor): Promise<{ findingsDeleted: number; evidenceDeleted: number }> {
  const countRow = await db.prepare("SELECT COUNT(*) AS c FROM findings").first<{ c: number }>();
  const evidence = await db.prepare("SELECT r2_key FROM evidence_files").all<{ r2_key: string }>();
  // Snapshot tanda tangan pada dokumen ikut dibersihkan dari R2; tanda tangan
  // pribadi pengguna (profil) dipertahankan.
  const signedShots = await db.prepare("SELECT signature_key FROM signature_signers WHERE signature_key IS NOT NULL")
    .all<{ signature_key: string }>();
  // Foto evidence report tersimpan sebagai kunci di findings_json report.
  const reportRows = await db.prepare("SELECT findings_json FROM audit_reports")
    .all<{ findings_json: string }>();
  const reportPhotoKeys: string[] = [];
  for (const row of reportRows.results ?? []) {
    try {
      const parsed = JSON.parse(row.findings_json) as Array<{ foto?: unknown }>;
      for (const finding of parsed) {
        for (const key of Array.isArray(finding.foto) ? finding.foto : []) {
          if (typeof key === "string" && key) reportPhotoKeys.push(`report-photos/${key}`);
        }
      }
    } catch {
      /* report lama tanpa JSON valid: tidak ada foto yang dikenali */
    }
  }
  await deleteR2Objects(bucket, [
    ...(evidence.results ?? []).map((r) => r.r2_key),
    ...(signedShots.results ?? []).map((r) => r.signature_key),
    ...reportPhotoKeys,
  ]);
  // Hanya data audit operasional yang dihapus. Pengguna, master data,
  // branding/pengaturan, dan jejak audit dipertahankan.
  await db.prepare("UPDATE audit_reports SET parent_id = NULL").run();
  await db.batch([
    db.prepare("DELETE FROM audit_report_followups"),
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
  ]);
  await setDemoMode(db, { active: false }, actor.id);
  await writeLog(db, actor, "COMPANY_DATA_RESET", `Reset data perusahaan: ${countRow?.c ?? 0} temuan dan ${(evidence.results ?? []).length} berkas bukti dihapus (pengguna, master, dan pengaturan dipertahankan)`);
  return { findingsDeleted: countRow?.c ?? 0, evidenceDeleted: (evidence.results ?? []).length };
}
