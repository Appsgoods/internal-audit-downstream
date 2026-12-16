import assert from "node:assert/strict";
import test from "node:test";
import {
  DEFAULT_APP_BASE_URL,
  isEmailConfigured,
  resolveAppBaseUrl,
  sendEmail,
  sendNotificationEmail,
} from "./email.ts";

const ENV = { RESEND_API_KEY: "re_test_123", EMAIL_FROM: "IA-DS <noreply@example.com>" };

function mockFetch(response: { ok: boolean; status?: number; text?: string }) {
  const calls: { url: string; init: RequestInit }[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (url: string | URL | Request, init: RequestInit = {}) => {
    calls.push({ url: String(url), init });
    return {
      ok: response.ok,
      status: response.status ?? (response.ok ? 200 : 500),
      text: async () => response.text ?? "",
    } as Response;
  }) as typeof fetch;
  return { calls, restore: () => { globalThis.fetch = original; } };
}

test("isEmailConfigured hanya true bila API key dan pengirim terisi", () => {
  assert.equal(isEmailConfigured(ENV), true);
  assert.equal(isEmailConfigured({ RESEND_API_KEY: "x" }), false);
  assert.equal(isEmailConfigured({ EMAIL_FROM: "a@b.co" }), false);
  assert.equal(isEmailConfigured({ RESEND_API_KEY: "  ", EMAIL_FROM: "a@b.co" }), false);
  assert.equal(isEmailConfigured(undefined), false);
  assert.equal(isEmailConfigured(null), false);
});

test("sendEmail no-op tanpa konfigurasi (fetch tidak dipanggil)", async () => {
  const { calls, restore } = mockFetch({ ok: true });
  try {
    assert.equal(await sendEmail({}, { to: "a@b.co", subject: "s", text: "t" }), false);
    assert.equal(await sendEmail(undefined, { to: "a@b.co", subject: "s", text: "t" }), false);
    assert.equal(calls.length, 0);
  } finally {
    restore();
  }
});

test("sendEmail mengirim POST yang benar ke Resend bila terkonfigurasi", async () => {
  const { calls, restore } = mockFetch({ ok: true });
  try {
    assert.equal(await sendEmail(ENV, { to: "user@example.com", subject: "Halo", text: "Isi" }), true);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, "https://api.resend.com/emails");
    assert.equal(calls[0].init.method, "POST");
    const headers = calls[0].init.headers as Record<string, string>;
    assert.equal(headers.Authorization, "Bearer re_test_123");
    const body = JSON.parse(String(calls[0].init.body));
    assert.equal(body.from, "IA-DS <noreply@example.com>");
    assert.deepEqual(body.to, ["user@example.com"]);
    assert.equal(body.subject, "Halo");
    assert.equal(body.text, "Isi");
  } finally {
    restore();
  }
});

test("sendEmail mengembalikan false (tanpa throw) bila provider menolak", async () => {
  const { restore } = mockFetch({ ok: false, status: 422, text: "domain not verified" });
  try {
    assert.equal(await sendEmail(ENV, { to: "user@example.com", subject: "s", text: "t" }), false);
  } finally {
    restore();
  }
});

test("sendNotificationEmail menyertakan tautan detail temuan", async () => {
  const { calls, restore } = mockFetch({ ok: true });
  try {
    assert.equal(
      await sendNotificationEmail(ENV, "pic@example.com", "Action Plan overdue", "Judul (LAP-1) target 2026-01-01.", "finding-42"),
      true
    );
    const body = JSON.parse(String(calls[0].init.body)) as { subject: string; text: string };
    assert.equal(body.subject, "[IA-DS] Action Plan overdue");
    assert.match(body.text, /\/findings\?open=finding-42/);
  } finally {
    restore();
  }
});

test("resolveAppBaseUrl: env menang, lalu Origin, lalu default Pages", () => {
  assert.equal(
    resolveAppBaseUrl({ APP_BASE_URL: "https://audit.example.co/" }, "https://pages.dev", "https://worker.dev"),
    "https://audit.example.co"
  );
  assert.equal(
    resolveAppBaseUrl({}, "https://internal-audit-downstream.pages.dev/", "https://worker.workers.dev"),
    "https://internal-audit-downstream.pages.dev"
  );
  assert.equal(resolveAppBaseUrl({}, null, null), DEFAULT_APP_BASE_URL);
  assert.equal(resolveAppBaseUrl(undefined, "bukan-url", undefined), DEFAULT_APP_BASE_URL);
});
