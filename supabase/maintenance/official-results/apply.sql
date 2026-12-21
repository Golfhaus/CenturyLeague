-- Run as a single transaction in a quiet window. No cron, gates or jobs are changed.
begin;
set local lock_timeout = '3s';
set local statement_timeout = '90s';
set local search_path = '';
lock table private.regular_v2_control, private.scheduled_official_control,
 private.competition_operation_proposals_candidate, private.competition_operation_events_candidate,
 private.official_fixture_metadata, private.official_fixture_inputs, public.match_results,
 public.official_result_dispositions in share row exclusive mode;
lock table public.match_proposals in access exclusive mode;
do $check$
begin
 if exists(select from private.regular_v2_control where active_job is not null)
    or exists(select from private.scheduled_official_control where active_job is not null)
 then raise exception 'Official runner in progress'; end if;
 if not exists(select from pg_trigger where tgrelid='public.match_proposals'::regclass
       and tgname='match_proposals_immutable' and tgenabled='O')
    or not exists(select from pg_trigger where tgrelid='public.match_proposals'::regclass
       and tgname='guard_official_proposal_registration' and tgenabled='O')
    or not exists(select from pg_trigger where tgrelid='private.competition_operation_proposals_candidate'::regclass
       and tgname='operation_proposal_candidate_immutable' and tgenabled='O')
    or not exists(select from pg_trigger where tgrelid='private.competition_operation_proposals_candidate'::regclass
       and tgname='mirror_official_proposal' and tgenabled='O')
 then raise exception 'Required immutability or registration trigger missing'; end if;
 -- Refuse to overwrite changes made after qualification.
 if exists(select from (values
 ('private.guard_official_registration_v1()'::regprocedure,'cd5767a966268aff68d9bdfc8ae30121'),
 ('public.registry_competition_match_v1(uuid,uuid)'::regprocedure,'25bf9961179467c8f965ccc798a48aa5'),
 ('public.registry_player_competitive_stats_v1(text,uuid)'::regprocedure,'52c925826873c5a37b3ff05a744e0452'),
 ('public.season_transition_source_legacy_v1(uuid,uuid)'::regprocedure,'4ddb64f5ddc25cc53e839b20568e69ad')
 ) v(fn,expected) join pg_proc p on p.oid=v.fn where md5(p.prosrc)<>v.expected)
 then raise exception 'Official result dependency drift'; end if;
end $check$;

