-- 3C qualification: canonical completion takes precedence over worker transport
-- outcomes. No production activation, scheduler or configuration.
create or replace function private.world_progression_candidates_v1(p_now timestamptz)
returns table(plan_id uuid,actor_id uuid,pool_key text,month_at date,ready text)
language sql stable security definer set search_path='' as $$
 select p.id,w.actor_id,p.player_pool_key,(p.season_month||'-01')::date,
 case
 when c.id is not null and c.classification='competitive' and c.player_database_key=p.player_pool_key
 and c.definition->'formatDecision'->>'seasonPlanId'=p.id::text
 and c.definition->'formatDecision'->>'id'=p.policy_id
 and c.definition->'formatDecision'->>'version'=p.policy_version::text
 and c.definition->>'engineSourceSHA256'=p.plan->'engineTarget'->>'sourceSHA256'
 and exists(select 1 from private.season_transition_registrations tr where tr.plan_id=p.id and tr.next_season_id=c.season_id)
 and exists(select 1 from private.official_competition_bindings b where b.competition_id=p.id) then 'registered'
 when c.id is not null then 'review-required'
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

create function public.world_progression_record_v2(p_plan uuid,p_status text) returns text
language plpgsql security definer set search_path='' as $$
declare current_state text; outcome text:=p_status;
begin
 perform pg_advisory_xact_lock(hashtext('world-progression-status-v1'),hashtext(p_plan::text));
 select ready into current_state from private.world_progression_candidates_v1(now()) where plan_id=p_plan;
 if not found then raise exception 'Unknown automatic plan';end if;
 if current_state='registered' then outcome:='registered';
 elsif current_state='review-required' then outcome:='review-required';
 elsif p_status='registered' then raise exception 'Missing canonical registration receipts';
 end if;
 insert into private.world_progression_status_v1 values(p_plan,outcome,now()) on conflict(plan_id) do update set status=excluded.status,updated_at=excluded.updated_at;
 return outcome;
end $$;
create or replace function public.world_progression_record_v1(p_plan uuid,p_status text) returns void
language plpgsql security definer set search_path='' as $$
begin perform public.world_progression_record_v2(p_plan,p_status);end $$;

-- A stale worker which lost its reply must not overwrite an authoritative
-- completion with a transport failure. Scope locks serialize receipt projection.
create function public.world_competition_record_v2(p_scope uuid,p_stage text,p_outcome text,p_fixture uuid default null) returns text
language plpgsql security definer set search_path='' as $$
declare outcome text:=p_outcome; done boolean:=false; p private.season_management_plans; c public.competitions;
begin
 perform pg_advisory_xact_lock(hashtext('world-competition-v1'),hashtext(p_scope::text));
 select * into c from public.competitions where id=p_scope;
 select * into p from private.season_management_plans where id=p_scope;
 if c.id is null and p.id is null then raise exception 'Unknown competition scope';end if;
 case p_stage
 when 'close' then done:=c.status='complete';
 when 'finalize' then done:=exists(select 1 from private.season_movement_finalizations where plan_id=p_scope);
 when 'prepare' then done:=exists(select 1 from private.world_approved_calendar_v1 cal join private.season_management_plans n on n.id=cal.plan_id
 where (cal.league_key,cal.pool_key,cal.policy_id,cal.policy_version)=(p.league_key,p.player_pool_key,p.policy_id,p.policy_version)
 and cal.month_at=((p.season_month||'-01')::date+interval '1 month')::date
 and n.opening_source->>'id'=p_scope::text and n.plan->'calendarPolicy'->>'openingTuesday'=cal.opening_tuesday::text);
 when 'activate' then done:=c.status in ('active','complete') and exists(select 1 from private.regular_v2_control r join private.official_competition_bindings b on b.competition_id=r.plan_id and b.stream_id=r.stream_id where r.plan_id=p_scope and r.pool_key=p.player_pool_key);
 when 'exhibition' then
  if c.classification is distinct from 'exhibition' or not exists(select 1 from private.world_exhibition_approvals_v1 e where e.competition_id=p_scope) then raise exception 'Unapproved exhibition';end if;
  done:=c.status='complete' and not exists(select 1 from public.competition_fixtures f where f.competition_id=p_scope and not exists(select 1 from public.match_results r where r.fixture_id=f.id));
  if not done and p_fixture is not null and exists(select 1 from public.competition_fixtures f join public.match_results r on r.fixture_id=f.id where f.id=p_fixture and f.competition_id=p_scope) then outcome:='awaiting-results';end if;
 else raise exception 'Unknown automatic stage';
 end case;
 if done then outcome:='completed';
 elsif outcome='completed' then raise exception 'Missing authoritative stage completion';
 end if;
 if outcome<>'completed' and exists(select 1 from private.world_competition_status_v1 s where s.scope_id=p_scope and s.stage=p_stage and s.outcome='review-required') then outcome:='review-required';end if;
 insert into private.world_competition_status_v1 values(p_scope,p_stage,outcome,now()) on conflict(scope_id,stage) do update set outcome=excluded.outcome,updated_at=excluded.updated_at;
 return outcome;
end $$;
create or replace function public.world_competition_record_v1(p_scope uuid,p_stage text,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin perform public.world_competition_record_v2(p_scope,p_stage,p_outcome,null);end $$;
revoke all on function public.world_progression_record_v2(uuid,text),public.world_competition_record_v2(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.world_progression_record_v2(uuid,text),public.world_competition_record_v2(uuid,text,text,uuid) to service_role;

create function public.world_population_record_v2(p_pool text,p_month date,p_outcome text) returns text
language plpgsql security definer set search_path='' as $$
declare outcome text:=p_outcome;
begin
 perform pg_advisory_xact_lock(hashtext('world-population-status-v1'),hashtext(p_pool||':'||p_month::text));
 if not exists(select 1 from private.population_calendar_due_v1(now()) d where d.player_database_key=p_pool and d.assessment_month=p_month and d.decision in('due','completed')) then raise exception 'Unknown current calendar work';end if;
 if exists(select 1 from private.population_calendar_receipts where player_database_key=p_pool and assessment_month=p_month)
 or exists(select 1 from public.development_runs where player_database_key=p_pool and assessment_month=p_month and status='completed') then outcome:='completed';
 elsif outcome in('completed','already-completed') then raise exception 'Checkpoint receipt missing';end if;
 insert into private.world_population_status_v1 values(p_pool,p_month,outcome,now()) on conflict(pool_key,month_at) do update set outcome=excluded.outcome,updated_at=excluded.updated_at;
 return outcome;
end $$;
create or replace function public.world_population_record_v1(p_pool text,p_month date,p_outcome text) returns void
language plpgsql security definer set search_path='' as $$
begin perform public.world_population_record_v2(p_pool,p_month,p_outcome);end $$;
revoke all on function public.world_population_record_v2(text,date,text) from public,anon,authenticated;
grant execute on function public.world_population_record_v2(text,date,text) to service_role;

-- Qualification found that official-detail requires this second, read-only scoped projection.
create or replace function public.world_competition_step_v1(p_scope uuid,p_actor uuid,p_stage text,p_rpc text,p_args jsonb) returns jsonb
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
 -- Official detail enriches even regular-season reads with the scoped tournament projection (null for regular format).
 if p_stage='close' and p_rpc='read_official_tournament_v1' then return public.read_official_tournament_v1(p_actor,p_scope);end if;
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

