-- REVIEW CANDIDATE. No activation, season edits, data migration or new public RPC.
BEGIN;
SET LOCAL search_path TO '';
SET LOCAL lock_timeout TO '3s';
SET LOCAL statement_timeout TO '30s';
DO $audit$
declare f record;
begin
 for f in select * from (values
  ('private.guard_v2_accept_v1()','c1732c7eb322338ef13d1f5ffa6e47932f6eadaf29f4c7dc080fe6647f7dc6f8'),
  ('private.guard_v2_close_v1()','0402d7ae875f15438db2e0973369f313f37182a529bae5485afa292d924a25c6'),
  ('private.guard_v2_fixture_v1()','bcbff59d49b0706ff0f6f6571e13671a27c725244df7c6e3ad6fc039703cee66'),
  ('private.guard_v2_pin_v1()','8cd09729e18d876cbf0facd85aaf53e11dd6c8600b370db20e4884e72ec7376a'),
  ('public.register_official_v2_season_v1(uuid,uuid)','3afa7e53550ec2000cae0299d772000cc01f59d2ea5d581cd32a7ecb588fae0c'),
  ('private.regular_v2_control_guard_v1()','199191cb0531fe8d2a68534fc9d9a0520efd8ff0d7b42add669a16d93c98c87b'),
  ('private.regular_v2_preflight_v1(uuid)','6e9e50ede3215432158c8c038d57df2894be54946c7187b955e0ca764e4aa04e'),
  ('private.settle_v2_discipline_v1(uuid,uuid,uuid)','e46a90ac33b48a8ca868dfd8857af6954448a149b8d55ba19196b89e6e69ca34'),
  ('public.stage_operations_proposal_candidate_v1(uuid,uuid,uuid,jsonb)','382834fd90911349e21e9005b1955a2c437cf20df7bf2ea286fa8e6531457047'),
  ('private.v2_fixture_v1(uuid)','f8b0172e0a50c4af51c76f8e1282126e01037e91e5a66a386fe15d5dbe31c7bd'),
  ('private.world_progression_candidates_v1(timestamp with time zone)','3a0a557e3fe3286068e4d53782f11e646782464d22ae47801986d50b2761b8bf'),
  ('private.registry_season_snapshot_v1(uuid)','0834052c3d4857f931a85e6bfcca0a1f710b273b77ee7256520c0aeb4212564a')
 ) expected(sig,digest) loop
  if encode(sha256(convert_to(pg_get_functiondef(to_regprocedure(f.sig)),'UTF8')),'hex')
       is distinct from f.digest then raise exception 'Function baseline changed or missing %',f.sig;end if;
 end loop;
end $audit$;
DO $check$
begin
 if to_regclass('private.season_transition_rehearsals') is null or to_regclass('private.movement_rounds_v2') is null then raise exception 'Missing transition dependencies';end if;
 if not exists (select 1 from pg_constraint where conrelid='private.official_v2_release'::regclass
  and conname='official_v2_release_engine_source_check' and convalidated
  and pg_get_constraintdef(oid)=$c$CHECK ((engine_source = '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'::text))$c$)
  then raise exception 'Release constraint changed. Review before proceeding';end if;
 if exists(select 1 from public.competitions c where c.definition->'formatDecision'->>'id'='century-league-divisional'
   and (c.definition->>'engineSourceSHA256' is distinct from '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'
    or c.definition->>'engineVersion' is distinct from '2.0.0-lab'))
 then raise exception 'A different regular-season build is already bound';end if;
end $check$;
-- One historical build and one qualification candidate. An identity never authorizes a season.
CREATE FUNCTION private.regular_engine_version_v1(p_source text)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
 select case p_source
  when '814547b8857fd48afe0016fcf8d9c95414f04c4ea92e306da8f42f4f373b5f46' then '2.1.0-rc.2'
  when '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7' then '2.0.0-lab'
 end
$function$
;
-- Inert by default. Only a separately reviewed release can install a non-null record.
-- Never remove an approved historical record or reuse its identity after registration.
CREATE FUNCTION private.rc2_release_record_v1()
 RETURNS jsonb
 LANGUAGE sql
 IMMUTABLE
 SET search_path TO ''
AS $function$
 select null::jsonb
