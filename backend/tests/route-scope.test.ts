import assert from "node:assert/strict";
import test from "node:test";
import { sign } from "hono/jwt";
import { app } from "../src/index";

const jwtSecret = "route-test-secret";
const picUser = {
  id: "pic-1",
  nama: "PIC One",
  email: "pic@example.test",
  role: "PIC" as const,
};

function testEnv(behavior: {
  first?: (sql: string, values: unknown[]) => unknown;
  all?: (sql: string, values: unknown[]) => unknown;
  run?: (sql: string, values: unknown[]) => unknown;
}) {
  const calls: Array<{ method: string; sql: string; values: unknown[] }> = [];
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      const statement = {
        bind(...bound: unknown[]) {
          values = bound;
          return statement;
        },
        async first() {
          calls.push({ method: "first", sql, values });
          return behavior.first?.(sql, values) ?? null;
        },
        async all() {
          calls.push({ method: "all", sql, values });
          return behavior.all?.(sql, values) ?? { results: [] };
        },
        async run() {
          calls.push({ method: "run", sql, values });
          return behavior.run?.(sql, values) ?? { meta: { changes: 1 } };
        },
      };
      return statement;
    },
    async batch() {
      calls.push({ method: "batch", sql: "", values: [] });
      return [{ meta: { changes: 1 } }];
    },
  };
  return {
    env: {
      DB: db as unknown as D1Database,
      EVIDENCE_BUCKET: {} as R2Bucket,
      JWT_SECRET: jwtSecret,
    },
    calls,
  };
}

async function authHeader(id = picUser.id) {
  const token = await sign({ id, exp: Math.floor(Date.now() / 1000) + 60 }, jwtSecret);
  return { Authorization: `Bearer ${token}` };
}

test("PIC cannot update another PIC's Action Plan", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-2",
          finding_id: "finding-1",
          tindakan: "Existing action",
          jenis: "Korektif",
          pic_id: "pic-2",
          target_tanggal: "2026-12-01",
          status: "Belum Jalan",
          updated_at: null,
        };
      }
      return null;
    },
  });

  const response = await app.request(
    "/api/action-plans/plan-2",
    {
      method: "PATCH",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Jalan" }),
    },
    env
  );
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.method === "run" || call.method === "batch"), false);
});

test("PIC can transition an owned Action Plan to its next allowed status", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-1",
          finding_id: "finding-1",
          tindakan: "Existing action",
          jenis: "Korektif",
          pic_id: picUser.id,
          target_tanggal: "2026-12-01",
          status: "Belum Jalan",
          updated_at: null,
        };
      }
      return null;
    },
    run: (_sql, values) => {
      assert.ok(values.includes("Jalan"));
      return { meta: { changes: 1 } };
    },
  });

  const response = await app.request(
    "/api/action-plans/plan-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Jalan" }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(calls.some((call) => call.method === "batch"), true);
});

test("repair requests require a verification note before writing", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) {
        return { ...picUser, id: "auditor-1", role: "Auditor" };
      }
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-1",
          finding_id: "finding-1",
          tindakan: "Existing action",
          jenis: "Korektif",
          pic_id: picUser.id,
          target_tanggal: "2026-12-01",
          status: "Selesai",
          updated_at: "2026-11-30T00:00:00.000Z",
        };
      }
      return null;
    },
  });
  const token = await sign({ id: "auditor-1", exp: Math.floor(Date.now() / 1000) + 60 }, jwtSecret);

  const response = await app.request(
    "/api/action-plans/plan-1",
    {
      method: "PATCH",
      headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Perlu Perbaikan" }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "run" || call.method === "batch"), false);
});

