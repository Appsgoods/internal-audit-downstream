import assert from "node:assert/strict";
import test from "node:test";
import { sign } from "hono/jwt";
import { unzipSync } from "fflate";
import { app } from "../src/index";
import { hashPassword } from "../src/lib/password";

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
  batch?: (statements: Array<{ sql?: string; values?: unknown[] }>) => unknown[];
  evidenceBucket?: R2Bucket;
  passwordResetConfigured?: boolean;
}) {
  const calls: Array<{
    method: string;
    sql: string;
    values: unknown[];
    statements?: Array<{ sql: string; values: unknown[] }>;
  }> = [];
  const db = {
    prepare(sql: string) {
      let values: unknown[] = [];
      const statement = {
        sql,
        get values() { return values; },
        bind(...bound: unknown[]) {
          values = bound;
          return statement;
        },
        async first() {
          calls.push({ method: "first", sql, values });
          const result = behavior.first?.(sql, values) ?? null;
          if (
            result &&
            sql.includes("SELECT id, nama, email, role, departemen, session_version")
          ) {
            const user = result as Record<string, unknown>;
            return { ...user, session_version: user.session_version ?? 0 };
          }
          return result;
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
    async batch(statements: Array<{ sql?: string; values?: unknown[] }> = []) {
      calls.push({
        method: "batch",
        sql: statements.map((statement) => statement.sql || "").join("\n"),
        values: [],
        statements: statements.map((statement) => ({
          sql: statement.sql || "",
          values: statement.values || [],
        })),
      });
      return behavior.batch?.(statements) ?? [{ meta: { changes: 1 } }];
    },
  };
  return {
    env: {
      DB: db as unknown as D1Database,
      EVIDENCE_BUCKET: behavior.evidenceBucket ?? {} as R2Bucket,
      JWT_SECRET: jwtSecret,
      ...(behavior.passwordResetConfigured ? {
        MICROSOFT_TENANT_ID: "test-tenant",
        MICROSOFT_CLIENT_ID: "test-client",
        MICROSOFT_CLIENT_SECRET: "test-secret",
        PASSWORD_RESET_SENDER: "sender@example.test",
        PUBLIC_APP_URL: "https://internal-audit-downstream.pages.dev",
      } : {}),
    },
    calls,
  };
}

async function authHeader(id = picUser.id, sessionVersion = 0) {
  const token = await sign({ id, sv: sessionVersion, exp: Math.floor(Date.now() / 1000) + 60 }, jwtSecret);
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

test("self-registration creates an inactive PIC account awaiting Admin approval", async () => {
  const { env, calls } = testEnv({
    first: () => null,
  });
  const response = await app.request(
    "/api/auth/register",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        nama: "New User",
        email: "  new.user@example.test ",
        password: "a-secure-password",
        departemen: "Audit",
        role: "Admin",
      }),
    },
    env
  );
  assert.equal(response.status, 201);
  const insert = calls.find((call) => call.method === "run" && call.sql.includes("INSERT INTO users"));
  assert.ok(insert);
  assert.match(insert.sql, /VALUES \(\?, \?, \?, \?, 'PIC', \?, 0, 'pending', \?\)/);
  assert.equal(insert.values[2], "new.user@example.test");
  assert.equal(insert.values[4], "Audit");
  const body = await response.json() as { message: string };
  assert.match(body.message, /menunggu persetujuan Admin/);
});

test("pending registration cannot log in before Admin approval", async () => {
  const password = "a-secure-password";
  const passwordHash = await hashPassword(password);
  const { env } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT failed_count, locked_until FROM login_attempts")) return null;
      if (sql.includes("SELECT COUNT(*) AS n FROM users WHERE is_deleted = 0 AND approval_status")) return { n: 1 };
      if (sql.includes("password_hash, role, departemen, is_active, approval_status")) {
        return {
          id: "new-user",
          nama: "New User",
          email: "new.user@example.test",
          password_hash: passwordHash,
          role: "PIC",
          departemen: null,
          is_active: 0,
          approval_status: "pending",
        };
      }
      return null;
    },
  });
  const response = await app.request(
    "/api/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "new.user@example.test", password }),
    },
    env
  );
  assert.equal(response.status, 403);
  assert.match((await response.json() as { message: string }).message, /menunggu persetujuan Admin/);
});

test("Admin approval activates a pending registration and revokes existing sessions", async () => {
  const admin = { id: "admin-1", nama: "Admin", email: "admin@example.test", role: "Admin" as const };
  const pendingUser = {
    id: "new-user",
    nama: "New User",
    email: "new.user@example.test",
    role: "PIC",
    departemen: null,
    is_active: 0,
    approval_status: "pending",
  };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return admin;
      if (sql.includes("approval_status FROM users WHERE id = ?")) return pendingUser;
      return null;
    },
  });
  const response = await app.request(
    "/api/admin/users/new-user",
    {
      method: "PATCH",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ approve: true }),
    },
    env
  );
  assert.equal(response.status, 200);
  const approval = calls.find((call) => call.method === "batch");
  assert.match(approval?.sql ?? "", /approval_status = 'approved', is_active = 1, session_version = session_version \+ 1/);
});

