// Dependency-free worker, testable without Supabase or a real email API.
type Config = { get: (name: string) => string | undefined; fetch: typeof fetch };
type Inquiry = { customer_name: string; project_name: string; follow_up_date: string };
type Digest = {
  delivery_id: string; recipient: string; local_day: string;
  overdue_count: number; today_count: number; inquiries: Inquiry[];
};
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const email = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
const date = /^\d{4}-\d{2}-\d{2}$/;
const dashboard = "https://leadclinch.com/leadkeeper/cloud.html";
const from = "LeadClinch <reminders@notify.leadclinch.com>";
const replyTo = "leadclinch@gmail.com";
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
});
const clean = (value: string) => value.replace(/[\u0000-\u001f\u007f]/g, " ").trim().slice(0, 200);
const html = (value: string) => clean(value).replace(/[&<>"']/g, ch =>
  ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[ch]!);

async function safeEqual(left: string, right: string): Promise<boolean> {
  const encode = new TextEncoder();
  const a = new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(left)));
  const b = new Uint8Array(await crypto.subtle.digest("SHA-256", encode.encode(right)));
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i];
  return diff === 0;
}
function isDigest(value: unknown, target: string): value is Digest {
  const d = value as Digest;
  if (!d || typeof d !== "object" || !uuid.test(d.delivery_id) ||
      typeof d.recipient !== "string" || d.recipient.toLowerCase() !== target.toLowerCase() ||
      !date.test(d.local_day) ||
      !Number.isSafeInteger(d.overdue_count) || d.overdue_count < 0 ||
      !Number.isSafeInteger(d.today_count) || d.today_count < 0 ||
      !Number.isSafeInteger(d.overdue_count + d.today_count) ||
      d.overdue_count + d.today_count <= 0 ||
      !Array.isArray(d.inquiries) ||
      d.inquiries.length !== Math.min(25, d.overdue_count + d.today_count)) return false;
  return d.inquiries.every(l => l && typeof l.customer_name === "string" &&
    typeof l.project_name === "string" && typeof l.follow_up_date === "string" &&
    date.test(l.follow_up_date) && l.follow_up_date <= d.local_day);
}
export function buildEmail(d: Digest) {
  const total = d.overdue_count + d.today_count;
  const remaining = total - d.inquiries.length;
  const summary = `${d.overdue_count} overdue · ${d.today_count} due today`;
  const itemLabel = (l: Inquiry) => l.follow_up_date < d.local_day ? "Overdue" : "Due today";
  const items = d.inquiries.map(l => `${itemLabel(l)}: ${clean(l.customer_name)} — ${clean(l.project_name)} (follow-up ${l.follow_up_date})`);
  const text = [
    "LeadClinch — Daily follow-up reminders (test email)",
    "Sample projects only. This preview message was sent to your designated test account.",
    "", summary, "", ...items,
    ...(remaining ? [`And ${remaining} more in your workspace.`] : []),
    "", `Open your dashboard: ${dashboard}`,
    "Manage daily email reminders in the Daily email reminders section of your dashboard.",
    "This email is for the account owner, not their customers.",
  ].join("\n");
  const rows = d.inquiries.map(l => `<li style="padding:9px 0"><strong>${html(l.customer_name)}</strong> — ${html(l.project_name)}<br><span>${itemLabel(l)} · ${html(l.follow_up_date)}</span></li>`).join("");
  const markup = `<!doctype html><html lang="en"><body style="margin:0;background:#e9efed;color:#183234;font:16px/1.6 Arial,sans-serif"><main style="max-width:600px;margin:24px auto;padding:28px;background:#fff;border-radius:10px"><p style="font-size:22px;font-weight:bold;color:#154b48">LeadClinch</p><h1 style="font-size:26px;line-height:1.2">Your daily follow-ups</h1><p><strong>Test email — sample projects only.</strong></p><p style="font-size:19px;font-weight:bold">${html(summary)}</p><ul style="padding-left:22px">${rows}</ul>${remaining ? `<p>And ${remaining} more in your workspace.</p>` : ""}<p><a href="${dashboard}" style="display:inline-block;padding:12px 18px;background:#145c54;color:white;text-decoration:none;border-radius:6px;font-weight:bold">Open your dashboard</a></p><p style="font-size:14px">Manage daily email reminders in the Daily email reminders section of your dashboard. This email is sent to the account owner, not their customers.</p></main></body></html>`;
  return { from, to: [d.recipient], reply_to: replyTo, subject: "[Test] Your LeadClinch follow-ups", text, html: markup };
}

