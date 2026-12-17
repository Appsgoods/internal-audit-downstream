// Master data generik yang bisa diedit Super Admin/Auditor dari panel Admin:
// satu tabel `master_items` dengan kolom `kind`. Isi awal (seed) hanya titik
// berangkat — seluruhnya bisa ditambah, diubah, dinonaktifkan, dihapus, atau
// diimpor ulang dari Excel/CSV oleh Admin. Tidak ada nama perusahaan,
// departemen, atau area spesifik yang tertanam permanen di kode.

export const MASTER_KINDS = [
  "cabang",
  "departemen",
  "jabatan",
  "area_audit",
  "kategori_temuan",
  "tingkat_risiko",
  "status_temuan",
  "status_followup",
] as const;

export type MasterKind = (typeof MASTER_KINDS)[number];

export const MASTER_KIND_LABELS: Record<MasterKind, string> = {
  cabang: "Cabang",
  departemen: "Departemen",
  jabatan: "Jabatan",
  area_audit: "Area Audit",
  kategori_temuan: "Kategori Temuan",
  tingkat_risiko: "Tingkat Risiko",
  status_temuan: "Status Temuan",
  status_followup: "Status Followup",
};

export function isMasterKind(value: unknown): value is MasterKind {
  return typeof value === "string" && (MASTER_KINDS as readonly string[]).includes(value);
}

export type MasterItemInput = {
  nama: string;
  kode: string | null;
  deskripsi: string | null;
  is_active: boolean;
  sort_order: number;
};

function clean(value: unknown, max: number): string | null | "invalid" {
  if (value === undefined || value === null) return null;
  if (typeof value !== "string") return "invalid";
  const cleaned = value.replace(/[\u0000-\u001f\u007f]+/g, " ").replace(/\s+/g, " ").trim();
  if (cleaned.length > max) return "invalid";
  return cleaned || null;
}

export function sanitizeMasterItemInput(
  input: unknown
): { data: MasterItemInput; errors: string[] } {
  const body = input && typeof input === "object" ? (input as Record<string, unknown>) : {};
  const errors: string[] = [];
  const nama = clean(body.nama, 120);
  if (nama === null || nama === "invalid") errors.push("Nama wajib diisi (maksimal 120 karakter)");
  const kodeRaw = clean(body.kode, 40);
  if (kodeRaw === "invalid") errors.push("Kode maksimal 40 karakter");
  const deskripsiRaw = clean(body.deskripsi, 500);
  if (deskripsiRaw === "invalid") errors.push("Deskripsi maksimal 500 karakter");
  let isActive = true;
  if (body.is_active !== undefined) {
    if (body.is_active === true || body.is_active === 1) isActive = true;
    else if (body.is_active === false || body.is_active === 0) isActive = false;
    else errors.push("Status aktif harus boolean");
  }
  let sortOrder = 0;
  if (body.sort_order !== undefined) {
    const n = Number(body.sort_order);
    if (!Number.isInteger(n) || n < 0 || n > 9999) errors.push("Urutan harus bilangan 0–9999");
    else sortOrder = n;
  }
  return {
    data: {
      nama: typeof nama === "string" ? nama : "",
      kode: typeof kodeRaw === "string" ? kodeRaw.toUpperCase() : null,
      deskripsi: typeof deskripsiRaw === "string" ? deskripsiRaw : null,
      is_active: isActive,
      sort_order: sortOrder,
    },
    errors,
  };
}

// Paket industri untuk Setup Wizard: hanya data awal yang bisa diedit penuh
// setelah setup. Status workflow bawaan mengikuti status sistem aplikasi.
export type IndustryPackId = "umum" | "manufaktur" | "retail" | "jasa";

