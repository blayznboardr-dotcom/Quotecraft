# LeadClinch subscription integration (development scaffold)

The public GitHub Pages site is a **preview**, not a production CRM. Stripe sandbox checkout has been tested manually. A payment link alone does not create a LeadClinch account.

## Production requirements
1. Host a backend on a service supporting HTTPS, environment variables, and persistent storage. GitHub Pages cannot receive Stripe webhooks or safely store API secrets.
2. Add an authentication provider with email verification, password reset, and per-user tenant isolation.
3. Add a database for users, organizations, leads, and subscriptions with row-level authorization.
4. Configure a Stripe webhook endpoint and verify every event using the raw request body and `STRIPE_WEBHOOK_SECRET`. Never trust a redirect or a browser query string as proof of payment.
5. Process `checkout.session.completed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted`, and `invoice.payment_failed` idempotently. Persist Stripe customer and subscription IDs, status, current period, and webhook event IDs. Handle out-of-order delivery by fetching authoritative subscription state from Stripe.
6. Grant access only to an authenticated organization with a verified qualifying subscription status, and revoke or restrict access when payment lapses or subscription ends. Define trial and grace-period rules explicitly.
7. Send transactional onboarding emails only after verified activation, using an authenticated email service. Never claim automatic emails are working until tested.
8. Test successful payments, declines, cancellation, retries, duplicate events, cross-tenant access, expired sessions, and subscription changes in sandbox.
9. Complete live Stripe verification, tax/privacy/terms review, domain and email configuration, backup/recovery and monitoring before accepting real customers.

## Important security constraints
- Do not put `sk_` Stripe keys, webhook secrets, database service-role keys, or email credentials in GitHub Pages files or the public repository.
- Do not treat the existing browser `localStorage` demo as secure multi-user storage.
- Keep sandbox and live credentials, price IDs, and webhook endpoints separate.
- Do not attach a real checkout link to the public preview until the paid service is operational.

## Current state
- Marketing page: `index.html` at `https://leadclinch.com/`; the legacy `leadkeeper/index.html` redirects to it.
- Interactive local-only demo: `leadkeeper/app.html`.
- Stripe product: LeadKeeper Monthly (legacy sandbox product name), $79/month. Do not change live billing settings; update the sandbox product display name separately.
- Existing test account sign-in and sandbox subscription access have been verified on the new domain. Welcome and scheduled reminder email delivery are not implemented.
- Checkout function source now supports `https://leadclinch.com` and the previous GitHub origin. **It must be redeployed to the existing sandbox function before testing checkout and the updated return URLs.** Do not create a duplicate production function.

## Next integration steps
Redeploy the sandbox checkout function under its existing deployed name, verify the Stripe sandbox product name and exact success/cancel routes, and verify password reset and confirmation links on the new domain. Configure a verified email sender before enabling follow-up reminders.
