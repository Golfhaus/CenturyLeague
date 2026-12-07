-- Phase 2C candidate. The legacy commissioner row remains the compatibility
-- envelope for service-only RPCs and the pre-existing fenced automated runners.
-- Human entry points require the explicit role catalog in addition to that envelope.
create table public.registry_account_roles_v1 (
 user_id uuid not null references public.app_users(user_id) on delete cascade,
 role text not null check(role in('viewer','commissioner','technical')),
 granted_at timestamptz not null default now(),
 primary key(user_id,role)
);
alter table public.registry_account_roles_v1 enable row level security;
revoke all on public.registry_account_roles_v1 from public,anon,authenticated,service_role;
grant select on public.registry_account_roles_v1 to authenticated,service_role;
create policy registry_roles_read_self on public.registry_account_roles_v1 for select to authenticated using(user_id=(select auth.uid()));
-- Preserve current account access without granting any existing viewer elevated access.
insert into public.registry_account_roles_v1(user_id,role) select user_id,'viewer' from public.app_users;
insert into public.registry_account_roles_v1(user_id,role)
 select u.user_id,r.role from public.app_users u cross join (values('commissioner'),('technical')) r(role) where u.role='commissioner';

create table private.registry_technical_attempts_v1(
 id uuid primary key, actor_id uuid not null references public.app_users(user_id),
 action text not null check(action in('simulate','accept','verify','official-simulate','official-accept','official-verify','official-replace','official-advance','official-v2-advance','official-v2-weather','official-runner-control','official-runner-retry','official-regular-runner-control','official-regular-runner-retry','rehearsal-create','rehearsal-simulate','rehearsal-accept','rehearsal-verify','rehearsal-replace','rehearsal-command')),
 reason text not null check(length(btrim(reason)) between 10 and 1000),
 target jsonb not null check(jsonb_typeof(target)='object' and length(target::text)<=1500),
 recorded_at timestamptz not null default now()
);
create table private.registry_technical_outcomes_v1(
 attempt_id uuid primary key references private.registry_technical_attempts_v1(id),
 outcome text not null check(outcome in('succeeded','failed')),
 recorded_at timestamptz not null default now()
);
alter table private.registry_technical_attempts_v1 enable row level security;
alter table private.registry_technical_outcomes_v1 enable row level security;
revoke all on private.registry_technical_attempts_v1,private.registry_technical_outcomes_v1 from public,anon,authenticated,service_role;
grant select,insert on private.registry_technical_attempts_v1,private.registry_technical_outcomes_v1 to service_role;
create trigger registry_technical_attempt_immutable before update or delete on private.registry_technical_attempts_v1 for each row execute function private.competition_immutable_v1();
create trigger registry_technical_outcome_immutable before update or delete on private.registry_technical_outcomes_v1 for each row execute function private.competition_immutable_v1();

create function private.require_registry_technical_v1(p_actor uuid) returns void
language plpgsql volatile security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from public.registry_account_roles_v1 where user_id=p_actor and role='technical') then
  raise exception 'Technical administrator access required' using errcode='42501';
 end if;
end $$;
create function public.registry_technical_begin_v1(p_actor uuid,p_id uuid,p_action text,p_reason text,p_target jsonb) returns void
language plpgsql volatile security invoker set search_path='' as $$
begin
 perform private.require_registry_technical_v1(p_actor);
 if jsonb_typeof(p_target) is distinct from 'object' or exists(select 1 from jsonb_each_text(p_target) t where t.key not in ('competitionId','fixtureId','proposalId','planId','jobId','rehearsalId','newFixtureId','seasonId','commandId') or t.value is null or t.value !~ '^[a-fA-F0-9]{8}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{4}-[a-fA-F0-9]{12}$') then
  raise exception 'Invalid technical audit target';
 end if;
 insert into private.registry_technical_attempts_v1(id,actor_id,action,reason,target) values(p_id,p_actor,p_action,btrim(p_reason),p_target);
end $$;
create function public.registry_technical_finish_v1(p_actor uuid,p_id uuid,p_outcome text) returns void
language plpgsql volatile security invoker set search_path='' as $$
begin
 -- Permit completion of an already recorded service-side attempt even if the
 -- operator's grant was revoked after invocation. This cannot enact sporting state.
 if not exists(select 1 from private.registry_technical_attempts_v1 where id=p_id and actor_id=p_actor) then
  raise exception 'Unknown technical attempt' using errcode='42501';
 end if;
 insert into private.registry_technical_outcomes_v1(attempt_id,outcome) values(p_id,p_outcome)
 on conflict(attempt_id) do nothing;
 if not exists(select 1 from private.registry_technical_outcomes_v1 where attempt_id=p_id and outcome=p_outcome) then raise exception 'Conflicting technical outcome';end if;
end $$;
create function public.registry_technical_history_v1(p_actor uuid) returns jsonb
language plpgsql volatile security invoker set search_path='' as $$
begin
 perform private.require_registry_technical_v1(p_actor);
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.recorded_at desc,q.id) from(
  select a.id,a.actor_id,a.action,a.reason,a.target,a.recorded_at,b.outcome,b.recorded_at finished_at
  from private.registry_technical_attempts_v1 a left join private.registry_technical_outcomes_v1 b on b.attempt_id=a.id
  order by a.recorded_at desc,a.id limit 100
 ) q),'[]'::jsonb);
end $$;
revoke all on function private.require_registry_technical_v1(uuid),public.registry_technical_begin_v1(uuid,uuid,text,text,jsonb),public.registry_technical_finish_v1(uuid,uuid,text),public.registry_technical_history_v1(uuid) from public,anon,authenticated;
grant execute on function private.require_registry_technical_v1(uuid),public.registry_technical_begin_v1(uuid,uuid,text,text,jsonb),public.registry_technical_finish_v1(uuid,uuid,text),public.registry_technical_history_v1(uuid) to service_role;
