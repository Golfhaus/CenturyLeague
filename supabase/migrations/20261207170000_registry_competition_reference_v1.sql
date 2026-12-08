-- Read-only projections for registered Registry viewers. Preserve the exact
-- approved bracket and seasonal snapshot algorithms; existing commissioner
-- functions retain their original authorization and return contracts.
create function private.registry_inaugural_projection_v1(p_competition uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare f jsonb; slots jsonb:='[]'; slot jsonb; teams jsonb; done boolean; skipped boolean; begin
 select definition->'formatDecision' into f from public.competitions where id=p_competition;
 if f->>'id' is distinct from 'inaugural-18-double-elimination-v1' then return null; end if;
 for slot in select value from jsonb_array_elements(f->'slots') loop
  teams:=private.inaugural_slot_teams_v1(p_competition,slot);
  done:=private.inaugural_result_team_v1(p_competition,slot->>'code') is not null;
  skipped:=(slot->>'code'='M39' and private.inaugural_reset_needed_v1(p_competition)=false);
  slots:=slots||jsonb_build_array((slot-'entrants')||jsonb_build_object('fixtureId',private.inaugural_fixture_id_v1(p_competition,slot->>'code'),
   'routes',case when slot ? 'pool' then jsonb_build_array((slot->>'pool')||':'||(slot->'ranks'->>0),(slot->>'pool')||':'||(slot->'ranks'->>1)) else slot->'entrants' end,
   'teamIds',teams,'status',case when skipped then 'not-needed' when done then 'accepted' when teams->>0 is null or teams->>1 is null then 'awaiting-results'
    when exists(select 1 from public.competition_fixtures where id=private.inaugural_fixture_id_v1(p_competition,slot->>'code')) then 'scheduled' else 'ready-to-prepare' end));
 end loop;
 return jsonb_build_object('formatId',f->>'id','startsOn',f->>'startsOn','endsOn',f->>'endsOn','timeZone',f->>'timeZone','rosterPolicy',f->>'rosterPolicy','slots',slots,
  'seeds',(select jsonb_agg(s||jsonb_build_object('teamId',f->'seedTeamIds'->>(s->>'seed'))) from jsonb_array_elements(f->'seeds') s),
  'divisions',jsonb_build_object(
   'Championship',jsonb_build_array(private.inaugural_result_team_v1(p_competition,'M35'),private.inaugural_result_team_v1(p_competition,'M37')),
   'Division One',jsonb_build_array(private.inaugural_result_team_v1(p_competition,'M37',true),private.inaugural_result_team_v1(p_competition,'M36',true),private.inaugural_result_team_v1(p_competition,'M33',true),private.inaugural_result_team_v1(p_competition,'M34',true)),
   'Division Two',jsonb_build_array(private.inaugural_result_team_v1(p_competition,'M29',true),private.inaugural_result_team_v1(p_competition,'M30',true),private.inaugural_result_team_v1(p_competition,'M31'),private.inaugural_result_team_v1(p_competition,'M32')),
   'Division Three',jsonb_build_array(private.inaugural_result_team_v1(p_competition,'M31',true),private.inaugural_result_team_v1(p_competition,'M32',true),private.inaugural_result_team_v1(p_competition,'M25'),private.inaugural_result_team_v1(p_competition,'M26')),
   'Division Four',jsonb_build_array(private.inaugural_result_team_v1(p_competition,'M25',true),private.inaugural_result_team_v1(p_competition,'M26',true),private.inaugural_result_team_v1(p_competition,'M11',true),private.inaugural_result_team_v1(p_competition,'M12',true))),
  'complete',not exists(select 1 from jsonb_array_elements(slots) s where s->>'status' not in ('accepted','not-needed')),
  'champion',case when private.inaugural_reset_needed_v1(p_competition) then private.inaugural_result_team_v1(p_competition,'M39') else private.inaugural_result_team_v1(p_competition,'M38') end,
  'decemberDivisionalWindow',f->'decemberDivisionalWindow');
end $$;
create function private.registry_season_snapshot_v1(p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; c public.competitions; results jsonb;
begin
 select * into p from private.season_management_plans where id=p_id;if not found then raise exception 'Unknown season plan';end if;
 select * into c from public.competitions where id=p_id;
 if c.id is null then return jsonb_build_object('officialStatus','unregistered','revision',null,'results','[]'::jsonb);end if;
 if c.classification<>'competitive' or c.competition_category<>p.category or not exists(select 1 from private.official_competition_bindings where competition_id=c.id)
  or not exists(select 1 from public.seasons se where se.id=c.season_id and se.competition_category=p.category and to_char(se.starts_on,'YYYY-MM')=p.season_month)
  or c.definition->>'engineSourceSHA256' is distinct from p.plan->'engineTarget'->>'sourceSHA256'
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
end $$;

revoke all on function private.registry_inaugural_projection_v1(uuid),private.registry_season_snapshot_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function private.registry_inaugural_projection_v1(uuid),private.registry_season_snapshot_v1(uuid) to service_role;
create or replace function public.read_official_tournament_v1(p_actor uuid,p_competition uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
begin perform private.require_match_commissioner_v1(p_actor);return private.registry_inaugural_projection_v1(p_competition);end $$;
create or replace function public.season_result_snapshot_v1(p_actor uuid,p_id uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
begin perform private.require_match_commissioner_v1(p_actor);return private.registry_season_snapshot_v1(p_id);end $$;

create function public.registry_competition_catalog_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.season_start desc nulls last,q.name,q.id) from (
 select c.id,c.name,c.status,c.competition_category category,c.player_database_key pool,s.label season_label,s.starts_on season_start,c.definition->'formatDecision'->>'id' format_id
 from public.competitions c join private.official_competition_bindings b on b.competition_id=c.id join public.seasons s on s.id=c.season_id
 where c.classification='competitive') q),'[]'::jsonb);
end $$;

-- A compact schedule joins only registered match jobs (not weather jobs),
-- never runner credentials, leases, technical codes or unmaterialized reservations.
create function private.registry_registered_kickoffs_v1() returns table(fixture_id uuid,competition_id uuid,kickoff_at timestamptz,sport_status text)
language sql stable security invoker set search_path='' as $$
 select j.fixture_id,j.plan_id,j.kickoff_at,
 case when j.status='accepted' then 'Accepted' when j.status='superseded' then 'Superseded'
 when private.regular_emergency_held_v1(j.fixture_id) then 'Suspended'
 when not c.enabled or c.paused then 'Paused'
 when j.status in ('blocked','failed','retry') then 'Pending review' when j.status='running' then 'Processing' else 'Scheduled' end
 from private.regular_v2_jobs j join private.regular_v2_control c on c.plan_id=j.plan_id where j.phase='match'
 union all
 select j.fixture_id,j.competition_id,j.scheduled_for,
 case when j.status='accepted' then 'Accepted' when j.status='superseded' then 'Superseded'
 when not c.enabled or c.paused then 'Paused' when j.status in('blocked','failed','retry') then 'Pending review' when j.status='running' then 'Processing' else 'Scheduled' end
 from private.scheduled_official_jobs j join private.scheduled_official_control c on c.competition_id=j.competition_id
$$;
revoke all on function private.registry_registered_kickoffs_v1() from public,anon,authenticated,service_role;

create function public.registry_upcoming_fixtures_v1(p_limit int default 12) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 if p_limit is null or p_limit not between 1 and 50 then raise exception 'Invalid fixture limit';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.kickoff_at,q.fixture_id) from (
 select k.fixture_id,k.competition_id,k.kickoff_at,k.sport_status,c.name competition_name,c.competition_category category,f.round_id,
 f.teams
 from private.registry_registered_kickoffs_v1() k join public.competition_fixture_status f on f.id=k.fixture_id and f.competition_id=k.competition_id
 join public.competitions c on c.id=k.competition_id and c.classification='competitive' and c.status='active'
 join private.official_competition_bindings b on b.competition_id=c.id
 where k.kickoff_at>=now() and k.sport_status not in('Accepted','Superseded')
 and f.accepted_at is null and f.voided_by is null
 and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id)
 order by k.kickoff_at,k.fixture_id limit p_limit
 )q),'[]'::jsonb);
