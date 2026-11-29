-- League Rules 1.2 §7.2. No sporting data, release gates, or inaugural runner changed.
create function private.fixture_rest_ok_v2(a timestamptz,b timestamptz) returns boolean
language sql immutable strict security invoker set search_path='' as $$
 select abs(extract(epoch from a-b)) >= 216000;
$$;
revoke all on function private.fixture_rest_ok_v2(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function private.fixture_rest_ok_v2(timestamptz,timestamptz) to service_role;

-- Check registered regular fixtures (including effective makeup dates) and exact
-- dated inaugural runner fixtures, not provisional or superseded jobs.
create function private.assert_external_fixture_rest_v2(p_plan uuid,p_slots jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
 if exists (
  with candidate as (select value s from jsonb_array_elements(p_slots)),
  others as (
   select coalesce(private.v2_slot_v1(leaf.fixture_id),x.value) s
   from private.season_management_plans p join public.competitions c on c.id=p.id
   cross join lateral jsonb_array_elements(p.plan->'slots') x
   left join lateral (
    select m.fixture_id from private.official_fixture_metadata m
    where m.competition_id=p.id and private.v2_root_v1(m.fixture_id)=(x.value->>'id')::uuid
    and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=m.fixture_id)
    limit 1
   ) leaf on true
   where p.id<>p_plan and c.status in ('active','complete')
   and not (coalesce((x.value->>'conditional')::boolean,false) and private.v2_series_state_v1(p.id)='sweep')
   union all
   select jsonb_build_object('homeTeamId',f.match_input->'teams'->0->>'id','awayTeamId',f.match_input->'teams'->1->>'id','startsAt',j.scheduled_for)
   from private.scheduled_official_jobs j join public.competition_fixtures f on f.id=j.fixture_id
   where j.competition_id<>p_plan and j.status<>'superseded'
  )
  select 1 from candidate a cross join others b
  where (a.s->>'homeTeamId' in (b.s->>'homeTeamId',b.s->>'awayTeamId') or a.s->>'awayTeamId' in (b.s->>'homeTeamId',b.s->>'awayTeamId'))
  and not private.fixture_rest_ok_v2((a.s->>'startsAt')::timestamptz,(b.s->>'startsAt')::timestamptz)
 ) then raise exception 'Minimum 60-hour fixture turnaround conflicts with another registered competition';end if;
end $$;
revoke all on function private.assert_external_fixture_rest_v2(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.assert_external_fixture_rest_v2(uuid,jsonb) to service_role;

create function private.assert_plan_fixture_rest_v2(p_plan uuid,p_slots jsonb) returns void
language plpgsql security invoker set search_path='' as $$
begin
 perform pg_advisory_xact_lock(hashtext('century-fixture-calendar-v2'));
 if exists(select 1 from jsonb_array_elements(p_slots) x where x.value->>'startsAt' is null or not isfinite((x.value->>'startsAt')::timestamptz)) then raise exception 'Invalid kickoff timestamp';end if;
 if exists(
  with teams as (select x.value->>'homeTeamId' team,(x.value->>'startsAt')::timestamptz t from jsonb_array_elements(p_slots) x
    union all select x.value->>'awayTeamId',(x.value->>'startsAt')::timestamptz from jsonb_array_elements(p_slots) x),
  gaps as (select t,lag(t) over(partition by team order by t) prev from teams)
  select 1 from gaps where not private.fixture_rest_ok_v2(t,prev)
 ) then raise exception 'Minimum 60-hour fixture turnaround violated';end if;
 perform private.assert_external_fixture_rest_v2(p_plan,p_slots);
end $$;
revoke all on function private.assert_plan_fixture_rest_v2(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.assert_plan_fixture_rest_v2(uuid,jsonb) to service_role;
create function private.validate_new_season_calendar_v2() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.policy_id='century-league-divisional' then perform private.assert_plan_fixture_rest_v2(new.id,new.plan->'slots');
 else perform pg_advisory_xact_lock(hashtext('century-fixture-calendar-v2'));perform private.assert_external_fixture_rest_v2(new.id,new.plan->'slots');end if;
 return new;
end $$;
revoke all on function private.validate_new_season_calendar_v2() from public,anon,authenticated;
grant execute on function private.validate_new_season_calendar_v2() to service_role;
create trigger century_fixture_rest_v2 before insert on private.season_management_plans
for each row execute function private.validate_new_season_calendar_v2();

-- Recheck saved draft at competition registration (a competing plan may have
-- been activated after draft creation). This does not touch existing records.
create function private.validate_registered_season_calendar_v2() returns trigger language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans;
begin
 if tg_op='INSERT' or (new.status='active' and old.status='draft') then
  select * into p from private.season_management_plans where id=new.id;
  if found then
   if p.policy_id='century-league-divisional' then perform private.assert_plan_fixture_rest_v2(p.id,p.plan->'slots');
   else perform pg_advisory_xact_lock(hashtext('century-fixture-calendar-v2'));perform private.assert_external_fixture_rest_v2(p.id,p.plan->'slots');end if;
  end if;
 end if;
 return new;
end $$;
revoke all on function private.validate_registered_season_calendar_v2() from public,anon,authenticated;
grant execute on function private.validate_registered_season_calendar_v2() to service_role;
create trigger century_registered_fixture_rest_v2 before insert or update of status on public.competitions
for each row execute function private.validate_registered_season_calendar_v2();

create or replace function public.save_season_plan_v1(p_actor uuid,p_plan jsonb,p_source jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; policy jsonb; venues jsonb; s jsonb; source jsonb; expected jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 select * into p from private.season_management_plans where id=(p_plan->>'id')::uuid;
 if found then if p.plan<>p_plan or p.opening_source<>p_source then raise exception 'Conflicting immutable season draft'; end if;return jsonb_build_object('id',p.id,'added',false); end if;
 select f.policy into policy from private.season_format_versions f where f.policy_id=p_plan->'policy'->>'id' and f.version=(p_plan->'policy'->>'version')::int;
 if policy is null or policy<>p_plan->'policy' then raise exception 'Unknown or altered versioned policy'; end if;
 if policy->>'id'='century-league-divisional' and (coalesce(p_plan->'calendarPolicy'->>'id','') not in ('century-three-week-calendar','century-explicit-calendar') or p_plan->'calendarPolicy'->>'version' is distinct from '1') then raise exception 'Approved divisional calendar policy required';end if;
 if p_source->>'kind' in ('inaugural','previous-season') then
  source:=public.season_opening_source_v1(p_actor,p_source->>'kind',(p_source->>'id')::uuid);
  if source<>p_source or p_plan->>'category'<>source->>'category' then raise exception 'Opening source changed; refresh' using errcode='40001';end if;
  if source->>'kind'='inaugural' then
   if p_plan->>'month'<>'2026-12' or p_plan->>'leagueKey'<>'century-league-men' or p_plan->>'playerPoolKey'<>'century-men' then raise exception 'Inaugural allocations belong to the December founding league'; end if;
   expected:=source->'divisions';expected:=jsonb_set(expected,'{Championship}',jsonb_build_array(source->>'champion',(select value from jsonb_array_elements_text(expected->'Championship') where value<>source->>'champion')));
   if p_plan->'membership'<>expected then raise exception 'Membership differs from finalized inaugural allocation'; end if;
  else
   if p_plan->'membership'<>source->'membership' or p_plan->>'leagueKey'<>source->>'leagueKey' or p_plan->>'playerPoolKey'<>source->>'playerPoolKey' or p_plan->'policy'->>'id'<>source->>'policyId' or ((p_plan->>'month')||'-01')::date<>(((source->>'month')||'-01')::date+interval '1 month')::date then raise exception 'Next-season membership or scope mismatch'; end if;
  end if;
 elsif p_source->>'kind'='explicit' and policy->>'id'<>'century-league-divisional' then
  if p_source->'membership'<>p_plan->'membership' then raise exception 'Explicit opening allocation mismatch';end if;
 else raise exception 'Century divisional seasons require a finalized predecessor';end if;
 venues:=public.season_plan_venues_v1(p_actor,p_plan->>'category',p_plan->>'timeZone',p_plan->'slots');
 for s in select value from jsonb_array_elements(p_plan->'slots') loop
  if s->'venue' is distinct from venues->(s->>'id') then raise exception 'Dated venue changed; refresh' using errcode='40001';end if;
  if p_source->>'kind'='inaugural' and (((s->>'startsAt')::timestamptz at time zone (p_plan->>'timeZone'))::date not between (p_source->'window'->>'startsOn')::date and (p_source->'window'->>'endsOn')::date) then raise exception 'Fixture outside reserved December window'; end if;
 end loop;
 insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values((p_plan->>'id')::uuid,p_plan->>'leagueKey',p_plan->>'playerPoolKey',p_plan->>'category',p_plan->>'month',policy->>'id',(policy->>'version')::int,p_plan,p_source,p_actor) on conflict(id) do nothing;
 if not found then select * into p from private.season_management_plans where id=(p_plan->>'id')::uuid; if p.plan<>p_plan or p.opening_source<>p_source then raise exception 'Conflicting immutable season draft';end if;return jsonb_build_object('id',p.id,'added',false);end if;
 return jsonb_build_object('id',p_plan->>'id','added',true);
end $$;


create or replace function public.register_regular_makeup_v1(p_actor uuid,p_plan uuid,p_fixture uuid,p_kickoff timestamptz,p_evidence text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare control private.regular_v2_control; meta private.official_fixture_metadata; existing private.regular_makeup_revisions_v1;
 p private.season_management_plans; f public.competition_fixtures; old_slot jsonb; root uuid; replacement uuid;
 old_at timestamptz; candidate_day date; other_day date; other_at timestamptz; old_order timestamptz;
 item jsonb; leaf uuid; other_root uuid; other_slot jsonb; tz text;  held_event bigint;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform pg_advisory_xact_lock(hashtext('century-fixture-calendar-v2'));
 if p_kickoff is null or not isfinite(p_kickoff) or coalesce(length(trim(p_evidence)),0) not between 10 and 1000 then raise exception 'Specific makeup date and decision evidence required'; end if;
 select * into control from private.regular_v2_control where plan_id=p_plan for update;
 if not found then raise exception 'Regular-season runner not configured';end if;
 perform 1 from private.competition_operation_streams_candidate where id=control.stream_id for update;
 select * into meta from private.official_fixture_metadata where fixture_id=p_fixture and competition_id=p_plan;
 if not found then raise exception 'Official regular-season fixture required';end if;
 select * into existing from private.regular_makeup_revisions_v1 where source_fixture_id=p_fixture;
 if found then
  if existing.new_kickoff=p_kickoff and existing.evidence=p_evidence and existing.actor_id=p_actor then return jsonb_build_object('fixtureId',existing.fixture_id,'added',false,'kickoffAt',existing.new_kickoff);end if;
  raise exception 'Conflicting makeup retry; refresh';
 end if;
 perform private.require_v2_release_v1(p_plan);
 if not exists(select 1 from public.competitions where id=p_plan and status='active') then raise exception 'Active regular competition required';end if;
 if exists(select 1 from private.official_fixture_metadata where source_fixture_id=p_fixture) then raise exception 'Only the current fixture can be rescheduled';end if;
 if not private.regular_emergency_held_v1(p_fixture) then raise exception 'Declared emergency hold required';end if;
 root:=private.v2_root_v1(p_fixture);
 if exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=root)
 or exists(select 1 from private.official_v2_condition_pins where fixture_id=p_fixture)
 or exists(select 1 from private.competition_operation_proposals_candidate where fixture_id=p_fixture::text) then
  raise exception 'A played, pinned, or proposed match requires separate commissioner disposition';
 end if;
 select * into p from private.season_management_plans where id=p_plan;
 select * into f from public.competition_fixtures where id=p_fixture;
 old_slot:=private.v2_slot_v1(p_fixture);old_at:=(old_slot->>'startsAt')::timestamptz;tz:=p.plan->>'timeZone';
 candidate_day:=(p_kickoff at time zone tz)::date;
 if p_kickoff<=old_at or p_kickoff<=private.regular_v2_now_v1() or to_char(candidate_day,'YYYY-MM')<>p.season_month then raise exception 'Makeup must be later than the original kickoff and future within the same season';end if;
 select (x.value->>'startsAt')::timestamptz into old_order from jsonb_array_elements(p.plan->'slots') x where x.value->>'id'=root::text;
 for item in select value from jsonb_array_elements(p.plan->'slots') loop
  other_root:=(item->>'id')::uuid;
  if other_root=root or not (item->>'homeTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId') or item->>'awayTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId')) then continue;end if;
  if (item->>'conditional')::boolean and private.v2_series_state_v1(p_plan)='sweep' then continue;end if;
  select m.fixture_id into leaf from private.official_fixture_metadata m where m.competition_id=p_plan and private.v2_root_v1(m.fixture_id)=other_root and not exists(select 1 from private.official_fixture_metadata x where x.source_fixture_id=m.fixture_id);
  other_slot:=coalesce(private.v2_slot_v1(leaf),item);other_at:=(other_slot->>'startsAt')::timestamptz;other_day:=(other_at at time zone tz)::date;
  if ((item->>'startsAt')::timestamptz<old_order and p_kickoff<=other_at) or ((item->>'startsAt')::timestamptz>old_order and p_kickoff>=other_at) then raise exception 'Makeup would change participating club match sequence';end if;
  if not private.fixture_rest_ok_v2(p_kickoff,other_at) then raise exception 'Makeup violates minimum 60-hour club turnaround';end if;
  if date_trunc('week',candidate_day::timestamp)=date_trunc('week',other_day::timestamp)
   and item->>'homeTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId')
   and item->>'awayTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId') then raise exception 'Return fixture must be in a different week';end if;
 end loop;
 perform private.assert_external_fixture_rest_v2(p_plan,jsonb_build_array(jsonb_build_object('homeTeamId',old_slot->>'homeTeamId','awayTeamId',old_slot->>'awayTeamId','startsAt',p_kickoff)));
 -- Preserve the existing escalation for overlapping active player-pool operations.
 if exists(select 1 from public.competitions co join private.season_management_plans sp on sp.id=co.id where co.status='active' and co.id<>p_plan and sp.player_pool_key=p.player_pool_key) then raise exception 'Overlapping competition requires broader schedule review';end if;
 replacement:=md5(p_fixture::text||':makeup:'||extract(epoch from p_kickoff)::text)::uuid;
 insert into private.regular_makeup_revisions_v1 values(replacement,p_fixture,p_plan,old_at,p_kickoff,p_actor,p_evidence,now());
 perform private.insert_official_fixture_v1(p_plan,jsonb_build_object('id',replacement,'roundId',f.round_id,'matchDate',candidate_day,'teamIds',jsonb_build_array(old_slot->>'homeTeamId',old_slot->>'awayTeamId')),f.match_input->>'seed',p_fixture,null,p_evidence);
 insert into private.regular_emergency_events_v1(plan_id,root_fixture_id,actor_id,held,evidence) values(p_plan,root,p_actor,false,p_evidence) returning sequence into held_event;
 update private.regular_v2_jobs set status='superseded',last_code='makeup_registered',updated_at=private.regular_v2_now_v1() where fixture_id=p_fixture and status<>'superseded';
 if control.active_job is not null and exists(select 1 from private.regular_v2_jobs where id=control.active_job and fixture_id=p_fixture) then
  update private.regular_v2_control set active_job=null,lease_id=null,lease_until=null where plan_id=p_plan;
 end if;
 -- Materialize new independent jobs even when the runner is paused; do not enable or dispatch it.
 insert into private.regular_v2_jobs(plan_id,fixture_id,phase,due_at,kickoff_at,stage_id,round_number,command_id,next_attempt_at)
 select p_plan,replacement,k.phase,p_kickoff-case k.phase when 'weather' then interval '30 minutes' else interval '0' end,p_kickoff,
 old_slot->>'stageId',(old_slot->>'round')::int,md5(replacement::text||':regular-v2:'||k.phase)::uuid,p_kickoff-case k.phase when 'weather' then interval '30 minutes' else interval '0' end
 from (values('weather'),('match')) k(phase);
 insert into private.regular_v2_audit(plan_id,actor_id,action,detail) values(p_plan,p_actor,'makeup-registered',jsonb_build_object('sourceFixtureId',p_fixture,'replacementFixtureId',replacement,'rootFixtureId',root,'oldKickoff',old_at,'newKickoff',p_kickoff,'clearanceSequence',held_event,'reason',p_evidence));
 return jsonb_build_object('fixtureId',replacement,'added',true,'kickoffAt',p_kickoff);
end $$;
revoke all on function public.register_regular_makeup_v1(uuid,uuid,uuid,timestamptz,text) from public,anon,authenticated;
grant execute on function public.register_regular_makeup_v1(uuid,uuid,uuid,timestamptz,text) to service_role;

