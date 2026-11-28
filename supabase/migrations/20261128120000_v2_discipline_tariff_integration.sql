-- Atomic, pinned administrative discipline policy. No deployment or gate enablement implied.
alter table private.official_v2_release add column discipline_enabled boolean not null default false;

create table private.v2_discipline_tariff_receipts (
 stream_id uuid not null, source_result_id uuid not null, competition_id uuid not null references public.competitions(id),
 case_id text not null, policy text not null check(policy='century-discipline-v2-interim-v1'),
 decision jsonb not null, decision_event_id uuid,
 primary key(stream_id,case_id),
 foreign key(stream_id,source_result_id) references private.competition_operation_events_candidate(stream_id,id),
 foreign key(stream_id,decision_event_id) references private.competition_operation_events_candidate(stream_id,id),
 check((decision->>'kind'='commissioner-review')=(decision_event_id is null))
);
alter table private.v2_discipline_tariff_receipts enable row level security;
revoke all on private.v2_discipline_tariff_receipts from public,anon,authenticated,service_role;
grant select,insert on private.v2_discipline_tariff_receipts to service_role;
create trigger immutable before update or delete on private.v2_discipline_tariff_receipts for each row execute function private.competition_immutable_v1();

-- SQL mirror of the approved deterministic TypeScript tariff (parity-tested; no arbitrary runner-provided sanction).
create function private.calculate_v2_discipline_tariff_v1(p_source jsonb,p_events jsonb,p_active jsonb,p_decisions jsonb) returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare c jsonb; own jsonb; prior jsonb; past_cases jsonb; past jsonb; decision jsonb; decisions jsonb:='[]'; severe int; ordinary int; warnings int; bans int; unresolved boolean; kind text; reason text; matches int; span jsonb;
 warning_reason constant text:='[century-discipline-v2-interim-v1:warning] Recorded warning for repeated ordinary fouls; no additional suspension.';