test("pending registrations cannot be activated without Admin approval", async () => {
  const admin = { id: "admin-1", nama: "Admin", email: "admin@example.test", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return admin;
      if (sql.includes("approval_status FROM users WHERE id = ?")) {
        return {
          id: "new-user",
          nama: "New User",
          email: "new.user@example.test",
          role: "PIC",
          departemen: null,
          is_active: 0,
          approval_status: "pending",
        };
      }
      return null;
    },
  });
  const response = await app.request(
    "/api/admin/users/new-user",
    {
      method: "PATCH",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ is_active: true }),
    },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("self-registration limits requests from the same IP", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("RETURNING request_count") ? { request_count: 6 } : null,
  });
  const response = await app.request(
    "/api/auth/register",
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "CF-Connecting-IP": "203.0.113.8",
      },
      body: JSON.stringify({
        nama: "New User",
        email: "new.user@example.test",
        password: "a-secure-password",
      }),
    },
    env
  );
  assert.equal(response.status, 429);
  assert.equal(calls.some((call) => call.sql.includes("SELECT id FROM users WHERE email = ?")), false);
});

test("forgot password does not reveal whether an email belongs to an active account", async () => {
  const { env, calls } = testEnv({ first: () => null, passwordResetConfigured: true });
  const response = await app.request(
    "/api/auth/password/forgot",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "unknown@example.test" }),
    },
    env
  );
  assert.equal(response.status, 202);
  assert.match((await response.json() as { message: string }).message, /Jika email terdaftar dan aktif/);
  assert.equal(calls.some((call) => call.sql.includes("INSERT INTO password_reset_tokens")), false);
});

test("forgot password reports unavailable when Microsoft Graph is not configured", async () => {
  const { env, calls } = testEnv({ first: () => null });
  const response = await app.request(
    "/api/auth/password/forgot",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: "person@example.test" }),
    },
    env
  );
  assert.equal(response.status, 503);
  assert.match((await response.json() as { message: string }).message, /belum dikonfigurasi/);
  assert.equal(calls.length, 0);
});

test("password reset only accepts a current token and revokes existing sessions", async () => {
  const resetToken = "a".repeat(64);
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM password_reset_tokens t") ? { user_id: "pic-1" } : null,
    batch: () => [
      { meta: { changes: 1 } },
      { meta: { changes: 1 } },
      { meta: { changes: 1 } },
    ],
  });
  const response = await app.request(
    "/api/auth/password/reset",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: resetToken, password: "a-new-secure-password" }),
    },
    env
  );
  assert.equal(response.status, 200);
  const batch = calls.find((call) => call.method === "batch");
  assert.match(batch?.sql ?? "", /session_version = session_version \+ 1/);
  assert.match(batch?.sql ?? "", /PASSWORD_RESET/);
});

test("password reset rejects an invalid token before hashing or writing", async () => {
  const { env, calls } = testEnv({ first: () => null });
  const response = await app.request(
    "/api/auth/password/reset",
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: "b".repeat(64), password: "a-new-secure-password" }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "batch"), false);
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
  assert.match(calls.find((call) => call.method === "batch")?.sql ?? "", /WITH plan_counts AS/);
});

test("Action Plan submission rechecks that evidence still exists in the update", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return picUser;
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-1",
          finding_id: "finding-1",
          tindakan: "Existing action",
          pic_id: picUser.id,
          target_tanggal: "2026-12-01",
          status: "Jalan",
          updated_at: "2026-11-30T00:00:00.000Z",
        };
      }
      if (sql.includes("SELECT COUNT(*) AS n FROM evidence_files")) return { n: 1 };
      return null;
    },
    batch: () => [{ meta: { changes: 1 } }, { meta: { changes: 1 } }],
  });
  const response = await app.request(
    "/api/action-plans/plan-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Selesai" }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.match(
    calls.find((call) => call.method === "batch")?.sql ?? "",
    /EXISTS \(SELECT 1 FROM evidence_files WHERE action_plan_id = action_plans\.id\)/
  );
});

test("Action Plan edits racing with finding archival do not report success", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return auditor;
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-1",
          finding_id: "finding-1",
          tindakan: "Existing action",
          pic_id: picUser.id,
          target_tanggal: "2026-12-01",
          status: "Belum Jalan",
          updated_at: "2026-11-30T00:00:00.000Z",
        };
      }
      return null;
    },
    batch: () => [{ meta: { changes: 0 } }],
  });
  const response = await app.request(
    "/api/action-plans/plan-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ tindakan: "Updated action" }),
    },
    env
  );
  assert.equal(response.status, 409);
  const batchSql = calls.find((call) => call.method === "batch")?.sql || "";
  assert.match(batchSql, /action_plans\.finding_id AND archived_at IS NULL/);
});

test("PIC cannot submit a follow-up for verification without evidence", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return picUser;
      if (sql.includes("FROM action_plans ap JOIN findings f")) {
        return {
          id: "plan-1",
          finding_id: "finding-1",
          tindakan: "Existing action",
          pic_id: picUser.id,
          target_tanggal: "2026-12-01",
          status: "Jalan",
          updated_at: "2026-11-30T00:00:00.000Z",
        };
      }
      if (sql.includes("SELECT COUNT(*) AS n FROM evidence_files")) return { n: 0 };
      return null;
    },
  });
  const response = await app.request(
    "/api/action-plans/plan-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader()), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Selesai" }),
    },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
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

