export type NotificationInput = {
  userId: string;
  findingId?: string | null;
  actionPlanId?: string | null;
  type: string;
  title: string;
  message: string;
  /** Tautan tujuan (mis. /findings?open=...) agar notifikasi bisa dilacak langsung. */
  link?: string | null;
  /** Baris TTD terkait (untuk filter notifikasi "Menunggu TTD Anda"). */
  signatureId?: string | null;
};

export async function createNotification(db: D1Database, input: NotificationInput) {
  if (!input.userId) return;
  try {
    await db.prepare(
      `INSERT INTO notifications (id, user_id, finding_id, action_plan_id, type, title, message, link, signature_id, is_read, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).bind(
      crypto.randomUUID(),
      input.userId,
      input.findingId ?? null,
      input.actionPlanId ?? null,
      input.type,
      input.title.slice(0, 200),
      input.message.slice(0, 1000),
      input.link ? input.link.slice(0, 500) : null,
      input.signatureId ?? null,
      new Date().toISOString()
    ).run();
  } catch (error) {
    // Notifikasi bersifat non-kritis; jangan sampai menggagalkan alur utama.
    console.error("createNotification failed:", error);
  }
}

export async function notifyRoles(
  db: D1Database,
  roles: Array<"Admin" | "Auditor" | "PIC">,
  input: Omit<NotificationInput, "userId">,
  opts: { isDemo?: boolean } = {}
) {
  if (!roles.length) return;
  const placeholders = roles.map(() => "?").join(",");
  // Notifikasi tidak boleh menyeberang dunia demo: akun demo hanya menerima
  // notifikasi demo, akun asli hanya notifikasi asli.
  const rows = await db.prepare(
    `SELECT id FROM users WHERE is_active = 1 AND is_demo = ? AND role IN (${placeholders})`
  ).bind(opts.isDemo ? 1 : 0, ...roles).all<{ id: string }>();
  await Promise.all((rows.results ?? []).map((row) => createNotification(db, { ...input, userId: row.id })));
}