begin
 if p_source->>'voidedBy' is not null or not exists(select 1 from jsonb_array_elements(p_active) a where a.value->>'id'=p_source->>'id' and a.value->>'voidedBy' is null) then raise exception 'Active accepted source required';end if;
 for c in select value from jsonb_array_elements(p_source->'discipline') loop
  if exists(select 1 from jsonb_array_elements(p_decisions) d where d.value->>'caseId'=c->>'id') then continue;end if;
  select coalesce(jsonb_agg(value),'[]') into own from jsonb_array_elements(p_events) where value->>'type'='foul' and value->>'playerId'=c->>'playerId';
  if jsonb_array_length(own)<>jsonb_array_length(c->'eventIds') or (select count(distinct value) from jsonb_array_elements(c->'eventIds'))<>jsonb_array_length(own)
   or exists(select 1 from jsonb_array_elements(own) e where not (c->'eventIds' @> jsonb_build_array(e.value->'id')) or jsonb_typeof(e.value->'data'->'serious') is distinct from 'boolean' or jsonb_typeof(e.value->'data'->'shortHanded') is distinct from 'boolean')
  then raise exception 'Incomplete or inconsistent incident evidence';end if;
  select count(*)::int into severe from jsonb_array_elements(own) e where (e.value->'data'->>'serious')::boolean;
  ordinary:=jsonb_array_length(own)-severe;
  if not ((severe>0 and c->>'reason'='serious_foul_review') or (severe=0 and ordinary>=3 and c->>'reason'='repeated_fouls_review')) then raise exception 'Case classification differs from accepted incident evidence';end if;
  if exists(select 1 from jsonb_array_elements(own) e where (e.value->'data'->>'serious')::boolean and not (e.value->'data'->>'shortHanded')::boolean) then raise exception 'Serious foul without recorded short-handed assessment';end if;
  select coalesce(jsonb_agg(r.value),'[]') into prior from (select a.value from jsonb_array_elements(p_active) a where a.value->>'voidedBy' is null and (a.value->>'sequence')::int<(p_source->>'sequence')::int and a.value->>'matchDate'<=p_source->>'matchDate'
   and exists(select 1 from jsonb_array_elements(a.value->'availability'->'players') x where x.value->>'playerId'=c->>'playerId' and (x.value->>'eligible')::boolean) order by (a.value->>'sequence')::int desc limit 6) r;
  select coalesce(jsonb_agg(x.value),'[]') into past_cases from jsonb_array_elements(prior) r cross join lateral jsonb_array_elements(r.value->'discipline') x where x.value->>'playerId'=c->>'playerId';
  select coalesce(jsonb_agg(d.value),'[]') into past from jsonb_array_elements(p_decisions) d where d.value->>'playerId'=c->>'playerId' and (d.value->>'sequence')::int<(p_source->>'sequence')::int
   and exists(select 1 from jsonb_array_elements(prior) r where r.value->>'id'=d.value->>'sourceResultId') and exists(select 1 from jsonb_array_elements(past_cases) x where x.value->>'id'=d.value->>'caseId');
  select count(*) filter(where (d.value->>'matches')::int=0 and d.value->>'reason'=warning_reason),count(*) filter(where (d.value->>'matches')::int>0) into warnings,bans from jsonb_array_elements(past) d;
  unresolved:=exists(select 1 from jsonb_array_elements(past_cases) x where not exists(select 1 from jsonb_array_elements(past) d where d.value->>'caseId'=x.value->>'id'));
  kind:='commissioner-review';matches:=null;span:=null;
  if unresolved then reason:='Earlier eligible-match incident has no confirmed disposition.';span:='[0,3]';
  elsif severe>=2 or (severe>0 and jsonb_array_length(own)>=3) then reason:='Multiple serious fouls or serious foul combined with repeated fouls in one match.';span:='[2,3]';
  elsif bans>0 then reason:='New referred incident after a suspension within the recent eligible-match window.';span:=case when severe>0 then '[2,3]'::jsonb else '[1,2]'::jsonb end;
  elsif severe>0 and warnings>0 then reason:='Serious foul following a recorded recent warning.';span:='[1,2]';
  elsif ordinary>=5 then reason:='Five or more ordinary fouls in the same match; exceptional accumulation.';span:='[0,2]';
  elsif severe=1 then kind:='automatic-suspension';matches:=1;reason:='[century-discipline-v2-interim-v1:serious] Single engine-classified serious foul; no recent escalating circumstances. One-match suspension.';
  elsif warnings>0 then kind:='automatic-suspension';matches:=1;reason:='[century-discipline-v2-interim-v1:repeat-warning] Repeated ordinary-foul referral following a recorded recent warning. One-match suspension.';
  else kind:='warning';matches:=0;reason:=warning_reason;end if;
  -- Later correction/replacement is exceptional; never silently impose a retrospective automatic ban.
  if p_source->>'replaces' is not null then kind:='commissioner-review';matches:=null;reason:='Replacement result requires commissioner review of disciplinary effect.';span:='[0,3]';end if;
  decision:=jsonb_build_object('caseId',c->>'id','playerId',c->>'playerId','kind',kind,'matches',matches,'reason',reason,'priorWarnings',warnings,'priorSuspensions',bans,'ordinary',ordinary,'serious',severe);
  if span is not null then decision:=decision||jsonb_build_object('reviewRange',span);end if;
  decisions:=decisions||jsonb_build_array(decision);
 end loop;
 return decisions;
end $$;
revoke all on function private.calculate_v2_discipline_tariff_v1(jsonb,jsonb,jsonb,jsonb) from public,anon,authenticated;
grant execute on function private.calculate_v2_discipline_tariff_v1(jsonb,jsonb,jsonb,jsonb) to service_role;