test("manual cut-off report reconstructs historical status and keeps PIC queries scoped", async () => {
  const date = new Date().toISOString().slice(0, 10);
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("SELECT COUNT(*) AS n FROM finding_states")) return { n: 0 };
      return null;
    },
  });

  const response = await app.request(
    `/api/dashboard/cutoff?date=${date}`,
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { date: string; counts: Record<string, number>; data: unknown[] };
  assert.equal(body.date, date);
  assert.equal(body.counts["Riwayat Tidak Lengkap"], 0);
  assert.deepEqual(body.data, []);

  const reportQueries = calls.filter((call) => call.sql.includes("WITH eligible_findings"));
  assert.equal(reportQueries.length, 3);
  for (const query of reportQueries) {
    assert.match(query.sql, /scope_ap\.pic_id = \?/);
    assert.match(query.sql, /AND ap\.pic_id = \?/);
    assert.match(query.sql, /action_plan_activities apa/);
    assert.ok(query.values.includes(picUser.id));
  }
});

test("manual cut-off report rejects a future date before querying report data", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? picUser : null,
  });
  const future = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  const response = await app.request(
    `/api/dashboard/cutoff?date=${future}`,
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.length, 1);
});

test("login expires old failure windows and prunes old IP rate-limit windows", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT failed_count, locked_until FROM login_attempts")) return null;
      if (sql.includes("SELECT failed_count FROM login_ip_attempts")) return null;
      if (sql.includes("SELECT COUNT(*) AS n FROM users WHERE is_deleted = 0 AND approval_status = 'approved'")) return { n: 1 };
      if (sql.includes("SELECT id, nama, email, password_hash")) return null;
      if (sql.includes("RETURNING failed_count, locked_until")) {
        assert.match(sql, /login_attempts\.locked_until IS NULL OR login_attempts\.locked_until <= \?/);
        assert.match(sql, /ELSE \?/);
        return {
          failed_count: 1,
          locked_until: new Date(Date.now() + 15 * 60_000).toISOString(),
        };
      }
      return null;
    },
  });
  const response = await app.request(
    "/api/auth/login",
    {
      method: "POST",
      headers: { "Content-Type": "application/json", "CF-Connecting-IP": "192.0.2.1" },
      body: JSON.stringify({ email: "missing@example.test", password: "wrong-password" }),
    },
    env
  );
  assert.equal(response.status, 401);
  assert.equal(calls.some((call) => call.sql.includes("DELETE FROM login_attempts WHERE locked_until IS NULL OR locked_until <= ?")), true);
  assert.equal(calls.some((call) => call.sql.includes("DELETE FROM login_ip_attempts WHERE window_start < ?")), true);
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

test("admin cannot change their own role", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const, departemen: null, is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? adminUser : null,
  });
  const response = await app.request(
    `/api/admin/users/${adminUser.id}`,
    {
      method: "PATCH",
      headers: { ...(await authHeader(adminUser.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "PIC" }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("admin role changes recheck last-admin protection atomically and revoke sessions", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const, departemen: null, is_active: 1 };
  const targetAdmin = { ...adminUser, id: "admin-2", email: "admin2@example.test" };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return adminUser;
      if (sql.includes("SELECT id, nama, email, role, departemen, is_active, approval_status FROM users")) return { ...targetAdmin, approval_status: "approved" };
      if (sql.includes("SELECT COUNT(*) AS n FROM action_plans ap")) return { n: 0 };
      if (sql.includes("COUNT(*) AS n FROM users WHERE role = 'Admin'")) return { n: 2 };
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetAdmin.id}`,
    {
      method: "PATCH",
      headers: { ...(await authHeader(adminUser.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "Auditor" }),
    },
    env
  );
  assert.equal(response.status, 200);
  const batch = calls.find((call) => call.method === "batch");
  assert.match(batch?.sql ?? "", /session_version = session_version \+ 1/);
  assert.match(batch?.sql ?? "", /SELECT COUNT\(\*\) FROM users\s+WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0\) > 1/);
});

test("admin password resets increment the session version", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetUser = { ...picUser, id: "pic-2", departemen: null, is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return adminUser;
      if (sql.includes("SELECT id, nama, email, role, departemen, is_active, approval_status FROM users")) return { ...targetUser, approval_status: "approved" };
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetUser.id}`,
    {
      method: "PATCH",
      headers: { ...(await authHeader(adminUser.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ password: "A-new-secure-password-2026" }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.match(calls.find((call) => call.method === "batch")?.sql ?? "", /session_version = session_version \+ 1/);
});

test("admin can atomically reassign selected unfinished plans to an active PIC", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const plans = [
    { id: "plan-1", finding_id: "finding-1", pic_id: "pic-old-1", nomor: "IA-1", judul: "Finding 1" },
    { id: "plan-2", finding_id: "finding-2", pic_id: "pic-old-2", nomor: "IA-2", judul: "Finding 2" },
  ];
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return adminUser;
      if (sql.includes("role = 'PIC' AND is_active = 1 AND is_deleted = 0")) return { id: "pic-new" };
      return null;
    },
    all: (sql) => {
      assert.match(sql, /ap\.status != 'Terverifikasi'/);
      return { results: plans };
    },
    batch: (statements) => [
      { meta: { changes: 2 } },
      ...statements.slice(1).map(() => ({ meta: { changes: 1 } })),
    ],
  });
  const response = await app.request(
    "/api/admin/action-plans/reassign",
    {
      method: "POST",
      headers: { ...(await authHeader(adminUser.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ action_plan_ids: ["plan-1", "plan-2"], pic_id: "pic-new" }),
    },
    env
  );
  assert.equal(response.status, 200);
  const batch = calls.find((call) => call.method === "batch");
  assert.match(batch?.sql ?? "", /AND \(SELECT COUNT\(\*\) FROM action_plans ap/);
  assert.match(batch?.sql ?? "", /ASSIGNMENT_CHANGE/);
});

test("admin cannot change the role of a user with unfinished action plans", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetUser = {
    ...picUser,
    id: "pic-2",
    role: "PIC",
    departemen: null,
    is_active: 1,
  };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return adminUser;
      if (sql.includes("SELECT id, nama, email, role, departemen, is_active, approval_status FROM users")) return { ...targetUser, approval_status: "approved" };
      if (sql.includes("SELECT COUNT(*) AS n FROM action_plans ap")) return { n: 1 };
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetUser.id}`,
    {
      method: "PATCH",
      headers: { ...(await authHeader(adminUser.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ role: "Auditor" }),
    },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("admin cannot delete a user with unfinished action plans", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetUser = { id: "pic-2", email: "pic2@example.test", role: "PIC", is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return adminUser;
      if (sql.includes("SELECT id, email, role, is_active FROM users")) return targetUser;
      if (sql.includes("SELECT COUNT(*) AS n FROM action_plans ap")) return { n: 1 };
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetUser.id}`,
    { method: "DELETE", headers: await authHeader(adminUser.id) },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("admin cannot delete the last active admin", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const, is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return adminUser;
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

test("admin deletion rechecks last-admin protection atomically", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetAdmin = { id: "admin-2", email: "admin2@example.test", role: "Admin", is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return adminUser;
      if (sql.includes("SELECT id, email, role, is_active FROM users")) return targetAdmin;
      if (sql.includes("SELECT COUNT(*) AS n FROM action_plans ap")) return { n: 0 };
      if (sql.includes("COUNT(*) AS n FROM users WHERE role = 'Admin'")) return { n: 2 };
      return null;
    },
  });
  const response = await app.request(
    `/api/admin/users/${targetAdmin.id}`,
    { method: "DELETE", headers: await authHeader(adminUser.id) },
    env
  );
  assert.equal(response.status, 200);
  assert.match(calls.find((call) => call.method === "batch")?.sql ?? "", /SELECT COUNT\(\*\) FROM users\s+WHERE role = 'Admin' AND is_active = 1 AND is_deleted = 0\) > 1/);
});

