-- LeadKeeper billing entitlement storage (sandbox development)
-- Run once in the Supabase SQL Editor after reviewing.
-- This table is deliberately separate from existing subscriptions.
create table if not exists public.billing_entitlements (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  status text not null default 'inactive'
    check (status in ('inactive','trialing','active','past_due','unpaid','canceled','incomplete','incomplete_expired','paused')),
  current_period_end timestamptz,
  updated_at timestamptz not null default now()
);
alter table public.billing_entitlements enable row level security;
revoke all on public.billing_entitlements from anon, authenticated;
grant select on public.billing_entitlements to authenticated;
drop policy if exists "Read own billing entitlement" on public.billing_entitlements;
create policy "Read own billing entitlement"
  on public.billing_entitlements for select to authenticated
  using (user_id = (select auth.uid()));
-- Only a trusted backend using the service role can write billing state.
-- Never place the Supabase service role key or Stripe secret in GitHub Pages.