$function$
;
-- Read exactly the approved plan. No digest parameters, row data, or new table privileges.
CREATE FUNCTION private.rc2_movement_matches_v1(p_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select coalesce(
   a->>'plan'=p_id::text and (a->>'enabled')::boolean
   and (select count(*)=8
          and bool_and(m.fingerprint is not distinct from a->>'movementSource')
          and jsonb_agg(jsonb_build_object('day',m.day,'digest',m.digest) order by m.day)=a->'rounds'
        from private.movement_rounds_v2 m where m.plan_id=p_id)
   and (a->>'movementSource') is not null, false)
 from (select private.rc2_release_record_v1() a) q
$function$
;
-- Only the registration path makes the initial decision, under the existing competition lock.
-- No user-provided build. No late switch. No read of the clock when opening historical fixtures.
CREATE FUNCTION private.rc2_ready_before_registration_v1(p_id uuid, p_stream uuid)
 RETURNS text
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
 a jsonb := private.rc2_release_record_v1();
 p private.season_management_plans;
 r private.season_transition_registrations;
 generated jsonb;
 rosters jsonb;
begin
 if a is null or p_id::text is distinct from a->>'plan' then return 'original-plan';end if;
 if a->>'source' is distinct from '814547b8857fd48afe0016fcf8d9c95414f04c4ea92e306da8f42f4f373b5f46'
    or a->>'version' is distinct from '2.1.0-rc.2'
    or coalesce(a->>'qualification','') !~ '^[0-9a-f]{64}$'
    or coalesce(length(a->>'approval'),0)=0 or (a->>'enabled')::boolean is not true
    or (clock_timestamp() < (a->>'until')::timestamptz) is not true
 then return 'no-current-approval';end if;
 select * into p from private.season_management_plans where id=p_id;
 if p.season_month is distinct from '2027-01' or p.player_pool_key is distinct from 'century-men'
  or p.plan->'engineTarget'->>'sourceSHA256' is distinct from '951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'
  or encode(sha256(convert_to(p.plan::text,'UTF8')),'hex') is distinct from a->>'planSHA256'
  or not exists(select 1 from private.population_calendar_receipts where assessment_month='2027-01-01' and player_database_key=p.player_pool_key)
 then return 'planning-check';end if;
 if not exists (select 1 from private.competition_operation_streams_candidate s
     where s.id=p_stream and s.purpose='official' and s.category='men' and s.revision=(a->>'revision')::int and s.head_sha256=a->>'head' for share)
 then return 'journal-changed';end if;
 if private.rc2_movement_matches_v1(p_id) is not true then return 'movement-changed';end if;
 select * into r from private.season_transition_registrations where plan_id=p_id;
 generated:=r.receipt->'generatedPlayerIds';
 select h.calculated->'rosters' into rosters from private.season_transition_rehearsals h
  where h.plan_id=p_id and h.input_snapshot->>'movementSource'=a->>'movementSource';
 if jsonb_array_length(rosters) is distinct from 18
  or encode(sha256(convert_to(rosters::text,'UTF8')),'hex') is distinct from a->>'rosterSHA256'
  or jsonb_typeof(generated) is distinct from 'object'
  or (select count(distinct x.value) from jsonb_each_text(generated) x)<>(select count(*) from jsonb_object_keys(generated))
  or (select count(distinct pp->>'id') from public.team_season_rosters t cross join lateral jsonb_array_elements(t.match_team->'players') pp
      where t.season_id=r.next_season_id and t.transition_plan_id=p_id)<>630
 then return 'roster-mismatch';end if;
 -- Compare the registered lineup to the ordered, rehearsed team after the permanent-ID map.
 if (select count(distinct t.team_id)
  from jsonb_array_elements(rosters) z
  join public.team_season_rosters t on t.team_id::text=z->>'teamId' and t.coach_id::text=z->>'coachId'
  where t.season_id=r.next_season_id and t.transition_plan_id=p_id
  and jsonb_array_length(t.match_team->'players')=35
  and t.match_team=jsonb_set(z->'matchTeam','{players}',(
   select jsonb_agg(jsonb_set(e.value,'{id}',to_jsonb(coalesce(generated->>(e.value->>'id'),e.value->>'id'))) order by e.n)
   from jsonb_array_elements(z->'matchTeam'->'players') with ordinality e(value,n)
  )))<>18 then return 'roster-mismatch';end if;
 return 'qualified';
end $function$
;
-- The immutable competition receipt chooses between the original plan and the exact exception.
CREATE FUNCTION private.regular_engine_source_v1(p_id uuid, p_plan jsonb, p_def jsonb)
 RETURNS text
 LANGUAGE sql
 IMMUTABLE STRICT
 SET search_path TO ''
AS $function$
 select case
  when not (p_def ? 'engineDecision') then p_plan->'engineTarget'->>'sourceSHA256'
  when p_id::text=a->>'plan'
    and encode(sha256(convert_to(p_plan::text,'UTF8')),'hex')=a->>'planSHA256'
    and p_def->>'engineVersion'=a->>'version'
    and p_def->>'engineSourceSHA256'=a->>'source'
    and p_def->'engineDecision'=jsonb_build_object('approval',a->>'approval','qualification',a->>'qualification','rosterSHA256',a->>'rosterSHA256')
    then a->>'source'
 end from (select private.rc2_release_record_v1() a) q
$function$
;
-- False is reserved for other competition families. A bad regular-season identity must
-- raise before any trigger can silently skip condition evidence or championship checks.
CREATE FUNCTION private.regular_engine_bound_v1(p_id uuid, p_def jsonb)
 RETURNS boolean
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare
  src text := p_def->>'engineSourceSHA256';
  v text := private.regular_engine_version_v1(src);
  planned text;
begin
 if p_def->'formatDecision'->>'id' is distinct from 'century-league-divisional'
    and p_def->>'conditionPolicy' is distinct from 'century-match-conditions-v1'
    and v is null and not exists (select 1 from private.season_management_plans p
     where p.id=p_id and p.policy_id='century-league-divisional') then
   return false;
 end if;
 select private.regular_engine_source_v1(p.id,p.plan,p_def) into planned
   from private.season_management_plans p
   where p.id=p_id and p.policy_id='century-league-divisional';
 if v is null or v is distinct from p_def->>'engineVersion'
    or src is distinct from planned or planned is null
    or p_def->'formatDecision'->>'id' is distinct from 'century-league-divisional'
    or p_def->'formatDecision'->>'seasonPlanId' is distinct from p_id::text
    or p_def->>'conditionPolicy' is distinct from 'century-match-conditions-v1' then
   raise exception 'Unrecognized or inconsistent regular-season engine binding' using errcode='P2101';
 end if;
 return true;
end $function$
;
-- The same identity and the same saved input are required for a fresh proposal,
-- a retry under a new request ID, and the proposal used for acceptance.
CREATE FUNCTION private.regular_engine_proposal_v1(p_stream uuid, p_result jsonb)
 RETURNS boolean
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select exists (
  select 1 from private.official_fixture_metadata m
  join public.competitions c on c.id=m.competition_id
  join private.official_v2_condition_pins pin on pin.fixture_id=m.fixture_id
  join private.official_fixture_inputs i on i.fixture_id=m.fixture_id
  where m.stream_id=p_stream and m.fixture_id::text=p_result->>'id'
    and private.regular_engine_bound_v1(c.id,c.definition)
    and c.definition->>'engineVersion'=p_result->>'engineVersion'
    and i.match_input=p_result->'input' and pin.payload::jsonb->'input'=i.match_input
    and pin.payload::jsonb->>'engineSourceSHA256'=c.definition->>'engineSourceSHA256'
    and i.match_input->'provenance'->>'competitionId'=c.id::text
    and i.match_input->'provenance'->>'engineSourceSHA256'=c.definition->>'engineSourceSHA256'
    and i.match_input->>'id'=m.fixture_id::text
 )
$function$
;
REVOKE ALL ON FUNCTION private.regular_engine_version_v1(text) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.regular_engine_version_v1(text) TO service_role;
REVOKE ALL ON FUNCTION private.rc2_release_record_v1() FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.rc2_release_record_v1() TO service_role;
GRANT EXECUTE ON FUNCTION private.rc2_release_record_v1() TO registry_projection_reader_v1;
REVOKE ALL ON FUNCTION private.rc2_movement_matches_v1(uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.rc2_movement_matches_v1(uuid) TO service_role;
REVOKE ALL ON FUNCTION private.rc2_ready_before_registration_v1(uuid,uuid) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.rc2_ready_before_registration_v1(uuid,uuid) TO service_role;
REVOKE ALL ON FUNCTION private.regular_engine_source_v1(uuid,jsonb,jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.regular_engine_source_v1(uuid,jsonb,jsonb) TO service_role;
GRANT EXECUTE ON FUNCTION private.regular_engine_source_v1(uuid,jsonb,jsonb) TO registry_projection_reader_v1;
REVOKE ALL ON FUNCTION private.regular_engine_bound_v1(uuid,jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.regular_engine_bound_v1(uuid,jsonb) TO service_role;
REVOKE ALL ON FUNCTION private.regular_engine_proposal_v1(uuid,jsonb) FROM public, anon, authenticated;
GRANT EXECUTE ON FUNCTION private.regular_engine_proposal_v1(uuid,jsonb) TO service_role;
CREATE OR REPLACE FUNCTION private.guard_v2_accept_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare f uuid; c uuid; slot jsonb;
begin
 if new.payload->'operation'->>'type'<>'accept' then return new;end if;
 f:=(new.payload->'accepted'->>'fixtureId')::uuid;
 select m.competition_id into c from private.official_fixture_metadata m join public.competitions co on co.id=m.competition_id where m.fixture_id=f and private.regular_engine_bound_v1(co.id,co.definition);
 if c is null then return new;end if;
 if not exists (
  select 1 from private.competition_operation_proposals_candidate p
  where p.stream_id=new.stream_id and p.id=new.source_proposal_id and p.fixture_id=f::text
    and p.result_sha256=new.payload->'accepted'->>'resultSHA256'
    and p.result_sha256=new.payload->'operation'->>'resultSHA256'
    and private.regular_engine_proposal_v1(p.stream_id,p.result)
 ) then raise exception 'Accepted proposal differs from registered engine or evidence';end if;
 perform private.require_v2_release_v1(c);slot:=private.v2_slot_v1(f);
 if (slot->>'conditional')::boolean and private.v2_series_state_v1(c)<>'split' then raise exception 'Championship correction requires commissioner review before third match acceptance';end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION private.guard_v2_close_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare state text;
begin
 if new.status='complete' and private.regular_engine_bound_v1(new.id,new.definition) then
 state:=private.v2_series_state_v1(new.id);
 if state='pending' or (state='split' and not exists(select 1 from private.season_management_plans p cross join lateral jsonb_array_elements(p.plan->'slots') x join public.official_result_dispositions d on private.v2_root_v1(d.fixture_id)=(x.value->>'id')::uuid and d.voided_by is null where p.id=new.id and (x.value->>'conditional')::boolean)) then raise exception 'Required championship match remains outstanding';end if;
 end if;return new;
end $function$
;
CREATE OR REPLACE FUNCTION private.guard_v2_fixture_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare ctx jsonb; f public.competition_fixtures;
begin
 if not exists(select 1 from public.competitions c where c.id=new.competition_id and private.regular_engine_bound_v1(c.id,c.definition)) then return new;end if;
 ctx:=private.v2_fixture_v1(new.fixture_id);select * into f from public.competition_fixtures where id=new.fixture_id;
 if f.competition_id is distinct from new.competition_id
    or f.match_input->'provenance'->>'competitionId' is distinct from new.competition_id::text
    or f.match_input->'provenance'->>'engineSourceSHA256' is distinct from ctx->>'engineSourceSHA256'
    then raise exception 'Fixture and registered engine must agree';end if;
 if ctx->'teamIds' is distinct from jsonb_build_array(f.match_input->'teams'->0->>'id',f.match_input->'teams'->1->>'id') then raise exception 'V2 replacement must preserve scheduled clubs and host';end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION private.guard_v2_pin_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if exists(select 1 from private.official_fixture_metadata m join public.competitions c on c.id=m.competition_id where m.fixture_id=new.fixture_id and private.regular_engine_bound_v1(c.id,c.definition)) then
 if not exists(select 1 from private.official_v2_condition_pins p
   join private.official_fixture_metadata m on m.fixture_id=p.fixture_id
   join public.competitions c on c.id=m.competition_id
   where p.fixture_id=new.fixture_id and p.payload::jsonb->'input'=new.match_input
     and p.payload::jsonb->>'engineSourceSHA256'=c.definition->>'engineSourceSHA256'
     and new.match_input->'provenance'->>'competitionId'=c.id::text
     and new.match_input->'provenance'->>'engineSourceSHA256'=c.definition->>'engineSourceSHA256') then raise exception 'V2 requires retained condition evidence';end if;
 end if;return new;
end $function$
;
CREATE OR REPLACE FUNCTION public.register_official_v2_season_v1(p_actor uuid, p_plan uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare check_status text; approval jsonb; build text; machine_version text; p private.season_management_plans; r private.season_transition_registrations; g private.official_release_gates; c public.competitions; slot jsonb; definition jsonb; source jsonb; f jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform private.require_v2_release_v1(p_plan);
 select * into p from private.season_management_plans where id=p_plan;
 if p.policy_id<>'century-league-divisional' or p.player_pool_key<>'century-men' or p.category<>'men' then raise exception 'Unsupported regular-season scope';end if;
 perform pg_advisory_xact_lock(hashtext('century-official-create'),hashtext(p.category));
 select * into r from private.season_transition_registrations where plan_id=p_plan;
 if not found then raise exception 'Registered transition rosters required';end if;
 build:=p.plan->'engineTarget'->>'sourceSHA256';
 machine_version:=private.regular_engine_version_v1(build);
 if machine_version is null then raise exception 'Unknown regular-season engine release';end if;
 select * into c from public.competitions where id=p_plan;
 if found then
  if c.season_id<>r.next_season_id or c.definition->'formatDecision'->>'seasonPlanId' is distinct from p_plan::text or not private.regular_engine_bound_v1(c.id,c.definition) then raise exception 'Conflicting competition registration';end if;
  return jsonb_build_object('id',c.id,'added',false,'revision',c.revision);
 end if;
 source:=public.season_opening_source_v1(p_actor,p.opening_source->>'kind',(p.opening_source->>'id')::uuid);
 if source<>p.opening_source then raise exception 'Predecessor changed; review required';end if;
 if (select count(*) from public.team_season_rosters where season_id=r.next_season_id and transition_plan_id=p_plan)<>18 then raise exception 'Complete registered rosters required';end if;
 perform private.require_official_ready_v1(p.category);
 select * into g from private.official_release_gates where category=p.category;
 if g.stream_id is null then raise exception 'Existing official availability journal required';end if;
 check_status:=private.rc2_ready_before_registration_v1(p_plan,g.stream_id);
 if check_status='qualified' then
  approval:=private.rc2_release_record_v1();
  build:=approval->>'source';
  machine_version:=private.regular_engine_version_v1(build);
  if machine_version is null or machine_version is distinct from approval->>'version' then raise exception 'Release identity mismatch';end if;
 end if;
 definition:=jsonb_build_object('id',p_plan,'name','Century League '||p.season_month,'seasonKey',p.season_month,'category',p.category,'classification','competitive','engineVersion',machine_version,'engineSourceSHA256',build,'formatDecision',jsonb_build_object('id',p.policy_id,'version',p.policy_version,'seasonPlanId',p_plan,'reference','Approved versioned regular-season plan'),'historyScopeId',p.player_pool_key,'countsForForm',true,'conditionPolicy','century-match-conditions-v1','recoveryPolicy',g.policy);
 if exists(select 1 from private.official_v2_release where pool_key=p.player_pool_key and discipline_enabled) then definition:=definition||jsonb_build_object('disciplinePolicy','century-discipline-v2-interim-v1');end if;
 if check_status='qualified' then
  definition:=definition||jsonb_build_object('engineDecision',jsonb_build_object('approval',approval->>'approval','qualification',approval->>'qualification','rosterSHA256',approval->>'rosterSHA256'));
 end if;
 if not private.regular_engine_bound_v1(p_plan,definition) then raise exception 'Unrecognized competition engine';end if;
 insert into public.competitions(id,season_id,competition_category,classification,name,definition,definition_sha256,created_by)
 values(p_plan,r.next_season_id,p.category,'competitive',definition->>'name',definition,encode(sha256(convert_to(definition::text,'UTF8')),'hex'),p_actor);
 insert into private.official_competition_bindings values(p_plan,g.stream_id);
 for slot in select value from jsonb_array_elements(p.plan->'slots') where not (value->>'conditional')::boolean order by (value->>'startsAt')::timestamptz,value->>'id' loop
  f:=jsonb_build_object('id',slot->>'id','roundId',(slot->>'stageId')||' '||(slot->>'round'),'matchDate',((slot->>'startsAt')::timestamptz at time zone (p.plan->>'timeZone'))::date,'teamIds',jsonb_build_array(slot->>'homeTeamId',slot->>'awayTeamId'));
  perform private.insert_official_fixture_v1(p_plan,f,slot->>'seed');
 end loop;
 insert into public.competition_audit(competition_id,actor_id,action,detail) values(p_plan,p_actor,'created',jsonb_build_object('journalId',g.stream_id,'engineSelection',check_status,'formatDecision',definition->'formatDecision','engineSourceSHA256',definition->>'engineSourceSHA256'));
 return jsonb_build_object('id',p_plan,'added',true,'revision',0);
end $function$
;
CREATE OR REPLACE FUNCTION private.regular_v2_control_guard_v1()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if not exists(select 1 from private.season_management_plans p join public.competitions c on c.id=p.id join private.official_competition_bindings b on b.competition_id=c.id join public.app_users a on a.user_id=new.actor_id
 where p.id=new.plan_id and p.player_pool_key=new.pool_key and b.stream_id=new.stream_id and a.role='commissioner' and private.regular_engine_bound_v1(c.id,c.definition)) then raise exception 'Canonical v2 plan and official stream required';end if;
 return new;
end $function$
;
CREATE OR REPLACE FUNCTION private.regular_v2_preflight_v1(p_fixture uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m private.official_fixture_metadata; c private.regular_v2_control; j private.regular_v2_jobs; w private.regular_v2_jobs;
 s jsonb; journal jsonb; blockers text[]:='{}'; cases jsonb; counts jsonb;
begin
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into c from private.regular_v2_control where plan_id=m.competition_id;
 select * into j from private.regular_v2_jobs where fixture_id=p_fixture and phase='match';
 select * into w from private.regular_v2_jobs where fixture_id=p_fixture and phase='weather';
 s:=private.v2_slot_v1(p_fixture);
 if s is null or not exists(select 1 from public.competitions co where co.id=m.competition_id and private.regular_engine_bound_v1(co.id,co.definition)) then blockers:=array_append(blockers,'Fixture or engine identity requires review');end if;
 if j.id is null or w.id is null then blockers:=array_append(blockers,'Scheduled runner job missing');end if;
 if not coalesce(c.enabled,false) or c.paused then blockers:=array_append(blockers,'Match runner disabled or paused');end if;
 if not exists(select 1 from public.competitions where id=m.competition_id and status='active') then blockers:=array_append(blockers,'Competition not active');end if;
 if not exists(select 1 from private.season_management_plans p join private.official_v2_release g on g.pool_key=p.player_pool_key where p.id=m.competition_id and g.enabled and p.plan->'engineTarget'->>'sourceSHA256'=g.engine_source) then blockers:=array_append(blockers,'Official engine release not enabled');end if;
 if private.regular_emergency_held_v1(p_fixture) then blockers:=array_append(blockers,'Declared emergency hold');end if;
 if (s->>'conditional')::boolean and private.v2_series_state_v1(m.competition_id)<>'split' then blockers:=array_append(blockers,'Championship series requires review');end if;
 if exists(select 1 from private.official_fixture_metadata where source_fixture_id=p_fixture) or exists(select 1 from public.official_result_dispositions where fixture_id=p_fixture and voided_by is not null) then blockers:=array_append(blockers,'Voided or superseded fixture');end if;
 if m.replaces_result_id is null and exists(select 1 from private.official_fixture_metadata old cross join lateral private.v2_slot_v1(old.fixture_id) x
  where old.competition_id=m.competition_id and private.v2_root_v1(old.fixture_id)<>private.v2_root_v1(p_fixture)
  and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=old.fixture_id)
  and (x->>'startsAt')::timestamptz<(s->>'startsAt')::timestamptz
  and (x->>'homeTeamId' in (s->>'homeTeamId',s->>'awayTeamId') or x->>'awayTeamId' in (s->>'homeTeamId',s->>'awayTeamId'))
  and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=old.fixture_id and d.voided_by is null))
 then blockers:=array_append(blockers,'Earlier match for a participating club remains unaccepted');end if;
 journal:=private.regular_v2_journal_readiness_v1(p_fixture);
 if journal is null then return jsonb_build_object('blockers',jsonb_build_array('Readiness could not be verified'),'cases','[]'::jsonb);end if;
 cases:=journal->'cases';counts:=journal->'eligibleCounts';
 if jsonb_array_length(cases)>0 then blockers:=array_append(blockers,'Disciplinary review required: '||(select string_agg(distinct case coalesce(x->>'name','') when '' then 'unnamed player' else x->>'name' end,', ' order by case coalesce(x->>'name','') when '' then 'unnamed player' else x->>'name' end) from jsonb_array_elements(cases) x));end if;
 if jsonb_array_length(journal->'reviews')>0 then blockers:=array_append(blockers,'Affected match correction review required');end if;
 if (journal->>'closed')::boolean then blockers:=array_append(blockers,'Competition journal closed');end if;
 if jsonb_array_length(counts)<>2 or exists(select 1 from jsonb_array_elements_text(counts) n where n::int<15) then blockers:=array_append(blockers,'Fewer than 15 eligible players on a participating team');end if;
 if (journal->>'eligibilityChanged')::boolean then blockers:=array_append(blockers,'Saved match eligibility changed; audited recovery required');end if;
 if not exists(select 1 from private.official_v2_weather_pins where fixture_id=p_fixture)
  and (w.status in ('failed','blocked','retry') or j.kickoff_at<=private.regular_v2_now_v1()) then blockers:=array_append(blockers,'Weather preparation incomplete' || coalesce(' ('||w.last_code||')',''));end if;
 if j.status in ('failed','blocked','retry') and j.last_code is distinct from 'commissioner_review' then blockers:=array_append(blockers,'Match execution '||j.status||coalesce(' ('||j.last_code||')',''));end if;
 return jsonb_build_object('blockers',to_jsonb(blockers),'cases',cases,'reviews',journal->'reviews','eligibleCounts',counts);
exception when sqlstate 'P2101' then
 return jsonb_build_object('blockers',jsonb_build_array('Fixture or engine identity requires review'),'cases','[]'::jsonb);
when others then
 -- A diagnostic failure must never permit execution or hide the Inbox's other notices.
 return jsonb_build_object('blockers',jsonb_build_array('Readiness could not be verified; technical attention required'),'cases','[]'::jsonb);
end $function$
;
CREATE OR REPLACE FUNCTION private.settle_v2_discipline_v1(p_actor uuid, p_stream uuid, p_source uuid)
 RETURNS void
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare s private.competition_operation_streams_candidate; e private.competition_operation_events_candidate; p private.competition_operation_proposals_candidate; c public.competitions; source jsonb; active jsonb; prior_decisions jsonb; d jsonb; op jsonb; ev jsonb; eid uuid;
begin
 select * into s from private.competition_operation_streams_candidate where id=p_stream for update;
 if not found or s.purpose<>'official' then return;end if;
 select * into e from private.competition_operation_events_candidate where stream_id=p_stream and id=p_source;
 if not found or e.payload->'operation'->>'type' is distinct from 'accept' then return;end if;
 source:=e.payload->'accepted';
 select * into c from public.competitions where id=(source->>'competitionId')::uuid;
 if c.definition->>'disciplinePolicy' is distinct from 'century-discipline-v2-interim-v1' or not private.regular_engine_bound_v1(c.id,c.definition) or c.definition->'formatDecision'->>'id' is distinct from 'century-league-divisional' then return;end if;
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
end $function$
;
CREATE OR REPLACE FUNCTION public.stage_operations_proposal_candidate_v1(p_actor uuid, p_stream_id uuid, p_proposal_id uuid, p_result jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare valid_regular boolean:=false; s private.competition_operation_streams_candidate; p private.competition_operation_proposals_candidate; begin
  perform private.require_match_commissioner_v1(p_actor);
  select * into s from private.competition_operation_streams_candidate where id=p_stream_id for update;
  if not found then raise exception 'Unknown validation operations stream'; end if;
  if s.purpose='official' and p_result->>'engineVersion' is distinct from '0.2.0-availability-candidate' then
    valid_regular:=private.regular_engine_proposal_v1(s.id,p_result);
  end if;
  select * into p from private.competition_operation_proposals_candidate where stream_id=s.id and (id=p_proposal_id or fixture_id=p_result->>'id');
  if found then
    if (p.id is distinct from p_proposal_id and not valid_regular)
      or (p_result->>'engineVersion' is distinct from '0.2.0-availability-candidate' and not valid_regular)
      or p.result is distinct from p_result then raise exception 'Conflicting saved proposal'; end if;
    return jsonb_build_object('id',p.id,'added',false,'sha256',p.result_sha256);
  end if;
  if (p_result->>'engineVersion' is distinct from '0.2.0-availability-candidate' and not valid_regular)
    or (s.purpose='official' and exists(select 1 from private.official_fixture_metadata m join public.competitions c on c.id=m.competition_id where m.stream_id=s.id and m.fixture_id::text=p_result->>'id' and c.definition->>'engineVersion' is distinct from p_result->>'engineVersion')) or p_result->>'status' is distinct from 'complete'
    or p_result->'input'->'provenance'->>'classification' is distinct from 'competitive'
    or p_result->'input'->'provenance'->>'competitionCategory' is distinct from s.category
    or jsonb_array_length(p_result->'players') is distinct from 70 or coalesce(length(p_result->>'id'),0)=0
    or p_result->>'id' is distinct from p_result->'input'->>'id' then raise exception 'Complete scoped candidate result required'; end if;
  if octet_length(p_result::text)>16777216 then raise exception 'Candidate proposal exceeds storage guard'; end if;
  insert into private.competition_operation_proposals_candidate(stream_id,id,fixture_id,result,result_sha256,generated_by)
    values(s.id,p_proposal_id,p_result->>'id',p_result,encode(sha256(convert_to(p_result::text,'UTF8')),'hex'),p_actor) returning * into p;
  return jsonb_build_object('id',p.id,'added',true,'sha256',p.result_sha256);
end $function$
;
CREATE OR REPLACE FUNCTION private.v2_fixture_v1(p_fixture uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
declare m private.official_fixture_metadata; c public.competitions; p private.season_management_plans; slot jsonb;
begin
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into c from public.competitions where id=m.competition_id;select * into p from private.season_management_plans where id=c.id;slot:=private.v2_slot_v1(p_fixture);
 if slot is null or not private.regular_engine_bound_v1(c.id,c.definition) then raise exception 'Unknown canonical v2 fixture';end if;
 return jsonb_build_object('id',p_fixture,'competitionId',c.id,'seasonId',c.season_id,'historyScopeId',p.player_pool_key,'purpose','official','weatherMethod','forecast','teamIds',jsonb_build_array(slot->>'homeTeamId',slot->>'awayTeamId'),'homeTeamId',slot->>'homeTeamId','kickoffAt',slot->>'startsAt','engineSourceSHA256',c.definition->>'engineSourceSHA256','venue',slot->'venue');
end $function$
;
CREATE OR REPLACE FUNCTION private.world_progression_candidates_v1(p_now timestamp with time zone)
 RETURNS TABLE(plan_id uuid, actor_id uuid, pool_key text, month_at date, ready text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select p.id,w.actor_id,p.player_pool_key,(p.season_month||'-01')::date,
 case
 when c.id is not null and c.classification='competitive' and c.player_database_key=p.player_pool_key
 and c.definition->'formatDecision'->>'seasonPlanId'=p.id::text
 and c.definition->'formatDecision'->>'id'=p.policy_id
 and c.definition->'formatDecision'->>'version'=p.policy_version::text
 and c.definition->>'engineSourceSHA256'=private.regular_engine_source_v1(p.id,p.plan,c.definition)
 and exists(select 1 from private.season_transition_registrations tr where tr.plan_id=p.id and tr.next_season_id=c.season_id)
 and exists(select 1 from private.official_competition_bindings b where b.competition_id=p.id) then 'registered'
 when c.id is not null then 'review-required'
 when ws.status='review-required' then 'review-required'
 when private.movement_required_v2(p.id) and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id and m.enabled)
 or not private.movement_runner_ready_v2(p.id)) then 'waiting-release'
 when private.movement_required_v2(p.id) and not private.movement_before_buffer_v2(p.id,p_now) then 'technical-attention'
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
 and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id)
 or exists(select 1 from private.movement_scope_v2() s where s.plan=p.id and (select count(*) from private.movement_rounds_v2 r where r.plan_id=p.id)=s.first_day-s.opening)
 or (private.movement_required_v2(p.id) and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id and m.enabled)
 or not private.movement_runner_ready_v2(p.id) or not private.movement_before_buffer_v2(p.id,p_now))))
 and p.season_month=to_char(p_now at time zone 'America/New_York','YYYY-MM')
 and p_now>=((p.season_month||'-01')::date::timestamp+interval '1 hour') at time zone 'America/New_York';
$function$
;
CREATE OR REPLACE FUNCTION private.registry_season_snapshot_v1(p_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p private.season_management_plans; c public.competitions; results jsonb;
begin
 select * into p from private.season_management_plans where id=p_id;if not found then raise exception 'Unknown season plan';end if;
 select * into c from public.competitions where id=p_id;
 if c.id is null then return jsonb_build_object('officialStatus','unregistered','revision',null,'results','[]'::jsonb);end if;
 if c.classification<>'competitive' or c.competition_category<>p.category or not exists(select 1 from private.official_competition_bindings where competition_id=c.id)
  or not exists(select 1 from public.seasons se where se.id=c.season_id and se.competition_category=p.category and to_char(se.starts_on,'YYYY-MM')=p.season_month)
  or c.definition->>'engineSourceSHA256' is distinct from private.regular_engine_source_v1(p.id,p.plan,c.definition)
  or c.definition->'formatDecision'->>'seasonPlanId' is distinct from p.id::text
  or c.definition->'formatDecision'->>'id' is distinct from p.policy_id
  or c.definition->'formatDecision'->>'version' is distinct from p.policy_version::text
 then raise exception 'Official plan binding mismatch';end if;
 with recursive chain(root_id,fixture_id) as (
 select (value->>'id')::uuid,(value->>'id')::uuid from jsonb_array_elements(p.plan->'slots')
 union all select ch.root_id,m.fixture_id from chain ch join private.official_fixture_metadata m on m.source_fixture_id=ch.fixture_id where m.competition_id=p_id
 ) select coalesce(jsonb_agg(jsonb_build_object('slotId',ch.root_id,'fixtureId',ch.fixture_id,'resultId',d.accepted_event_id,'teamIds',jsonb_build_array(pr.result->'input'->'teams'->0->>'id',pr.result->'input'->'teams'->1->>'id'),'scores',pr.result->'scores','winner',pr.result->'winner') order by ch.root_id,d.accepted_event_id),'[]'::jsonb) into results
 from chain ch join public.competition_fixtures f on f.id=ch.fixture_id and f.competition_id=p_id
 join public.official_result_dispositions d on d.fixture_id=f.id and d.voided_by is null
 join public.match_results a on a.fixture_id=f.id join public.match_proposals pr on pr.id=a.proposal_id;
 -- Refuse to ignore an accepted result that is not part of the immutable planned slots/chain.
 if (select count(*) from public.official_result_dispositions d join public.competition_fixtures f on f.id=d.fixture_id where f.competition_id=p_id and d.voided_by is null)<>jsonb_array_length(results) then raise exception 'Unmapped official accepted fixture';end if;
 return jsonb_build_object('officialStatus',c.status,'revision',c.revision,'results',results);
end $function$
;
DO $check$
begin
 perform private.regular_engine_bound_v1(c.id,c.definition) from public.competitions c;
 if exists (select 1 from private.competition_operation_proposals_candidate p
   join private.official_fixture_metadata m on m.stream_id=p.stream_id and m.fixture_id::text=p.fixture_id
   join public.competitions c on c.id=m.competition_id
   where c.definition->'formatDecision'->>'id'='century-league-divisional'
    and not private.regular_engine_proposal_v1(p.stream_id,p.result))
 then raise exception 'Existing regular-season proposal or pin mismatch';end if;
end $check$;
DO $audit$
declare f record;
begin
 for f in select * from (values
  ('private.guard_v2_accept_v1()','130f2c167195a570d3073f3b77d6d2be9d911eb2ff368135b6ffc4324e733907'),
  ('private.guard_v2_close_v1()','76416f77e1b2690b40f4e0ffe5b9c8cbafa199670c2c8e5f04a2887629683d0a'),
  ('private.guard_v2_fixture_v1()','31f3ec319c15776b5e4e1044f6bbdcbb8a8c58c07ce0a39a30406ed2233b556a'),
  ('private.guard_v2_pin_v1()','6740ec23f5ae25650b640ce15d894594f498c94cd3eae7f20f229221aba7ac54'),
  ('public.register_official_v2_season_v1(uuid,uuid)','f8446b7c1d6335472fcb79053bb57f909c15791db884a7d8ebab69a0ad1bb35c'),
  ('private.regular_v2_control_guard_v1()','b8c5840831ddc1a47fe17ab4cb6262ffe4897830c04627387e0282505a2b413c'),
  ('private.regular_v2_preflight_v1(uuid)','d790f4d694e85eb83ca6fac60e4852ddfc75b6e8dd37175853913335a4d2cb0b'),
  ('private.settle_v2_discipline_v1(uuid,uuid,uuid)','a70829ed685b6bc9b825bf0a77232f2ef0d661652d4952038e5174d8b062b4b6'),
  ('public.stage_operations_proposal_candidate_v1(uuid,uuid,uuid,jsonb)','84dd1de2b007f6079f62bf9c67203dbaa0aca4568d893bd5a897c46afe070b31'),
  ('private.v2_fixture_v1(uuid)','ad6621db66898333739dcd964962f1a07f8da5fd09dad723538a5877ed92dd6e'),
  ('private.world_progression_candidates_v1(timestamp with time zone)','2b81159e22f9985c726daa1031cf40385b7a92eea6ec74a15790c5e535cd72f8'),
  ('private.registry_season_snapshot_v1(uuid)','b168f06d92227dabb31cf9835865f0b06650e251c475de6e9327a109148ba4d7'),
  ('private.regular_engine_version_v1(text)','6ee2d7a2e55dd5b34f914641af9e1ed9bb87f13b2e502bc5efc9cf6ccea87d3c'),
  ('private.rc2_release_record_v1()','223774f1dc16d71d31450c7f10778284572a4867ce87683fda1a66ee72e50640'),
  ('private.rc2_movement_matches_v1(uuid)','d0a802586494c036b6275c98b3582d763ac208cfca4b5bb3d81bc8adc8e910ec'),
  ('private.rc2_ready_before_registration_v1(uuid,uuid)','b4f117c285ce7a79922e2eaff4dd14174be3aa3c15d1840beea24754bca60d47'),
  ('private.regular_engine_source_v1(uuid,jsonb,jsonb)','e8105536d0fdcac6508684173b14ed6f326d98c3326338a646fe6d523ba05e3a'),
  ('private.regular_engine_bound_v1(uuid,jsonb)','e53867adf2d1e07b8d742f6e6ffa056adfeb9611bc9d74e3e06f00d85a838890'),
  ('private.regular_engine_proposal_v1(uuid,jsonb)','eaefc107fd878ad81cb47a7d6127380c04664706babef4475811301f4994776d')
 ) expected(sig,digest) loop
  if encode(sha256(convert_to(pg_get_functiondef(to_regprocedure(f.sig)),'UTF8')),'hex')
       is distinct from f.digest then raise exception 'Function baseline changed or missing %',f.sig;end if;
 end loop;
end $audit$;
COMMIT;
