import assert from "node:assert/strict";
import test from "node:test";
import { handleReminderRequest, buildEmail } from "../functions/followup-reminders/worker.ts";

const token = "a".repeat(48);
const uid = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const id = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const address = "test-owner@example.invalid";
const digest = {
  delivery_id: id, recipient: address, local_day: "2026-12-19",
  overdue_count: 1, today_count: 1, inquiries: [
    { customer_name: "<script>alert(1)</script>", project_name: "Bathroom & tile", follow_up_date: "2026-12-18",
      customer_email: "not-a-recipient@example.invalid", notes: "private test notes" },
    { customer_name: "Sample Owner", project_name: "Kitchen", follow_up_date: "2026-12-19" },
  ],
};
function setup(options = {}) {
  const env = {
    REMINDER_SCHEDULE_TOKEN: token, REMINDERS_MODE: "preview",
    REMINDER_TEST_USER_ID: uid, REMINDER_TEST_EMAIL: address,
    SUPABASE_URL: "https://test.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "test-only-service-key",
    RESEND_API_KEY: "test-only-provider-key", ...options.env,
  };
  const requests = [];
  let reserved = false;
  const response = (val, status = 200) => new Response(JSON.stringify(val), { status });
  const config = {
    get: key => env[key],
    fetch: async (url, init) => {
      const body = JSON.parse(init.body);
      requests.push({ url, init, body });
      if (url.endsWith("/rpc/claim_preview_followup_digest")) {
        if (options.claimError) return response({}, 500);
        if (options.dedup && reserved) return response([]);
        reserved = true;
        return response(options.result ?? [digest]);
      }
      if (url === "https://api.resend.com/emails") {
        if (options.throwSend) throw new Error("connection timed out");
        return response(options.providerResponse ?? { id: "provider-test-id" }, options.providerStatus ?? 200);
      }
      if (url.includes("/rest/v1/reminder_deliveries?")) {
        return response(options.failedLedger ? [] : [{ id }]);
      }
      throw new Error("Unexpected external request");
    },
  };
  const run = (request = {}) => handleReminderRequest(new Request("https://test.supabase.co/functions/v1/followup-reminders", {
    method: request.method || "POST",
    headers: { "x-leadclinch-reminder-token": request.token ?? token, "Content-Type": "application/json" },
    ...(request.method === "GET" ? {} : { body: request.body ?? "{}" }),
  }), config);
  return { run, requests };
}
test("rejects browser/unauthorized calls with no database or provider request", async () => {
  const s = setup();
  for (const request of [{ token: "" }, { token: "wrong" }, { method: "GET" }]) {
    assert.ok([401, 405].includes((await s.run(request)).status));
  }
  assert.equal(s.requests.length, 0);
});
test("disabled or arbitrary production mode never queries DB or sends", async () => {
  for (const mode of ["", "disabled", "live", "production"]) {
    const s = setup({ env: { REMINDERS_MODE: mode } });
    assert.deepEqual(await (await s.run()).json(), { status: "disabled" });
    assert.equal(s.requests.length, 0);
  }
});
test("incomplete configuration fails before reservation", async () => {
  for (const [key, value] of [["RESEND_API_KEY", ""], ["REMINDER_TEST_EMAIL", "x"], ["REMINDER_TEST_USER_ID", ""], ["SUPABASE_SERVICE_ROLE_KEY", ""], ["SUPABASE_URL", "https://example.invalid"]]) {
    const s = setup({ env: { [key]: value } });
    assert.equal((await s.run()).status, 503);
    assert.equal(s.requests.length, 0);
  }
});
test("rejects request-provided recipients and arbitrary manual parameters", async () => {
  const s = setup();
  for (const body of ['{"recipient":"other@example.invalid"}', '{"manual":"true"}', '[]', 'not-json']) {
    assert.equal((await s.run({ body })).status, 400);
  }
  assert.equal(s.requests.length, 0);
});
test("no due or otherwise eligible digest means no email", async () => {
  const s = setup({ result: [] });
  assert.deepEqual(await (await s.run()).json(), { status: "no_eligible_digest" });
  assert.equal(s.requests.length, 1);
});
test("one digest goes exclusively to configured account, with escaped content and no customer contacts/notes", async () => {
  const s = setup({ dedup: true });
  assert.deepEqual(await (await s.run({ body: '{"manual":true}' })).json(), { status: "accepted" });
  const [claim, mail, ledger] = s.requests;
  assert.deepEqual(claim.body, { p_user_id: uid, p_email: address, p_manual: true });
  assert.deepEqual(mail.body.to, [address]);
  assert.equal(mail.body.from, "LeadClinch <reminders@notify.leadclinch.com>");
  assert.ok(mail.body.text.includes("1 overdue · 1 due today"));
  assert.ok(mail.body.html.includes("&lt;script&gt;"));
  assert.ok(!mail.body.html.includes("<script>"));
  assert.ok(!JSON.stringify(mail.body).includes("private test notes"));
  assert.ok(!JSON.stringify(mail.body).includes("not-a-recipient"));
  assert.equal(mail.init.headers["Idempotency-Key"], "leadclinch-reminder/" + id);
  assert.equal(ledger.body.status, "accepted");
  assert.ok(ledger.url.includes("user_id=eq." + uid));
  assert.deepEqual(await (await s.run()).json(), { status: "no_eligible_digest" });
  assert.equal(s.requests.filter(r => r.url === "https://api.resend.com/emails").length, 1);
});
test("malformed or foreign reservation never sends", async () => {
  for (const d of [{ ...digest, recipient: "foreign@example.invalid" },
    { ...digest, overdue_count: 0, today_count: 0 }, { ...digest, inquiries: [] },
    { ...digest, inquiries: [{ ...digest.inquiries[0], follow_up_date: "2026-12-20" }, digest.inquiries[1]] }]) {
    const s = setup({ result: [d] });
    assert.equal((await s.run()).status, 502);
    assert.equal(s.requests.length, 1);
  }
});
test("email provider timeout is recorded as unknown, not retried", async () => {
  const s = setup({ throwSend: true, dedup: true });
  assert.equal((await s.run()).status, 502);
  assert.equal(s.requests.at(-1).body.status, "unknown");
  assert.deepEqual(await (await s.run()).json(), { status: "no_eligible_digest" });
  assert.equal(s.requests.filter(r => r.url === "https://api.resend.com/emails").length, 1);
});
test("provider rejection recorded as failed", async () => {
  const s = setup({ providerStatus: 429 });
  assert.equal((await s.run()).status, 502);
  assert.equal(s.requests.at(-1).body.status, "failed");
});
test("accepted message with ledger update failure is not falsely reported as fully successful", async () => {
  const s = setup({ failedLedger: true, dedup: true });
  assert.deepEqual(await (await s.run()).json(), { error: "ledger_update_failed", delivery_status: "accepted" });
  assert.deepEqual(await (await s.run()).json(), { status: "no_eligible_digest" });
});
test("large digests list 25 and show remaining total", () => {
  const d = { ...digest, overdue_count: 30, today_count: 1,
    inquiries: Array.from({ length: 25 }, () => digest.inquiries[0]) };
  assert.ok(buildEmail(d).text.includes("And 6 more in your workspace."));
  assert.ok(buildEmail(d).html.includes("And 6 more in your workspace."));
});