-- Called only from the acceptance transaction after its journal head is advanced.
create function private.settle_v2_discipline_v1(p_actor uuid,p_stream uuid,p_source uuid) returns void language plpgsql security invoker set search_path='' as $$
declare s private.competition_operation_streams_candidate; e private.competition_operation_events_candidate; p private.competition_operation_proposals_candidate; c public.competitions; source jsonb; active jsonb; prior_decisions jsonb; d jsonb; op jsonb; ev jsonb; eid uuid;
begin
 select * into s from private.competition_operation_streams_candidate where id=p_stream for update;
 if not found or s.purpose<>'official' then return;end if;
 select * into e from private.competition_operation_events_candidate where stream_id=p_stream and id=p_source;
 if not found or e.payload->'operation'->>'type' is distinct from 'accept' then return;end if;
 source:=e.payload->'accepted';
 select * into c from public.competitions where id=(source->>'competitionId')::uuid;
 if c.definition->>'disciplinePolicy' is distinct from 'century-discipline-v2-interim-v1' or c.definition->>'engineSourceSHA256' is distinct from '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7' or c.definition->'formatDecision'->>'id' is distinct from 'century-league-divisional' then return;end if;
 if not exists(select 1 from public.official_result_dispositions where stream_id=p_stream and accepted_event_id=p_source and voided_by is null) then raise exception 'Active accepted discipline source required';end if;
 select * into p from private.competition_operation_proposals_candidate where stream_id=p_stream and id=e.source_proposal_id;
 if not found or p.result_sha256 is distinct from source->>'resultSHA256' or p.result_sha256 is distinct from encode(sha256(convert_to(p.result::text,'UTF8')),'hex') then raise exception 'Discipline source integrity failure';end if;
 -- Accepted, non-voided category history only. Recorded prior dispositions follow player identity across seasons.
 select coalesce(jsonb_agg(j.payload->'accepted' order by j.revision),'[]') into active from public.official_result_dispositions a join private.competition_operation_events_candidate j on j.stream_id=a.stream_id and j.id=a.accepted_event_id where a.stream_id=p_stream and a.voided_by is null;
 select coalesce(jsonb_agg(jsonb_build_object('caseId',x.value->>'id','sourceResultId',r.value->>'id','playerId',x.value->>'playerId','matches',(j.payload->'operation'->>'matches')::int,'sequence',j.revision,'reason',j.payload->'operation'->>'reason')),'[]') into prior_decisions
 from jsonb_array_elements(active) r cross join lateral jsonb_array_elements(r.value->'discipline') x join private.competition_operation_events_candidate j on j.stream_id=p_stream and j.payload->'operation'->>'type'='discipline' and j.payload->'operation'->>'caseId'=x.value->>'id';
 for d in select value from jsonb_array_elements(private.calculate_v2_discipline_tariff_v1(source,p.result->'events',active,prior_decisions)) loop
  eid:=null;
  if d->>'kind'<>'commissioner-review' then
   eid:=left(encode(sha256(convert_to(p_stream::text||'|century-discipline-v2-interim-v1|'|| (d->>'caseId'),'UTF8')),'hex'),32)::uuid;
   op:=jsonb_build_object('type','discipline','caseId',d->>'caseId','matches',(d->>'matches')::int,'reason',d->>'reason');
   select * into s from private.competition_operation_streams_candidate where id=p_stream for update;
   ev:=jsonb_build_object('id',eid,'revision',s.revision+1,'actor',p_actor,'at',e.payload->>'at','operation',op,'request',jsonb_build_object('at',e.payload->>'at','operation',op)::text);
   perform public.append_operation_candidate_v1(p_actor,p_stream,s.revision,s.head_sha256,ev);
  end if;
  insert into private.v2_discipline_tariff_receipts values(p_stream,p_source,c.id,d->>'caseId','century-discipline-v2-interim-v1',d,eid);
 end loop;
end $$;
revoke all on function private.settle_v2_discipline_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function private.settle_v2_discipline_v1(uuid,uuid,uuid) to service_role;