test("admin can delete another account while preserving its historical records", async () => {
  const adminUser = { ...picUser, id: "admin-1", role: "Admin" as const };
  const targetUser = { id: "pic-2", email: "pic2@example.test", role: "PIC", is_active: 1 };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return adminUser;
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

test("sessions issued before a password or role change are rejected", async () => {
  const updatedUser = { ...picUser, id: "pic-2", session_version: 1 };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("session_version FROM users WHERE id = ?") ? updatedUser : null,
  });
  const response = await app.request(
    "/api/findings",
    { headers: await authHeader(updatedUser.id, 0) },
    env
  );
  assert.equal(response.status, 401);
  assert.equal(calls.length, 1);
});

test("auditors cannot cancel a follow-up that has started or has activity", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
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
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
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

test("PICs cannot access the organization-wide PIC directory", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? picUser : null,
  });
  const response = await app.request("/api/findings/pics", { headers: await authHeader() }, env);
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.method === "all"), false);
});

test("notification inbox is scoped to the signed-in user", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return picUser;
      if (sql.includes("COUNT(*) AS n FROM notifications")) return { n: 1 };
      return null;
    },
    all: (sql, values) => {
      assert.match(sql, /LEFT JOIN findings f ON f\.id = n\.finding_id/);
      assert.match(sql, /WHERE n\.recipient_user_id = \?/);
      assert.deepEqual(values, [picUser.id]);
      return { results: [{ id: "notification-1", title: "Assigned", finding_title: "Judul Temuan" }] };
    },
  });
  const response = await app.request("/api/notifications", { headers: await authHeader() }, env);
  assert.equal(response.status, 200);
  const body = await response.json() as { data: Array<{ id: string; finding_title: string }>; unread_count: number };
  assert.equal(body.data[0]?.id, "notification-1");
  assert.equal(body.data[0]?.finding_title, "Judul Temuan");
  assert.equal(body.unread_count, 1);
  assert.equal(calls.filter((call) => call.method === "all").length, 1);
});

test("PICs cannot access the archived findings list", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("session_version FROM users WHERE id = ?") ? picUser : null,
  });
  const response = await app.request("/api/findings/archived", { headers: await authHeader() }, env);
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.method === "all"), false);
});

