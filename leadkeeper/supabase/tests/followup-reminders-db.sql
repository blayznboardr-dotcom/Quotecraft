-- Integration test: run ONLY after applying followup_reminders.sql.
-- Creates disposable fixtures inside one transaction, then rolls them back.
-- No Edge Function, network request or email is triggered by this script.
-- Execute as the database owner in a test project. Any failure requires ROLLBACK.
begin;
select set_config('lc.fixture.owner', gen_random_uuid()::text, true);
select set_config('lc.fixture.foreign', gen_random_uuid()::text, true);
select set_config('lc.fixture.expired', gen_random_uuid()::text, true);
select set_config('lc.fixture.unconfirmed', gen_random_uuid()::text, true);
select set_config('lc.fixture.empty', gen_random_uuid()::text, true);
insert into auth.users(id, email, aud, role, email_confirmed_at, created_at, updated_at)
select current_setting('lc.fixture.' || k)::uuid,
       current_setting('lc.fixture.' || k) || '@example.invalid',
       'authenticated','authenticated',
       case when k = 'unconfirmed' then null else now() end, now(), now()
from unnest(array['owner','foreign','expired','unconfirmed','empty']) k;
insert into public.subscriptions(user_id,status,current_period_end)
select current_setting('lc.fixture.' || k)::uuid, 'active',
       case when k = 'expired' then now()-interval '1 day' else now()+interval '1 day' end
from unnest(array['owner','foreign','expired','unconfirmed','empty']) k
on conflict(user_id) do update set status=excluded.status,current_period_end=excluded.current_period_end;
insert into public.reminder_preferences(user_id,enabled,time_zone)
select current_setting('lc.fixture.' || k)::uuid, k <> 'owner', 'UTC'
from unnest(array['owner','foreign','expired','unconfirmed','empty']) k
on conflict(user_id) do update set enabled=excluded.enabled,time_zone=excluded.time_zone;
insert into public.leads(user_id,customer_name,project_name,status,follow_up_date)
select current_setting('lc.fixture.' || k)::uuid, 'SAMPLE ' || k, 'Test project', 'new',
       (now() at time zone 'UTC')::date
from unnest(array['foreign','expired','unconfirmed']) k;
insert into public.leads(user_id,customer_name,project_name,status,follow_up_date)
select current_setting('lc.fixture.owner')::uuid, customer, 'Sample project', stage,
       (now() at time zone 'UTC')::date + offset_days
from (values
 ('Owner overdue','new',-1), ('Owner today','contacted',0),
 ('Owner future','new',1), ('Owner won','won',-2),
 ('Owner lost','lost',-2), ('Owner unscheduled','new',null::integer)
) x(customer,stage,offset_days);

-- Verify that the browser cannot read or change another owner's settings or use
-- the service-only claim/ledger. Verify own opt-in/opt-out and zone validation.
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('lc.fixture.owner'),true);
do $$
declare n integer;
begin
  if (select count(*) from public.reminder_preferences) <> 1 then
    raise exception 'Preferences RLS does not isolate accounts';
  end if;
  update public.reminder_preferences set enabled=false
    where user_id=current_setting('lc.fixture.foreign')::uuid;
  get diagnostics n = row_count;
  if n<>0 then raise exception 'Foreign preferences were modified'; end if;
  if has_function_privilege(current_user,'public.claim_preview_followup_digest(uuid,text,boolean)','EXECUTE')
    or has_table_privilege(current_user,'public.reminder_deliveries','SELECT')
    or has_table_privilege(current_user,'public.reminder_deliveries','INSERT') then
    raise exception 'Privileged worker data/function exposed';
  end if;
  perform public.set_reminder_preferences(false,'UTC');
  if (select enabled from public.reminder_preferences) then raise exception 'Opt-out failed'; end if;
  begin
    perform public.set_reminder_preferences(true,'Invalid/Zone');
    raise exception 'Invalid time zone accepted';
  exception when sqlstate '22023' then null;
  end;
end $$;
reset role;

-- Service-only claim with the account off, wrong email, expired subscription,
-- unconfirmed email and no due inquiries must yield zero reservations.
set local role service_role;
do $$
declare k text; v_id uuid;
begin
  foreach k in array array['owner','expired','unconfirmed','empty'] loop
    v_id:=current_setting('lc.fixture.'||k)::uuid;
    if exists(select 1 from public.claim_preview_followup_digest(v_id,v_id||'@example.invalid',true))
      then raise exception 'Unexpected claim for fixture %', k; end if;
  end loop;
  v_id:=current_setting('lc.fixture.foreign')::uuid;
  if exists(select 1 from public.claim_preview_followup_digest(v_id,'wrong@example.invalid',true))
    then raise exception 'Wrong email was accepted'; end if;
end $$;
reset role;

set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('lc.fixture.owner'),true);
select * from public.set_reminder_preferences(true,'UTC');
reset role;

set local role service_role;
do $$
declare v_id uuid:=current_setting('lc.fixture.owner')::uuid; d record;
begin
  select * into d from public.claim_preview_followup_digest(v_id,v_id||'@example.invalid',true);
  if not found then raise exception 'Eligible digest was not claimed'; end if;
  if d.overdue_count<>1 or d.today_count<>1 or jsonb_array_length(d.inquiries)<>2
    or d.recipient<>v_id||'@example.invalid'
    or d.inquiries->0->>'customer_name'<>'Owner overdue'
    or d.inquiries->1->>'customer_name'<>'Owner today'
    then raise exception 'Digest includes incorrect or foreign inquiry data'; end if;
  if exists(select 1 from public.claim_preview_followup_digest(v_id,v_id||'@example.invalid',true))
    then raise exception 'Duplicate digest reservation'; end if;
  if (select count(*) from public.reminder_deliveries where user_id=v_id)<>1
    then raise exception 'Reservation ledger mismatch'; end if;
end $$;
reset role;
select 'PASS: preference isolation, validation, opt-out, confirmed email, subscription, no-due filtering, owner-only digest and duplicate reservation' as result;
rollback;
