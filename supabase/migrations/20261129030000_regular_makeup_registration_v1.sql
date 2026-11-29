-- Append-only effective kickoff revisions. The original schedule and every old pin remain untouched.
create table private.regular_makeup_revisions_v1 (
 fixture_id uuid primary key references public.competition_fixtures(id) deferrable initially deferred,
 source_fixture_id uuid not null unique references private.official_fixture_metadata(fixture_id),
 plan_id uuid not null references private.season_management_plans(id),
 old_kickoff timestamptz not null,new_kickoff timestamptz not null check(new_kickoff>old_kickoff),
 actor_id uuid not null references public.app_users(user_id),
 evidence text not null check(length(trim(evidence)) between 10 and 1000),
 recorded_at timestamptz not null default now()
);
alter table private.regular_makeup_revisions_v1 enable row level security;
revoke all on private.regular_makeup_revisions_v1 from public,anon,authenticated,service_role;
grant select,insert on private.regular_makeup_revisions_v1 to service_role;
create trigger regular_makeup_immutable before update or delete on private.regular_makeup_revisions_v1 for each row execute function private.competition_immutable_v1();

-- A correction of an already-rescheduled game inherits that game's effective kickoff.
create or replace function private.v2_slot_v1(p_fixture uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 with recursive chain(fixture_id,source_fixture_id,depth) as (
  select fixture_id,source_fixture_id,0 from private.official_fixture_metadata where fixture_id=p_fixture
  union all select m.fixture_id,m.source_fixture_id,c.depth+1 from chain c join private.official_fixture_metadata m on m.fixture_id=c.source_fixture_id
 ), revised as (
  select r.new_kickoff from chain c join private.regular_makeup_revisions_v1 r on r.fixture_id=c.fixture_id order by c.depth limit 1
 )
 select case when (select new_kickoff from revised) is null then x.value
 else jsonb_set(x.value,'{startsAt}',to_jsonb(to_char((select new_kickoff from revised) at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'))) end
 from private.official_fixture_metadata m join private.season_management_plans p on p.id=m.competition_id cross join lateral jsonb_array_elements(p.plan->'slots') x
 where m.fixture_id=p_fixture and x.value->>'id'=private.v2_root_v1(p_fixture)::text
$$;

-- Commissioner approval is bound to the declaration clearance, the venue and a concrete date.
create function public.register_regular_makeup_v1(p_actor uuid,p_plan uuid,p_fixture uuid,p_kickoff timestamptz,p_evidence text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare control private.regular_v2_control; meta private.official_fixture_metadata; existing private.regular_makeup_revisions_v1;
 p private.season_management_plans; f public.competition_fixtures; old_slot jsonb; root uuid; replacement uuid;
 old_at timestamptz; candidate_day date; other_day date; other_at timestamptz; old_order timestamptz;
 item jsonb; leaf uuid; other_root uuid; other_slot jsonb; tz text; candidate_clock time; gap int; held_event bigint;
begin
 perform private.require_match_commissioner_v1(p_actor);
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
 candidate_day:=(p_kickoff at time zone tz)::date;candidate_clock:=(p_kickoff at time zone tz)::time;
 if p_kickoff<=old_at or p_kickoff<=private.regular_v2_now_v1() or to_char(candidate_day,'YYYY-MM')<>p.season_month then raise exception 'Makeup must be later than the original kickoff and future within the same season';end if;
 if not ((extract(dow from candidate_day)<>0 and candidate_clock='19:00'::time) or (extract(dow from candidate_day)=6 and candidate_clock='14:00'::time) or (extract(dow from candidate_day)=0 and candidate_clock=case when old_slot->>'stageId'='Championship' then '18:00'::time else '14:00'::time end)) then raise exception 'Use approved makeup kickoff hours';end if;
 select (x.value->>'startsAt')::timestamptz into old_order from jsonb_array_elements(p.plan->'slots') x where x.value->>'id'=root::text;
 for item in select value from jsonb_array_elements(p.plan->'slots') loop
  other_root:=(item->>'id')::uuid;
  if other_root=root or not (item->>'homeTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId') or item->>'awayTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId')) then continue;end if;
  if (item->>'conditional')::boolean and private.v2_series_state_v1(p_plan)='sweep' then continue;end if;
  select m.fixture_id into leaf from private.official_fixture_metadata m where m.competition_id=p_plan and private.v2_root_v1(m.fixture_id)=other_root and not exists(select 1 from private.official_fixture_metadata x where x.source_fixture_id=m.fixture_id);
  other_slot:=coalesce(private.v2_slot_v1(leaf),item);other_at:=(other_slot->>'startsAt')::timestamptz;other_day:=(other_at at time zone tz)::date;
  if ((item->>'startsAt')::timestamptz<old_order and p_kickoff<=other_at) or ((item->>'startsAt')::timestamptz>old_order and p_kickoff>=other_at) then raise exception 'Makeup would change participating club match sequence';end if;
  gap:=candidate_day-other_day;
  if gap=0 or (gap=2 and extract(dow from other_day) in (0,3)) or (gap=-2 and extract(dow from candidate_day) in (0,3)) then raise exception 'Makeup violates approved club turnaround';end if;
  if date_trunc('week',candidate_day::timestamp)=date_trunc('week',other_day::timestamp)
   and item->>'homeTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId')
   and item->>'awayTeamId' in (old_slot->>'homeTeamId',old_slot->>'awayTeamId') then raise exception 'Return fixture must be in a different week';end if;
 end loop;
 -- If another active competition shares the pool, a simple single-season adjustment is insufficient.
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

create or replace function private.v2_history_v1(p_fixture uuid,p_cutoff timestamptz) returns jsonb language sql stable security invoker set search_path='' as $$
 with recursive scope as (select m.stream_id,f->>'historyScopeId' pool from private.official_fixture_metadata m cross join lateral private.v2_fixture_v1(p_fixture) f where m.fixture_id=p_fixture),
 roots as (select m.fixture_id,m.fixture_id root_id,m.competition_id from private.official_fixture_metadata m join scope s on s.stream_id=m.stream_id where m.source_fixture_id is null
 union all select child.fixture_id,r.root_id,child.competition_id from roots r join private.official_fixture_metadata child on child.source_fixture_id=r.fixture_id),
 rows as (select r.fixture_id,d.accepted_event_id,a.accepted_at,e.payload accepted_event,ve.payload void_event,
 coalesce((private.v2_slot_v1(r.fixture_id)->>'startsAt')::timestamptz,(il.value->>'startsAt')::timestamptz) kickoff,
 pr.result,scope.pool
 from roots r join public.competitions c on c.id=r.competition_id cross join scope
 join public.official_result_dispositions d on d.fixture_id=r.fixture_id
 join public.match_results a on a.fixture_id=r.fixture_id join public.match_proposals pr on pr.id=a.proposal_id
 join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id
 left join private.competition_operation_events_candidate ve on ve.stream_id=d.stream_id and ve.id=d.voided_by
 left join private.season_management_plans p on p.id=c.id
 left join lateral (select value from jsonb_array_elements(p.plan->'slots') x where x.value->>'id'=r.root_id::text) sl on true
 left join lateral (select value from jsonb_array_elements(private.inaugural_template_v1()->'slots') x where private.inaugural_fixture_id_v1(c.id,x.value->>'code')=r.root_id and c.definition->'formatDecision'->>'id'='inaugural-18-double-elimination-v1') il on true
 where c.classification='competitive' and (c.definition->'formatDecision'->>'id'='inaugural-18-double-elimination-v1' or (c.definition->>'historyScopeId'=scope.pool and (c.definition->>'countsForForm')::boolean)))
 select coalesce(jsonb_agg(jsonb_build_object('resultId',accepted_event_id,'fixtureId',fixture_id,'historyScopeId',pool,'status','accepted','countsForForm',true,'kickoffAt',kickoff,'acceptedAt',accepted_at,'teamIds',jsonb_build_array(result->'input'->'teams'->0->>'id',result->'input'->'teams'->1->>'id'),'winnerTeamId',result->'input'->'teams'->((result->>'winner')::int)->>'id') order by kickoff,accepted_event_id),'[]')
 from rows where accepted_at<=p_cutoff and (void_event is null or (void_event->>'at')::timestamptz>p_cutoff) and kickoff<p_cutoff
$$;

create or replace function public.v2_fixture_context_v1(p_actor uuid,p_fixture uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; m private.official_fixture_metadata; s private.competition_operation_streams_candidate; w private.official_v2_weather_pins; pin private.official_v2_condition_pins; i private.official_fixture_inputs; cutoff timestamptz; inherited private.official_v2_weather_pins; root uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into s from private.competition_operation_streams_candidate where id=m.stream_id for share;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;select * into pin from private.official_v2_condition_pins where fixture_id=p_fixture;select * into i from private.official_fixture_inputs where fixture_id=p_fixture;
 root:=private.v2_root_v1(p_fixture);
 if root<>p_fixture then
  with recursive ancestors(id,depth) as (
   select fm.source_fixture_id,1 from private.official_fixture_metadata fm where fm.fixture_id=p_fixture and fm.source_fixture_id is not null
   union all select fm.source_fixture_id,a.depth+1 from ancestors a join private.official_fixture_metadata fm on fm.fixture_id=a.id where fm.source_fixture_id is not null
  ) select wp.* into inherited from ancestors a join private.official_v2_weather_pins wp on wp.fixture_id=a.id
   where (private.v2_slot_v1(a.id)->>'startsAt')::timestamptz=(f->>'kickoffAt')::timestamptz order by a.depth limit 1;
 end if;
 cutoff:=least(now(),(f->>'kickoffAt')::timestamptz);
 return jsonb_build_object('fixture',f,'rootId',root,'inheritedWeather',case when inherited.fixture_id is not null then jsonb_build_object('payload',inherited.payload,'sha256',inherited.sha256) end,'revision',s.revision,'head',s.head_sha256,'historyAsOf',cutoff,'history',private.v2_history_v1(p_fixture,cutoff),
 'weather',case when w.fixture_id is not null then jsonb_build_object('payload',w.payload,'sha256',w.sha256) end,
 'pin',case when pin.fixture_id is not null then jsonb_build_object('payload',pin.payload,'sha256',pin.sha256,'inputSHA256',i.input_sha256) end);
end $$;


create or replace function public.v2_pin_official_input_v1(p_actor uuid,p_fixture uuid,p_revision integer,p_head text,p_payload text,p_sha text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; m private.official_fixture_metadata; c public.competitions; s private.competition_operation_streams_candidate; w private.official_v2_weather_pins; pin private.official_v2_condition_pins; i private.official_fixture_inputs; body jsonb; input jsonb; base jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);perform private.require_v2_release_v1((f->>'competitionId')::uuid);
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into s from private.competition_operation_streams_candidate where id=m.stream_id for update;
 select * into pin from private.official_v2_condition_pins where fixture_id=p_fixture;
 select * into i from private.official_fixture_inputs where fixture_id=p_fixture;
 if pin.fixture_id is not null then return jsonb_build_object('payload',pin.payload,'sha256',pin.sha256,'input',i.match_input,'inputSHA256',i.input_sha256);end if;
 if i.fixture_id is not null then raise exception 'Existing fixture input lacks v2 evidence';end if;
 if s.revision<>p_revision or s.head_sha256<>p_head then raise exception 'Stale category journal revision/head' using errcode='40001';end if;
 select * into c from public.competitions where id=m.competition_id;
 if (private.v2_slot_v1(p_fixture)->>'conditional')::boolean and private.v2_series_state_v1(c.id)<>'split' then raise exception 'Championship correction requires commissioner review before third match';end if;
 if c.status<>'active' or now()<(f->>'kickoffAt')::timestamptz then raise exception 'Active v2 fixture kickoff required';end if;
 if m.replaces_result_id is null and exists(select 1 from private.official_fixture_metadata old
 cross join lateral private.v2_slot_v1(old.fixture_id) x
 where old.competition_id=c.id and private.v2_root_v1(old.fixture_id)<>private.v2_root_v1(p_fixture)
 and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=old.fixture_id)
 and (x->>'startsAt')::timestamptz<(f->>'kickoffAt')::timestamptz
 and ((f->'teamIds') ? (x->>'homeTeamId') or (f->'teamIds') ? (x->>'awayTeamId'))
 and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=old.fixture_id and d.voided_by is null))
 then raise exception 'An earlier match for a participating club remains unaccepted; commissioner review required';end if;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 select match_input into base from public.competition_fixtures where id=p_fixture;
 body:=p_payload::jsonb;input:=body->'input';
 if w.fixture_id is null or body->'fixture' is distinct from f or body->>'policy' is distinct from 'century-match-conditions-v1' or body->>'engineSourceSHA256' is distinct from c.definition->>'engineSourceSHA256'
 or (body->>'historyAsOf')::timestamptz is distinct from (f->>'kickoffAt')::timestamptz or body->'weather'->'raw' is distinct from w.payload::jsonb->'weather'->'raw'
 or (body->>'journalRevision')::int is distinct from p_revision or body->>'journalHead' is distinct from p_head or coalesce(length(body->>'historySHA256'),0)<>64
 or exists(select 1 from private.official_fixture_metadata where source_fixture_id=p_fixture)
 or input->'availability'->>'replacesResultId' is distinct from m.replaces_result_id::text
 or input-array['availability','lab','weather','halftime'] is distinct from base or input->'availability'->>'matchDate' is distinct from m.match_date::text or input->'halftime'->'sides' is distinct from '["policy","policy"]'::jsonb then raise exception 'V2 input differs from canonical fixture or weather evidence';end if;
 insert into private.official_v2_condition_pins(fixture_id,payload,sha256) values(p_fixture,p_payload,p_sha) returning * into pin;
 insert into private.official_fixture_inputs(fixture_id,match_input,input_sha256,pinned_by) values(p_fixture,input,encode(sha256(convert_to(input::text,'UTF8')),'hex'),p_actor) returning * into i;
 return jsonb_build_object('payload',pin.payload,'sha256',pin.sha256,'input',i.match_input,'inputSHA256',i.input_sha256);
end $$;

create or replace function public.regular_emergency_hold_v1(p_actor uuid,p_plan uuid,p_fixture uuid,p_held boolean,p_evidence text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare root uuid; c private.regular_v2_control; m private.official_fixture_metadata; kickoff timestamptz;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if p_held is null or coalesce(length(trim(p_evidence)),0) not between 10 and 2000 then raise exception 'Declaration or decision evidence required';end if;
 select * into c from private.regular_v2_control where plan_id=p_plan for update;
 if not found then raise exception 'Regular-season runner not configured';end if;
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture and competition_id=p_plan;
 if not found or exists(select 1 from private.official_fixture_metadata where source_fixture_id=p_fixture) then raise exception 'Current official regular-season fixture required';end if;
 perform 1 from private.competition_operation_streams_candidate where id=c.stream_id for update;
 root:=private.v2_root_v1(p_fixture);kickoff:=(private.v2_slot_v1(p_fixture)->>'startsAt')::timestamptz;
 if exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=root and d.voided_by is null) then raise exception 'Accepted fixture cannot be suspended';end if;
 if private.regular_emergency_held_v1(p_fixture)=p_held then return jsonb_build_object('held',p_held,'added',false);end if;
 if not p_held and private.regular_v2_now_v1()>=kickoff then raise exception 'Original kickoff passed: approved makeup or other disposition required; hold remains active';end if;
 insert into private.regular_emergency_events_v1(plan_id,root_fixture_id,actor_id,held,evidence) values(p_plan,root,p_actor,p_held,p_evidence);
 if p_held then
  update private.regular_v2_jobs set status='blocked',last_code='declared_emergency',updated_at=private.regular_v2_now_v1() where plan_id=p_plan and private.v2_root_v1(fixture_id)=root and status in ('queued','retry','running','failed','blocked');
  if c.active_job is not null and exists(select 1 from private.regular_v2_jobs where id=c.active_job and private.v2_root_v1(fixture_id)=root) then
   update private.regular_v2_control set active_job=null,lease_id=null,lease_until=null where plan_id=p_plan;
  end if;
 else
  update private.regular_v2_jobs set status='queued',last_code='emergency_cleared',next_attempt_at=greatest(due_at,private.regular_v2_now_v1()),updated_at=private.regular_v2_now_v1() where plan_id=p_plan and private.v2_root_v1(fixture_id)=root and status='blocked' and last_code='declared_emergency';
 end if;
 return jsonb_build_object('held',p_held,'added',true);
end $$;