end $$;

create function public.registry_competition_profile_v1(p_competition uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare c public.competitions; s public.seasons; p private.season_management_plans; final private.season_movement_finalizations; snap jsonb; briefing jsonb; bracket jsonb; canonical_plan jsonb;
begin
 perform private.registry_directory_reader_v1();
 select * into c from public.competitions where id=p_competition and classification='competitive' and exists(select 1 from private.official_competition_bindings where competition_id=p_competition);
 if not found then return null;end if;
 select * into s from public.seasons where id=c.season_id;
 select * into p from private.season_management_plans where id=c.id;
 if found then
  snap:=private.registry_season_snapshot_v1(c.id);
  select * into final from private.season_movement_finalizations where plan_id=c.id;
  -- Remove seed, venue metadata and engine settings. Enough for the existing
  -- pure approved standings calculation without exposing technical inputs.
  canonical_plan:=jsonb_build_object('id',p.id,'leagueKey',p.league_key,'playerPoolKey',p.player_pool_key,'category',p.category,'month',p.season_month,'timeZone',p.plan->>'timeZone','policy',p.plan->'policy','membership',p.plan->'membership',
    'slots',coalesce((select jsonb_agg(jsonb_build_object('id',x->>'id','stageId',x->>'stageId','round',x->'round','week',x->'week','startsAt',x->>'startsAt','homeTeamId',x->>'homeTeamId','awayTeamId',x->>'awayTeamId','conditional',x->'conditional') order by n) from jsonb_array_elements(p.plan->'slots') with ordinality v(x,n)),'[]'::jsonb));
  briefing:=jsonb_build_object('plan',canonical_plan,'results',snap->'results','finalizationStatus',case when final.plan_id is null then 'pending' when final.result_snapshot=snap then 'finalized' else 'review' end,
    'draws',case when final.plan_id is not null and final.result_snapshot=snap then coalesce((select jsonb_agg(jsonb_build_object('stageId',x->>'stageId','teamIds',x->'teamIds','order',x->'order','evidence',x->>'evidence') order by n) from jsonb_array_elements(final.public_draws) with ordinality v(x,n)),'[]'::jsonb) else '[]'::jsonb end);
 end if;
 if c.definition->'formatDecision'->>'id'='inaugural-18-double-elimination-v1' then
  bracket:=private.registry_inaugural_projection_v1(c.id);
  -- Explicit allowlist of public bracket routing and placements.
  bracket:=jsonb_build_object('formatId',bracket->>'formatId','startsOn',bracket->>'startsOn','endsOn',bracket->>'endsOn','timeZone',bracket->>'timeZone',
  'slots',coalesce((select jsonb_agg(jsonb_build_object('code',x->>'code','stage',x->>'stage','round',x->>'round','startsAt',x->>'startsAt','fixtureId',x->>'fixtureId','routes',x->'routes','teamIds',x->'teamIds','status',x->>'status') order by n) from jsonb_array_elements(bracket->'slots') with ordinality v(x,n)),'[]'::jsonb),
  'seeds',coalesce((select jsonb_agg(jsonb_build_object('seed',x->>'seed','name',x->>'name','teamId',x->>'teamId')) from jsonb_array_elements(bracket->'seeds') x),'[]'::jsonb),'divisions',bracket->'divisions','complete',bracket->'complete','champion',bracket->'champion');
 end if;
 return jsonb_build_object('competition',jsonb_build_object('id',c.id,'name',c.name,'category',c.competition_category,'status',c.status,'pool',c.player_database_key,'seasonLabel',s.label,'seasonStart',s.starts_on,'formatId',c.definition->'formatDecision'->>'id'),
 'teams',coalesce((select jsonb_object_agg(t.id::text,t.name) from public.competition_rosters r join public.teams t on t.id=r.team_id where r.competition_id=c.id),'{}'::jsonb),
 'season',briefing,'bracket',bracket,
 'fixtures',coalesce((select jsonb_agg(to_jsonb(q) order by q.ordinal,q.id) from (
 select f.id,f.ordinal,f.round_id,f.teams,m.match_date,m.source_fixture_id,k.kickoff_at,k.sport_status,
 case when exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id) then 'superseded'
 when d.voided_by is not null then 'voided' when d.fixture_id is not null and f.accepted_at is not null then 'accepted'
 when k.sport_status is not null then lower(k.sport_status) else 'registered' end status,
 case when d.fixture_id is not null and d.voided_by is null and f.accepted_at is not null and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id) then f.scores end scores,
 case when d.fixture_id is not null and d.voided_by is null then f.accepted_at end accepted_at
 from public.competition_fixture_status f left join private.official_fixture_metadata m on m.fixture_id=f.id
 left join public.official_result_dispositions d on d.fixture_id=f.id left join private.registry_registered_kickoffs_v1() k on k.fixture_id=f.id and k.competition_id=c.id
 where f.competition_id=c.id
 )q),'[]'::jsonb));
