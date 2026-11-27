-- Additive candidate workflow. Existing v1 tournament, source identifiers and scheduler unchanged.
create table private.official_v2_release (
 pool_key text primary key, enabled boolean not null default false,
 engine_source text not null check(engine_source='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7')
);
insert into private.official_v2_release values('century-men',false,'951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7');
create table private.official_v2_weather_archive (
 venue_id text not null,venue_version int not null,valid_at timestamptz not null,record jsonb not null,
 primary key(venue_id,venue_version,valid_at), foreign key(venue_id,venue_version) references public.venue_versions(venue_id,version),
 check(record->>'venueId'=venue_id and (record->>'venueVersion')::int=venue_version and (record->>'validAt')::timestamptz=valid_at)
);
create table private.official_v2_weather_pins (
 fixture_id uuid primary key references private.official_fixture_metadata(fixture_id),
 payload text not null,sha256 text not null check(sha256=encode(sha256(convert_to(payload,'UTF8')),'hex')),created_at timestamptz not null default now()
);
create table private.official_v2_condition_pins (
 fixture_id uuid primary key references private.official_fixture_metadata(fixture_id),
 payload text not null,sha256 text not null check(sha256=encode(sha256(convert_to(payload,'UTF8')),'hex')),created_at timestamptz not null default now()
);
do $$ declare t text;begin
 foreach t in array array['official_v2_release','official_v2_weather_archive','official_v2_weather_pins','official_v2_condition_pins'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on private.%I to service_role',t);
 if t<>'official_v2_release' then
 execute format('grant insert on private.%I to service_role',t);
 execute format('create trigger immutable before update or delete on private.%I for each row execute function private.competition_immutable_v1()',t);
 end if;
 end loop;
end $$;

create function private.v2_root_v1(p_fixture uuid) returns uuid language sql stable security invoker set search_path='' as $$
 with recursive chain as (select fixture_id,source_fixture_id from private.official_fixture_metadata where fixture_id=p_fixture union all select m.fixture_id,m.source_fixture_id from chain c join private.official_fixture_metadata m on m.fixture_id=c.source_fixture_id)
 select fixture_id from chain where source_fixture_id is null
$$;
create function private.v2_slot_v1(p_fixture uuid) returns jsonb language sql stable security invoker set search_path='' as $$
 select x.value from private.official_fixture_metadata m join private.season_management_plans p on p.id=m.competition_id cross join lateral jsonb_array_elements(p.plan->'slots') x where m.fixture_id=p_fixture and x.value->>'id'=private.v2_root_v1(p_fixture)::text
$$;
create function private.v2_fixture_v1(p_fixture uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare m private.official_fixture_metadata; c public.competitions; p private.season_management_plans; slot jsonb;
begin
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into c from public.competitions where id=m.competition_id;select * into p from private.season_management_plans where id=c.id;slot:=private.v2_slot_v1(p_fixture);
 if slot is null or c.definition->>'engineSourceSHA256' is distinct from '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7' then raise exception 'Unknown canonical v2 fixture';end if;
 return jsonb_build_object('id',p_fixture,'competitionId',c.id,'seasonId',c.season_id,'historyScopeId',p.player_pool_key,'purpose','official','weatherMethod','forecast','teamIds',jsonb_build_array(slot->>'homeTeamId',slot->>'awayTeamId'),'homeTeamId',slot->>'homeTeamId','kickoffAt',slot->>'startsAt','engineSourceSHA256',c.definition->>'engineSourceSHA256','venue',slot->'venue');
end $$;
create function private.require_v2_release_v1(p_plan uuid) returns void language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from private.season_management_plans p join private.official_v2_release g on g.pool_key=p.player_pool_key where p.id=p_plan and g.enabled and p.plan->'engineTarget'->>'sourceSHA256'=g.engine_source) then raise exception 'Official v2 release is not enabled';end if;
end $$;

-- No user-supplied fixtures, rosters, engine, seeds, or format overrides.
create function public.register_official_v2_season_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; r private.season_transition_registrations; g private.official_release_gates; c public.competitions; slot jsonb; definition jsonb; source jsonb; f jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform private.require_v2_release_v1(p_plan);
 select * into p from private.season_management_plans where id=p_plan;
 if p.policy_id<>'century-league-divisional' or p.player_pool_key<>'century-men' or p.category<>'men' then raise exception 'Unsupported regular-season scope';end if;
 perform pg_advisory_xact_lock(hashtext('century-official-create'),hashtext(p.category));
 select * into r from private.season_transition_registrations where plan_id=p_plan;
 if not found then raise exception 'Registered transition rosters required';end if;
 select * into c from public.competitions where id=p_plan;
 if found then
  if c.season_id<>r.next_season_id or c.definition->'formatDecision'->>'seasonPlanId' is distinct from p_plan::text or c.definition->>'engineSourceSHA256' is distinct from p.plan->'engineTarget'->>'sourceSHA256' then raise exception 'Conflicting competition registration';end if;
  return jsonb_build_object('id',c.id,'added',false,'revision',c.revision);
 end if;
 source:=public.season_opening_source_v1(p_actor,p.opening_source->>'kind',(p.opening_source->>'id')::uuid);
 if source<>p.opening_source then raise exception 'Predecessor changed; review required';end if;
 if (select count(*) from public.team_season_rosters where season_id=r.next_season_id and transition_plan_id=p_plan)<>18 then raise exception 'Complete registered rosters required';end if;
 perform private.require_official_ready_v1(p.category);
 select * into g from private.official_release_gates where category=p.category;
 if g.stream_id is null then raise exception 'Existing official availability journal required';end if;
 definition:=jsonb_build_object('id',p_plan,'name','Century League '||p.season_month,'seasonKey',p.season_month,'category',p.category,'classification','competitive','engineVersion','2.0.0-lab','engineSourceSHA256',p.plan->'engineTarget'->>'sourceSHA256','formatDecision',jsonb_build_object('id',p.policy_id,'version',p.policy_version,'seasonPlanId',p_plan,'reference','Approved versioned regular-season plan'),'historyScopeId',p.player_pool_key,'countsForForm',true,'conditionPolicy','century-match-conditions-v1','recoveryPolicy',g.policy);
 insert into public.competitions(id,season_id,competition_category,classification,name,definition,definition_sha256,created_by)
 values(p_plan,r.next_season_id,p.category,'competitive',definition->>'name',definition,encode(sha256(convert_to(definition::text,'UTF8')),'hex'),p_actor);
 insert into private.official_competition_bindings values(p_plan,g.stream_id);
 for slot in select value from jsonb_array_elements(p.plan->'slots') where not (value->>'conditional')::boolean order by (value->>'startsAt')::timestamptz,value->>'id' loop
  f:=jsonb_build_object('id',slot->>'id','roundId',(slot->>'stageId')||' '||(slot->>'round'),'matchDate',((slot->>'startsAt')::timestamptz at time zone (p.plan->>'timeZone'))::date,'teamIds',jsonb_build_array(slot->>'homeTeamId',slot->>'awayTeamId'));
  perform private.insert_official_fixture_v1(p_plan,f,slot->>'seed');
 end loop;
 insert into public.competition_audit(competition_id,actor_id,action,detail) values(p_plan,p_actor,'created',jsonb_build_object('journalId',g.stream_id,'formatDecision',definition->'formatDecision','engineSourceSHA256',definition->>'engineSourceSHA256'));
 return jsonb_build_object('id',p_plan,'added',true,'revision',0);
end $$;

-- The conditional third fixture only exists after two accepted different winners.
create function private.v2_series_state_v1(p_plan uuid) returns text language plpgsql stable security invoker set search_path='' as $$
declare p private.season_management_plans; first_two text[]; n int;
begin
 select * into p from private.season_management_plans where id=p_plan;
 select array_agg(r.result->'input'->'teams'->((r.result->>'winner')::int)->>'id' order by (x.value->>'round')::int) into first_two
 from jsonb_array_elements(p.plan->'slots') x join public.official_result_dispositions d on private.v2_root_v1(d.fixture_id)=(x.value->>'id')::uuid and d.voided_by is null join public.match_results a on a.fixture_id=d.fixture_id join public.match_proposals r on r.id=a.proposal_id
 where x.value->>'stageId'='Championship' and (x.value->>'round')::int in (1,2);
 n:=coalesce(cardinality(first_two),0);
 if n<2 then return 'pending';elsif first_two[1]=first_two[2] then return 'sweep';else return 'split';end if;
end $$;
create function public.advance_official_v2_series_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; slot jsonb; state text; f jsonb; stream uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);perform private.require_v2_release_v1(p_plan);
 select stream_id into stream from private.official_competition_bindings where competition_id=p_plan;
 if stream is null then raise exception 'Registered v2 competition required';end if;
 perform 1 from private.competition_operation_streams_candidate where id=stream for update;
 select * into p from private.season_management_plans where id=p_plan;
 state:=private.v2_series_state_v1(p_plan);
 select value into slot from jsonb_array_elements(p.plan->'slots') where (value->>'conditional')::boolean;
 if state<>'split' then return jsonb_build_object('status',state,'added',false);end if;
 if exists(select 1 from public.competition_fixtures where id=(slot->>'id')::uuid) then return jsonb_build_object('status',state,'added',false);end if;
 if not exists(select 1 from public.competitions where id=p_plan and status='active') then raise exception 'Active competition required';end if;
 f:=jsonb_build_object('id',slot->>'id','roundId',(slot->>'stageId')||' '||(slot->>'round'),'matchDate',((slot->>'startsAt')::timestamptz at time zone (p.plan->>'timeZone'))::date,'teamIds',jsonb_build_array(slot->>'homeTeamId',slot->>'awayTeamId'));
 perform private.insert_official_fixture_v1(p_plan,f,slot->>'seed');
 return jsonb_build_object('status',state,'added',true,'fixtureId',slot->>'id');
