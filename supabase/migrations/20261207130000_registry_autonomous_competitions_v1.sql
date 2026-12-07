-- Candidate only: no approvals, credentials, cron installation, or production mutations.
-- A released standing policy may close/finalize its existing competition. A successor
-- additionally needs an approved monthly opening date (never infer an opening Tuesday).
create table private.world_approved_calendar_v1(
 league_key text not null,pool_key text not null,policy_id text not null,policy_version int not null,
 month_at date not null check(extract(day from month_at)=1),
 opening_tuesday date not null check(extract(isodow from opening_tuesday)=2 and date_trunc('month',opening_tuesday)::date=month_at),
 plan_id uuid not null unique,
 primary key(league_key,pool_key,policy_id,policy_version,month_at),
 foreign key(league_key,pool_key,policy_id,policy_version) references private.world_progression_policies_v1(league_key,pool_key,policy_id,policy_version)
);
create table private.world_runner_release_v1(
 plan_id uuid primary key references private.world_approved_calendar_v1(plan_id),
 vault_secret_id uuid not null,token_sha256 text not null unique check(token_sha256~'^[a-f0-9]{64}$'),
 endpoint_url text not null check(endpoint_url~'^https://[a-z0-9]+[.]supabase[.]co/functions/v1/run-regular-season$'),
 enabled boolean not null default false
);
create table private.world_exhibition_approvals_v1(
 competition_id uuid primary key references public.competitions(id),
 actor_id uuid not null references public.app_users(user_id),
 approved_at timestamptz not null default now()
);
create table private.world_competition_status_v1(
 scope_id uuid not null,stage text not null check(stage in('close','finalize','prepare','activate','exhibition')),
 outcome text not null check(outcome in('completed','awaiting-results','decision-required','waiting-release','technical-attention','review-required')),
 updated_at timestamptz not null default now(),primary key(scope_id,stage)
);
do $$ declare t text;begin
 foreach t in array array['world_approved_calendar_v1','world_runner_release_v1','world_exhibition_approvals_v1','world_competition_status_v1'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 end loop;
end $$;
create trigger world_calendar_immutable before update or delete on private.world_approved_calendar_v1 for each row execute function private.competition_immutable_v1();
create trigger world_exhibition_approval_immutable before update or delete on private.world_exhibition_approvals_v1 for each row execute function private.competition_immutable_v1();

create function private.world_competition_candidates_v1(p_now timestamptz)
returns table(scope_id uuid,actor_id uuid,stage text,plan_id uuid,opening_tuesday date,month_at date)
language sql stable security definer set search_path='' as $$
 with eligible as (
 select p.*,w.actor_id from private.season_management_plans p join private.world_progression_policies_v1 w
 on (p.league_key,p.player_pool_key,p.policy_id,p.policy_version)=(w.league_key,w.pool_key,w.policy_id,w.policy_version)
 join public.app_users a on a.user_id=w.actor_id and a.role='commissioner'
 join public.registry_account_roles_v1 g on g.user_id=a.user_id and g.role='commissioner'
 where w.enabled and p.policy_id='century-league-divisional' and p.player_pool_key='century-men'
 and (p.season_month||'-01')::date between (date_trunc('month',p_now at time zone 'America/New_York')-interval '1 month')::date and date_trunc('month',p_now at time zone 'America/New_York')::date
 ), work(id,actor_id,stage,plan_id,opening_tuesday,month_at) as (
 select p.id,p.actor_id,'close'::text,p.id,null::date,(p.season_month||'-01')::date
 from eligible p join public.competitions c on c.id=p.id and c.status='active'
 join private.regular_v2_control r on r.plan_id=p.id and r.completed_at is not null and r.active_job is null
 union all
 select p.id,p.actor_id,'finalize',p.id,null::date,(p.season_month||'-01')::date
 from eligible p join public.competitions c on c.id=p.id and c.status='complete'
 where not exists(select 1 from private.season_movement_finalizations f where f.plan_id=p.id)
 union all
 select p.id,p.actor_id,'prepare',cal.plan_id,cal.opening_tuesday,cal.month_at
 from eligible p join public.competitions c on c.id=p.id and c.status='complete'
 join private.season_movement_finalizations f on f.plan_id=p.id
 join private.world_approved_calendar_v1 cal on (cal.league_key,cal.pool_key,cal.policy_id,cal.policy_version)=(p.league_key,p.player_pool_key,p.policy_id,p.policy_version)
 and cal.month_at=((p.season_month||'-01')::date+interval '1 month')::date
 where cal.opening_tuesday>(p_now at time zone 'America/New_York')::date
 and not exists(select 1 from private.season_management_plans n where n.league_key=p.league_key and n.category=p.category and n.season_month=to_char(cal.month_at,'YYYY-MM'))
 union all
 select p.id,p.actor_id,'activate',p.id,null::date,(p.season_month||'-01')::date
 from eligible p join public.competitions c on c.id=p.id and c.status='draft'
 join private.world_approved_calendar_v1 cal on cal.plan_id=p.id and (cal.league_key,cal.pool_key,cal.policy_id,cal.policy_version)=(p.league_key,p.player_pool_key,p.policy_id,p.policy_version)
 and cal.month_at=(p.season_month||'-01')::date and p.plan->'calendarPolicy'->>'id'='century-three-week-calendar' and p.plan->'calendarPolicy'->>'version'='1' and p.plan->'calendarPolicy'->>'openingTuesday'=cal.opening_tuesday::text
 join private.world_runner_release_v1 r on r.plan_id=p.id and r.enabled
 where (p.season_month||'-01')::date=date_trunc('month',p_now at time zone 'America/New_York')::date
 and exists(select 1 from private.season_transition_registrations tr where tr.plan_id=p.id and tr.next_season_id=c.season_id)
 and exists(select 1 from private.population_calendar_receipts cp where cp.player_database_key=p.player_pool_key and cp.assessment_month=(p.season_month||'-01')::date)
 and not exists(select 1 from jsonb_array_elements(p.plan->'slots') x where (x->>'startsAt')::timestamptz<=p_now+interval '30 minutes')
 union all
 select e.competition_id,e.actor_id,'exhibition',e.competition_id,null::date,null::date
 from private.world_exhibition_approvals_v1 e join public.competitions c on c.id=e.competition_id and c.classification='exhibition' and c.status='active'
 join public.app_users a on a.user_id=e.actor_id and a.role='commissioner'
 join public.registry_account_roles_v1 g on g.user_id=a.user_id and g.role='commissioner'
 where exists(select 1 from public.competition_fixtures f where f.competition_id=c.id and not exists(select 1 from public.match_results r where r.fixture_id=f.id))
 ) select w.* from work w left join private.world_competition_status_v1 s on s.scope_id=w.id and s.stage=w.stage
 where s.outcome is distinct from 'review-required' and (s.updated_at is null or s.updated_at<=p_now-case when s.outcome='decision-required' then interval '30 minutes' else interval '2 minutes' end)
$$;
create function public.world_competition_work_v1() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('scopeId',c.scope_id,'actorId',c.actor_id,'stage',c.stage,'planId',c.plan_id,'openingTuesday',c.opening_tuesday,'month',c.month_at,'leagueKey',p.league_key,'poolKey',p.player_pool_key,'category',p.category,'policyId',p.policy_id,'policyVersion',p.policy_version) order by c.stage,c.scope_id),'[]'::jsonb)
 from (select * from private.world_competition_candidates_v1(now()) order by stage,scope_id limit 12) c left join private.season_management_plans p on p.id=c.scope_id
