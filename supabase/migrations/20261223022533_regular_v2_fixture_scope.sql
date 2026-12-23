-- Scope the existing lease-fenced regular runner's read; preserve the whole verified
-- category journal and original public competition detail for every other caller.
-- Include direct replacement children so the existing leaf/supersession check is unchanged.
CREATE FUNCTION private.read_regular_v2_fixture_v1(p_actor uuid, p_id uuid, p_fixture uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare c public.competitions; stream uuid; operations jsonb; begin
 perform private.require_match_commissioner_v1(p_actor);
 select stream_id into stream from private.official_competition_bindings where competition_id=p_id;
 if not found then raise exception 'Unknown official competition'; end if;
 if not exists(select 1 from public.competition_fixtures f join private.official_fixture_metadata m on m.fixture_id=f.id where f.competition_id=p_id and f.id=p_fixture) then raise exception 'Unknown scheduled fixture'; end if;
 operations:=public.read_operations_candidate_v1(p_actor,stream);
 select * into c from public.competitions where id=p_id;
 return jsonb_build_object('id',stream,'competitionId',c.id,'name',c.name,'status',c.status,'operations',operations,'disciplinePolicy',c.definition->>'disciplinePolicy','disciplineTariffs',coalesce((select jsonb_agg(t.decision||jsonb_build_object('policy',t.policy,'sourceResultId',t.source_result_id,'decisionEventId',t.decision_event_id) order by t.source_result_id,t.case_id) from private.v2_discipline_tariff_receipts t join public.official_result_dispositions d on d.stream_id=t.stream_id and d.accepted_event_id=t.source_result_id and d.voided_by is null where t.competition_id=c.id),'[]'::jsonb),'fixtures',coalesce((select jsonb_agg(to_jsonb(q) order by q.match_date,q.ordinal) from(
  select f.id,m.stream_id,c.season_id,f.round_id,m.match_date,f.match_input,m.source_fixture_id,m.replaces_result_id,f.ordinal,
   p.id proposal_id,p.result_sha256,d.accepted_event_id,i.match_input pinned_input,i.input_sha256
  from public.competition_fixtures f join private.official_fixture_metadata m on m.fixture_id=f.id
  left join public.match_proposals p on p.fixture_id=f.id left join public.official_result_dispositions d on d.fixture_id=f.id
  left join private.official_fixture_inputs i on i.fixture_id=f.id where f.competition_id=c.id and (f.id=p_fixture or m.source_fixture_id=p_fixture)) q),'[]'::jsonb));
end $function$;
revoke all on function private.read_regular_v2_fixture_v1(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function private.read_regular_v2_fixture_v1(uuid,uuid,uuid) to service_role;

-- All original lease, phase, actor, competition, fixture, conditional and append fences retained.
CREATE OR REPLACE FUNCTION public.regular_v2_rpc_v1(p_token text, p_job uuid, p_lease uuid, p_rpc text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p uuid:=private.regular_v2_token_plan_v1(p_token);c private.regular_v2_control;j private.regular_v2_jobs;event_type text;
begin
 select * into c from private.regular_v2_control where plan_id=p for share;
 if not c.enabled or c.paused or not exists(select 1 from public.competitions where id=p and status='active') or c.active_job is distinct from p_job or c.lease_id is distinct from p_lease or c.lease_until is null or c.lease_until<=private.regular_v2_now_v1() then raise exception 'Regular-season lease expired or paused' using errcode='40001';end if;
 perform private.require_v2_release_v1(p);
 select * into j from private.regular_v2_jobs where id=p_job and plan_id=p and status='running';
 if not found or p_args->>'p_actor' is distinct from c.actor_id::text then raise exception 'Invalid regular-season request scope';end if;
 if (private.v2_slot_v1(j.fixture_id)->>'conditional')::boolean and private.v2_series_state_v1(p)<>'split' then raise exception 'Championship series review required';end if;
 if p_rpc in ('v2_fixture_context_v1','v2_weather_candidates_v1','v2_save_weather_v1','v2_pin_official_input_v1','check_official_tournament_fixture_v1') and p_args->>'p_fixture' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled fixture scope';end if;
 if j.phase='weather' and p_rpc not in ('v2_fixture_context_v1','v2_weather_candidates_v1','v2_save_weather_v1') then raise exception 'Weather job cannot execute sporting operations';end if;
 if j.phase='match' and private.regular_v2_now_v1()<j.kickoff_at then raise exception 'Scheduled kickoff has not arrived';end if;
 case p_rpc
 when 'v2_fixture_context_v1' then return public.v2_fixture_context_v1(c.actor_id,j.fixture_id);
 when 'v2_weather_candidates_v1' then return public.v2_weather_candidates_v1(c.actor_id,j.fixture_id);
 when 'v2_save_weather_v1' then return public.v2_save_weather_v1(c.actor_id,j.fixture_id,p_args->>'p_payload',p_args->>'p_sha');
 when 'v2_pin_official_input_v1' then return public.v2_pin_official_input_v1(c.actor_id,j.fixture_id,(p_args->>'p_revision')::int,p_args->>'p_head',p_args->>'p_payload',p_args->>'p_sha');
 when 'read_official_competition_v1' then
  if p_args->>'p_id' is distinct from p::text then raise exception 'Invalid scheduled competition scope';end if;
  return private.read_regular_v2_fixture_v1(c.actor_id,p,j.fixture_id);
 when 'read_official_tournament_v1' then
  if p_args->>'p_competition' is distinct from p::text then raise exception 'Invalid scheduled competition scope';end if;
  return public.read_official_tournament_v1(c.actor_id,p);
 when 'check_official_tournament_fixture_v1' then
  perform public.check_official_tournament_fixture_v1(c.actor_id,j.fixture_id);return null;
 when 'stage_operations_proposal_candidate_v1' then
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or p_args->'p_result'->>'id' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled proposal scope';end if;
  return public.stage_operations_proposal_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_proposal_id')::uuid,p_args->'p_result');
 when 'read_operations_proposal_candidate_v1' then
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or not exists(select 1 from private.competition_operation_proposals_candidate a where a.stream_id=c.stream_id and a.id=(p_args->>'p_proposal_id')::uuid and a.fixture_id=j.fixture_id::text) then raise exception 'Invalid scheduled proposal scope';end if;
  return public.read_operations_proposal_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_proposal_id')::uuid);
 when 'append_operation_candidate_v1' then
  event_type:=p_args->'p_event'->'operation'->>'type';
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or event_type is null or event_type not in ('accept','attempt') then raise exception 'Scheduled runner cannot make commissioner decisions';end if;
  if event_type='accept' and (p_args->'p_event'->>'id' is distinct from j.command_id::text or p_args->'p_event'->'accepted'->>'fixtureId' is distinct from j.fixture_id::text or p_args->'p_event'->'accepted'->>'competitionId' is distinct from p::text) then raise exception 'Invalid scheduled acceptance scope';end if;
  if event_type='attempt' and p_args->'p_event'->'operation'->'evidence'->>'fixtureId' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled attempt scope';end if;
  return public.append_operation_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_expected_revision')::int,p_args->>'p_expected_head',p_args->'p_event');
 else raise exception 'RPC not allowed for regular-season runner';
 end case;
end $function$;
