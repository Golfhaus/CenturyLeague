-- Scope monthly development receipts to the owning player population.
-- No gameplay changes or release-gate changes; existing season references are provenance.
alter table public.development_runs add column player_database_key text,
 add column assessment_month date;
update public.development_runs r set player_database_key=d.database_key,
 assessment_month=date_trunc('month',s.starts_on::timestamp)::date
 from public.player_databases d,public.seasons s
 where d.legacy_category=r.competition_category and s.id=r.to_season_id;
alter table public.development_runs alter column player_database_key set not null,
 alter column assessment_month set not null,
 add constraint development_population_fk foreign key(player_database_key,competition_category)
 references public.player_databases(database_key,competition_category),
 add constraint development_population_month_unique unique(player_database_key,assessment_month);
create function private.guard_development_population_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
declare target_month date; source_month date; expected text;
begin
 select database_key into strict expected from public.player_databases where legacy_category=new.competition_category;
 select starts_on into strict target_month from public.seasons where id=new.to_season_id and competition_category=new.competition_category;
 select starts_on into strict source_month from public.seasons where id=new.from_season_id and competition_category=new.competition_category;
 if new.player_database_key is distinct from expected then raise exception 'Explicit owning population required'; end if;
 if target_month is null or source_month is null or target_month<>(source_month+interval '1 month')::date then
 raise exception 'Consecutive monthly development periods required'; end if;
 if new.assessment_month is null then new.assessment_month:=date_trunc('month',target_month::timestamp)::date; end if;
 if new.assessment_month<>date_trunc('month',target_month::timestamp)::date then raise exception 'Assessment month mismatch'; end if;
 if tg_op='UPDATE' then
 if row(new.player_database_key,new.assessment_month,new.from_season_id,new.to_season_id) is distinct from row(old.player_database_key,old.assessment_month,old.from_season_id,old.to_season_id) then raise exception 'Development ownership is immutable'; end if;
 end if;
 return new;
end $$;
create trigger development_population_guard before insert or update on public.development_runs
for each row execute function private.guard_development_population_v1();

create or replace function public.season_transition_source_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; previous private.season_management_plans; final private.season_movement_finalizations; c public.competitions; s public.seasons;
 source jsonb; clubs jsonb; population jsonb; names jsonb; placements jsonb:='[]'; stage jsonb; grp jsonb; stage_name text; last_day date; next_day date; founding boolean; matches jsonb; expected integer;
