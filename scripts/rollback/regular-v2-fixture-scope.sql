-- Restore the original runner read without changing sporting data or dropping history.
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
  return public.read_official_competition_v1(c.actor_id,p);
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
drop function private.read_regular_v2_fixture_v1(uuid,uuid,uuid);