test("Auditors can restore an archived finding and only its cascaded archived plans", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const archivedAt = "2026-12-01T10:00:00.000Z";
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return auditor;
      if (sql.includes("SELECT id, judul, archived_at FROM findings")) {
        return { id: "finding-1", judul: "Temuan Audit", archived_at: archivedAt };
      }
      return null;
    },
    batch: () => [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 2 } }],
  });
  const response = await app.request(
    "/api/findings/finding-1/restore",
    { method: "POST", headers: await authHeader(auditor.id) },
    env
  );
  assert.equal(response.status, 200);
  const batchSql = calls.find((call) => call.method === "batch")?.sql || "";
  assert.match(batchSql, /UPDATE findings SET archived_at = NULL/);
  assert.match(batchSql, /UPDATE action_plans SET archived_at = NULL/);
  assert.match(batchSql, /action_plans SET archived_at = NULL, updated_at = \?.*archived_at = \?/s);
  assert.match(batchSql, /WHERE changes\(\) = 1/);
});

test("only Admin can delete evidence, and successful deletion is auditable", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  let deletedKey = "";
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM evidence_files ef") && sql.includes("JOIN action_plans ap")) {
        return {
          id: "evidence-1",
          action_plan_id: "plan-1",
          finding_id: "finding-1",
          r2_key: "evidence/finding-1/plan-1/proof.pdf",
          file_name: "proof.pdf",
          content_type: "application/pdf",
          size_bytes: 4,
          uploaded_by: picUser.id,
          created_at: "2026-12-01T10:00:00.000Z",
          status: "Jalan",
          updated_at: "2026-12-01T11:00:00.000Z",
          judul: "Temuan Audit",
        };
      }
      return null;
    },
    batch: () => [{ meta: { changes: 1 } }, { meta: { changes: 1 } }, { meta: { changes: 1 } }],
  });
  env.EVIDENCE_BUCKET = {
    get: async () => ({ arrayBuffer: async () => new Blob(["proof"]).arrayBuffer() }),
    delete: async (key: string) => { deletedKey = key; },
  } as unknown as R2Bucket;
  const response = await app.request(
    "/api/evidence/evidence-1",
    {
      method: "DELETE",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "File salah unggah untuk temuan ini" }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(deletedKey, "evidence/finding-1/plan-1/proof.pdf");
  const batchSql = calls.find((call) => call.method === "batch")?.sql || "";
  assert.match(batchSql, /DELETE FROM evidence_files/);
  assert.match(batchSql, /EVIDENCE_DELETE/);
  assert.match(batchSql, /DELETE_EVIDENCE/);
  assert.match(batchSql, /ap\.status IN \('Belum Jalan', 'Jalan', 'Perlu Perbaikan'\)/);
});

test("evidence deletion is blocked after a follow-up is submitted for verification", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  let r2Deletes = 0;
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM evidence_files ef") && sql.includes("JOIN action_plans ap")) {
        return { id: "evidence-1", status: "Selesai" };
      }
      return null;
    },
  });
  env.EVIDENCE_BUCKET = {
    delete: async () => { r2Deletes += 1; },
  } as unknown as R2Bucket;
  const response = await app.request(
    "/api/evidence/evidence-1",
    {
      method: "DELETE",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Bukti tidak sesuai dengan temuan" }),
    },
    env
  );
  assert.equal(response.status, 409);
  assert.equal(r2Deletes, 0);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("Auditors cannot delete evidence", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("session_version FROM users WHERE id = ?") ? auditor : null,
  });
  const response = await app.request(
    "/api/evidence/evidence-1",
    {
      method: "DELETE",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ reason: "Evidence salah unggah" }),
    },
    env
  );
  assert.equal(response.status, 403);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("users cannot mark another user's notification as read", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("session_version FROM users WHERE id = ?")) return picUser;
      if (sql.includes("SELECT id FROM notifications WHERE id = ? AND recipient_user_id = ?")) return null;
      return null;
    },
    run: (sql) => sql.includes("UPDATE notifications SET read_at")
      ? { meta: { changes: 0 } }
      : { meta: { changes: 1 } },
  });
  const response = await app.request(
    "/api/notifications/other-user-notification/read",
    { method: "PATCH", headers: await authHeader() },
    env
  );
  assert.equal(response.status, 404);
  assert.ok(calls.some((call) => call.sql.includes("recipient_user_id = ?")));
});

test("dashboard verification queue is scoped to the signed-in PIC", async () => {
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("session_version FROM users WHERE id = ?") ? picUser : { n: 0 },
    all: (sql, values) => {
      if (sql.includes("AS action_plan_id")) {
        assert.match(sql, /ap\.status = 'Selesai' AND ap\.pic_id = \?/);
        assert.deepEqual(values, [picUser.id]);
        return { results: [{ action_plan_id: "plan-1", finding_id: "finding-1", days_waiting: 2 }] };
      }
      return { results: [] };
    },
  });
  const response = await app.request("/api/dashboard", { headers: await authHeader() }, env);
  assert.equal(response.status, 200);
  const body = await response.json() as { verification_queue: Array<{ action_plan_id: string }> };
  assert.equal(body.verification_queue[0]?.action_plan_id, "plan-1");
  assert.equal(calls.some((call) => call.sql.includes("AS action_plan_id")), true);
});

