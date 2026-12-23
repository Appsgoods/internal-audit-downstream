import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { isManager, jobLevel, delegationScopeMatches, type DelegationRow } from "../lib/access-control";
import { demoFlag } from "../lib/demo-scope";

const app = new Hono<Env>();

const SCOPES = ["final_approval", "all", "approve_findings", "approve_closure", "sign_lha"];

function parseDate(value: unknown): string | null {
  if (typeof value !== "string" || !value.trim()) return null;
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return null;
  return new Date(time).toISOString();
}

// Delegasi saya: yang saya berikan dan yang saya terima.
app.get("/", async (c) => {
  const user = c.get("user");
  const rows = await c.env.DB.prepare(
    `SELECT d.*, ud.nama AS delegator_nama, ue.nama AS delegate_nama
     FROM delegations d
     LEFT JOIN users ud ON ud.id = d.delegator_id
     LEFT JOIN users ue ON ue.id = d.delegate_id
     WHERE d.delegator_id = ? OR d.delegate_id = ?
     ORDER BY d.created_at DESC LIMIT 50`
  ).bind(user.id, user.id).all<DelegationRow & { delegator_nama: string | null; delegate_nama: string | null }>();
  return c.json({ data: rows.results ?? [] });
});

// Delegasi aktif untuk acting sebagai Manager (dipakai UI sebelum approve).
app.get("/active", async (c) => {
  const user = c.get("user");
  const now = new Date().toISOString();
  const rows = await c.env.DB.prepare(
    `SELECT d.*, ud.nama AS delegator_nama
     FROM delegations d LEFT JOIN users ud ON ud.id = d.delegator_id
     WHERE d.delegate_id = ? AND d.is_active = 1 AND d.starts_at <= ? AND d.ends_at >= ?
     ORDER BY d.created_at DESC LIMIT 20`
  ).bind(user.id, now, now).all<DelegationRow & { delegator_nama: string | null }>();
  return c.json({ data: (rows.results ?? []).filter((row) => delegationScopeMatches(row.scope, "final_approval")) });
});

// Buat delegasi: hanya Manager (job_level manager).
app.post("/", async (c) => {
  const user = c.get("user");
  if (!isManager(user)) return c.json({ message: "Hanya Manager yang dapat memberikan delegasi" }, 403);
  const body = await c.req.json<any>().catch(() => ({}));
  const delegateId = String(body.delegate_id || "");
  const scope = String(body.scope || "final_approval");
  const reason = body.reason ? String(body.reason).replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, 500) : null;
  const startsAt = parseDate(body.starts_at) ?? new Date().toISOString();
  const endsAt = parseDate(body.ends_at);
  if (!delegateId) return c.json({ message: "Penerima delegasi wajib dipilih" }, 400);
  if (delegateId === user.id) return c.json({ message: "Tidak dapat mendelegasikan ke diri sendiri" }, 400);
  if (!SCOPES.includes(scope)) return c.json({ message: "Scope delegasi tidak valid" }, 400);
  if (!endsAt) return c.json({ message: "Tanggal berakhir delegasi wajib diisi dengan format valid" }, 400);
  if (endsAt <= startsAt) return c.json({ message: "Tanggal berakhir harus setelah tanggal mulai" }, 400);
  const delegate = await c.env.DB.prepare(
    "SELECT id, nama, job_level, is_active FROM users WHERE id = ? AND is_demo = ?"
  ).bind(delegateId, demoFlag(user)).first<{ id: string; nama: string; job_level: string | null; is_active: number }>();
  if (!delegate || delegate.is_active !== 1) return c.json({ message: "Penerima delegasi tidak ditemukan atau tidak aktif" }, 400);
  if (delegate.job_level === "pic") return c.json({ message: "PIC tidak dapat menerima delegasi approval" }, 400);

  const id = crypto.randomUUID();
  const now = new Date().toISOString();
  await c.env.DB.prepare(
    `INSERT INTO delegations
      (id, delegator_id, delegate_id, scope, reason, starts_at, ends_at, is_active, created_by, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, ?, ?)`
  ).bind(id, user.id, delegateId, scope, reason, startsAt, endsAt, user.id, now).run();
  await writeLog(c.env.DB, user, "DELEGATION_CREATED",
    `Mendelegasikan wewenang ${scope} kepada ${delegate.nama} s.d. ${endsAt.slice(0, 10)}${reason ? ` (alasan: ${reason})` : ""}`);
  return c.json({ id, message: "Delegasi dibuat" }, 201);
});

// Cabut delegasi: pemberi delegasi, penerima, atau Admin.
app.delete("/:id", async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const row = await c.env.DB.prepare("SELECT * FROM delegations WHERE id = ?").bind(id).first<DelegationRow>();
  if (!row) return c.json({ message: "Delegasi tidak ditemukan" }, 404);
  if (row.delegator_id !== user.id && row.delegate_id !== user.id && user.role !== "Admin") {
    return c.json({ message: "Akses ditolak" }, 403);
  }
  if (row.is_active !== 1) return c.json({ message: "Delegasi sudah tidak aktif" });
  const now = new Date().toISOString();
  await c.env.DB.prepare("UPDATE delegations SET is_active = 0, revoked_by = ?, revoked_at = ? WHERE id = ?")
    .bind(user.id, now, id).run();
  await writeLog(c.env.DB, user, "DELEGATION_REVOKED", `Mencabut delegasi ${row.scope} (${id})`);
  return c.json({ message: "Delegasi dicabut" });
});

export default app;