begin
 perform private.require_match_commissioner_v1(p_actor);
 select * into p from private.season_management_plans where id=p_plan;
 if not found then raise exception 'Save a season plan first';end if;
 -- The current schema scopes the canonical pool by category, not independent same-category leagues.
 -- Fail closed rather than accidentally mixing another future pool.
 if p.player_pool_key<>'century-men' or p.league_key<>'century-league-men' or p.category<>'men' or p.policy_id<>'century-league-divisional' then raise exception 'Canonical transition source is limited to the founding Century pool; explicit separate pool membership is not yet installed';end if;
 founding:=p.opening_source->>'kind'='inaugural';
 source:=public.season_opening_source_v1(p_actor,p.opening_source->>'kind',(p.opening_source->>'id')::uuid);
 if source<>p.opening_source then raise exception 'Predecessor changed; refresh' using errcode='40001';end if;
 select * into c from public.competitions where id=(source->>'id')::uuid and status='complete';
 if not found or c.player_database_key is distinct from p.player_pool_key then raise exception 'Official predecessor is not closed or belongs to another population';end if;
 select * into s from public.seasons where id=c.season_id;
 next_day:=(p.season_month||'-01')::date;
 if s.starts_on is null or next_day<>(s.starts_on+interval '1 month')::date then raise exception 'Not the next monthly season';end if;
 if not exists(select 1 from public.league_state where competition_category=p.category and current_season_id=s.id) then raise exception 'Current league season differs from predecessor';end if;
 select max(m.match_date) into last_day from private.official_fixture_metadata m join public.official_result_dispositions d on d.fixture_id=m.fixture_id and d.voided_by is null where m.competition_id=c.id;
 if last_day is null then raise exception 'Missing accepted final match date';end if;
 if not founding then
  select * into previous from private.season_management_plans where id=c.id;
  select * into final from private.season_movement_finalizations where plan_id=c.id;
  if final.plan_id is null then raise exception 'Final standings required';end if;
  foreach stage_name in array array['Division Four','Division Three','Division Two','Division One'] loop
   select value into stage from jsonb_array_elements(final.projection->'stages') where value->>'stageId'=stage_name;
   if stage is null then raise exception 'Final division missing';end if;
   for grp in select value from jsonb_array_elements(stage->'resolvedOrder') with ordinality a(value,n) order by n desc loop placements:=placements||jsonb_build_array(grp);end loop;
  end loop;
  select value into stage from jsonb_array_elements(final.projection->'stages') where value->>'stageId'='Championship';
  placements:=placements||jsonb_build_array(jsonb_build_array((select value from jsonb_array_elements_text(previous.plan->'membership'->'Championship') where value<>stage->>'champion')),jsonb_build_array(stage->>'champion'));
 end if;
 select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'coachId',co.id,'coachName',co.name,'tactics',co.tactical_sliders) order by t.id) into clubs
 from public.teams t join public.coaches co on co.team_id=t.id join public.team_season_rosters rs on rs.team_id=t.id and rs.season_id=s.id
 where t.competition_category=p.category and exists(select 1 from jsonb_each(p.plan->'membership') x cross join lateral jsonb_array_elements_text(x.value) y where y.value=t.id::text);
 if jsonb_array_length(clubs) is distinct from 18 then raise exception 'Expected 18 canonical club and coach records';end if;
 if exists(select 1 from public.team_season_rosters rs cross join lateral jsonb_array_elements(rs.match_team->'players') q
  left join public.players a on a.id=(q.value->>'id')::uuid where rs.season_id=s.id and (a.current_team_id is distinct from rs.team_id or a.status is distinct from 'active')) then raise exception 'Current membership differs from outgoing canonical roster';end if;
 select jsonb_agg(jsonb_build_object('id',a.id,'firstName',a.first_name,'lastName',a.last_name,'dateOfBirth',a.date_of_birth,'ratings',private.transition_camel_v1(to_jsonb(r)-array['player_id','updated_at','defensive_rating','central_rating','attacking_rating','overall_rating','best_role']),
 'profile',private.transition_camel_v1(to_jsonb(md)-array['player_id','created_at','generation_metadata']),
 'teamId',a.current_team_id,'status',a.status,'peakOverall',greatest(r.overall_rating,coalesce(h.peak,r.overall_rating)),
 'unsignedMonths',case when a.current_team_id is null then greatest(0,(extract(year from age(s.starts_on,coalesce(h.last_end,es.starts_on)))::int*12+extract(month from age(s.starts_on,coalesce(h.last_end,es.starts_on)))::int)) else 0 end,
 'previouslyRostered',a.current_team_id is not null or h.ever_rostered,'monthsSinceRelease',case when a.current_team_id is null and h.last_end is not null then greatest(0,extract(year from age(s.starts_on,h.last_end))::int*12+extract(month from age(s.starts_on,h.last_end))::int) else null end,
 'twelveMonthOverallTrend',r.overall_rating-coalesce(h.old_overall,r.overall_rating),'entryClass',a.entry_class_label) order by a.id) into population
 from public.players a join public.player_ratings_current r on r.player_id=a.id join private.player_generation_metadata md on md.player_id=a.id
 join public.seasons es on es.id=a.first_eligible_season_id
 cross join lateral (select (select max(ps.overall_rating) from public.player_season_snapshots ps where ps.player_id=a.id) peak,
 (select ps.overall_rating from public.player_season_snapshots ps join public.seasons sy on sy.id=ps.season_id where ps.player_id=a.id and sy.starts_on<=s.starts_on-interval '12 month' order by sy.starts_on desc limit 1) old_overall,
 (select max(ph.ended_at::date) from public.player_team_history ph where ph.player_id=a.id and ph.team_id is not null) last_end,
 exists(select 1 from public.player_team_history ph where ph.player_id=a.id and ph.team_id is not null) ever_rostered) h
 where a.status='active' and a.player_database_key=p.player_pool_key;
 if jsonb_array_length(population) is distinct from (select count(*)::int from public.players where status='active' and player_database_key=p.player_pool_key) then raise exception 'Incomplete player metadata or ratings';end if;
 select coalesce(jsonb_agg(jsonb_build_array(first_name,last_name) order by id),'[]'::jsonb) into names from public.players where status='active' and player_database_key<>p.player_pool_key;
 -- Only current non-voided accepted predecessor results, joined to their authoritative proposal and journal event.
 -- Persist compact evidence in the input receipt so corrections or source changes invalidate registration.
 if not founding then
  select count(*)::int into expected from private.official_fixture_metadata m join public.official_result_dispositions d on d.fixture_id=m.fixture_id and d.voided_by is null where m.competition_id=c.id;
  select coalesce(jsonb_agg(jsonb_build_object('fixtureId',m.fixture_id,'resultId',d.accepted_event_id,'resultSHA256',pr.result_sha256,
   'teamIds',e.payload->'accepted'->'teamIds','playingSeconds',pr.result->'playingSeconds',
   'players',(select jsonb_agg(jsonb_build_object('id',q.value->>'id','side',q.value->'side','secondsPlayed',q.value->'secondsPlayed','stats',q.value->'stats') order by q.value->>'id') from jsonb_array_elements(pr.result->'players') q),
   'availability',e.payload->'accepted'->'availability'->'players') order by m.fixture_id),'[]'::jsonb) into matches
  from private.official_fixture_metadata m join public.official_result_dispositions d on d.fixture_id=m.fixture_id and d.voided_by is null
  join public.match_results mr on mr.fixture_id=m.fixture_id join public.match_proposals pr on pr.id=mr.proposal_id and pr.fixture_id=m.fixture_id
  join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id and e.source_proposal_id=pr.id
  where m.competition_id=c.id and e.payload->'accepted'->>'competitionId'=c.id::text and e.payload->'accepted'->>'fixtureId'=m.fixture_id::text and e.payload->'accepted'->>'resultSHA256'=pr.result_sha256
   and pr.result_sha256=encode(sha256(convert_to(pr.result::text,'UTF8')),'hex');
  if expected=0 or jsonb_array_length(matches)<>expected then raise exception 'Incomplete canonical accepted recruitment evidence';end if;
 end if;
 return jsonb_build_object('leagueKey',p.league_key,'poolKey',p.player_pool_key,'category',p.category,'outgoingMonth',to_char(s.starts_on,'YYYY-MM'),'nextStart',next_day,'lastMatch',last_day,'founding',founding,'seed','century-transition-v1:'||c.id::text||':'||p.season_month,'clubs',clubs,'players',population,'placements',placements,'reservedNamePairs',names,'targetFreeAgents',270)||case when founding then '{}'::jsonb else jsonb_build_object('recruitmentMatches',matches,'recruitmentModel','moderate-v1') end;
