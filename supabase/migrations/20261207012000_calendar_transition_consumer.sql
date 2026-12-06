-- A season-level receipt links to the already executed calendar assessment.
alter table public.development_runs add column calendar_assessment_month date,
 add constraint development_run_calendar_fk foreign key(player_database_key,calendar_assessment_month)
 references private.population_calendar_receipts(player_database_key,assessment_month),
 add constraint development_run_calendar_month_check check(calendar_assessment_month is null or calendar_assessment_month=assessment_month);

-- Preserve the existing canonical source and reconstruct pre-checkpoint ratings
-- so a saved pre-month recruitment preview remains comparable after execution.
alter function public.season_transition_source_v1(uuid,uuid) rename to season_transition_source_legacy_v1;
create function public.season_transition_source_v1(p_actor uuid,p_plan uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare inp jsonb; month_at date; pool text; modified jsonb;
begin
 inp:=public.season_transition_source_legacy_v1(p_actor,p_plan);
 pool:=inp->>'poolKey';month_at:=(inp->>'nextStart')::date;
 if not exists(select 1 from private.population_development_schedule s where s.player_database_key=pool and s.enabled) then return inp;end if;
 if exists(select 1 from private.population_calendar_receipts r where r.player_database_key=pool and r.assessment_month=month_at) then
  select jsonb_agg(q.value||jsonb_build_object('ratings',h.baseline->'ratings','profile',h.baseline->'profile','peakOverall',
    greatest((h.baseline->>'overall')::numeric,coalesce((select max(ps.overall_rating) from public.player_season_snapshots ps where ps.player_id=h.player_id),0))) order by q.n)
  into modified from jsonb_array_elements(inp->'players') with ordinality q(value,n)
  join private.population_calendar_players h on h.player_id=(q.value->>'id')::uuid and h.player_database_key=pool and h.assessment_month=month_at;
  if jsonb_array_length(modified) is distinct from jsonb_array_length(inp->'players') then raise exception 'Checkpoint membership changed';end if;
  inp:=jsonb_set(inp,'{players}',modified);
 end if;
 return inp||jsonb_build_object('calendarDevelopment',true);
end $$;
revoke all on function public.season_transition_source_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.season_transition_source_v1(uuid,uuid) to service_role;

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
 if exists(select 1 from private.population_development_schedule s where s.player_database_key=inp->>'poolKey' and s.enabled) and not coalesce((inp->>'calendarDevelopment')::boolean,false) then raise exception 'Calendar-aware transition preview required';end if;
 if not exists(select 1 from private.season_transition_release_gate where pool_key=inp->>'poolKey' and enabled and ((inp->>'founding')::boolean or ordinary_enabled)) then raise exception 'Season registration is not released';end if;
 -- Serialize current player and name writes while verifying the exact saved canonical input.
 lock table public.players,public.player_ratings_current,public.league_state in share row exclusive mode;
 if public.season_transition_source_v1(p_actor,p_plan)<>inp then raise exception 'Canonical source changed; review required' using errcode='40001';end if;
 select current_season_id,active_generator_version_id into old_id,gen from public.league_state where competition_category=inp->>'category' for update;
 old_date:=(inp->>'outgoingMonth'||'-01')::date;next_date:=(inp->>'nextStart')::date;
 if exists(select 1 from public.seasons where competition_category=inp->>'category' and starts_on=next_date) then raise exception 'Incoming season already exists; reconcile before registration';end if;
 insert into public.seasons(season_number,season_year,season_month,starts_on,ends_on,label,status,competition_category)
 select season_number+1,extract(year from next_date)::int,extract(month from next_date)::int,next_date,(next_date+interval '1 month - 1 day')::date,'Season '||(season_number+1)||' — '||to_char(next_date,'FMMonth YYYY'),'setup',competition_category from public.seasons where id=old_id returning id into next_id;
 if coalesce((inp->>'calendarDevelopment')::boolean,false) then
  if not exists(select 1 from private.population_calendar_receipts where player_database_key=inp->>'poolKey' and assessment_month=next_date) then raise exception 'Calendar development checkpoint required before registration';end if;
  if exists(select 1 from jsonb_array_elements(calc->'players') q
   left join private.population_calendar_players h on h.player_id=(q.value->>'id')::uuid and h.assessment_month=next_date and h.player_database_key=inp->>'poolKey'
   where not (q.value?'generated') and (h.player_id is null or h.outcome->'ratings' is distinct from q.value->'ratings' or h.outcome->'roleRatings' is distinct from q.value->'roleRatings')) then raise exception 'Saved preview differs from completed checkpoint';end if;
  -- Do not register a historical preview if any checkpointed rating drifted.
  if exists(select 1 from private.population_calendar_players h join public.player_ratings_current ratings on ratings.player_id=h.player_id
   where h.player_database_key=inp->>'poolKey' and h.assessment_month=next_date
   and (to_jsonb(ratings)-array['player_id','updated_at']) is distinct from
       (to_jsonb(jsonb_populate_record(null::public.player_ratings_current,private.transition_snake_v1((h.outcome->'ratings')||(h.outcome->'roleRatings'))))-array['player_id','updated_at'])) then raise exception 'Checkpoint ratings changed after assessment';end if;
  end if;
 insert into public.development_runs(from_season_id,to_season_id,model_version,seed,status,summary,created_by,completed_at,competition_category,player_database_key,calendar_assessment_month) values(old_id,next_id,'1.1.0',case when coalesce((inp->>'calendarDevelopment')::boolean,false) then 'century-population-development-v1:'||(inp->>'poolKey')||':'||next_date::text else inp->>'seed' end,'completed',calc->'summary',p_actor,now(),inp->>'category',inp->>'poolKey',case when coalesce((inp->>'calendarDevelopment')::boolean,false) then next_date end) returning id into run_id;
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
  if not coalesce((inp->>'calendarDevelopment')::boolean,false) or p?'generated' then
   execute 'update public.player_ratings_current set ('||columns||')=('||vals||'),updated_at=now() where player_id=$2' using x,actual;
  end if;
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
