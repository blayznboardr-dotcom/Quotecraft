-- LeadClinch follow-up reminder preview. Additive migration; no existing records,
-- policies or billing settings are changed. Does not schedule or send emails.
begin;

create table if not exists public.reminder_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade default auth.uid(),
  enabled boolean not null default false,
  time_zone text not null default 'America/Chicago',
  updated_at timestamptz not null default now()
);
alter table public.reminder_preferences enable row level security;
revoke all on public.reminder_preferences from public, anon, authenticated;
grant select, insert, update on public.reminder_preferences to authenticated;
grant select, insert, update on public.reminder_preferences to service_role;
drop policy if exists reminder_preferences_owner_select on public.reminder_preferences;
create policy reminder_preferences_owner_select on public.reminder_preferences
  for select to authenticated using (user_id = (select auth.uid()));
drop policy if exists reminder_preferences_owner_insert on public.reminder_preferences;
create policy reminder_preferences_owner_insert on public.reminder_preferences
  for insert to authenticated with check (user_id = (select auth.uid()));
drop policy if exists reminder_preferences_owner_update on public.reminder_preferences;
create policy reminder_preferences_owner_update on public.reminder_preferences
  for update to authenticated using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create or replace function public.validate_reminder_preferences()
returns trigger language plpgsql set search_path = '' as $$
begin
  -- Restrict to named time zones understood by the database, not arbitrary offsets.
  if not exists (select 1 from pg_catalog.pg_timezone_names z
    where z.name = new.time_zone and (z.name like '%/%' or z.name = 'UTC')) then
    raise exception 'Choose a valid named time zone' using errcode = '22023';
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.validate_reminder_preferences() from public, anon, authenticated;
drop trigger if exists validate_reminder_preferences on public.reminder_preferences;
create trigger validate_reminder_preferences
  before insert or update on public.reminder_preferences
  for each row execute function public.validate_reminder_preferences();

create or replace function public.set_reminder_preferences(p_enabled boolean, p_time_zone text)
returns table (enabled boolean, time_zone text)
language sql security invoker set search_path = '' as $$
  insert into public.reminder_preferences as pref(user_id, enabled, time_zone)
  values (auth.uid(), p_enabled, p_time_zone)
  on conflict (user_id) do update set enabled = excluded.enabled, time_zone = excluded.time_zone
  returning pref.enabled, pref.time_zone;
$$;
revoke all on function public.set_reminder_preferences(boolean,text) from public, anon, authenticated;
grant execute on function public.set_reminder_preferences(boolean,text) to authenticated;

-- Reservation ledger, not an email store. A reservation is deliberately terminal
-- for automatic sending even if the network outcome is unknown; prevents duplicates.
create table if not exists public.reminder_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  local_day date not null,
  reserved_at timestamptz not null default now(),
  completed_at timestamptz,
  status text not null default 'reserved' check (status in ('reserved','accepted','failed','unknown')),
  provider_id text,
  constraint reminder_deliveries_user_day_unique unique (user_id, local_day)
);
create index if not exists reminder_deliveries_owner_recent_idx
  on public.reminder_deliveries(user_id, reserved_at desc);
alter table public.reminder_deliveries enable row level security;
revoke all on public.reminder_deliveries from public, anon, authenticated;
grant select, insert, update on public.reminder_deliveries to service_role;

-- PREVIEW ONLY: no bulk delivery function exists. The trusted worker must supply
-- both the configured test account UUID and its verified auth email. No browser
-- client can call this function or use it to retrieve another owner's records.
create or replace function public.claim_preview_followup_digest(
  p_user_id uuid, p_email text, p_manual boolean default false
)
returns table (
  delivery_id uuid, recipient text, local_day date, overdue_count integer,
  today_count integer, inquiries jsonb
)
language plpgsql security definer set search_path = '' as $$
declare
  v_day date;
  v_hour time;
  v_email text;
  v_overdue integer;
  v_today integer;
  v_items jsonb;
  v_id uuid;
begin
  if p_user_id is null or p_email is null or trim(p_email) = '' then return; end if;
  -- Lock the owner's preference row for concurrent scheduler invocations.
  -- Subscription requirements intentionally match the existing cloud gate.
  select (now() at time zone pref.time_zone)::date,
         (now() at time zone pref.time_zone)::time, u.email
    into v_day, v_hour, v_email
  from public.reminder_preferences pref
  join auth.users u on u.id = pref.user_id
  join public.subscriptions s on s.user_id = pref.user_id
  where pref.user_id = p_user_id
    and pref.enabled
    and u.email_confirmed_at is not null
    and lower(trim(u.email)) = lower(trim(p_email))
    and s.status in ('active', 'trialing')
    and s.current_period_end > now()
  for update of pref skip locked;
  if not found then return; end if;
  if not coalesce(p_manual,false) and (v_hour < time '08:00' or v_hour >= time '10:00') then return; end if;

  -- The second condition also prevents resending immediately after a time-zone change.
  if exists (select 1 from public.reminder_deliveries d
    where d.user_id = p_user_id and (d.local_day = v_day or d.reserved_at > now() - interval '20 hours'))
  then return; end if;

  with due as (
    select l.customer_name, l.project_name, l.follow_up_date,
      row_number() over (order by l.follow_up_date, l.id) as rn
    from public.leads l
    where l.user_id = p_user_id
      and l.status in ('new','contacted','estimate_sent','follow_up')
      and l.follow_up_date <= v_day
  )
  select count(*) filter (where due.follow_up_date < v_day)::integer,
    count(*) filter (where due.follow_up_date = v_day)::integer,
    coalesce(jsonb_agg(jsonb_build_object(
      'customer_name', left(due.customer_name, 200),
      'project_name', left(due.project_name, 200),
      'follow_up_date', due.follow_up_date
    ) order by due.rn) filter (where due.rn <= 25), '[]'::jsonb)
  into v_overdue, v_today, v_items from due;
  if v_overdue + v_today = 0 then return; end if;

  insert into public.reminder_deliveries as d(user_id, local_day)
    values (p_user_id, v_day)
    on conflict on constraint reminder_deliveries_user_day_unique do nothing
    returning d.id into v_id;
  if v_id is null then return; end if;
  return query select v_id, v_email, v_day, v_overdue, v_today, v_items;
end;
$$;
revoke all on function public.claim_preview_followup_digest(uuid,text,boolean) from public, anon, authenticated;
grant execute on function public.claim_preview_followup_digest(uuid,text,boolean) to service_role;

commit;