$$;
create function public.world_competition_step_v1(p_scope uuid,p_actor uuid,p_stage text,p_rpc text,p_args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare w record; p private.season_management_plans; c public.competitions; f public.competition_fixtures; proposal uuid; receipt jsonb; rr private.world_runner_release_v1; stream uuid; bearer text;
begin
 -- Re-evaluate authoritative work and lock the scope for each step. No caller-selected unrelated ID.
 perform pg_advisory_xact_lock(hashtext('world-competition-v1'),hashtext(p_scope::text));
 select * into w from private.world_competition_candidates_v1(now()) x where x.scope_id=p_scope and x.actor_id=p_actor and x.stage=p_stage;
 if not found then raise exception 'Automatic competition stage not eligible' using errcode='42501';end if;
 select * into p from private.season_management_plans where id=p_scope;
 select * into c from public.competitions where id=p_scope;
 if p_stage in('close','finalize') and p_rpc='season_plan_detail_v1' then return public.season_plan_detail_v1(p_actor,p_scope);end if;
 if p_stage='close' and p_rpc='read_official_competition_v1' then return public.read_official_competition_v1(p_actor,p_scope);end if;
 if p_stage='close' and p_rpc='append_operation_candidate_v1' then
 select stream_id into stream from private.official_competition_bindings where competition_id=p_scope;
 if p_args->'p_event'->'operation'->>'type' is distinct from 'close' or p_args->'p_event'->'operation'->>'competitionId' is distinct from p_scope::text or p_args->>'p_stream_id' is distinct from stream::text then raise exception 'Only canonical closure is authorized';end if;
 return public.append_operation_candidate_v1(p_actor,stream,(p_args->>'p_expected_revision')::int,p_args->>'p_expected_head',p_args->'p_event');
 end if;
 if p_stage='finalize' and p_rpc='finalize_season_movement_v1' then
 if p_args->'p_draws' is distinct from '[]'::jsonb or p_args->'p_projection'->>'finalizable' is distinct from 'true' or p_args->'p_projection'->'pendingDraws' is distinct from '[]'::jsonb then raise exception 'Public draw or incomplete evidence requires commissioner decision';end if;
 return public.finalize_season_movement_v1(p_actor,p_scope,p_args->'p_snapshot','[]'::jsonb,p_args->'p_projection');
 end if;
 if p_stage='prepare' then
 case p_rpc
 when 'season_formats_v1' then return public.season_formats_v1(p_actor);
 when 'season_opening_source_v1' then return public.season_opening_source_v1(p_actor,'previous-season',p_scope);
 when 'season_plan_venues_v1' then return public.season_plan_venues_v1(p_actor,p.category,'America/New_York',p_args->'p_slots');
 when 'save_season_plan_v1' then
 if p_args->'p_plan'->>'id' is distinct from w.plan_id::text or p_args->'p_plan'->>'month' is distinct from to_char(w.month_at,'YYYY-MM')
 or p_args->'p_plan'->>'leagueKey' is distinct from p.league_key or p_args->'p_plan'->>'playerPoolKey' is distinct from p.player_pool_key or p_args->'p_plan'->>'category' is distinct from p.category
 or p_args->'p_plan'->'policy'->>'id' is distinct from p.policy_id or p_args->'p_plan'->'policy'->>'version' is distinct from p.policy_version::text
 or p_args->'p_plan'->'calendarPolicy'->>'id' is distinct from 'century-three-week-calendar' or p_args->'p_plan'->'calendarPolicy'->>'version' is distinct from '1'
 or p_args->'p_plan'->'calendarPolicy'->>'openingTuesday' is distinct from w.opening_tuesday::text or p_args->'p_source'->>'id' is distinct from p_scope::text then raise exception 'Approved successor scope or calendar changed';end if;
 return public.save_season_plan_v1(p_actor,p_args->'p_plan',p_args->'p_source');
 else raise exception 'Unsupported successor operation';
 end case;
 end if;
 if p_stage='activate' and p_rpc='activate' then
 select * into rr from private.world_runner_release_v1 where plan_id=p_scope and enabled for share;
 if rr.plan_id is null then raise exception 'Runner release missing';end if;
 perform private.require_v2_release_v1(p_scope);
 if public.season_opening_source_v1(p_actor,p.opening_source->>'kind',(p.opening_source->>'id')::uuid) is distinct from p.opening_source then raise exception 'Predecessor changed after registration';end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=rr.vault_secret_id;
 if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>rr.token_sha256 then raise exception 'Runner credential unavailable';end if;
 select stream_id into stream from private.official_competition_bindings where competition_id=p_scope;
 if exists(select 1 from private.regular_v2_control where plan_id=p_scope) then raise exception 'Existing runner must be reconciled before activation';end if;
 -- Canonical activation, runner provisioning and first job reconciliation are atomic.
 receipt:=public.activate_competition_v1(p_actor,p_scope,c.revision);
 insert into private.regular_v2_control(plan_id,pool_key,actor_id,stream_id,enabled,token_sha256,vault_secret_id,endpoint_url)
 values(p_scope,p.player_pool_key,p_actor,stream,true,rr.token_sha256,rr.vault_secret_id,rr.endpoint_url);
 perform private.refresh_regular_v2_jobs_v1(p_scope);
 return receipt;
 end if;
 if p_stage='exhibition' then
 select cf.* into f from public.competition_fixtures cf where cf.competition_id=p_scope and not exists(select 1 from public.match_results m where m.fixture_id=cf.id) order by cf.ordinal limit 1;
 if f.id is null then raise exception 'No pending exhibition fixture';end if;
 select id into proposal from public.match_proposals where fixture_id=f.id;
 if p_rpc='load' then return jsonb_build_object('fixtureId',f.id,'input',f.match_input,'definition',c.definition,'proposalId',proposal);end if;
 if p_rpc='accept' and p_args->>'fixtureId'=f.id::text then
 if proposal is null then receipt:=public.stage_match_proposal_v1(p_actor,f.id,p_args->'result');proposal:=(receipt->>'id')::uuid;end if;
 return public.accept_match_proposal_v1(p_actor,proposal,c.revision);
 end if;
 end if;
 raise exception 'Unsupported autonomous operation' using errcode='42501';
end $$;

-- Approval and activation of a new exhibition are one transaction. No existing
-- active or historic exhibition is silently enrolled.
create function public.approve_world_exhibition_v1(p_actor uuid,p_id uuid,p_expected_revision int) returns jsonb
language plpgsql security definer set search_path='' as $$
declare c public.competitions; r jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from public.registry_account_roles_v1 where user_id=p_actor and role='commissioner') then raise exception 'Commissioner role required';end if;
 select * into c from public.competitions where id=p_id and classification='exhibition' for update;
 if not found then raise exception 'Exhibition required';end if;
 if exists(select 1 from private.world_exhibition_approvals_v1 where competition_id=p_id) then return jsonb_build_object('id',p_id,'added',false,'revision',c.revision);end if;
 if c.status<>'draft' then raise exception 'Existing active exhibition requires separate technical reconciliation';end if;
 r:=public.activate_competition_v1(p_actor,p_id,p_expected_revision);
 insert into private.world_exhibition_approvals_v1(competition_id,actor_id) values(p_id,p_actor);
 return r;