end $$;

create function private.registry_match_stat_fields_v1(p_stats jsonb) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select case when jsonb_typeof(p_stats)='object' then coalesce((select jsonb_object_agg(k,p_stats->k) from unnest(array['points','shots','centralAirScores','bonusesConverted','kicks','completedPasses','catches','tackles','recoveries','interceptions','turnovers','fouls']) k where jsonb_typeof(p_stats->k)='number'),'{}'::jsonb) else null end
$$;
revoke all on function private.registry_match_stat_fields_v1(jsonb) from public,anon,authenticated,service_role;
create function public.registry_competition_match_v1(p_competition uuid,p_fixture uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r jsonb; accepted_at timestamptz; mdate date;
begin
 perform private.registry_directory_reader_v1();
 select pr.result,a.accepted_at,m.match_date into r,accepted_at,mdate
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
revoke all on function public.registry_competition_catalog_v1(),public.registry_upcoming_fixtures_v1(int),public.registry_competition_profile_v1(uuid),public.registry_competition_match_v1(uuid,uuid) from public,anon,authenticated,service_role;
grant execute on function public.registry_competition_catalog_v1(),public.registry_upcoming_fixtures_v1(int),public.registry_competition_profile_v1(uuid),public.registry_competition_match_v1(uuid,uuid) to authenticated;

-- Dashboard/history uses the same explicit accepted, non-voided official scope.
create function public.registry_recent_competitive_results_v1(p_limit int default 8) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 if p_limit is null or p_limit not between 1 and 50 then raise exception 'Invalid result limit';end if;
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.accepted_at desc,q.id) from(
 select f.id,f.competition_id,f.accepted_at,f.teams,f.scores,
 jsonb_build_object('name',c.name,'classification',c.classification,'competition_category',c.competition_category) competitions
 from public.competition_fixture_status f join public.competitions c on c.id=f.competition_id and c.classification='competitive'
 join private.official_competition_bindings b on b.competition_id=c.id
 join public.official_result_dispositions d on d.fixture_id=f.id and d.voided_by is null
 where f.accepted_at is not null and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id)
 order by f.accepted_at desc,f.id limit p_limit
 )q),'[]'::jsonb);
end $$;
revoke all on function public.registry_recent_competitive_results_v1(int) from public,anon,authenticated,service_role;
grant execute on function public.registry_recent_competitive_results_v1(int) to authenticated;