-- Keep only the fields used by fixture/record views, form, championship and
-- season snapshots. Existing id, fixture_id and result_sha256 identify the
-- immutable proposal within the fixture's bound stream. No journal ID exposed.
create function private.official_reference_v1(r jsonb) returns jsonb
language sql immutable strict security invoker set search_path='' as $$
 select jsonb_build_object('storage','official-reference-v1','scores',r->'scores','winner',r->'winner',
   'input',jsonb_build_object('teams',jsonb_build_array(
    jsonb_build_object('id',r#>'{input,teams,0,id}','name',r#>'{input,teams,0,name}'),
    jsonb_build_object('id',r#>'{input,teams,1,id}','name',r#>'{input,teams,1,name}'))))
$$;
revoke all on function private.official_reference_v1(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.official_reference_v1(jsonb) to service_role;

-- Private, fixed query. No API role gets this privilege or new table access.
-- Both public projections authenticate the viewer before reaching this function.
create function private.accepted_ledger_v1(fixture uuid, proposal uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare ledger jsonb; digest text;
begin
 select j.result,p.result_sha256 into strict ledger,digest
 from public.match_results a
 join public.match_proposals p on p.id=a.proposal_id and p.fixture_id=a.fixture_id
 join private.official_fixture_metadata m on m.fixture_id=a.fixture_id
 join public.official_result_dispositions d on d.fixture_id=m.fixture_id and d.stream_id=m.stream_id and d.voided_by is null
 join private.competition_operation_proposals_candidate j on j.stream_id=m.stream_id and j.id=p.id
    and j.fixture_id=m.fixture_id::text and j.result_sha256=p.result_sha256 and j.generated_by=p.generated_by
 join private.competition_operation_events_candidate e on e.stream_id=m.stream_id and e.id=d.accepted_event_id
    and e.source_proposal_id=p.id and e.payload#>>'{accepted,resultSHA256}'=p.result_sha256
    and e.payload#>>'{accepted,fixtureId}'=m.fixture_id::text and e.payload#>>'{accepted,competitionId}'=m.competition_id::text
 where a.fixture_id=fixture and a.proposal_id=proposal and p.result=private.official_reference_v1(j.result);
 if digest is distinct from encode(sha256(convert_to(ledger::text,'UTF8')),'hex')
 then raise exception 'Official ledger integrity failure'; end if;
 return ledger;
end $$;
revoke all on function private.accepted_ledger_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function private.accepted_ledger_v1(uuid,uuid) to registry_projection_reader_v1;

-- Bidirectional reconciliation. A staged, unmatched or damaged proposal
-- stops maintenance. Voided acceptances remain historical evidence.
do $reconcile$
begin
 if exists(
  with official as (
   select p.*,f.competition_id from public.match_proposals p
   join public.competition_fixtures f on f.id=p.fixture_id
   join public.competitions c on c.id=f.competition_id where c.classification='competitive'
  ), journal as (
   select j.* from private.competition_operation_proposals_candidate j
   join private.competition_operation_streams_candidate s on s.id=j.stream_id where s.purpose='official'
  )
  select from official p full join journal j on j.id=p.id and j.fixture_id=p.fixture_id::text
  left join private.official_fixture_metadata m on m.fixture_id=p.fixture_id and m.stream_id=j.stream_id and m.competition_id=p.competition_id
  left join private.official_fixture_inputs i on i.fixture_id=m.fixture_id
  left join public.match_results a on a.fixture_id=m.fixture_id and a.proposal_id=p.id
  left join public.official_result_dispositions d on d.fixture_id=a.fixture_id and d.stream_id=m.stream_id
  left join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id and e.source_proposal_id=p.id
  where p.id is null or j.id is null or m.fixture_id is null or e.id is null
   or e.actor_id is distinct from a.accepted_by or p.generated_by is distinct from j.generated_by
   or p.result_sha256 is distinct from j.result_sha256 or j.result_sha256 is distinct from encode(sha256(convert_to(j.result::text,'UTF8')),'hex')
   or j.result->>'id' is distinct from j.fixture_id or j.result->>'status' is distinct from 'complete'
   or j.result->'input' is distinct from i.match_input or i.input_sha256 is distinct from encode(sha256(convert_to(i.match_input::text,'UTF8')),'hex')
   or e.payload#>>'{accepted,proposalId}' is distinct from p.id::text
   or e.payload#>>'{accepted,fixtureId}' is distinct from j.fixture_id
   or e.payload#>>'{accepted,competitionId}' is distinct from m.competition_id::text
   or e.payload#>>'{accepted,resultSHA256}' is distinct from j.result_sha256
   or p.result::text is distinct from j.result::text
 ) then raise exception 'Official ledger reconciliation failed'; end if;
end $reconcile$;

-- The table is exclusively locked until commit. Only this named trigger
-- is suspended, only for this update. A failed transaction restores it.
alter table public.match_proposals disable trigger match_proposals_immutable;
update public.match_proposals p set result=private.official_reference_v1(j.result)
 from private.official_fixture_metadata m
 join private.competition_operation_proposals_candidate j on j.stream_id=m.stream_id and j.fixture_id=m.fixture_id::text
 where p.fixture_id=m.fixture_id and p.id=j.id and p.result_sha256=j.result_sha256;
alter table public.match_proposals enable trigger match_proposals_immutable;

-- Bidirectional reconciliation. A staged, unmatched or damaged proposal
-- stops maintenance. Voided acceptances remain historical evidence.
do $reconcile$
begin
 if exists(
  with official as (
   select p.*,f.competition_id from public.match_proposals p
   join public.competition_fixtures f on f.id=p.fixture_id
   join public.competitions c on c.id=f.competition_id where c.classification='competitive'
  ), journal as (
   select j.* from private.competition_operation_proposals_candidate j
   join private.competition_operation_streams_candidate s on s.id=j.stream_id where s.purpose='official'
  )
  select from official p full join journal j on j.id=p.id and j.fixture_id=p.fixture_id::text
  left join private.official_fixture_metadata m on m.fixture_id=p.fixture_id and m.stream_id=j.stream_id and m.competition_id=p.competition_id
  left join private.official_fixture_inputs i on i.fixture_id=m.fixture_id
  left join public.match_results a on a.fixture_id=m.fixture_id and a.proposal_id=p.id
  left join public.official_result_dispositions d on d.fixture_id=a.fixture_id and d.stream_id=m.stream_id
  left join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id and e.source_proposal_id=p.id
  where p.id is null or j.id is null or m.fixture_id is null or e.id is null
   or e.actor_id is distinct from a.accepted_by or p.generated_by is distinct from j.generated_by
   or p.result_sha256 is distinct from j.result_sha256 or j.result_sha256 is distinct from encode(sha256(convert_to(j.result::text,'UTF8')),'hex')
   or j.result->>'id' is distinct from j.fixture_id or j.result->>'status' is distinct from 'complete'
   or j.result->'input' is distinct from i.match_input or i.input_sha256 is distinct from encode(sha256(convert_to(i.match_input::text,'UTF8')),'hex')
   or e.payload#>>'{accepted,proposalId}' is distinct from p.id::text
   or e.payload#>>'{accepted,fixtureId}' is distinct from j.fixture_id
   or e.payload#>>'{accepted,competitionId}' is distinct from m.competition_id::text
   or e.payload#>>'{accepted,resultSHA256}' is distinct from j.result_sha256
   or p.result::text is distinct from private.official_reference_v1(j.result)::text
 ) then raise exception 'Official ledger reconciliation failed'; end if;
end $reconcile$;
create or replace function private.guard_official_registration_v1() returns trigger language plpgsql security invoker set search_path='' as $$ begin
 if exists(select 1 from public.competition_fixtures f join public.competitions c on c.id=f.competition_id where f.id=new.fixture_id and c.classification='competitive') then
  if tg_table_name='match_proposals' then
   if not exists(select 1 from private.competition_operation_proposals_candidate p join private.official_fixture_metadata m on m.stream_id=p.stream_id and m.fixture_id::text=p.fixture_id
    where p.id=new.id and m.fixture_id=new.fixture_id and p.result=new.result and p.result_sha256=new.result_sha256 and p.generated_by=new.generated_by) then raise exception 'Official proposal must be saved through its category journal'; end if;
   -- The existing journal equality check above still runs on the complete
   -- submitted ledger. Only the derived reference is stored in this table.
   if new.result_sha256 is distinct from encode(sha256(convert_to(new.result::text,'UTF8')),'hex')
      or new.result->>'status' is distinct from 'complete'
      or new.result->>'id' is distinct from new.fixture_id::text
   then raise exception 'Invalid official result digest or identity'; end if;
   new.result := private.official_reference_v1(new.result);
  else
   if not exists(select 1 from private.competition_operation_events_candidate e join private.official_fixture_metadata m on m.stream_id=e.stream_id
    where m.fixture_id=new.fixture_id and e.source_proposal_id=new.proposal_id and e.payload->'accepted'->>'fixtureId'=new.fixture_id::text and e.actor_id=new.accepted_by) then raise exception 'Official acceptance requires its atomic category event'; end if;
  end if;
 end if;
 return new;
end $$;
create or replace function public.season_transition_source_legacy_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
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
   'teamIds',e.payload->'accepted'->'teamIds','playingSeconds',src.result->'playingSeconds',
   'players',(select jsonb_agg(jsonb_build_object('id',q.value->>'id','side',q.value->'side','secondsPlayed',q.value->'secondsPlayed','stats',q.value->'stats') order by q.value->>'id') from jsonb_array_elements(src.result->'players') q),
   'availability',e.payload->'accepted'->'availability'->'players') order by m.fixture_id),'[]'::jsonb) into matches
  from private.official_fixture_metadata m join public.official_result_dispositions d on d.fixture_id=m.fixture_id and d.voided_by is null
  join public.match_results mr on mr.fixture_id=m.fixture_id join public.match_proposals pr on pr.id=mr.proposal_id and pr.fixture_id=m.fixture_id
  join private.competition_operation_proposals_candidate src on src.stream_id=m.stream_id and src.stream_id=d.stream_id
    and src.fixture_id=m.fixture_id::text and src.id=pr.id and src.result_sha256=pr.result_sha256
  join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id and e.source_proposal_id=pr.id
  where m.competition_id=c.id and e.payload->'accepted'->>'competitionId'=c.id::text and e.payload->'accepted'->>'fixtureId'=m.fixture_id::text and e.payload->'accepted'->>'resultSHA256'=pr.result_sha256
   and pr.result_sha256=encode(sha256(convert_to(src.result::text,'UTF8')),'hex');
  if expected=0 or jsonb_array_length(matches)<>expected then raise exception 'Incomplete canonical accepted recruitment evidence';end if;
 end if;
 return jsonb_build_object('leagueKey',p.league_key,'poolKey',p.player_pool_key,'category',p.category,'outgoingMonth',to_char(s.starts_on,'YYYY-MM'),'nextStart',next_day,'lastMatch',last_day,'founding',founding,'seed','century-transition-v1:'||c.id::text||':'||p.season_month,'clubs',clubs,'players',population,'placements',placements,'reservedNamePairs',names,'targetFreeAgents',270)||case when founding then '{}'::jsonb else jsonb_build_object('recruitmentMatches',matches,'recruitmentModel','moderate-v1') end;
end $$;
-- Switch statistics to the same restricted non-login reader and equivalent
-- account gate as match detail. Run ownership-sensitive DDL as its owner.
grant create on schema public to registry_projection_reader_v1;
alter function public.registry_player_competitive_stats_v1(text,uuid) owner to registry_projection_reader_v1;
set local role registry_projection_reader_v1;
create or replace function public.registry_player_competitive_stats_v1(p_pool text,p_player uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare result jsonb;
begin
 perform private.registry_directory_reader_v1();
 if not exists(select 1 from public.players where id=p_player and player_database_key=p_pool) then return null;end if;
 with eligible as materialized (
 select c.id competition_id,c.name competition_name,s.id season_id,s.label season_label,s.starts_on,
 private.accepted_ledger_v1(pr.fixture_id,pr.id)->'players' player_results,
 pr.result->'input'->'teams'->0->>'id' home_id,pr.result->'input'->'teams'->0->>'name' home_name,
 pr.result->'input'->'teams'->1->>'id' away_id,pr.result->'input'->'teams'->1->>'name' away_name,f.id fixture_id
 from public.match_results a
 join public.official_result_dispositions d on d.fixture_id=a.fixture_id and d.voided_by is null
 join public.competition_fixtures f on f.id=a.fixture_id
 join public.competitions c on c.id=f.competition_id and c.classification='competitive'
 join public.seasons s on s.id=c.season_id
 join public.match_proposals pr on pr.id=a.proposal_id and pr.fixture_id=a.fixture_id
 where f.match_input->'teams' @> jsonb_build_array(jsonb_build_object('players',jsonb_build_array(jsonb_build_object('id',p_player::text))))
 ), observations as (
 select e.competition_id,e.competition_name,e.season_id,e.season_label,e.starts_on,e.fixture_id,
 case q.p->>'side' when '0' then e.home_id else e.away_id end club_id,
 case q.p->>'side' when '0' then e.home_name else e.away_name end club_name,
 (q.p->>'secondsPlayed')::numeric seconds,
 q.p->'stats' stats
 from eligible e cross join lateral jsonb_array_elements(case when jsonb_typeof(e.player_results)='array' then e.player_results else '[]'::jsonb end) q(p)
 where q.p->>'id'=p_player::text and q.p->>'side' in('0','1') and jsonb_typeof(q.p->'stats')='object' and jsonb_typeof(q.p->'secondsPlayed')='number' and (q.p->>'secondsPlayed')::numeric>=0
 ), grouped as (
 select season_id,season_label,starts_on,competition_id,competition_name,club_id,club_name,
 count(*) rostered, count(*) filter(where seconds>0) appearances, sum(seconds) seconds,
 sum(case when jsonb_typeof(stats->'points')='number' then (stats->>'points')::numeric else 0 end) points,
 sum(case when jsonb_typeof(stats->'kicks')='number' then (stats->>'kicks')::numeric else 0 end) kicks,
 sum(case when jsonb_typeof(stats->'completedPasses')='number' then (stats->>'completedPasses')::numeric else 0 end) completed_passes,
 sum(case when jsonb_typeof(stats->'catches')='number' then (stats->>'catches')::numeric else 0 end) catches,
 sum(case when jsonb_typeof(stats->'tackles')='number' then (stats->>'tackles')::numeric else 0 end) tackles,
 sum(case when jsonb_typeof(stats->'interceptions')='number' then (stats->>'interceptions')::numeric else 0 end) interceptions,
 sum(case when jsonb_typeof(stats->'recoveries')='number' then (stats->>'recoveries')::numeric else 0 end) recoveries
 from observations group by season_id,season_label,starts_on,competition_id,competition_name,club_id,club_name
 )
 select jsonb_build_object('career',jsonb_build_object('rostered',coalesce(sum(rostered),0),'appearances',coalesce(sum(appearances),0),'seconds',coalesce(sum(seconds),0),'points',coalesce(sum(points),0),'kicks',coalesce(sum(kicks),0),'completed_passes',coalesce(sum(completed_passes),0),'catches',coalesce(sum(catches),0),'tackles',coalesce(sum(tackles),0),'interceptions',coalesce(sum(interceptions),0),'recoveries',coalesce(sum(recoveries),0)),
 'seasons',coalesce(jsonb_agg(to_jsonb(g) order by starts_on desc nulls last,competition_name,club_name,competition_id),'[]'::jsonb)) into result from grouped g;
 return result;
end $$;
revoke all on function public.registry_player_competitive_stats_v1(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.registry_player_competitive_stats_v1(text,uuid) to authenticated;
create or replace function public.registry_competition_match_v1(p_competition uuid,p_fixture uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb; accepted_at timestamptz; mdate date;
begin
 perform private.registry_directory_reader_v1();
 select private.accepted_ledger_v1(pr.fixture_id,pr.id),a.accepted_at,m.match_date into r,accepted_at,mdate
 from public.competition_fixtures f join public.competitions c on c.id=f.competition_id and c.classification='competitive'
 join private.official_competition_bindings b on b.competition_id=c.id
 join public.official_result_dispositions d on d.fixture_id=f.id and d.voided_by is null
 join public.match_results a on a.fixture_id=f.id join public.match_proposals pr on pr.id=a.proposal_id and pr.fixture_id=f.id
 left join private.official_fixture_metadata m on m.fixture_id=f.id
 where c.id=p_competition and f.id=p_fixture and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id);
 if not found then return null;end if;
 return jsonb_build_object('fixtureId',p_fixture,'competitionId',p_competition,'matchDate',mdate,'acceptedAt',accepted_at,'scores',r->'scores','winner',r->'winner','playingSeconds',r->'playingSeconds',
 'teams',jsonb_build_array(jsonb_build_object('id',r->'input'->'teams'->0->>'id','name',r->'input'->'teams'->0->>'name'),jsonb_build_object('id',r->'input'->'teams'->1->>'id','name',r->'input'->'teams'->1->>'name')),
 'winningPlay',(select jsonb_build_object('playerId',e->>'playerId','playerName',(select q->>'name' from jsonb_array_elements(case when jsonb_typeof(r->'players')='array' then r->'players' else '[]'::jsonb end) q where q->>'id'=e->>'playerId' limit 1),'quarter',e->'quarter','playingSeconds',e->'playingSeconds','awardedPoints',e->'data'->'awardedPoints') from jsonb_array_elements(case when jsonb_typeof(r->'events')='array' then r->'events' else '[]'::jsonb end) e where e->>'type'='score' and e->'data'->>'winning'='true' limit 1),
 'quarters',coalesce((select jsonb_agg(jsonb_build_object('quarter',q->'quarter','points',q->'points','cumulative',q->'cumulative') order by n) from jsonb_array_elements(case when jsonb_typeof(r->'quarters')='array' then r->'quarters' else '[]'::jsonb end) with ordinality v(q,n)),'[]'::jsonb),
 'teamStats',coalesce((select jsonb_agg(private.registry_match_stat_fields_v1(q) order by n) from jsonb_array_elements(case when jsonb_typeof(r->'teamStats')='array' then r->'teamStats' else '[]'::jsonb end) with ordinality v(q,n)),'[]'::jsonb),
 'players',coalesce((select jsonb_agg(jsonb_build_object('id',q->>'id','name',q->>'name','side',q->'side','secondsPlayed',q->'secondsPlayed','stats',private.registry_match_stat_fields_v1(q->'stats'),'pool',p.player_database_key) order by q->>'side',q->>'name',q->>'id') from jsonb_array_elements(case when jsonb_typeof(r->'players')='array' then r->'players' else '[]'::jsonb end) q left join public.players p on p.id::text=q->>'id'),'[]'::jsonb));
end $$;
reset role;
revoke create on schema public from registry_projection_reader_v1;

do $acl$
begin
 if has_function_privilege('anon','public.registry_player_competitive_stats_v1(text,uuid)','EXECUTE')
 or has_function_privilege('service_role','public.registry_player_competitive_stats_v1(text,uuid)','EXECUTE')
 or not has_function_privilege('authenticated','public.registry_player_competitive_stats_v1(text,uuid)','EXECUTE')
 or has_schema_privilege('registry_projection_reader_v1','public','CREATE')
 then raise exception 'Registry grant drift'; end if;
end $acl$;
notify pgrst, 'reload schema';
commit;
