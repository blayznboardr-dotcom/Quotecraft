-- LeadKeeper database schema v1
-- Run once in Supabase SQL Editor. No demo data or real customer records are modified.
create extension if not exists pgcrypto;

create table if not exists public.contractor_accounts (
  user_id uuid primary key references auth.users(id) on delete cascade,
  business_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint business_name_length check (char_length(business_name) <= 160)
);

create table if not exists public.leads (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  customer_name text not null,
  customer_email text,
  customer_phone text,
  project_name text not null,
  project_details text not null default '',
  estimated_value numeric(12,2),
  status text not null default 'new',
  follow_up_date date,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint leads_status_valid check (status in ('new','contacted','estimate_sent','follow_up','won','lost')),
  constraint leads_value_valid check (estimated_value is null or estimated_value >= 0),
  constraint leads_name_length check (char_length(customer_name) between 1 and 200),
  constraint leads_project_length check (char_length(project_name) between 1 and 200)
);
create index if not exists leads_owner_follow_up_idx on public.leads(user_id,follow_up_date);
create index if not exists leads_owner_status_idx on public.leads(user_id,status);

create table if not exists public.follow_up_activities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  lead_id uuid not null references public.leads(id) on delete cascade,
  activity_type text not null default 'note',
  details text not null default '',
  due_at timestamptz,
  completed_at timestamptz,
  created_at timestamptz not null default now(),
  constraint activity_type_valid check (activity_type in ('note','call','email','text','task'))
);
create index if not exists activities_owner_due_idx on public.follow_up_activities(user_id,due_at);

-- Stripe writes happen only through a trusted backend using service-role credentials.
create table if not exists public.subscriptions (
  user_id uuid primary key references auth.users(id) on delete cascade,
  stripe_customer_id text unique,
  stripe_subscription_id text unique,
  status text not null default 'incomplete',
  current_period_end timestamptz,
  cancel_at_period_end boolean not null default false,
  updated_at timestamptz not null default now(),
  constraint subscription_status_valid check (status in ('incomplete','incomplete_expired','trialing','active','past_due','canceled','unpaid','paused'))
);
create table if not exists public.stripe_webhook_events (
  stripe_event_id text primary key,
  received_at timestamptz not null default now()
);

-- Ensure activity belongs to a lead owned by the same account.
create or replace function public.activity_owner_matches_lead()
returns trigger language plpgsql set search_path = '' as $$
begin
  if not exists (
    select 1 from public.leads l
    where l.id = new.lead_id and l.user_id = new.user_id
  ) then
    raise exception 'Activity must reference a lead belonging to the same user';
  end if;
  return new;
end;
$$;
drop trigger if exists validate_activity_owner on public.follow_up_activities;
create trigger validate_activity_owner
before insert or update on public.follow_up_activities
for each row execute function public.activity_owner_matches_lead();

alter table public.contractor_accounts enable row level security;
alter table public.leads enable row level security;
alter table public.follow_up_activities enable row level security;
alter table public.subscriptions enable row level security;
alter table public.stripe_webhook_events enable row level security;

-- A user may manage only their own profile and leads.
drop policy if exists contractor_account_select on public.contractor_accounts;
create policy contractor_account_select on public.contractor_accounts for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists contractor_account_insert on public.contractor_accounts;
create policy contractor_account_insert on public.contractor_accounts for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists contractor_account_update on public.contractor_accounts;
create policy contractor_account_update on public.contractor_accounts for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);

drop policy if exists leads_select on public.leads;
create policy leads_select on public.leads for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists leads_insert on public.leads;
create policy leads_insert on public.leads for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists leads_update on public.leads;
create policy leads_update on public.leads for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists leads_delete on public.leads;
create policy leads_delete on public.leads for delete to authenticated using ((select auth.uid()) = user_id);

drop policy if exists activities_select on public.follow_up_activities;
create policy activities_select on public.follow_up_activities for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists activities_insert on public.follow_up_activities;
create policy activities_insert on public.follow_up_activities for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists activities_update on public.follow_up_activities;
create policy activities_update on public.follow_up_activities for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists activities_delete on public.follow_up_activities;
create policy activities_delete on public.follow_up_activities for delete to authenticated using ((select auth.uid()) = user_id);

-- Subscription status can be read by its owner but cannot be edited by the browser.
drop policy if exists subscriptions_select on public.subscriptions;
create policy subscriptions_select on public.subscriptions for select to authenticated using ((select auth.uid()) = user_id);

-- Tighten grants: the webhook events table must never be accessible to browser clients.
revoke all on public.stripe_webhook_events from anon, authenticated;
revoke all on public.subscriptions from anon, authenticated;
grant select on public.subscriptions to authenticated;
grant select,insert,update on public.contractor_accounts to authenticated;
grant select,insert,update,delete on public.leads to authenticated;
grant select,insert,update,delete on public.follow_up_activities to authenticated;

-- Explicitly grant usage on the public schema for signed-in API clients.
grant usage on schema public to authenticated;
