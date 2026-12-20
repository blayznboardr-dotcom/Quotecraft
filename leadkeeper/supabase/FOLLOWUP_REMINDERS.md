# LeadClinch daily follow-up reminders — sandbox integration

## Scope and safeguards

- One digest for overdue or due-today **open** inquiries, ordered by follow-up date. Won, lost, future, unscheduled and foreign records are excluded.
- Settings use account-owned database rows; the initial preference is off. The user can opt in and set a time zone or opt out. The dashboard hides the new settings panel if the database migration is not installed.
- The worker is disabled unless explicitly configured in preview mode. It can send to exactly one configured test account with a matching confirmed authentication email, active/unexpired sandbox subscription and enabled preference. No real customer data or bulk production sends are allowed.
- At most one reservation per account/local day, with a 20-hour minimum separation to protect against timezone changes. The scheduler window is 08:00–10:00 in the selected zone. No due inquiries means no message and no reservation.
- The email contains sample customer and project names and follow-up dates only (at most 25 rows, with the remaining count). No notes, client contact details or addresses. Link goes to the account's signed-in dashboard. The ledger records only reservation metadata and provider status, not email body or recipient.
- A failed/unknown request is not automatically retried that day. This favors avoiding duplicate emails over guaranteed delivery. Resend's idempotency header is an extra safeguard. “Accepted” means the provider accepted the request; it is not proof of inbox delivery.
- This does not alter existing subscription, inquiry or activity policies, checkout functions, the public marketing pages, or enable live billing.

## Install and test in order (owner/admin only)

1. Identify the existing project by matching the cloud application's project URL. Review the actual schema and subscription authorization rules. Apply `followup_reminders.sql` once to the intended sandbox database.
2. Run `tests/followup-reminders-db.sql` in an isolated test environment. It uses disposable fictional rows in a rolled-back transaction; no mail is sent. Confirm settings RLS, function permissions, eligibility and deduplication. If a failure occurs before rollback, explicitly roll back. Confirm existing records and permissions are unchanged.
3. Run local worker tests: `node --test leadkeeper/supabase/tests/*.test.mjs` (Node 24+).
4. Deploy the two files in `functions/followup-reminders/` under a NEW Edge Function named `followup-reminders`. Disable gateway JWT verification for this function only because the scheduler uses an independent high-entropy token checked inside the handler. Do not change existing functions or auth settings.
5. Register a Resend account and verify the dedicated sending subdomain `notify.leadclinch.com` with the domain registrar's DNS records. Do not overwrite website A/CNAME records. Create a sending-only key scoped to that domain. No paid plan or recurring expenses without owner approval.
6. Set the following Edge Function secrets in the Supabase dashboard (values never belong in GitHub, browser code, or chat):
   - `REMINDERS_MODE`: leave absent or set `disabled` initially.
   - `REMINDER_SCHEDULE_TOKEN`: privately generated random token (at least 32 characters).
   - `REMINDER_TEST_USER_ID`: designated existing sandbox account UUID.
   - `REMINDER_TEST_EMAIL`: that exact account's verified email, owned by the tester.
   - `RESEND_API_KEY`: domain-scoped sending key.
   - `SUPABASE_URL` and legacy `SUPABASE_SERVICE_ROLE_KEY` are supplied by Supabase automatically.
7. Sign into the designated test account, opt in via Daily email reminders, set your time zone, and create an intentionally fictional due inquiry. With sending disabled, invoke the worker using its schedule token; confirm it returns disabled. Verify an unauthorized caller receives 401.
8. Only after reviewing settings, explicitly set `REMINDERS_MODE=preview`. Invoke the worker manually with the schedule token and body `{"manual":true}` (bypasses the morning time window, not other eligibility or duplicate prevention). Verify the received email and audit the ledger. Invoke again to confirm no second message. Disable after testing if the schedule is not desired.
9. After the single email test passes, schedule the new function using Supabase Cron and pg_net with the custom scheduler token stored in Vault. Use a ten-minute interval with an empty JSON body, never the manual bypass. The function itself limits delivery to the time window and designated sandbox account. Monitor failures and inbox delivery. No schedule has been created by this repository update.

## Production readiness (not implemented by this preview)

Before production, replace the pinned single-account claim with a reviewed bounded multi-account worker, validate unsubscribe and account preferences, provider bounce/suppression handling, retries and monitoring, data retention, support and hosting, plus secure subscription-state validation. Test access isolation, timezone/DST, scheduled runs, opt-outs, email provider handling and load. Do not enable production delivery using this preview worker.

Reference docs:
- https://supabase.com/docs/guides/functions/schedule-functions
- https://supabase.com/docs/guides/functions/secrets
- https://resend.com/docs/api-reference/emails/send-email