end $$;
create function public.world_competition_record_v1(p_scope uuid,p_stage text,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from public.competitions where id=p_scope) and not exists(select 1 from private.season_management_plans where id=p_scope) then raise exception 'Unknown competition scope';end if;
 insert into private.world_competition_status_v1 values(p_scope,p_stage,p_outcome,now()) on conflict(scope_id,stage) do update set outcome=excluded.outcome,updated_at=excluded.updated_at;
end $$;
create function public.registry_autonomous_status_v1(p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if not exists(select 1 from public.registry_account_roles_v1 where user_id=p_actor and role='technical') then raise exception 'Technical role required';end if;
 return coalesce((select jsonb_agg(to_jsonb(x) order by x.updated_at desc) from (
 select * from (
 select scope_id,stage,outcome,updated_at from private.world_competition_status_v1
 union all
 select c.plan_id,'prepare','waiting-release',p.created_at from private.world_approved_calendar_v1 c
 join private.world_progression_policies_v1 w on (c.league_key,c.pool_key,c.policy_id,c.policy_version)=(w.league_key,w.pool_key,w.policy_id,w.policy_version)
 join private.season_management_plans p on p.league_key=c.league_key and p.player_pool_key=c.pool_key and p.policy_id=c.policy_id and p.policy_version=c.policy_version and (p.season_month||'-01')::date=(c.month_at-interval '1 month')::date
 where w.enabled and c.month_at>=date_trunc('month',now() at time zone 'America/New_York')::date
 and not exists(select 1 from private.season_management_plans n where n.id=c.plan_id)
 and not exists(select 1 from private.world_competition_status_v1 s where s.scope_id=p.id and s.stage='prepare')
 union all
 select p.id,'activate','waiting-release',p.created_at from private.season_management_plans p join public.competitions c on c.id=p.id and c.status='draft'
 join private.world_approved_calendar_v1 cal on cal.plan_id=p.id
 join private.world_progression_policies_v1 w on (p.league_key,p.player_pool_key,p.policy_id,p.policy_version)=(w.league_key,w.pool_key,w.policy_id,w.policy_version)
 where w.enabled and not exists(select 1 from private.world_competition_status_v1 s where s.scope_id=p.id and s.stage='activate')
 ) q order by updated_at desc limit 100)x),'[]'::jsonb);
end $$;
revoke all on function private.world_competition_candidates_v1(timestamptz),public.world_competition_work_v1(),public.world_competition_step_v1(uuid,uuid,text,text,jsonb),public.approve_world_exhibition_v1(uuid,uuid,int),public.world_competition_record_v1(uuid,text,text),public.registry_autonomous_status_v1(uuid) from public,anon,authenticated;
grant execute on function public.world_competition_work_v1(),public.world_competition_step_v1(uuid,uuid,text,text,jsonb),public.approve_world_exhibition_v1(uuid,uuid,int),public.world_competition_record_v1(uuid,text,text),public.registry_autonomous_status_v1(uuid) to service_role;
create or replace function private.dispatch_population_calendar_v1() returns void
language plpgsql security definer set search_path='' as $$
declare d private.population_calendar_dispatch; bearer text; request_id bigint;
begin
 select * into d from private.population_calendar_dispatch where singleton and enabled for update;
 if not found or d.last_dispatch_at>now()-interval '2 minutes' then return;end if;
 if not exists(select 1 from private.population_calendar_due_v1(now()) where decision='due')
 and not exists(select 1 from private.world_progression_candidates_v1(now()) where ready='ready')
 and not exists(select 1 from private.world_competition_candidates_v1(now())) then return;end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=d.vault_secret_id;
 if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>d.token_sha256 then raise exception 'Calendar worker credential unavailable';end if;
 select net.http_post(url:=d.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}',timeout_milliseconds:=120000) into request_id;
 update private.population_calendar_dispatch set last_dispatch_at=now() where singleton;
end $$;

-- Preserve urgent exceptional decisions; routine closure/finalization notices
-- are not commissioner tasks while a standing policy and dispatcher are released.
alter function private.commissioner_notices_v1() rename to commissioner_notices_before_autonomous_v1;
create function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security definer set search_path='' as $$
 select n.* from private.commissioner_notices_before_autonomous_v1() n
 where n.kind not in('season-complete','season-finalization')
 or not exists(select 1 from private.population_calendar_dispatch where enabled)
 or not exists(select 1 from private.season_management_plans p join private.world_progression_policies_v1 w
 on (p.league_key,p.player_pool_key,p.policy_id,p.policy_version)=(w.league_key,w.pool_key,w.policy_id,w.policy_version)
 join public.app_users a on a.user_id=w.actor_id and a.role='commissioner'
 join public.registry_account_roles_v1 g on g.user_id=a.user_id and g.role='commissioner'
 where p.id::text=n.detail->>'planId' and w.enabled and p.policy_id='century-league-divisional' and p.player_pool_key='century-men'
 and (p.season_month||'-01')::date between (date_trunc('month',now() at time zone 'America/New_York')-interval '1 month')::date and date_trunc('month',now() at time zone 'America/New_York')::date)
 or exists(select 1 from private.world_competition_status_v1 s where s.scope_id::text=n.detail->>'planId' and s.stage=case n.kind when 'season-complete' then 'close' else 'finalize' end and s.outcome in('decision-required','review-required'))
$$;
revoke all on function private.commissioner_notices_v1() from public,anon,authenticated;
grant execute on function private.commissioner_notices_v1() to service_role;