test("PIC finding lists scope plan counts, names, and PIC search to the signed-in PIC", async () => {
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return picUser;
      if (sql.includes("SELECT COUNT(*) AS n FROM findings")) return { n: 1 };
      return null;
    },
    all: (sql, values) => {
      assert.equal((sql.match(/ap2?\.pic_id = \?/g) ?? []).length, 4);
      assert.match(sql, /aps\.archived_at IS NULL\s+AND aps\.pic_id = \? AND \(us\.nama LIKE \? OR us\.email LIKE \?\)/);
      assert.deepEqual(values, [
        picUser.id, picUser.id, picUser.id,
        "%peer@example.test%", "%peer@example.test%", "%peer@example.test%",
        picUser.id, "%peer@example.test%", "%peer@example.test%",
        picUser.id, 20, 0,
      ]);
      return { results: [{ id: "finding-1", pic_summary: "PIC One · pic@example.test" }] };
    },
  });
  const response = await app.request(
    "/api/findings?q=peer%40example.test&page=1",
    { headers: await authHeader() },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(calls.some((call) => call.method === "all"), true);
});

test("finding status cannot be set manually", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? auditor : null,
  });
  const response = await app.request(
    "/api/findings/finding-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ status: "Closed" }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("finding edit persists report number, audit period, and company name", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
      if (sql.includes("SELECT id, judul FROM findings WHERE id = ? AND archived_at IS NULL")) {
        return { id: "finding-1", judul: "Finding title" };
      }
      return null;
    },
  });
  const response = await app.request(
    "/api/findings/finding-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({
        no_laporan: "IA/2026/updated",
        periode: "Q4 2026",
        nama_pt: "PT Baru",
      }),
    },
    env
  );
  assert.equal(response.status, 200);
  const updateSql = calls.find((call) => call.method === "batch")?.sql ?? "";
  assert.match(updateSql, /UPDATE findings SET no_laporan = \?, periode = \?, nama_pt = \?, updated_at = \?/);
  const auditDetails = calls.find((call) => call.method === "batch")?.statements
    ?.find((statement) => statement.sql.includes("INSERT INTO audit_logs"))?.values[5];
  assert.match(String(auditDetails), /Finding title/);
  assert.doesNotMatch(String(auditDetails), /finding-1/);
});

test("finding edit rejects empty or oversized report metadata before writing", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
      if (sql.includes("SELECT id, judul FROM findings WHERE id = ? AND archived_at IS NULL")) {
        return { id: "finding-1", judul: "Finding title" };
      }
      return null;
    },
  });
  const response = await app.request(
    "/api/findings/finding-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ no_laporan: " " }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("finding edits that race with archiving do not report success or create an audit log", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
      if (sql.includes("SELECT id, judul FROM findings WHERE id = ? AND archived_at IS NULL")) {
        return { id: "finding-1", judul: "Finding title" };
      }
      return null;
    },
    batch: () => [{ meta: { changes: 0 } }],
  });
  const response = await app.request(
    "/api/findings/finding-1",
    {
      method: "PATCH",
      headers: { ...(await authHeader(auditor.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ judul: "Updated title" }),
    },
    env
  );
  assert.equal(response.status, 409);
  const batchSql = calls.find((call) => call.method === "batch")?.sql || "";
  assert.match(batchSql, /WHERE id = \? AND archived_at IS NULL/);
  assert.match(batchSql, /WHERE changes\(\) = 1/);
});

test("auditors can create a follow-up without selecting a corrective/preventive type", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version FROM users")) return auditor;
      if (sql.includes("SELECT id, status, judul FROM findings")) {
        return { id: "finding-1", status: "Open", judul: "Finding title" };
      }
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
  assert.match(calls.find((call) => call.method === "batch")?.sql ?? "", /WITH plan_counts AS/);
  const auditDetails = calls.find((call) => call.method === "batch")?.statements
    ?.find((statement) => statement.sql.includes("INSERT INTO audit_logs"))?.values[5];
  assert.match(String(auditDetails), /Finding title/);
  assert.doesNotMatch(String(auditDetails), /finding-1|[0-9a-f]{8}-[0-9a-f]{4}/i);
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

test("Admin backup summary reports record totals without scanning every table's data", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM findings")) return { count: 4 };
      if (sql.includes("FROM action_plans")) return { count: 6 };
      if (sql.includes("FROM evidence_files")) return { file_count: 2, tracked_bytes: 4096 };
      return null;
    },
  });

  test("Admin evidence cleanup list only includes eligible files and supports search and paging", async () => {
    const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
    const { env, calls } = testEnv({
      first: (sql) => {
        if (sql.includes("FROM users WHERE id = ?")) return admin;
        if (sql.includes("SELECT COUNT(*) AS total") && sql.includes("FROM evidence_files")) return { total: 25 };
        return null;
      },
      all: (sql) => sql.includes("FROM evidence_files")
        ? { results: [{ id: "evidence-1", finding_title: "Finding title", file_name: "proof.pdf" }] }
        : { results: [] },
    });
    const response = await app.request(
      "/api/admin/backup/evidence?page=2&q=proof",
      { headers: await authHeader(admin.id) },
      env
    );
    const result = await response.json() as { data: Array<{ id: string }>; page: number; total: number; total_pages: number };
    assert.equal(response.status, 200);
    assert.deepEqual(result, {
      data: [{ id: "evidence-1", finding_title: "Finding title", file_name: "proof.pdf" }],
      page: 2,
      total: 25,
      total_pages: 2,
    });
    const pageQuery = calls.find((call) => call.method === "all" && call.sql.includes("FROM evidence_files"));
    assert.match(pageQuery?.sql || "", /ap\.status IN \('Belum Jalan', 'Jalan', 'Perlu Perbaikan'\)/);
    assert.deepEqual(pageQuery?.values, ["%proof%", "%proof%", "%proof%", 20, 20]);
  });
  const response = await app.request(
    "/api/admin/backup/summary",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { data: unknown };
  assert.deepEqual(body.data, {
    findings: 4,
    action_plans: 6,
    evidence: { file_count: 2, tracked_bytes: 4096 },
  });
  assert.equal(calls.filter((call) => call.method === "first").length, 4);
});

