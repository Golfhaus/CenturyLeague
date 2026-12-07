-- Candidate only. No policy rows, enabled dispatcher, cron installation or live release.
-- A standing authorization follows a precise league, population, policy version and
-- named authorized account; it does not authorize generating unapproved schedules.
create table private.world_progression_policies_v1(
 league_key text not null, pool_key text not null references public.player_databases(database_key),
 policy_id text not null, policy_version integer not null,
 actor_id uuid not null references public.app_users(user_id),
 enabled boolean not null default false,
 primary key(league_key,pool_key,policy_id,policy_version),
 foreign key(policy_id,policy_version) references private.season_format_versions(policy_id,version)
);
create table private.world_progression_status_v1(
 plan_id uuid primary key references private.season_management_plans(id),
 status text not null check(status in('registered','waiting-checkpoint','waiting-release','technical-attention','decision-required','review-required')),
 updated_at timestamptz not null default now()
);
alter table private.world_progression_policies_v1 enable row level security;
alter table private.world_progression_status_v1 enable row level security;
revoke all on private.world_progression_policies_v1,private.world_progression_status_v1 from public,anon,authenticated,service_role;

-- Candidates are ordinary, saved plans for the current month only. No speculative
-- season plan, forced closure, draw, override, catch-up registration or activation.
create function private.world_progression_candidates_v1(p_now timestamptz)
returns table(plan_id uuid,actor_id uuid,pool_key text,month_at date,ready text)
language sql stable security definer set search_path='' as $$
 select p.id,w.actor_id,p.player_pool_key,(p.season_month||'-01')::date,
 case
 when c.id is not null then 'registered'
 when ws.status='review-required' then 'review-required'
 when not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id and g.role='commissioner' where a.user_id=w.actor_id and a.role='commissioner') then 'waiting-release'
 when not exists(select 1 from private.season_transition_release_gate g where g.pool_key=p.player_pool_key and g.enabled and g.ordinary_enabled)
 or not exists(select 1 from private.official_v2_release g where g.pool_key=p.player_pool_key and g.enabled and g.engine_source=p.plan->'engineTarget'->>'sourceSHA256')
 or not exists(select 1 from private.population_development_schedule s where s.player_database_key=p.player_pool_key and s.enabled) then 'waiting-release'
 when not exists(select 1 from private.population_calendar_receipts r where r.player_database_key=p.player_pool_key and r.assessment_month=(p.season_month||'-01')::date) then 'waiting-checkpoint'
 when not exists(select 1 from private.season_movement_finalizations f join public.competitions pred on pred.id=f.plan_id and pred.status='complete' where f.plan_id=(p.opening_source->>'id')::uuid) then 'decision-required'
 when not exists(select 1 from jsonb_array_elements(p.plan->'slots') x where (x->>'startsAt')::timestamptz>p_now)
 or exists(select 1 from jsonb_array_elements(p.plan->'slots') x where (x->>'startsAt')::timestamptz<=p_now) then 'technical-attention'
 else 'ready' end
 from private.season_management_plans p join private.world_progression_policies_v1 w
 on w.league_key=p.league_key and w.pool_key=p.player_pool_key and w.policy_id=p.policy_id and w.policy_version=p.policy_version and w.enabled
 left join public.competitions c on c.id=p.id
 left join private.world_progression_status_v1 ws on ws.plan_id=p.id
 where p.opening_source->>'kind'='previous-season'
 and p.season_month=to_char(p_now at time zone 'America/New_York','YYYY-MM')
 and p_now>=((p.season_month||'-01')::date::timestamp+interval '1 hour') at time zone 'America/New_York';
$$;
create function public.world_progression_work_v1() returns jsonb
language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('planId',c.plan_id,'actorId',c.actor_id,'pool',c.pool_key,'month',c.month_at,'status',c.ready) order by c.plan_id),'[]'::jsonb)
 from private.world_progression_candidates_v1(now()) c where c.ready<>'registered';
$$;
-- Recheck authorization and temporal eligibility before each exact RPC. Existing
-- immutable source, registration, scope, roster and revision validation is retained.
create function public.world_progression_step_v1(p_plan uuid,p_actor uuid,p_rpc text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from private.world_progression_candidates_v1(now()) c where c.plan_id=p_plan and c.actor_id=p_actor and c.ready='ready') then
 raise exception 'Automatic transition is not currently eligible' using errcode='42501';end if;
 case p_rpc
 when 'season_transition_read_v1' then return public.season_transition_read_v1(p_actor,p_plan);
 when 'season_transition_source_v1' then return public.season_transition_source_v1(p_actor,p_plan);
 when 'season_transition_save_v1' then return public.season_transition_save_v1(p_actor,p_plan,p_args->'p_input',p_args->'p_calculated');
 when 'season_transition_register_v1' then return public.season_transition_register_v1(p_actor,p_plan);
 when 'register_official_v2_season_v1' then return public.register_official_v2_season_v1(p_actor,p_plan);
 else raise exception 'Unsupported automatic step' using errcode='42501';
 end case;
end $$;
create function public.world_progression_record_v1(p_plan uuid,p_status text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from private.world_progression_candidates_v1(now()) c where c.plan_id=p_plan) then raise exception 'Unknown automatic plan';end if;
 if p_status='registered' and not exists(select 1 from public.competitions c where c.id=p_plan) then raise exception 'Missing authoritative registration';end if;
 insert into private.world_progression_status_v1 values(p_plan,p_status,now()) on conflict(plan_id) do update set status=excluded.status,updated_at=excluded.updated_at;
