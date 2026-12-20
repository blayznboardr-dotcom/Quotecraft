create table public.leadclinch_chat_quota (bucket text primary key, started_at timestamptz not null, requests integer not null check(requests>=0));
alter table public.leadclinch_chat_quota enable row level security;
revoke all on public.leadclinch_chat_quota from public, anon, authenticated;
grant select, insert, update on public.leadclinch_chat_quota to service_role;
create function public.leadclinch_chat_take_slot() returns boolean language plpgsql security invoker set search_path = '' as $$
declare
 now_at timestamptz := clock_timestamp();
 day_at timestamptz := date_trunc('day', now_at at time zone 'UTC') at time zone 'UTC';
 minute_at timestamptz := date_trunc('minute',now_at);
 n int;
begin
 insert into public.leadclinch_chat_quota as q(bucket,started_at,requests) values('day',day_at,1)
 on conflict(bucket) do update set requests=case when q.started_at=excluded.started_at then q.requests+1 else 1 end,started_at=excluded.started_at
 where q.started_at<>excluded.started_at or q.requests<80 returning requests into n;
 if n is null then return false; end if;
 insert into public.leadclinch_chat_quota as q(bucket,started_at,requests) values('minute',minute_at,1)
 on conflict(bucket) do update set requests=case when q.started_at=excluded.started_at then q.requests+1 else 1 end,started_at=excluded.started_at
 where q.started_at<>excluded.started_at or q.requests<8 returning requests into n;
 if n is null then
 update public.leadclinch_chat_quota set requests=requests-1 where bucket='day' and started_at=day_at;
 return false;
 end if;
 return true;
end;
$$;
revoke all on function public.leadclinch_chat_take_slot() from public, anon, authenticated;
grant execute on function public.leadclinch_chat_take_slot() to service_role;