test("evidence integrity report compares D1 metadata with R2 without deleting data", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const evidenceBucket = {
    async list() {
      return {
        objects: [{ key: "evidence/finding-1/file.pdf" }],
        truncated: false,
      };
    },
  } as unknown as R2Bucket;
  const { env } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? admin : null,
    all: (sql) => sql.includes("SELECT r2_key FROM evidence_files")
      ? { results: [
        { r2_key: "evidence/finding-1/file.pdf" },
        { r2_key: "evidence/finding-2/missing.pdf" },
      ] }
      : { results: [] },
    evidenceBucket,
  });
  const response = await app.request(
    "/api/admin/backup/evidence-integrity",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { data: {
    metadata_count: number;
    object_count: number;
    missing_object_count: number;
    orphaned_object_count: number;
    automatic_cleanup: boolean;
  } };
  assert.equal(body.data.metadata_count, 2);
  assert.equal(body.data.object_count, 1);
  assert.equal(body.data.missing_object_count, 1);
  assert.equal(body.data.orphaned_object_count, 0);
  assert.equal(body.data.automatic_cleanup, false);
});

test("finding export returns related records and rejects unknown finding ids", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const findingId = "finding-1";
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      return null;
    },
    all: (sql, values) => sql.includes('f.id AS "ID Temuan"') && values.includes(findingId)
      ? { results: [{ "ID Temuan": findingId, "Nomor Temuan": "IA-DS-2026-1" }] }
      : { results: [] },
  });

  const response = await app.request(
    "/api/admin/backup/findings/export-data",
    {
      method: "POST",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ finding_ids: [findingId] }),
    },
    env
  );
  assert.equal(response.status, 200);
  const body = await response.json() as { data: { findings: Array<Record<string, unknown>> } };
  assert.equal(body.data.findings[0]?.["Nomor Temuan"], "IA-DS-2026-1");
  assert.ok(calls.some((call) => call.sql.includes("monthly_cutoff_items")));

  const notFound = await app.request(
    "/api/admin/backup/findings/export-data",
    {
      method: "POST",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ finding_ids: ["missing"] }),
    },
    env
  );
  assert.equal(notFound.status, 404);
});

test("evidence ZIP streams selected R2 evidence with finding folders", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("SELECT COUNT(*) AS count")) return { count: 1 };
      return null;
    },
    all: (sql) => sql.includes("FROM evidence_files ef JOIN findings")
      ? {
          results: [{
            id: "evidence-1",
            r2_key: "evidence/finding/plan/file.pdf",
            file_name: "bukti.pdf",
            nomor: "IA-DS-2026-1",
          }],
        }
      : { results: [] },
  });
  env.EVIDENCE_BUCKET = {
    get: async () => ({ body: new Blob(["proof"]).stream() }),
  } as unknown as R2Bucket;

  const response = await app.request(
    "/api/admin/backup/evidence.zip",
    {
      method: "POST",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ finding_ids: ["finding-1"] }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("content-type"), "application/zip");
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(new TextDecoder().decode(zip["IA-DS-2026-1/evidence-1_bukti.pdf"]), "proof");
  assert.ok(zip["README.txt"]);
});

test("full evidence ZIP includes untracked objects in the R2 evidence prefix", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env } = testEnv({
    first: (sql) => sql.includes("FROM users WHERE id = ?") ? admin : null,
    all: () => ({ results: [] }),
  });
  env.EVIDENCE_BUCKET = {
    list: async () => ({
      objects: [{ key: "evidence/orphan/plan/unknown.bin" }],
      truncated: false,
      delimitedPrefixes: [],
    }),
    get: async () => ({ body: new Blob(["orphan"]).stream() }),
  } as unknown as R2Bucket;

  const response = await app.request(
    "/api/admin/backup/evidence.zip",
    {
      method: "POST",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ all: true }),
    },
    env
  );
  assert.equal(response.status, 200);
  const zip = unzipSync(new Uint8Array(await response.arrayBuffer()));
  assert.equal(new TextDecoder().decode(zip["untracked/unknown_unknown.bin"]), "orphan");
});

test("finding purge requires matching backup confirmation before deleting R2 or D1", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  let r2Deletes = 0;
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM findings WHERE id = ?")) {
        return { id: "finding-1", nomor: "IA-DS-2026-1", judul: "Temuan Audit" };
      }
      return null;
    },
  });
  env.EVIDENCE_BUCKET = {
    delete: async () => { r2Deletes += 1; },
  } as unknown as R2Bucket;
  const response = await app.request(
    "/api/admin/backup/findings/finding-1",
    {
      method: "DELETE",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ backup_confirmed: true, confirm_title: "Judul keliru" }),
    },
    env
  );
  assert.equal(response.status, 400);
  assert.equal(r2Deletes, 0);
  assert.equal(calls.some((call) => call.method === "batch"), false);
});