end $$;
-- Bounded current-month monitor, not a raw log or a replacement for immutable receipts.
create table private.world_population_status_v1(
 pool_key text not null references public.player_databases(database_key),
 month_at date not null check(extract(day from month_at)=1),
 outcome text not null check(outcome in('completed','already-completed','deferred-match-activity','technical-attention')),
 updated_at timestamptz not null default now(),
 primary key(pool_key,month_at)
);
alter table private.world_population_status_v1 enable row level security;
revoke all on private.world_population_status_v1 from public,anon,authenticated,service_role;
create function public.world_population_record_v1(p_pool text,p_month date,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from private.population_calendar_due_v1(now()) d where d.player_database_key=p_pool and d.assessment_month=p_month and d.decision in('due','completed')) then raise exception 'Unknown current calendar work';end if;
 if p_outcome in('completed','already-completed') and not exists(select 1 from private.population_calendar_due_v1(now()) d where d.player_database_key=p_pool and d.assessment_month=p_month and d.decision='completed') then raise exception 'Checkpoint receipt missing';end if;
 insert into private.world_population_status_v1 values(p_pool,p_month,p_outcome,now()) on conflict(pool_key,month_at) do update set outcome=excluded.outcome,updated_at=excluded.updated_at;
end $$;
revoke all on function public.world_population_record_v1(text,date,text) from public,anon,authenticated;
grant execute on function public.world_population_record_v1(text,date,text) to service_role;

-- No private player data or execution credential in Registry projections.
create function public.registry_world_progression_status_v1(p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from public.registry_account_roles_v1 where user_id=p_actor and role='technical') then raise exception 'Technical administrator access required' using errcode='42501';end if;
 return jsonb_build_object(
 'populations',coalesce((select jsonb_agg(jsonb_build_object('pool',d.player_database_key,'month',d.assessment_month,'status',d.decision,'clear',case when d.decision='due' then private.population_calendar_clear_v1(d.player_database_key,now()) else null end,'lastOutcome',s.outcome,'updatedAt',s.updated_at,'completedAt',(select r.completed_at from private.population_calendar_receipts r where r.player_database_key=d.player_database_key and r.assessment_month=d.assessment_month)) order by d.player_database_key) from private.population_calendar_due_v1(now()) d left join private.world_population_status_v1 s on s.pool_key=d.player_database_key and s.month_at=d.assessment_month),'[]'::jsonb),
 'plans',coalesce((select jsonb_agg(jsonb_build_object('id',c.plan_id,'pool',c.pool_key,'month',c.month_at,'status',c.ready,'lastOutcome',s.status,'updatedAt',s.updated_at) order by c.plan_id) from private.world_progression_candidates_v1(now()) c left join private.world_progression_status_v1 s on s.plan_id=c.plan_id),'[]'::jsonb),
 'dispatcherEnabled',exists(select 1 from private.population_calendar_dispatch where enabled));
end $$;
create function public.registry_world_plan_status_v1(p_actor uuid,p_plan uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from public.registry_account_roles_v1 where user_id=p_actor and role='commissioner') then raise exception 'Commissioner access required' using errcode='42501';end if;
 return jsonb_build_object('automatic',exists(select 1 from private.season_management_plans p join private.world_progression_policies_v1 w on w.league_key=p.league_key and w.pool_key=p.player_pool_key and w.policy_id=p.policy_id and w.policy_version=p.policy_version and w.enabled where p.id=p_plan and p.opening_source->>'kind'='previous-season'),
 'status',(select c.ready from private.world_progression_candidates_v1(now()) c where c.plan_id=p_plan),
 'checkpoint',(select d.decision from private.season_management_plans p join private.population_calendar_due_v1(now()) d on d.player_database_key=p.player_pool_key and d.assessment_month=(p.season_month||'-01')::date where p.id=p_plan),
 'dispatcherEnabled',exists(select 1 from private.population_calendar_dispatch where enabled));
end $$;
revoke all on function private.world_progression_candidates_v1(timestamptz),public.world_progression_work_v1(),public.world_progression_step_v1(uuid,uuid,text,jsonb),public.world_progression_record_v1(uuid,text),public.registry_world_progression_status_v1(uuid),public.registry_world_plan_status_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.world_progression_work_v1(),public.world_progression_step_v1(uuid,uuid,text,jsonb),public.world_progression_record_v1(uuid,text),public.registry_world_progression_status_v1(uuid),public.registry_world_plan_status_v1(uuid,uuid) to service_role;

-- The calendar dispatcher also wakes for approved transition work, even after
-- the population receipt has already completed. No scheduler is installed here.
create or replace function private.dispatch_population_calendar_v1() returns void
language plpgsql security definer set search_path='' as $$
declare d private.population_calendar_dispatch; bearer text; request_id bigint;
begin
 select * into d from private.population_calendar_dispatch where singleton and enabled for update;
 if not found or d.last_dispatch_at>now()-interval '2 minutes' then return;end if;
 if not exists(select 1 from private.population_calendar_due_v1(now()) where decision='due')
 and not exists(select 1 from private.world_progression_candidates_v1(now()) where ready='ready') then return;end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=d.vault_secret_id;
 if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>d.token_sha256 then raise exception 'Calendar worker credential unavailable';end if;
 select net.http_post(url:=d.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}',timeout_milliseconds:=120000) into request_id;
 update private.population_calendar_dispatch set last_dispatch_at=now() where singleton;
end $$;