create or replace function public.append_operation_candidate_v1(p_actor uuid,p_stream_id uuid,p_expected_revision integer,p_expected_head text,p_event jsonb) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare s private.competition_operation_streams_candidate; e private.competition_operation_events_candidate; p private.competition_operation_proposals_candidate; h text; eid uuid; source_id uuid; begin
  perform private.require_match_commissioner_v1(p_actor);
  select * into s from private.competition_operation_streams_candidate where id=p_stream_id for update;
  if not found then raise exception 'Unknown validation operations stream'; end if;
  eid:=(p_event->>'id')::uuid;
  select * into e from private.competition_operation_events_candidate where stream_id=s.id and id=eid;
  if found then
    if e.payload<>p_event or e.actor_id<>p_actor then raise exception 'Conflicting operations retry'; end if;
    return jsonb_build_object('id',e.id,'added',false,'revision',e.revision,'sha256',e.event_sha256);
  end if;
  if p_expected_revision is distinct from s.revision or p_expected_head is distinct from s.head_sha256 then
    raise exception 'Stale operations revision/head' using errcode='40001'; end if;
  if p_event->>'actor' is distinct from p_actor::text or (p_event->>'revision')::integer is distinct from s.revision+1
    or coalesce(length(p_event->>'request'),0)=0 or p_event->>'at' is null or
    p_event->'operation'->>'type' not in ('accept','discipline','correct','resolve-review','close','reopen','attempt') or
    p_event->'operation'->>'type' is null then raise exception 'Invalid backend operations event'; end if;
  if octet_length(p_event::text)>262144 then raise exception 'Store compact evidence; raw match ledgers belong in immutable proposals'; end if;
  if p_event->'operation'->>'type'='accept' then
    source_id:=(p_event->'operation'->>'proposalId')::uuid;
    select * into p from private.competition_operation_proposals_candidate where stream_id=s.id and id=source_id;
    if not found or p_event->'accepted'->>'proposalId' is distinct from p.id::text
      or p_event->'accepted'->>'resultSHA256' is distinct from p.result_sha256
      or p_event->'operation'->>'resultSHA256' is distinct from p.result_sha256
      or p_event->'accepted'->>'fixtureId' is distinct from p.fixture_id then raise exception 'Saved proposal reference/digest mismatch'; end if;
  end if;
  h:=encode(sha256(convert_to(s.head_sha256||p_event::text,'UTF8')),'hex');
  insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256,source_proposal_id)
    values(s.id,eid,s.revision+1,p_actor,p_event,s.head_sha256,h,source_id);
  update private.competition_operation_streams_candidate set revision=s.revision+1,head_sha256=h where id=s.id;
  if p_event->'operation'->>'type'='accept' then
    perform private.settle_v2_discipline_v1(p_actor,s.id,eid);
    select * into s from private.competition_operation_streams_candidate where id=p_stream_id;
    return jsonb_build_object('id',eid,'added',true,'revision',s.revision,'sha256',h);
  end if;
  return jsonb_build_object('id',eid,'added',true,'revision',s.revision+1,'sha256',h);
end $$;


create or replace function public.register_official_v2_season_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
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
 if exists(select 1 from private.official_v2_release where pool_key=p.player_pool_key and discipline_enabled) then definition:=definition||jsonb_build_object('disciplinePolicy','century-discipline-v2-interim-v1');end if;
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


create or replace function public.read_official_competition_v1(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.competitions; stream uuid; operations jsonb; begin
 perform private.require_match_commissioner_v1(p_actor);
 select stream_id into stream from private.official_competition_bindings where competition_id=p_id;
 if not found then raise exception 'Unknown official competition'; end if;
 operations:=public.read_operations_candidate_v1(p_actor,stream);
 select * into c from public.competitions where id=p_id;
 return jsonb_build_object('id',stream,'competitionId',c.id,'name',c.name,'status',c.status,'operations',operations,'disciplinePolicy',c.definition->>'disciplinePolicy','disciplineTariffs',coalesce((select jsonb_agg(t.decision||jsonb_build_object('policy',t.policy,'sourceResultId',t.source_result_id,'decisionEventId',t.decision_event_id) order by t.source_result_id,t.case_id) from private.v2_discipline_tariff_receipts t join public.official_result_dispositions d on d.stream_id=t.stream_id and d.accepted_event_id=t.source_result_id and d.voided_by is null where t.competition_id=c.id),'[]'::jsonb),'fixtures',coalesce((select jsonb_agg(to_jsonb(q) order by q.match_date,q.ordinal) from(
  select f.id,m.stream_id,c.season_id,f.round_id,m.match_date,f.match_input,m.source_fixture_id,m.replaces_result_id,f.ordinal,
   p.id proposal_id,p.result_sha256,d.accepted_event_id,i.match_input pinned_input,i.input_sha256
  from public.competition_fixtures f join private.official_fixture_metadata m on m.fixture_id=f.id
  left join public.match_proposals p on p.fixture_id=f.id left join public.official_result_dispositions d on d.fixture_id=f.id
  left join private.official_fixture_inputs i on i.fixture_id=f.id where f.competition_id=c.id) q),'[]'::jsonb));
end $$;