export const INDUSTRY_PACKS: Record<IndustryPackId, {
  label: string;
  description: string;
  items: Array<{ kind: MasterKind; nama: string; kode?: string }>;
}> = {
  umum: {
    label: "Umum",
    description: "Titik awal netral untuk semua jenis perusahaan.",
    items: [
      { kind: "departemen", nama: "Operasional" },
      { kind: "departemen", nama: "Keuangan" },
      { kind: "departemen", nama: "Sumber Daya Manusia" },
      { kind: "departemen", nama: "Teknologi Informasi" },
      { kind: "area_audit", nama: "Operasional" },
      { kind: "area_audit", nama: "Keuangan dan Akuntansi" },
      { kind: "area_audit", nama: "Sumber Daya Manusia" },
      { kind: "area_audit", nama: "Teknologi Informasi" },
      { kind: "area_audit", nama: "Kepatuhan" },
      { kind: "kategori_temuan", nama: "Kepatuhan" },
      { kind: "kategori_temuan", nama: "Operasional" },
      { kind: "kategori_temuan", nama: "Keuangan" },
      { kind: "kategori_temuan", nama: "Sistem dan Teknologi" },
      { kind: "tingkat_risiko", nama: "Tinggi" },
      { kind: "tingkat_risiko", nama: "Sedang" },
      { kind: "tingkat_risiko", nama: "Rendah" },
      { kind: "status_temuan", nama: "Open" },
      { kind: "status_temuan", nama: "In Progress" },
      { kind: "status_temuan", nama: "Menunggu Verifikasi" },
      { kind: "status_temuan", nama: "Perlu Perbaikan" },
      { kind: "status_temuan", nama: "Closed" },
      { kind: "status_followup", nama: "Belum Jalan" },
      { kind: "status_followup", nama: "Jalan" },
      { kind: "status_followup", nama: "Selesai" },
      { kind: "status_followup", nama: "Terverifikasi" },
    ],
  },
  manufaktur: {
    label: "Manufaktur / Pabrik",
    description: "Produksi, gudang, pengadaan, mutu, dan keselamatan kerja.",
    items: [
      { kind: "departemen", nama: "Produksi" },
      { kind: "departemen", nama: "Gudang dan Logistik" },
      { kind: "departemen", nama: "Pengadaan" },
      { kind: "departemen", nama: "Penjualan" },
      { kind: "departemen", nama: "Keuangan" },
      { kind: "departemen", nama: "Sumber Daya Manusia" },
      { kind: "departemen", nama: "Maintenance" },
      { kind: "departemen", nama: "QHSE" },
      { kind: "area_audit", nama: "Produksi" },
      { kind: "area_audit", nama: "Pergudangan" },
      { kind: "area_audit", nama: "Pengadaan" },
      { kind: "area_audit", nama: "Penjualan dan Piutang" },
      { kind: "area_audit", nama: "Keuangan" },
      { kind: "area_audit", nama: "SDM dan Payroll" },
      { kind: "area_audit", nama: "Aset dan Maintenance" },
      { kind: "area_audit", nama: "Keselamatan Kerja (HSE)" },
      { kind: "kategori_temuan", nama: "Operasional" },
      { kind: "kategori_temuan", nama: "Mutu Produk" },
      { kind: "kategori_temuan", nama: "Persediaan" },
      { kind: "kategori_temuan", nama: "Pengadaan" },
      { kind: "kategori_temuan", nama: "Keselamatan Kerja" },
      { kind: "kategori_temuan", nama: "Kepatuhan" },
      { kind: "tingkat_risiko", nama: "Tinggi" },
      { kind: "tingkat_risiko", nama: "Sedang" },
      { kind: "tingkat_risiko", nama: "Rendah" },
      { kind: "status_temuan", nama: "Open" },
      { kind: "status_temuan", nama: "In Progress" },
      { kind: "status_temuan", nama: "Menunggu Verifikasi" },
      { kind: "status_temuan", nama: "Perlu Perbaikan" },
      { kind: "status_temuan", nama: "Closed" },
      { kind: "status_followup", nama: "Belum Jalan" },
      { kind: "status_followup", nama: "Jalan" },
      { kind: "status_followup", nama: "Selesai" },
      { kind: "status_followup", nama: "Terverifikasi" },
    ],
  },
  retail: {
    label: "Retail / Trading",
    description: "Toko dan cabang, pergudangan, program sales, dan piutang.",
    items: [
      { kind: "departemen", nama: "Operasional Toko" },
      { kind: "departemen", nama: "Gudang" },
      { kind: "departemen", nama: "Pembelian / Trading" },
      { kind: "departemen", nama: "Penjualan" },
      { kind: "departemen", nama: "Keuangan" },
      { kind: "departemen", nama: "Sumber Daya Manusia" },
      { kind: "area_audit", nama: "Operasional Toko dan Cabang" },
      { kind: "area_audit", nama: "Pergudangan" },
      { kind: "area_audit", nama: "Pembelian" },
      { kind: "area_audit", nama: "Penjualan dan Program Sales" },
      { kind: "area_audit", nama: "Piutang Usaha" },
      { kind: "area_audit", nama: "Kas dan Keuangan" },
      { kind: "area_audit", nama: "Sumber Daya Manusia" },
      { kind: "kategori_temuan", nama: "Penjualan" },
      { kind: "kategori_temuan", nama: "Persediaan" },
      { kind: "kategori_temuan", nama: "Piutang" },
      { kind: "kategori_temuan", nama: "Kas" },
      { kind: "kategori_temuan", nama: "Operasional" },
      { kind: "kategori_temuan", nama: "Kepatuhan" },
      { kind: "tingkat_risiko", nama: "Tinggi" },
      { kind: "tingkat_risiko", nama: "Sedang" },
      { kind: "tingkat_risiko", nama: "Rendah" },
      { kind: "status_temuan", nama: "Open" },
      { kind: "status_temuan", nama: "In Progress" },
      { kind: "status_temuan", nama: "Menunggu Verifikasi" },
      { kind: "status_temuan", nama: "Perlu Perbaikan" },
      { kind: "status_temuan", nama: "Closed" },
      { kind: "status_followup", nama: "Belum Jalan" },
      { kind: "status_followup", nama: "Jalan" },
      { kind: "status_followup", nama: "Selesai" },
      { kind: "status_followup", nama: "Terverifikasi" },
    ],
  },
  jasa: {
    label: "Jasa / Layanan",
    description: "Operasional layanan, kontrak, perpajakan, dan keamanan data.",
    items: [
      { kind: "departemen", nama: "Operasional Layanan" },
      { kind: "departemen", nama: "Keuangan" },
      { kind: "departemen", nama: "Sumber Daya Manusia" },
      { kind: "departemen", nama: "Teknologi Informasi" },
      { kind: "departemen", nama: "Kepatuhan" },
      { kind: "area_audit", nama: "Operasional Layanan" },
      { kind: "area_audit", nama: "Keuangan dan Perpajakan" },
      { kind: "area_audit", nama: "Sumber Daya Manusia" },
      { kind: "area_audit", nama: "TI dan Keamanan Data" },
      { kind: "area_audit", nama: "Kepatuhan dan Kontrak" },
      { kind: "kategori_temuan", nama: "Layanan" },
      { kind: "kategori_temuan", nama: "Keuangan" },
      { kind: "kategori_temuan", nama: "Kepatuhan" },
      { kind: "kategori_temuan", nama: "Sistem dan Teknologi" },
      { kind: "kategori_temuan", nama: "Sumber Daya Manusia" },
      { kind: "tingkat_risiko", nama: "Tinggi" },
      { kind: "tingkat_risiko", nama: "Sedang" },
      { kind: "tingkat_risiko", nama: "Rendah" },
      { kind: "status_temuan", nama: "Open" },
      { kind: "status_temuan", nama: "In Progress" },
      { kind: "status_temuan", nama: "Menunggu Verifikasi" },
      { kind: "status_temuan", nama: "Perlu Perbaikan" },
      { kind: "status_temuan", nama: "Closed" },
      { kind: "status_followup", nama: "Belum Jalan" },
      { kind: "status_followup", nama: "Jalan" },
      { kind: "status_followup", nama: "Selesai" },
      { kind: "status_followup", nama: "Terverifikasi" },
    ],
  },
};

