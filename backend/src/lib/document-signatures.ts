// TTD terpusat lintas entitas (perencanaan, penugasan, temuan, action plan,
// verifikasi, penutupan, laporan, berita acara, executive summary, format
// laporan). Satu tabel `document_signatures`; tidak ada tanda tangan yang
// dibuat-buat untuk data lama.

export const SIGNATURE_ENTITY_TYPES = [
  "perencanaan",
  "penugasan",
  "kertas_kerja",
  "finding",
  "action_plan",
  "verifikasi",
  "penutupan",
  "laporan",
  "berita_acara",
  "executive_summary",
  "format_laporan",
] as const;
export type SignatureEntityType = (typeof SIGNATURE_ENTITY_TYPES)[number];

export const SIGNATURE_STATUSES = ["pending", "signed", "rejected"] as const;
export type SignatureStatus = (typeof SIGNATURE_STATUSES)[number];

export const SIGNATURE_METHODS = ["digital", "upload_basah", "otp_email"] as const;
export type SignatureMethod = (typeof SIGNATURE_METHODS)[number];

export const SIGNATURE_ENTITY_LABELS: Record<SignatureEntityType, string> = {
  perencanaan: "Perencanaan Audit",
  penugasan: "Penugasan Audit",
  kertas_kerja: "Kertas Kerja",
  finding: "Temuan",
  action_plan: "Action Plan",
  verifikasi: "Verifikasi",
  penutupan: "Penutupan",
  laporan: "Laporan (LHA)",
  berita_acara: "Berita Acara",
  executive_summary: "Executive Summary",
  format_laporan: "Format Laporan",
};

export function isSignatureEntityType(value: unknown): value is SignatureEntityType {
  return typeof value === "string" && (SIGNATURE_ENTITY_TYPES as readonly string[]).includes(value);
}

export function isSignatureMethod(value: unknown): value is SignatureMethod {
  return typeof value === "string" && (SIGNATURE_METHODS as readonly string[]).includes(value);
}

export function isSignatureStatus(value: unknown): value is SignatureStatus {
  return typeof value === "string" && (SIGNATURE_STATUSES as readonly string[]).includes(value);
}

/** Hierarki TTD per dokumen (acuan UI & validasi permintaan). */
export const SIGNATURE_HIERARCHY: Partial<Record<SignatureEntityType, Array<{ step: string; role: string }>>> = {
  perencanaan: [
    { step: "Draft", role: "Staff" },
    { step: "Review", role: "Supervisor" },
    { step: "Approve", role: "Manager" },
  ],
  penugasan: [
    { step: "Issue", role: "Manager" },
    { step: "Terima", role: "Staff" },
    { step: "Acknowledge", role: "PIC" },
  ],
  kertas_kerja: [
    { step: "Prepare", role: "Staff" },
    { step: "Sign-off", role: "Supervisor" },
  ],
  finding: [
    { step: "Created", role: "Staff" },
    { step: "Reviewed", role: "Supervisor" },
    { step: "Approved", role: "Manager" },
  ],
  action_plan: [
    { step: "Committed", role: "PIC" },
    { step: "Reviewed", role: "Staff" },
    { step: "Approved", role: "Supervisor" },
  ],
  verifikasi: [
    { step: "Submitted", role: "Staff" },
    { step: "Verified", role: "Supervisor" },
  ],
  penutupan: [
    { step: "Rekomendasi", role: "Supervisor" },
    { step: "Approve", role: "Manager" },
  ],
  laporan: [
    { step: "Prepared", role: "Staff" },
    { step: "Reviewed", role: "Supervisor" },
    { step: "Approved", role: "Manager" },
    { step: "Received", role: "PIC/Manajemen" },
  ],
  berita_acara: [
    { step: "Prepared", role: "Staff" },
    { step: "Approved", role: "Manager" },
    { step: "Received", role: "PIC/Manajemen" },
  ],
  executive_summary: [{ step: "Signed", role: "Manager/acting" }],
  format_laporan: [
    { step: "Draft", role: "Admin" },
    { step: "Approve", role: "Manager" },
  ],
};

export type SignatureRecord = {
  entityType: SignatureEntityType;
  entityId: string;
  documentVersion?: number;
  signOrder?: number;
  signerUserId?: string | null;
  signerName: string;
  signerRole: string;
  signerType?: "internal" | "external";
  signatureMethod?: SignatureMethod;
  signatureRef?: string | null;
  actingAs?: string | null;
  delegationId?: string | null;
  status?: SignatureStatus;
  signedAt?: string | null;
  note?: string | null;
};

/** Statement INSERT untuk dimasukkan ke batch mutasi (atomik dengan aksinya). */
export function signatureStatement(db: D1Database, record: SignatureRecord): D1PreparedStatement {
  return db.prepare(
    `INSERT INTO document_signatures
      (id, entity_type, entity_id, document_version, sign_order, signer_user_id, signer_name,
       signer_role, signer_type, signature_method, signature_ref, acting_as,
       delegation_id, status, signed_at, note, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).bind(
    crypto.randomUUID(),
    record.entityType,
    record.entityId,
    record.documentVersion ?? 1,
    record.signOrder ?? 1,
    record.signerUserId ?? null,
    record.signerName.slice(0, 200),
    record.signerRole.slice(0, 60),
    record.signerType ?? "internal",
    record.signatureMethod ?? "digital",
    record.signatureRef ? record.signatureRef.slice(0, 500) : null,
    record.actingAs ?? null,
    record.delegationId ?? null,
    record.status ?? "pending",
    record.signedAt ?? (record.status === "signed" ? new Date().toISOString() : null),
    record.note ? record.note.slice(0, 2000) : null,
    new Date().toISOString()
  );
}

/** Statement TTD digital untuk aksi yang dilakukan aktor terautentikasi. */
export function actionSignatureStatement(
  db: D1Database,
  opts: {
    entityType: SignatureEntityType;
    entityId: string;
    version?: number;
    user: { id: string; nama?: string; role?: string };
    note?: string | null;
    actingAs?: string | null;
    delegationId?: string | null;
    signatureRef?: string | null;
    status?: SignatureStatus;
  }
): D1PreparedStatement {
  return signatureStatement(db, {
    entityType: opts.entityType,
    entityId: opts.entityId,
    documentVersion: opts.version ?? 1,
    signerUserId: opts.user.id,
    signerName: opts.user.nama || opts.user.id,
    signerRole: opts.user.role || "Pengguna",
    signerType: "internal",
    signatureMethod: "digital",
    signatureRef: opts.signatureRef ?? null,
    actingAs: opts.actingAs ?? null,
    delegationId: opts.delegationId ?? null,
    status: opts.status ?? "signed",
    note: opts.note ?? null,
  });
}