end $$;


create or replace function public.season_transition_register_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r private.season_transition_rehearsals; receipt jsonb; inp jsonb; calc jsonb; next_id uuid; old_id uuid; run_id uuid; entry_id uuid; gen uuid; batch uuid; payload jsonb; p jsonb; rr jsonb; t jsonb; tx jsonb; a jsonb; pid uuid; actual uuid; old_team uuid; new_team uuid; next_date date; old_date date; status_text text; mapped jsonb:='{}'; columns text; vals text; x public.player_ratings_current; summary jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform pg_advisory_xact_lock(hashtext('century-transition-register-v1'),hashtext('century-men'));
 select sr.receipt into receipt from private.season_transition_registrations sr where plan_id=p_plan;
 if found then return receipt;end if;
 select * into r from private.season_transition_rehearsals where plan_id=p_plan;
 if not found then raise exception 'Saved transition rehearsal required';end if;
 inp:=r.input_snapshot;calc:=r.calculated;
 if not exists(select 1 from private.season_transition_release_gate where pool_key=inp->>'poolKey' and enabled and ((inp->>'founding')::boolean or ordinary_enabled)) then raise exception 'Season registration is not released';end if;
 -- Serialize current player and name writes while verifying the exact saved canonical input.
 lock table public.players,public.player_ratings_current,public.league_state in share row exclusive mode;
 if public.season_transition_source_v1(p_actor,p_plan)<>inp then raise exception 'Canonical source changed; review required' using errcode='40001';end if;
 select current_season_id,active_generator_version_id into old_id,gen from public.league_state where competition_category=inp->>'category' for update;
 old_date:=(inp->>'outgoingMonth'||'-01')::date;next_date:=(inp->>'nextStart')::date;
 if exists(select 1 from public.seasons where competition_category=inp->>'category' and starts_on=next_date) then raise exception 'Incoming season already exists; reconcile before registration';end if;
 insert into public.seasons(season_number,season_year,season_month,starts_on,ends_on,label,status,competition_category)
 select season_number+1,extract(year from next_date)::int,extract(month from next_date)::int,next_date,(next_date+interval '1 month - 1 day')::date,'Season '||(season_number+1)||' — '||to_char(next_date,'FMMonth YYYY'),'setup',competition_category from public.seasons where id=old_id returning id into next_id;
 insert into public.development_runs(from_season_id,to_season_id,model_version,seed,status,summary,created_by,completed_at,competition_category,player_database_key) values(old_id,next_id,'1.1.0',inp->>'seed','completed',calc->'summary',p_actor,now(),inp->>'category',inp->>'poolKey') returning id into run_id;
 -- Retire and exit first, to release names before any entry batch is generated.
 for p in select value from jsonb_array_elements(calc->'players') where not (value?'generated') loop
  pid:=(p->>'id')::uuid;status_text:=p->>'status';
  if status_text<>'active' then
   update public.players set status=status_text,current_team_id=null,retired_at=case when status_text='retired' then next_date::timestamptz else null end,pool_exited_at=case when status_text='exited_pool' then next_date::timestamptz else null end where id=pid;
  end if;
 end loop;
 if calc->>'entryClass' is not null then
  insert into public.entry_windows(trigger_season_id,available_season_id,window_name,class_label,status,target_active_population,target_free_agent_population,generated_count,opened_at,closed_at,competition_category)
  values(old_id,next_id,calc->>'entryClass',calc->>'entryClass','closed',630+(inp->>'targetFreeAgents')::int,(inp->>'targetFreeAgents')::int,(calc->>'entryCount')::int,(calc->>'windowStart')::date::timestamptz,next_date::timestamptz,inp->>'category') returning id into entry_id;
  select coalesce(jsonb_agg(value->'generated'),'[]') into payload from jsonb_array_elements(calc->'players') where value?'generated';
  if jsonb_array_length(payload)>0 then
   receipt:=public.commit_generated_players(gen,next_id,inp->>'seed'||':entry',payload,p_actor,jsonb_build_object('transitionPlan',p_plan));
   batch:=(receipt->>'batchId')::uuid;
   select jsonb_object_agg(e.value->>'id',a.id) into mapped from jsonb_array_elements(calc->'players') e join public.players a on a.generation_batch_id=batch and a.first_name=e.value->>'firstName' and a.last_name=e.value->>'lastName' where e.value?'generated';
   if (select count(*) from jsonb_object_keys(mapped))<>jsonb_array_length(payload) then raise exception 'Entry class identity mapping mismatch';end if;
  end if;
 end if;
 -- Map calculated next-season attributes onto actual typed columns, preserving all old snapshots.
 select string_agg(quote_ident(attname),',' order by attnum),string_agg('($1).'||quote_ident(attname),',' order by attnum) into columns,vals
 from pg_attribute where attrelid='public.player_ratings_current'::regclass and attnum>0 and not attisdropped and attname not in ('player_id','updated_at');
 for p in select value from jsonb_array_elements(calc->'players') loop
  pid:=(p->>'id')::uuid;actual:=coalesce((mapped->>pid::text)::uuid,pid);status_text:=p->>'status';new_team:=(p->>'teamId')::uuid;
  rr:=private.transition_snake_v1((p->'ratings')||(p->'roleRatings'));
  x:=jsonb_populate_record(null::public.player_ratings_current,rr||jsonb_build_object('player_id',actual));
  execute 'update public.player_ratings_current set ('||columns||')=('||vals||'),updated_at=now() where player_id=$2' using x,actual;
  if status_text='active' then
   update public.players set current_team_id=new_team where id=actual and status='active';
   if p?'generated' then
    update public.player_season_snapshots set team_id=new_team where player_id=actual and season_id=next_id;
   else
    execute 'insert into public.player_season_snapshots(player_id,season_id,age_years,team_id,status,model_version,'||columns||') select $2,$3,$4,$5,''active'',''1.1.0'','||vals using x,actual,next_id,(p->>'ageYears')::numeric,new_team;
   end if;
  elsif status_text='retired' then
   insert into public.retirements(player_id,season_id,retirement_age_years,final_overall,development_run_id) values(actual,old_id,(p->>'ageYears')::numeric,(rr->>'overall_rating')::numeric,run_id);
  elsif status_text='exited_pool' then
   insert into public.player_pool_exits(player_id,season_id,entry_window_id,exit_age_years) values(actual,old_id,entry_id,(p->>'ageYears')::numeric);
  end if;
 end loop;
 for a in select value from jsonb_array_elements(calc->'attrition') loop
  insert into private.player_pool_exit_evaluations(player_id,season_id,entry_window_id,age_years,unsigned_months,market_percentile,twelve_month_overall_trend,previously_rostered,months_since_release,career_persistence,free_agent_count,target_free_agent_count,base_probability,pool_pressure_multiplier,exit_probability,random_roll,exited,components)
  values((a->>'playerId')::uuid,old_id,entry_id,(a->>'ageYears')::numeric,(a->>'unsignedMonths')::int,(a->>'marketPercentile')::numeric,(a->>'twelveMonthOverallTrend')::numeric,(a->>'previouslyRostered')::boolean,(a->>'monthsSinceRelease')::int,(a->>'careerPersistence')::numeric,(a->>'freeAgentCount')::int,(a->>'targetFreeAgentCount')::int,(a->>'baseProbability')::numeric,(a->>'poolPressureMultiplier')::numeric,(a->>'exitProbability')::numeric,(a->>'randomRoll')::numeric,(a->>'exited')::boolean,a->'components');
 end loop;
 -- Apply chronological transaction audit, including release/signing pairs and exchange legs.
 for tx in select value from jsonb_array_elements(calc->'transactions') loop
  pid:=(tx->>'playerId')::uuid;actual:=coalesce((mapped->>pid::text)::uuid,pid);new_team:=(tx->>'to')::uuid;
  update public.player_team_history set ended_at=(tx->>'day')::date::timestamptz where player_id=actual and ended_at is null;
  insert into public.player_team_history(player_id,team_id,season_id,transaction_type,effective_at,notes) values(actual,new_team,next_id,tx->>'kind',(tx->>'day')::date::timestamptz,tx::text);
 end loop;
 -- Register the exact prepared rosters with generated IDs mapped to canonical identities.
 for t in select value from jsonb_array_elements(calc->'rosters') loop
  select jsonb_agg(jsonb_set(e.value,'{id}',to_jsonb(coalesce(mapped->>(e.value->>'id'),e.value->>'id'))) order by e.n) into payload from jsonb_array_elements(t->'matchTeam'->'players') with ordinality e(value,n);
  insert into public.team_season_rosters(season_id,team_id,coach_id,transition_plan_id,match_team) values(next_id,(t->>'teamId')::uuid,(t->>'coachId')::uuid,p_plan,jsonb_set(t->'matchTeam','{players}',payload));
 end loop;
 if (select count(*) from public.team_season_rosters where season_id=next_id)<>18 or (select count(*) from public.players where status='active' and player_database_key=inp->>'poolKey' and current_team_id is not null)<>630 then raise exception 'Starting roster completeness check failed';end if;
 if exists(select 1 from public.team_season_rosters z cross join lateral jsonb_array_elements(z.match_team->'players') e left join public.players a on a.id=(e.value->>'id')::uuid where z.season_id=next_id and (a.current_team_id is distinct from z.team_id or a.status is distinct from 'active')) then raise exception 'Roster membership mismatch';end if;
 update public.seasons set status='complete',updated_at=now() where id=old_id;
 update public.league_state set current_season_id=next_id,updated_at=now() where competition_category=inp->>'category';
 receipt:=jsonb_build_object('planId',p_plan,'seasonId',next_id,'developmentRunId',run_id,'entryWindowId',entry_id,'generatedPlayerIds',mapped,'summary',calc->'summary');
 insert into private.season_transition_registrations values(p_plan,next_id,receipt,p_actor,now());
 return receipt;
end $$;
revoke all on function public.season_transition_register_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.season_transition_register_v1(uuid,uuid) to service_role;

