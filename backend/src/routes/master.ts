import { Hono } from "hono";
import type { Env } from "../middleware/auth";
import { allow } from "../middleware/auth";
import { writeLog } from "../lib/audit";
import { parseCsvText } from "../lib/csv";
import {
  isMasterKind,
  sanitizeMasterItemInput,
  MASTER_KIND_LABELS,
  type MasterKind,
} from "../lib/master-items";
import { isDemoActor } from "../lib/demo-scope";

const app = new Hono<Env>();
const writeRoles = allow("Admin", "Auditor");

// Master data dipakai bersama seluruh aplikasi; akun demo tidak boleh
// mengubahnya (hanya membaca).
app.use("*", async (c, next) => {
  if (isDemoActor(c.get("user")) && !["GET", "HEAD", "OPTIONS"].includes(c.req.method)) {
    return c.json({ message: "Akun demo tidak dapat mengubah master data" }, 403);
  }
  await next();
});

// Daftar PT lama dipertahankan apa adanya (Admin/Auditor), termasuk
// perilaku GET yang sudah ada. Master generik di bawahnya bersifat baru.
app.get("/pt", writeRoles, async (c) => {
  const rows = await c.env.DB.prepare("SELECT * FROM master_pt ORDER BY nama ASC").all();
  return c.json({ data: rows.results });
});

app.post("/pt", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const nama = String(body.nama || "").trim();
  if (!nama) return c.json({ message: "Nama PT wajib diisi" }, 400);

  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare("INSERT INTO master_pt (id, nama, created_at) VALUES (?, ?, ?)")
      .bind(id, nama, new Date().toISOString()).run();
    await writeLog(c.env.DB, user, "MASTER_PT_ADD", `Menambah PT: ${nama}`);
    return c.json({ id }, 201);
  } catch (e) {
    return c.json({ message: "PT sudah ada atau gagal disimpan" }, 400);
  }
});

// --- Master data generik (master_items) ---
// Baca: semua pengguna login (termasuk PIC). Tulis: Admin & Auditor.

app.get("/items", async (c) => {
  const kind = c.req.query("kind") || "";
  if (!isMasterKind(kind)) {
    return c.json({ message: `Jenis master tidak valid. Pilihan: ${Object.keys(MASTER_KIND_LABELS).join(", ")}` }, 400);
  }
  const rows = await c.env.DB.prepare(
    "SELECT * FROM master_items WHERE kind = ? ORDER BY sort_order ASC, nama ASC"
  ).bind(kind).all();
  return c.json({ data: rows.results, kind, label: MASTER_KIND_LABELS[kind] });
});