end $$;
create function private.guard_v2_close_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare state text;
begin
 if new.status='complete' and new.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7' then
 state:=private.v2_series_state_v1(new.id);
 if state='pending' or (state='split' and not exists(select 1 from private.season_management_plans p cross join lateral jsonb_array_elements(p.plan->'slots') x join public.official_result_dispositions d on private.v2_root_v1(d.fixture_id)=(x.value->>'id')::uuid and d.voided_by is null where p.id=new.id and (x.value->>'conditional')::boolean)) then raise exception 'Required championship match remains outstanding';end if;
 end if;return new;
end $$;
create trigger guard_v2_close before update of status on public.competitions for each row execute function private.guard_v2_close_v1();

-- Extract authoritative as-of history from the category journal, including the inaugural.
create function private.v2_history_v1(p_fixture uuid,p_cutoff timestamptz) returns jsonb language sql stable security invoker set search_path='' as $$
 with recursive scope as (select m.stream_id,f->>'historyScopeId' pool from private.official_fixture_metadata m cross join lateral private.v2_fixture_v1(p_fixture) f where m.fixture_id=p_fixture),
 roots as (select m.fixture_id,m.fixture_id root_id,m.competition_id from private.official_fixture_metadata m join scope s on s.stream_id=m.stream_id where m.source_fixture_id is null
 union all select child.fixture_id,r.root_id,child.competition_id from roots r join private.official_fixture_metadata child on child.source_fixture_id=r.fixture_id),
 rows as (select r.fixture_id,d.accepted_event_id,a.accepted_at,e.payload accepted_event,ve.payload void_event,
 coalesce((sl.value->>'startsAt')::timestamptz,(il.value->>'startsAt')::timestamptz) kickoff,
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
create function public.v2_fixture_context_v1(p_actor uuid,p_fixture uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; m private.official_fixture_metadata; s private.competition_operation_streams_candidate; w private.official_v2_weather_pins; pin private.official_v2_condition_pins; i private.official_fixture_inputs; cutoff timestamptz; inherited private.official_v2_weather_pins; root uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into s from private.competition_operation_streams_candidate where id=m.stream_id for share;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;select * into pin from private.official_v2_condition_pins where fixture_id=p_fixture;select * into i from private.official_fixture_inputs where fixture_id=p_fixture;
 root:=private.v2_root_v1(p_fixture);
 if root<>p_fixture then select * into inherited from private.official_v2_weather_pins where fixture_id=root;end if;
 cutoff:=least(now(),(f->>'kickoffAt')::timestamptz);
 return jsonb_build_object('fixture',f,'rootId',root,'inheritedWeather',case when inherited.fixture_id is not null then jsonb_build_object('payload',inherited.payload,'sha256',inherited.sha256) end,'revision',s.revision,'head',s.head_sha256,'historyAsOf',cutoff,'history',private.v2_history_v1(p_fixture,cutoff),
 'weather',case when w.fixture_id is not null then jsonb_build_object('payload',w.payload,'sha256',w.sha256) end,
 'pin',case when pin.fixture_id is not null then jsonb_build_object('payload',pin.payload,'sha256',pin.sha256,'inputSHA256',i.input_sha256) end);
end $$;

-- Read only compatible dated rows; sampling itself uses the unchanged adapter.
create function public.v2_weather_candidates_v1(p_actor uuid,p_fixture uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; tz text; target timestamp; cutoff timestamptz; answer jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);tz:=f->'venue'->>'timeZone';target:=(f->>'kickoffAt')::timestamptz at time zone tz;cutoff:=least(now(),(f->>'kickoffAt')::timestamptz);
 select coalesce(jsonb_agg(a.record order by a.valid_at),'[]') into answer from private.official_v2_weather_archive a cross join lateral (select a.valid_at at time zone tz local_time) x
 where a.venue_id=f->'venue'->>'id' and a.venue_version=(f->'venue'->>'version')::int and a.valid_at<cutoff
 and abs(extract(hour from x.local_time)*60+extract(minute from x.local_time)-extract(hour from target)*60-extract(minute from target))<=30
 and least(abs(make_date(2000,extract(month from x.local_time)::int,extract(day from x.local_time)::int)-make_date(2000,extract(month from target)::int,extract(day from target)::int)),366-abs(make_date(2000,extract(month from x.local_time)::int,extract(day from x.local_time)::int)-make_date(2000,extract(month from target)::int,extract(day from target)::int)))<=15;
 return answer;
end $$;
create function public.v2_save_weather_v1(p_actor uuid,p_fixture uuid,p_payload text,p_sha text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; w private.official_v2_weather_pins; body jsonb; kickoff timestamptz;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);perform private.require_v2_release_v1((f->>'competitionId')::uuid);
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 if found then return jsonb_build_object('payload',w.payload,'sha256',w.sha256);end if;
 kickoff:=(f->>'kickoffAt')::timestamptz;body:=p_payload::jsonb;
 if now()<kickoff-interval '30 minutes' or body->'fixture'<>f or body->'weather'->>'method' not in ('forecast','historical') or body->'weather'->>'method' is null then raise exception 'Invalid official v2 weather window or fixture';end if;
 if body->'weather'->>'method'='historical' and not exists(select 1 from private.official_v2_weather_archive a where a.venue_id=f->'venue'->>'id' and a.venue_version=(f->'venue'->>'version')::int and a.record->>'id'=body->'weather'->>'recordId' and a.record->'raw'=body->'weather'->'raw') then raise exception 'Unrecognized historical weather record';end if;
 insert into private.official_v2_weather_pins(fixture_id,payload,sha256) values(p_fixture,p_payload,p_sha) on conflict do nothing;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;return jsonb_build_object('payload',w.payload,'sha256',w.sha256);
end $$;

create function public.v2_pin_official_input_v1(p_actor uuid,p_fixture uuid,p_revision integer,p_head text,p_payload text,p_sha text) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if m.source_fixture_id is null and exists(select 1 from private.season_management_plans sp cross join lateral jsonb_array_elements(sp.plan->'slots') x
 join private.official_fixture_metadata old on old.fixture_id=(x.value->>'id')::uuid
 where sp.id=c.id and (x.value->>'startsAt')::timestamptz<(f->>'kickoffAt')::timestamptz
 and ((f->'teamIds') ? (x.value->>'homeTeamId') or (f->'teamIds') ? (x.value->>'awayTeamId'))
 and not exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=old.fixture_id and d.voided_by is null))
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
create function public.read_v2_conditions_v1(p_actor uuid,p_fixture uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; p jsonb; w jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);
 select payload::jsonb into p from private.official_v2_condition_pins where fixture_id=p_fixture;
 select payload::jsonb->'weather' into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 return jsonb_build_object('fixture',f,'weather',coalesce(p->'weather',w),'form',p->'form','initialSide0AttackBearing',p->'initialSide0AttackBearing','psychology',p->'input'->'lab','halftime',p->'input'->'halftime','pinned',p is not null);
end $$;

-- Preserve legacy validation, allow v2 only for exact pinned official source.
create or replace function public.stage_operations_proposal_candidate_v1(p_actor uuid,p_stream_id uuid,p_proposal_id uuid,p_result jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s private.competition_operation_streams_candidate; p private.competition_operation_proposals_candidate; begin
  perform private.require_match_commissioner_v1(p_actor);
  select * into s from private.competition_operation_streams_candidate where id=p_stream_id for update;
  if not found then raise exception 'Unknown validation operations stream'; end if;
  select * into p from private.competition_operation_proposals_candidate where stream_id=s.id and (id=p_proposal_id or fixture_id=p_result->>'id');
  if found then
    if (p.id<>p_proposal_id and p_result->>'engineVersion'<>'2.0.0-lab') or p.result<>p_result then raise exception 'Conflicting saved proposal'; end if;
    return jsonb_build_object('id',p.id,'added',false,'sha256',p.result_sha256);
  end if;
  if (p_result->>'engineVersion' is distinct from '0.2.0-availability-candidate' and not (
    p_result->>'engineVersion'='2.0.0-lab' and s.purpose='official' and exists(select 1 from private.official_fixture_metadata m join public.competitions c on c.id=m.competition_id join private.official_v2_condition_pins pin on pin.fixture_id=m.fixture_id where m.stream_id=s.id and m.fixture_id::text=p_result->>'id' and c.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7')))
    or (s.purpose='official' and exists(select 1 from private.official_fixture_metadata m join public.competitions c on c.id=m.competition_id where m.stream_id=s.id and m.fixture_id::text=p_result->>'id' and c.definition->>'engineVersion' is distinct from p_result->>'engineVersion')) or p_result->>'status' is distinct from 'complete'
    or p_result->'input'->'provenance'->>'classification' is distinct from 'competitive'
    or p_result->'input'->'provenance'->>'competitionCategory' is distinct from s.category
    or jsonb_array_length(p_result->'players') is distinct from 70 or coalesce(length(p_result->>'id'),0)=0
    or p_result->>'id' is distinct from p_result->'input'->>'id' then raise exception 'Complete scoped candidate result required'; end if;
  if octet_length(p_result::text)>16777216 then raise exception 'Candidate proposal exceeds storage guard'; end if;
  insert into private.competition_operation_proposals_candidate(stream_id,id,fixture_id,result,result_sha256,generated_by)
    values(s.id,p_proposal_id,p_result->>'id',p_result,encode(sha256(convert_to(p_result::text,'UTF8')),'hex'),p_actor) returning * into p;
  return jsonb_build_object('id',p.id,'added',true,'sha256',p.result_sha256);
end $$;

do $$ declare fn record;begin
 for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where (n.nspname='private' and (p.proname like 'v2_%' or p.proname in ('require_v2_release_v1','guard_v2_close_v1'))) or (n.nspname='public' and (p.proname like 'v2_%' or p.proname in ('register_official_v2_season_v1','advance_official_v2_series_v1','read_v2_conditions_v1'))) loop
 execute format('revoke all on function %s from public,anon,authenticated',fn.signature);
 execute format('grant execute on function %s to service_role',fn.signature);
 end loop;
end $$;

create function private.guard_v2_pin_v1() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if exists(select 1 from private.official_fixture_metadata m join public.competitions c on c.id=m.competition_id where m.fixture_id=new.fixture_id and c.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7') then
 if not exists(select 1 from private.official_v2_condition_pins p where p.fixture_id=new.fixture_id and p.payload::jsonb->'input'=new.match_input) then raise exception 'V2 requires retained condition evidence';end if;
 end if;return new;
end $$;
create trigger guard_v2_pin before insert on private.official_fixture_inputs for each row execute function private.guard_v2_pin_v1();
revoke all on function private.guard_v2_pin_v1() from public,anon,authenticated;
grant execute on function private.guard_v2_pin_v1() to service_role;
create function private.guard_v2_fixture_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare ctx jsonb; f public.competition_fixtures;
begin
 if not exists(select 1 from public.competitions where id=new.competition_id and definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7') then return new;end if;
 ctx:=private.v2_fixture_v1(new.fixture_id);select * into f from public.competition_fixtures where id=new.fixture_id;
 if ctx->'teamIds' is distinct from jsonb_build_array(f.match_input->'teams'->0->>'id',f.match_input->'teams'->1->>'id') then raise exception 'V2 replacement must preserve scheduled clubs and host';end if;
 return new;
end $$;
create trigger guard_v2_fixture after insert on private.official_fixture_metadata for each row execute function private.guard_v2_fixture_v1();
revoke all on function private.guard_v2_fixture_v1() from public,anon,authenticated;
grant execute on function private.guard_v2_fixture_v1() to service_role;

create function private.guard_v2_accept_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare f uuid; c uuid; slot jsonb;
begin
 if new.payload->'operation'->>'type'<>'accept' then return new;end if;
 f:=(new.payload->'accepted'->>'fixtureId')::uuid;
 select m.competition_id into c from private.official_fixture_metadata m join public.competitions co on co.id=m.competition_id where m.fixture_id=f and co.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7';
 if c is null then return new;end if;
 perform private.require_v2_release_v1(c);slot:=private.v2_slot_v1(f);
 if (slot->>'conditional')::boolean and private.v2_series_state_v1(c)<>'split' then raise exception 'Championship correction requires commissioner review before third match acceptance';end if;
 return new;
end $$;
create trigger guard_v2_accept before insert on private.competition_operation_events_candidate for each row execute function private.guard_v2_accept_v1();
revoke all on function private.guard_v2_accept_v1() from public,anon,authenticated;
grant execute on function private.guard_v2_accept_v1() to service_role;