test("PIC monthly report query is constrained to that PIC's items", async () => {
  const ownItem = {
    action_plan_id: "plan-1",
    finding_id: "finding-1",
    pic_id: picUser.id,
    followup_flag: "Follow-up",
    status_at_cutoff: "Jalan",
    is_on_progress: 1,
    latest_pic_activity_at: "2026-12-15T00:00:00.000Z",
    verified_at: null,
    nomor: "IA-DS-2026-1",
    judul: "Finding",
    pic_nama: picUser.nama,
  };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("FROM monthly_cutoffs WHERE period = ?")) {
        return {
          id: "cutoff-1",
          period: "2026-12",
          period_start: "2026-12-01T00:00:00.000Z",
          period_end: "2026-12-31T23:59:59.999Z",
          cutoff_at: "2027-01-01T00:00:00.000Z",
          generated_at: "2027-01-01T00:00:00.000Z",
          generation_status: "Final",
          total_action_plans: 2,
          followed_up_count: 2,
          not_followed_up_count: 0,
          on_progress_count: 1,
          verified_in_period_count: 1,
          total_findings: 2,
        };
      }
      return null;
    },
    all: (sql, values) => {
      assert.match(sql, /AND mci\.pic_id = \?/);
      assert.deepEqual(values, ["cutoff-1", picUser.id]);
      return { results: [ownItem] };
    },
  });

  const response = await app.request(
    "/api/monthly-cutoffs/2026-12",
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { total_action_plans: number; items: Array<{ pic_id: string }> } };
  assert.equal(body.data.total_action_plans, 1);
  assert.deepEqual(body.data.items.map((item) => item.pic_id), [picUser.id]);
  assert.equal(calls.filter((call) => call.method === "all").length, 1);
});