export function isIndustryPackId(value: unknown): value is IndustryPackId {
  return typeof value === "string" && Object.prototype.hasOwnProperty.call(INDUSTRY_PACKS, value);
}

/** Isi master_items dari paket industri terpilih. Item yang sudah ada dilewati. */
export async function seedMasterPack(db: D1Database, packId: IndustryPackId): Promise<number> {
  const pack = INDUSTRY_PACKS[packId];
  const now = new Date().toISOString();
  let inserted = 0;
  const counters: Partial<Record<MasterKind, number>> = {};
  const statements: D1PreparedStatement[] = [];
  for (const item of pack.items) {
    const order = (counters[item.kind] ?? 0) * 10;
    counters[item.kind] = (counters[item.kind] ?? 0) + 1;
    statements.push(db.prepare(
      `INSERT OR IGNORE INTO master_items (id, kind, nama, kode, deskripsi, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, NULL, 1, ?, ?, ?)`
    ).bind(crypto.randomUUID(), item.kind, item.nama, item.kode ?? null, order, now, now));
  }
  // Batch: satu round trip untuk seluruh paket industri.
  for (let i = 0; i < statements.length; i += 50) {
    const results = await db.batch(statements.slice(i, i + 50));
    for (const res of results) inserted += res.meta?.changes ?? 0;
  }
  return inserted;
}
