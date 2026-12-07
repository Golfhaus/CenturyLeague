-- Conservative three-hour reserved match interval, including buffer for overrun.
create function private.guard_population_plan_window_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from jsonb_array_elements(new.plan->'slots') s
 where private.population_maintenance_overlap_v1((s->>'startsAt')::timestamptz,(s->>'startsAt')::timestamptz+interval '3 hours')) then
 raise exception 'Fixture overlaps monthly population maintenance (00:00–03:00 ET on the first day)';
 end if;
 return new;
end $$;
create trigger population_plan_window before insert on private.season_management_plans
for each row execute function private.guard_population_plan_window_v1();
create function private.guard_population_makeup_window_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
begin
 if private.population_maintenance_overlap_v1(new.new_kickoff,new.new_kickoff+interval '3 hours') then
 raise exception 'Makeup fixture overlaps monthly population maintenance';end if;
 return new;
end $$;
create trigger population_makeup_window before insert on private.regular_makeup_revisions_v1
for each row execute function private.guard_population_makeup_window_v1();
revoke all on function private.guard_population_plan_window_v1(),private.guard_population_makeup_window_v1() from public,anon,authenticated;
grant execute on function private.guard_population_plan_window_v1(),private.guard_population_makeup_window_v1() to service_role;

-- The dispatcher remains disabled until the deployed worker and the transition
-- consumer have passed hosted qualification. Token lives in Vault, never logs.
create table private.population_calendar_dispatch (
 singleton boolean primary key default true check(singleton),
 enabled boolean not null default false,
 vault_secret_id uuid not null,
 token_sha256 text not null check(token_sha256 ~ '^[a-f0-9]{64}$'),
 endpoint_url text not null check(endpoint_url ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/run-population-calendar$'),
 last_dispatch_at timestamptz
);
alter table private.population_calendar_dispatch enable row level security;
revoke all on private.population_calendar_dispatch from public,anon,authenticated,service_role;
create function public.population_calendar_authorize_v1(p_token text) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(p_token ~ '^[a-f0-9]{64}$' and exists(select 1 from private.population_calendar_dispatch d
 where d.enabled and d.token_sha256=encode(sha256(convert_to(p_token,'UTF8')),'hex')),false)
$$;
revoke all on function public.population_calendar_authorize_v1(text) from public,anon,authenticated;
grant execute on function public.population_calendar_authorize_v1(text) to service_role;
create function private.dispatch_population_calendar_v1() returns void
language plpgsql security definer set search_path='' as $$
declare d private.population_calendar_dispatch; bearer text; request_id bigint;
begin
 select * into d from private.population_calendar_dispatch where singleton and enabled for update;
 if not found or d.last_dispatch_at>now()-interval '2 minutes' then return;end if;
 if not exists(select 1 from private.population_calendar_due_v1(now()) where decision='due') then return;end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=d.vault_secret_id;
 if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>d.token_sha256 then raise exception 'Calendar worker credential unavailable';end if;
 select net.http_post(url:=d.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}',timeout_milliseconds:=120000) into request_id;
 update private.population_calendar_dispatch set last_dispatch_at=now() where singleton;
end $$;
revoke all on function private.dispatch_population_calendar_v1() from public,anon,authenticated,service_role;

-- Unresolved checkpoint remains visible until a receipt exists. Delayed runs
-- use a persistent notice ID and do not flood the inbox with retry messages.
alter function private.commissioner_notices_v1() rename to commissioner_notices_before_calendar_v1;
create function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security invoker set search_path='' as $$
 select * from private.commissioner_notices_before_calendar_v1()
 union all
 select 'population-checkpoint:'||d.player_database_key||':'||d.assessment_month::text,'urgent','population-development',
 (d.assessment_month::timestamp+interval '1 hour') at time zone 'America/New_York',
 'Monthly population assessment awaiting completion',
 jsonb_build_object('pool',d.player_database_key,'month',d.assessment_month,'matchActivityClear',private.population_calendar_clear_v1(d.player_database_key,now()))
 from private.population_calendar_due_v1(now()) d
 where d.decision='due' and now()>((d.assessment_month::timestamp+interval '1 hour 10 minutes') at time zone 'America/New_York')
$$;
revoke all on function private.commissioner_notices_v1() from public,anon,authenticated;
grant execute on function private.commissioner_notices_v1() to service_role;