test("admin cannot delete their own account", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? adminUser : null,
  });
  const response = await app.request(
    `/api/admin/users/${adminUser.id}`,
    { method: "DELETE", headers: await authHeader(adminUser.id) },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("admin cannot delete the last active admin", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const, is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen FROM users")) return adminUser;
      if (sql.includes("SELECT id, email, role, is_active FROM users")) return adminUser;
      if (sql.includes("COUNT(*) AS n FROM users WHERE role = 'Admin'")) return { n: 1 };
      return null;
    },
  });
  const response = await app.request(
    "/api/admin/users/another-admin",
    { method: "DELETE", headers: await authHeader(adminUser.id) },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("admin can delete another account while preserving its historical records", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetUser = { id: "pic-2", email: "pic2@example.test", role: "PIC", is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen FROM users")) return adminUser;
      if (sql.includes("SELECT id, email, role, is_active FROM users")) return targetUser;
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetUser.id}`,
    { method: "DELETE", headers: await authHeader(adminUser.id) },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(calls.some((call) => call.method === "batch"), true);
});

test("deleted accounts cannot continue using existing sessions", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      assert.match(sql, /is_active = 1 AND is_deleted = 0/);
      return null;
    },
  });
  const response = await app.request(
    "/api/findings",
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 401);
  assert.equal(calls.length, 1);
});

test("non-admin users cannot delete a master company name", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? picUser : null,
  });
  const response = await app.request(
    "/api/master/pt/pt-1",
    { method: "DELETE", headers: await authHeader() },
    env
  );
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("auditors cannot cancel a follow-up that has started or has activity", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen FROM users")) return auditor;
      if (sql.includes("AS can_archive")) return { id: "plan-1", can_archive: 0 };
      return null;
    },
  });
  const response = await app.request(
    "/api/action-plans/plan-1",
    { method: "DELETE", headers: await authHeader(auditor.id) },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("auditors can archive an accidental follow-up that has not started", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen FROM users")) return auditor;
      if (sql.includes("AS can_archive")) return { id: "plan-1", can_archive: 1 };
      return null;
    },
  });
  const response = await app.request(
    "/api/action-plans/plan-1",
    { method: "DELETE", headers: await authHeader(auditor.id) },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(calls.some((call) => call.method === "batch"), true);
});

test("finding search includes PIC email and returns PIC display details", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("SELECT COUNT(*) AS n FROM findings")) return { n: 1 };
      return null;
    },
    all: (sql, values) => {
      assert.match(sql, /us\.email LIKE \?/);
      assert.match(sql, /AS pic_summary/);
      assert.equal(values.filter((value) => value === "%pic@example.test%").length, 5);
      return {
        results: [{
          id: "finding-1",
          pic_summary: "PIC One · pic@example.test",
          action_plan_count: 1,
          verified_action_plan_count: 0,
        }],
      };
    },
  });
  const response = await app.request(
    "/api/findings?q=pic%40example.test",
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { data: Array<{ pic_summary: string }> };
  assert.equal(body.data[0]?.pic_summary, "PIC One · pic@example.test");
  assert.equal(calls.filter((call) => call.method === "all").length, 1);
});

test("auditors can create a follow-up without selecting a corrective/preventive type", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen FROM users")) return auditor;
      if (sql.includes("SELECT id, status FROM findings")) return { id: "finding-1", status: "Open" };
      if (sql.includes("SELECT id FROM users WHERE id = ? AND role = 'PIC'")) return { id: picUser.id };
      return null;
    },
  });
  const response = await app.request(
    "/api/action-plans",
    {
      method: "POST",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({
        finding_id: "finding-1",
        tindakan: "Perbaiki proses pemeriksaan",
        pic_id: picUser.id,
        target_tanggal: "2027-01-15",
      }),
    },
    env
  );
  assert.equal(response.status, 201);
  assert.equal(calls.some((call) => call.method === "batch"), true);
});

test("backup endpoints are restricted to Admin users", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? picUser : null,
  });
  const response = await app.request(
    "/api/admin/backup/summary",
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 403);
  assert.equal(calls.length, 1);
});

test("database backup excludes password hashes and temporary login attempts", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? admin : null,
  });
  const response = await app.request(
    "/api/admin/backup/database.json",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition") ?? "", /ia-ds-database-backup-/);

  const backup = await response.json() as {
    format: string;
    tables: Record<string, unknown[]>;
    notes: string[];
  };
  assert.equal(backup.format, "ia-ds-database-backup");
  assert.ok(backup.tables.users);
  assert.equal("login_attempts" in backup.tables, false);
  assert.equal("login_ip_attempts" in backup.tables, false);
  assert.ok(backup.notes.some((note) => note.includes("Password hash")));

  const usersQuery = calls.find((call) => call.method === "all" && call.sql.includes("FROM users"));
  assert.ok(usersQuery);
  assert.doesNotMatch(usersQuery.sql, /password_hash/);
});

test("backup summary reports logical D1 bytes and recorded evidence sizes", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM evidence_files")) return { file_count: 2, tracked_bytes: 4096 };
      return null;
    },
    all: (sql) => {
      assert.match(sql, /estimated_bytes/);
      return {
        results: [
          { table_name: "users", record_count: 3, estimated_bytes: 240 },
          { table_name: "findings", record_count: 2, estimated_bytes: 560 },
        ],
      };
    },
  });
  const response = await app.request(
    "/api/admin/backup/summary",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as {
    data: {
      database: { record_count: number; estimated_bytes: number };
      evidence: { file_count: number; tracked_bytes: number };
    };
  };
  assert.deepEqual(body.data, {
    database: { record_count: 5, estimated_bytes: 800 },
    evidence: { file_count: 2, tracked_bytes: 4096 },
  });
});

test("Admin can download an evidence object as a file", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM evidence_files WHERE id = ?")) {
        return {
          id: "evidence-1",
          r2_key: "evidence/finding/plan/file.pdf",
          file_name: "bukti.pdf",
          content_type: "application/pdf",
        };
      }
      return null;
    },
  });
  env.EVIDENCE_BUCKET = {
    get: async () => ({ body: new Blob(["proof"]).stream() }),
  } as unknown as R2Bucket;

  const response = await app.request(
    "/api/admin/backup/evidence/evidence-1",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/pdf");
  assert.match(response.headers.get("content-disposition") ?? "", /attachment/);
  assert.equal(await response.text(), "proof");
});
