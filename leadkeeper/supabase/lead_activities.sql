-- Run once in the Supabase SQL editor before using Activity history.
create table if not exists public.lead_activities (
 id uuid primary key default gen_random_uuid(),
 user_id uuid not null references auth.users(id) on delete cascade,
 lead_id uuid not null references public.leads(id) on delete cascade,
 activity_type text not null check (activity_type in ('call','text','email','meeting','note')),
 detail text not null check (char_length(trim(detail)) between 1 and 1000),
 created_at timestamptz not null default now()
);
create index if not exists lead_activities_owner_lead_created_idx on public.lead_activities(user_id,lead_id,created_at desc);
alter table public.lead_activities enable row level security;
-- Access is tied to the same subscription check as inquiries and to lead ownership.
create policy "Owners with active subscription can view activities" on public.lead_activities for select to authenticated using (user_id = (select auth.uid()) and public.has_active_subscription() and exists (select 1 from public.leads l where l.id=lead_id and l.user_id=(select auth.uid())));
create policy "Owners with active subscription can add activities" on public.lead_activities for insert to authenticated with check (user_id = (select auth.uid()) and public.has_active_subscription() and exists (select 1 from public.leads l where l.id=lead_id and l.user_id=(select auth.uid())));
grant select,insert on public.lead_activities to authenticated;