async function request(fetcher: typeof fetch, url: string, init: RequestInit) {
  return fetcher(url, { ...init, signal: AbortSignal.timeout(12000), redirect: "error" });
}

export async function handleReminderRequest(req: Request, config: Config): Promise<Response> {
  if (req.method !== "POST") return json({ error: "method_not_allowed" }, 405);
  const token = config.get("REMINDER_SCHEDULE_TOKEN") || "";
  const presented = req.headers.get("x-leadclinch-reminder-token") || "";
  if (token.length < 32 || !presented || !await safeEqual(token, presented))
    return json({ error: "unauthorized" }, 401);
  // Deliberately no production mode. Setting this to anything else cannot send.
  if (config.get("REMINDERS_MODE") !== "preview") return json({ status: "disabled" });
  const targetId = config.get("REMINDER_TEST_USER_ID") || "";
  const targetEmail = (config.get("REMINDER_TEST_EMAIL") || "").trim();
  const base = (config.get("SUPABASE_URL") || "").replace(/\/$/, "");
  const serviceKey = config.get("SUPABASE_SERVICE_ROLE_KEY") || "";
  const resendKey = config.get("RESEND_API_KEY") || "";
  // Reject incomplete configuration before reserving a digest.
  if (!uuid.test(targetId) || !email.test(targetEmail) ||
      !/^https:\/\/[^/]+\.supabase\.co$/.test(base) || !serviceKey || !resendKey)
    return json({ error: "not_configured" }, 503);
  let manual = false;
  try {
    const raw = await req.text();
    if (raw.length > 64) return json({ error: "invalid_request" }, 400);
    if (raw) {
      const body = JSON.parse(raw);
      if (!body || typeof body !== "object" || Array.isArray(body) ||
          Object.keys(body).some(k => k !== "manual") ||
          ("manual" in body && typeof body.manual !== "boolean"))
        return json({ error: "invalid_request" }, 400);
      manual = body.manual === true;
    }
  } catch { return json({ error: "invalid_request" }, 400); }
  const headers = { apikey: serviceKey, Authorization: "Bearer " + serviceKey,
    "Content-Type": "application/json", Accept: "application/json" };
  let d: Digest;
  try {
    const claim = await request(config.fetch, base + "/rest/v1/rpc/claim_preview_followup_digest", {
      method: "POST", headers,
      body: JSON.stringify({ p_user_id: targetId, p_email: targetEmail, p_manual: manual }),
    });
    if (!claim.ok) return json({ error: "reservation_failed" }, 502);
    const result = await claim.json();
    if (Array.isArray(result) && result.length === 0) return json({ status: "no_eligible_digest" });
    if (!Array.isArray(result) || result.length !== 1 || !isDigest(result[0], targetEmail))
      return json({ error: "invalid_reservation" }, 502);
    d = result[0];
  } catch { return json({ error: "reservation_unavailable" }, 502); }

  let status: "accepted" | "failed" | "unknown" = "unknown";
  let providerId: string | null = null;
  try {
    const sent = await request(config.fetch, "https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: "Bearer " + resendKey, "Content-Type": "application/json",
        "Idempotency-Key": "leadclinch-reminder/" + d.delivery_id },
      body: JSON.stringify(buildEmail(d)),
    });
    if (sent.ok) {
      const result = await sent.json();
      if (typeof result.id === "string" && result.id.length <= 128) {
        providerId = result.id;
        status = "accepted";
      }
    } else if (sent.status >= 400 && sent.status < 500 && sent.status !== 408 && sent.status !== 409) {
      status = "failed";
    }
  } catch { /* Ambiguous delivery is never automatically retried. */ }
  // Store only status and provider ID. Never log account addresses, inquiry text,
  // auth tokens, or the email provider's raw response.
  try {
    const update = await request(config.fetch, base +
      "/rest/v1/reminder_deliveries?id=eq." + encodeURIComponent(d.delivery_id) +
      "&user_id=eq." + encodeURIComponent(targetId) + "&status=eq.reserved", {
      method: "PATCH", headers: { ...headers, Prefer: "return=representation" },
      body: JSON.stringify({ status, provider_id: providerId, completed_at: new Date().toISOString() }),
    });
    if (!update.ok || (await update.json()).length !== 1)
      return json({ error: "ledger_update_failed", delivery_status: status }, 502);
  } catch { return json({ error: "ledger_update_failed", delivery_status: status }, 502); }
  return json({ status }, status === "accepted" ? 200 : 502);
}
