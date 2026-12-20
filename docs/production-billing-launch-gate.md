# LeadClinch production billing launch gate

Status: **NOT APPROVED FOR LIVE CHARGES**. Keep the existing Stripe sandbox functions and test subscriptions intact. This is an internal operator checklist, not customer-facing copy.

## Verified in deployed Supabase function source (2026-12-20)
- `create-checkou` v9 rejects keys that do not begin with `sk_test_`, authenticates the caller with Supabase Auth, checks current Terms (2026-12-20) and Privacy Policy (2026-12-19) subscription acceptance, and creates a Stripe subscription checkout session.
- `leadclinch-billing-portal` v5 requires a `sk_test_` key and checks the authenticated user's Stripe customer/subscription association.
- `hyper-responder` sandbox webhook validates Stripe's signature. Its production behavior has **not** been tested.
- Cloud UI explicitly identifies Stripe sandbox. A working test subscription, portal opening, and cloud inquiry access were manually verified by the owner. No live payments were verified.

## Must complete BEFORE enabling production payments
- [ ] Confirm the legal business name, billing contact, tax/business information, and public support details in Stripe.
- [ ] Have a qualified reviewer approve Terms, Privacy Policy, refund/cancellation language, and applicable sales-tax treatment. Update acceptance versioning if legal text changes.
- [ ] Set up a Stripe **live** recurring product and price; verify the intended amount, interval, currency, and any trial policy. Do not reuse the sandbox price ID.
- [ ] Configure live Stripe webhook destination, separate `whsec_` signing secret, and required events; test duplicate, out-of-order, delayed, and failed webhook delivery.
- [ ] Build and review **separate production billing functions/configuration** with explicit live-mode safeguards. Do not replace `sk_test_` with `sk_live_` in existing sandbox functions as a shortcut.
- [ ] Validate that checkout, portal, and webhook use the same mode and correct Stripe customer ID. Verify no sandbox subscriptions grant live entitlement and vice versa.
- [ ] Verify subscription authorization after purchase, cancellation at period end, renewal, failed payment, refund/dispute, and subscription expiration. Check database ownership/RLS and idempotency.
- [ ] Test live payment flow with a controlled authorized transaction and refund; inspect Stripe, Supabase, receipts, and user experience. Obtain owner's explicit approval before any real charge.
- [ ] Confirm support escalation, cancellation/refund process, error monitoring, and rollback steps.
- [ ] Complete browser/keyboard/screen-reader regression checks and verify deployed GitHub version, direct URLs, and DNS/routing.
- [ ] Obtain explicit owner approval for the final switch to live charges.

## Rollback
Do not change or delete sandbox keys/functions during preparation. Keep live billing disabled until verified. If production activation fails, disable new live checkout immediately, preserve webhook event records, reconcile Stripe and Supabase state, and communicate with affected customers.

## Known constraints
Independent new-account registration is untested because the owner has no spare email address; do not request another one. Reminder email delivery remains disabled. A prior direct cloud URL returned a custom 404 once, although the account-to-cloud flow subsequently worked. Backup download works; restore is not available.

## Security review checkpoint (2026-12-20)
- [x] Confirmed RLS enabled on all 13 `public` application tables. The `anon` role has no direct SELECT grant on any of them. This is a configuration check, **not** a substitute for cross-account penetration testing.
- [x] Five internal-only tables (`email_smoke_tests`, `follow_up_digest_deliveries`, `leadclinch_chat_quota`, `resend_fixed_recipient_test`, `stripe_webhook_events`) have no direct SELECT grant for `authenticated` or `anon`. The Supabase informational “RLS enabled no policy” findings are expected under this design; do not add permissive policies just to silence them.
- [x] Reviewed `public.accept_leadclinch_terms`: `anon` cannot execute; `authenticated` can execute; function checks `auth.uid()`, restricts agreement versions and contexts, sets empty search path, and inserts only the caller's user ID. The elevated SECURITY DEFINER warning remains and warrants re-review after any function change.
- [ ] Supabase leaked-password protection is disabled. Official Supabase documentation states that this feature is available on **Pro and above**. Decide on plan/enablement before public launch; do not assume a plan upgrade has been approved. See https://supabase.com/docs/guides/auth/password-security .
- [ ] Perform authorized two-account negative tests for customer-data isolation, including direct REST requests and ID substitution. The owner currently has no spare test email; use an approved test setup rather than requesting a new personal email.
- [ ] Independently review session expiry, rate limits, account recovery, and end-to-end billing entitlement changes before launch.