app.post("/items", writeRoles, async (c) => {
  const user = c.get("user");
  const body = await c.req.json<any>().catch(() => ({}));
  const kind = String(body.kind || "") as MasterKind;
  if (!isMasterKind(kind)) return c.json({ message: "Jenis master tidak valid" }, 400);
  const { data, errors } = sanitizeMasterItemInput(body);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);
  const now = new Date().toISOString();
  const id = crypto.randomUUID();
  try {
    await c.env.DB.prepare(
      `INSERT INTO master_items (id, kind, nama, kode, deskripsi, is_active, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
    ).bind(id, kind, data.nama, data.kode, data.deskripsi, data.is_active ? 1 : 0, data.sort_order, now, now).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("UNIQUE")) {
      return c.json({ message: `${MASTER_KIND_LABELS[kind]} dengan nama tersebut sudah ada` }, 409);
    }
    throw error;
  }
  await writeLog(c.env.DB, user, "MASTER_ITEM_ADD", `Menambah ${MASTER_KIND_LABELS[kind]}: ${data.nama}`);
  return c.json({ id }, 201);
});

app.put("/items/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const body = await c.req.json<any>().catch(() => ({}));
  const existing = await c.env.DB.prepare("SELECT * FROM master_items WHERE id = ?")
    .bind(id).first<{ kind: MasterKind; nama: string }>();
  if (!existing) return c.json({ message: "Item master tidak ditemukan" }, 404);
  const { data, errors } = sanitizeMasterItemInput(body);
  if (errors.length) return c.json({ message: errors.join("; ") }, 400);
  try {
    await c.env.DB.prepare(
      "UPDATE master_items SET nama = ?, kode = ?, deskripsi = ?, is_active = ?, sort_order = ?, updated_at = ? WHERE id = ?"
    ).bind(data.nama, data.kode, data.deskripsi, data.is_active ? 1 : 0, data.sort_order, new Date().toISOString(), id).run();
  } catch (error) {
    if (String((error as Error)?.message || "").includes("UNIQUE")) {
      return c.json({ message: `${MASTER_KIND_LABELS[existing.kind]} dengan nama tersebut sudah ada` }, 409);
    }
    throw error;
  }
  await writeLog(c.env.DB, user, "MASTER_ITEM_UPDATE", `Mengubah ${MASTER_KIND_LABELS[existing.kind]}: ${existing.nama} → ${data.nama}`);
  return c.json({ id, message: "Master data berhasil diperbarui" });
});

app.delete("/items/:id", writeRoles, async (c) => {
  const user = c.get("user");
  const id = c.req.param("id");
  const existing = await c.env.DB.prepare("SELECT * FROM master_items WHERE id = ?")
    .bind(id).first<{ kind: MasterKind; nama: string }>();
  if (!existing) return c.json({ message: "Item master tidak ditemukan" }, 404);
  await c.env.DB.prepare("DELETE FROM master_items WHERE id = ?").bind(id).run();
  await writeLog(c.env.DB, user, "MASTER_ITEM_DELETE", `Menghapus ${MASTER_KIND_LABELS[existing.kind]}: ${existing.nama}`);
  return c.json({ message: "Master data berhasil dihapus" });
});

// Import massal master dari CSV: kolom nama,kode,deskripsi (baris header
// opsional). Baris duplikat dilewati, bukan menggagalkan seluruh file.
app.post("/items/import", writeRoles, async (c) => {
  const user = c.get("user");
  const form = await c.req.parseBody().catch(() => ({} as Record<string, unknown>));
  const kind = String(form.kind || "") as MasterKind;
  if (!isMasterKind(kind)) return c.json({ message: "Jenis master tidak valid" }, 400);
  const file = form.file;
  if (!(file instanceof File)) return c.json({ message: "Berkas CSV wajib diisi" }, 400);
  if (file.size > 2 * 1024 * 1024) return c.json({ message: "Ukuran berkas CSV maksimal 2MB" }, 400);
  const rows = parseCsvText(await file.text());
  if (!rows.length) return c.json({ message: "Berkas CSV kosong atau tidak terbaca" }, 400);
  const first = rows[0].map((cell) => cell.trim().toLowerCase());
  const hasHeader = first[0] === "nama" || first.includes("kode") || first.includes("deskripsi");
  const dataRows = hasHeader ? rows.slice(1) : rows;
  if (dataRows.length > 1000) return c.json({ message: "Maksimum 1000 baris per import" }, 400);

  const now = new Date().toISOString();
  let created = 0;
  let skipped = 0;
  const errors: string[] = [];
  const statements: D1PreparedStatement[] = [];
  for (let i = 0; i < dataRows.length; i++) {
    const [namaRaw = "", kodeRaw = "", deskripsiRaw = ""] = dataRows[i];
    const { data, errors: itemErrors } = sanitizeMasterItemInput({
      nama: namaRaw,
      kode: kodeRaw || undefined,
      deskripsi: deskripsiRaw || undefined,
    });
    if (itemErrors.length) {
      skipped++;
      if (errors.length < 10) errors.push(`Baris ${hasHeader ? i + 2 : i + 1}: ${itemErrors.join("; ")}`);
      continue;
    }
    statements.push(
      c.env.DB.prepare(
        `INSERT OR IGNORE INTO master_items (id, kind, nama, kode, deskripsi, is_active, sort_order, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, 1, 0, ?, ?)`
      ).bind(crypto.randomUUID(), kind, data.nama, data.kode, data.deskripsi, now, now)
    );
  }
  // Satu round trip per 50 baris (batch), bukan satu request per baris.
  for (let i = 0; i < statements.length; i += 50) {
    const results = await c.env.DB.batch(statements.slice(i, i + 50));
    for (const res of results) {
      if ((res.meta?.changes ?? 0) > 0) created++;
      else skipped++;
    }
  }
  await writeLog(c.env.DB, user, "MASTER_ITEMS_IMPORTED",
    `Import CSV ${MASTER_KIND_LABELS[kind]}: ${created} dibuat, ${skipped} dilewati`);
  return c.json({ created, skipped, errors, message: `Import selesai: ${created} item baru, ${skipped} dilewati (duplikat/tidak valid)` });
});

export default app;