test("finding purge removes dependent data and recalculates snapshot totals", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("FROM users WHERE id = ?")) return admin;
      if (sql.includes("FROM findings WHERE id = ?")) {
        return { id: "finding-1", nomor: "IA-DS-2026-1", judul: "Temuan Audit" };
      }
      return null;
    },
    all: (sql) => {
      if (sql.includes("SELECT r2_key FROM evidence_files")) {
        return { results: [{ r2_key: "evidence/finding/plan/file.pdf" }] };
      }
      if (sql.includes("FROM monthly_cutoffs mc")) {
        return {
          results: [{
            id: "cutoff-1",
            period: "2026-11",
            total_action_plans: 2,
            followed_up_count: 1,
            not_followed_up_count: 1,
            on_progress_count: 1,
            verified_in_period_count: 0,
            total_findings: 2,
            after_action_plans: 1,
            after_followed_up: 1,
            after_not_followed_up: 0,
            after_on_progress: 0,
            after_verified: 0,
            after_findings: 1,
          }],
        };
      }
      return { results: [] };
    },
  });
  let deletedKey = "";
  env.EVIDENCE_BUCKET = {
    list: async () => ({
      objects: [{ key: "evidence/finding-1/plan/file.pdf" }],
      truncated: false,
      delimitedPrefixes: [],
    }),
    delete: async (key: string) => { deletedKey = key; },
  } as unknown as R2Bucket;

  const response = await app.request(
    "/api/admin/backup/findings/finding-1",
    {
      method: "DELETE",
      headers: { ...(await authHeader(admin.id)), "Content-Type": "application/json" },
      body: JSON.stringify({ backup_confirmed: true, confirm_title: "Temuan Audit" }),
    },
    env
  );
  assert.equal(response.status, 200);
  assert.equal(deletedKey, "evidence/finding-1/plan/file.pdf");
  assert.match(calls.filter((call) => call.method === "batch").map((call) => call.sql).join("\n"), /DELETE FROM monthly_cutoff_items/);
  assert.match(calls.filter((call) => call.method === "batch").map((call) => call.sql).join("\n"), /UPDATE monthly_cutoffs SET total_action_plans/);
  assert.match(calls.filter((call) => call.method === "batch").map((call) => call.sql).join("\n"), /INSERT INTO monthly_cutoff_corrections/);
  assert.match(calls.filter((call) => call.method === "batch").map((call) => call.sql).join("\n"), /INSERT INTO finding_purge_snapshot_scope/);
  assert.match(calls.filter((call) => call.method === "batch").map((call) => call.sql).join("\n"), /DELETE FROM finding_purge_snapshot_scope/);
});

test("audit logs search across fields and return a bounded page for Admins and Auditors", async () => {
  const auditor = { ...picUser, id: "auditor-1", role: "Auditor" as const };
  const { env, calls } = testEnv({
    first: (sql) => {
      if (sql.includes("SELECT id, nama, email, role, departemen, session_version")) return auditor;
      if (sql.includes("SELECT COUNT(*) AS n FROM audit_logs")) return { n: 45 };
      return null;
    },
    all: (sql) => {
      if (sql.includes("FROM audit_logs")) return { results: [{ id: "log-21", action: "LOGIN" }] };
      return { results: [] };
    },
  });
  const response = await app.request(
    "/api/audit-logs?page=2&q=login",
    { headers: await authHeader(auditor.id) },
    env
  );
  const result = await response.json() as { data: Array<{ id: string }>; page: number; total: number; total_pages: number };
  assert.equal(response.status, 200);
  assert.deepEqual(result, {
    data: [{ id: "log-21", action: "LOGIN" }],
    page: 2,
    total: 45,
    total_pages: 3,
  });
  const countQuery = calls.find((call) => call.method === "first" && call.sql.includes("COUNT(*) AS n FROM audit_logs"));
  const pageQuery = calls.find((call) => call.method === "all" && call.sql.includes("FROM audit_logs"));
  assert.deepEqual(countQuery?.values, ["%login%", "%login%", "%login%", "%login%"]);
  assert.deepEqual(pageQuery?.values, ["%login%", "%login%", "%login%", "%login%", 20, 20]);
  assert.match(pageQuery?.sql || "", /ORDER BY created_at DESC, id DESC\s+LIMIT \? OFFSET \?/);
});

test("audit log endpoint rejects invalid pages and remains unavailable to PICs", async () => {
  const admin = { ...picUser, id: "admin-1", role: "Admin" as const };
  const { env, calls } = testEnv({
    first: (sql) => sql.includes("SELECT id, nama, email, role, departemen, session_version") ? admin : null,
  });
  const invalidPage = await app.request(
    "/api/audit-logs?page=0",
    { headers: await authHeader(admin.id) },
    env
  );
  assert.equal(invalidPage.status, 400);
  assert.equal(calls.some((call) => call.sql.includes("FROM audit_logs")), false);

  const pic = { ...picUser, id: "pic-2" };
  const picEnv = testEnv({
    first: (sql) => sql.includes("SELECT id, nama, email, role, departemen, session_version") ? pic : null,
  }).env;
  const forbidden = await app.request(
    "/api/audit-logs",
    { headers: await authHeader(pic.id) },
    picEnv
  );
  assert.equal(forbidden.status, 403);
});