## Ownership-policy verification (2026-12-20)
- [x] Queried `pg_policies` directly: `leads` SELECT/INSERT/UPDATE/DELETE all require `user_id = auth.uid()` and `has_active_subscription()`; UPDATE includes `WITH CHECK` to preserve ownership.
- [x] `lead_activities` SELECT/INSERT require the caller's user ID, an active subscription, and a matching lead owned by the caller.
- [x] `subscriptions` and `billing_entitlements` expose owner-filtered SELECT policies only; the `authenticated` role has SELECT but no INSERT/UPDATE/DELETE grants on either table.
- [x] `legal_acceptances` has owner-filtered SELECT; signed-in clients have no direct INSERT grant, with consent recorded via a guarded RPC.
- [ ] These are source-policy and grant checks, **not** a substitute for an independent authenticated cross-account attack test.

## Subscription entitlement edge case (2026-12-20)
- [x] Inspected `public.has_active_subscription()`: it requires the caller's `auth.uid()` and status `active` or `trialing`, but also permits `current_period_end IS NULL`.
- [x] Read-only inspection of sandbox `subscriptions`: four active rows, **zero** missing `current_period_end`, and **zero** with a past period end. No currently observed row triggers the null-date branch.
- [ ] Before enabling real billing, determine whether a missing period end should ever confer access. Test Stripe webhook transitions, incomplete/malformed period data, cancellation, and payment failures. Consider fail-closed behavior for null dates only after confirming expected Stripe semantics and migration impact. No entitlement function or subscription records were changed during this review.

## Deployed Stripe reconciliation review (2026-12-20)
- [x] Inspected deployed `hyper-responder` v7, `leadclinch-billing-portal` v5 and `create-checkou` v9 source.
- [x] Webhook verifies Stripe HMAC signature and timestamp, fetches subscription state from Stripe, reconciles multiple mapped subscriptions, and ranks only active/trialing subscriptions with a **finite future** period end as entitled.
- [x] Billing portal refreshes Stripe subscription state before opening the sandbox portal; both checkout and portal explicitly require `sk_test_` credentials.
- [ ] **Rule mismatch:** `has_active_subscription()` allows `current_period_end IS NULL` for active/trialing rows, while webhook entitlement ranking requires a valid future date. Resolve before live billing; assess existing subscriptions and perform negative tests before changing the database function.
- [ ] **Webhook sandbox guard:** unlike checkout and portal, the deployed webhook does not explicitly reject a non-`sk_test_` Stripe secret. Keep its configuration test-only and add an explicit guard before any live-mode rollout. Never switch credentials as a workaround.
- [ ] Simulate cancellation-at-period-end, immediate cancellation, payment failure, renewal, duplicate/out-of-order webhooks, and two concurrent subscriptions in an isolated Stripe sandbox before approving live charges.

## Entitlement fail-closed correction applied (2026-12-20)
- [x] Updated deployed SQL function `public.has_active_subscription()` to require `current_period_end > now()` for `active`/`trialing` statuses. The prior `current_period_end IS NULL` allowance was removed. This aligns the database entitlement rule with the webhook's finite-future-period requirement.
- [x] Before change: zero active/trialing subscription rows with null period end; four with valid future end. No subscription rows were modified.
- [x] Read back the function definition and privileges: `anon` cannot execute; `authenticated` can execute. Re-ran Supabase security advisor after change.
- [ ] Full end-to-end sandbox renewal/cancellation regression testing still required. This SQL function update was applied directly to Supabase and should be captured in the repository's next formal database migration.

## Sandbox webhook guard deployed (2026-12-20)
- [x] Deployed `hyper-responder` Edge Function **v8** with a fail-closed check requiring `STRIPE_SECRET_KEY` to start with `sk_test_` before webhook processing. This endpoint remains intentionally sandbox-only.
- [x] Fetched deployed v8 source to verify the guard is present and `verify_jwt=false` remains set for Stripe-signed webhooks.
- [ ] Stripe-signed end-to-end webhook delivery and cancellation/renewal scenarios still need sandbox testing. A source/deployment check alone does not verify live event delivery.
