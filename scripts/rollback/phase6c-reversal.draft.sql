-- DRAFT: isolated qualification only. Captured from hosted Phase 6B on 2026-12-09.
-- Candidate d64929eb7215cfc52a8a5b88438ce95375696fd7. Never put in auto-applied migrations.
BEGIN;
SET LOCAL lock_timeout='5s';
SET LOCAL statement_timeout='60s';
DO $$ BEGIN IF current_user <> 'postgres' OR NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname='registry_projection_reader_v1') THEN RAISE EXCEPTION 'Unexpected rollback state'; END IF; END $$;
-- Use the administrator's existing projection-role membership for ownership checks.
-- This transaction temporarily enables inheritance only for postgres; API roles
-- receive no memberships or additional access. Restore SET-only membership after
-- function restoration and privilege cleanup, immediately before role removal.
DO $rollback_guard$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_auth_members m JOIN pg_roles parent ON parent.oid=m.roleid JOIN pg_roles member ON member.oid=m.member WHERE parent.rolname='registry_projection_reader_v1' AND member.rolname='postgres' AND m.set_option AND NOT m.inherit_option) THEN
  RAISE EXCEPTION 'Expected existing SET-only administrator membership';
 END IF;
END $rollback_guard$;
GRANT registry_projection_reader_v1 TO postgres WITH INHERIT TRUE;
DROP FUNCTION public.registry_player_profile_v1(text,uuid,integer);
DROP FUNCTION public.registry_club_profile_v1(uuid,integer);
DROP FUNCTION public.registry_coach_profile_v1(uuid,integer);
ALTER FUNCTION public.registry_club_movement_page_v1(uuid, integer, integer) OWNER TO postgres;
ALTER FUNCTION public.registry_competition_catalog_v1() OWNER TO postgres;
ALTER FUNCTION public.registry_competition_match_v1(uuid, uuid) OWNER TO postgres;
ALTER FUNCTION public.registry_competition_profile_v1(uuid) OWNER TO postgres;
ALTER FUNCTION public.registry_recent_competitive_results_v1(integer) OWNER TO postgres;
ALTER FUNCTION public.registry_upcoming_fixtures_v1(integer) OWNER TO postgres;
CREATE OR REPLACE FUNCTION private.registry_club_match_rows_v1(p_club uuid, p_coach uuid DEFAULT NULL::uuid)
 RETURNS TABLE(fixture_id uuid, competition_id uuid, competition_name text, season_id uuid, season_label text, season_start date, club_id uuid, club_name text, opponent_id text, opponent_name text, match_date date, accepted_at timestamp with time zone, points_for integer, points_against integer, won boolean)
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 select f.id,c.id,c.name,s.id,s.label,s.starts_on,t.id,t.name,
 f.teams->(1-x.side)->>'id',f.teams->(1-x.side)->>'name',m.match_date,f.accepted_at,
 (f.scores->>x.side)::int,(f.scores->>(1-x.side))::int,(f.winner::int=x.side)
 from public.competition_fixture_status f
 join public.official_result_dispositions d on d.fixture_id=f.id and d.voided_by is null
 join public.competitions c on c.id=f.competition_id and c.classification='competitive'
 join public.seasons s on s.id=c.season_id
 left join private.official_fixture_metadata m on m.fixture_id=f.id
 cross join lateral (select n side from generate_series(0,1) n) x
 join public.teams t on t.id::text=f.teams->x.side->>'id'
 where f.accepted_at is not null and (p_club is null or t.id=p_club)
 and jsonb_typeof(f.scores)='array' and jsonb_array_length(f.scores)=2 and f.winner in ('0','1')
 and (p_coach is null or exists(select 1 from public.competition_rosters cr join public.team_season_rosters sr on sr.id=cr.season_roster_id where cr.competition_id=c.id and cr.team_id=t.id and sr.coach_id=p_coach));
$function$;
REVOKE ALL ON FUNCTION private.registry_club_match_rows_v1(uuid, uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.registry_club_records_v1(p_club uuid, p_coach uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE
 SET search_path TO ''
AS $function$
 with facts as materialized (select * from private.registry_club_match_rows_v1(p_club,p_coach)),
 grouped as (select competition_id,competition_name,season_id,season_label,season_start,club_id,club_name,count(*) played,count(*) filter(where won) wins,count(*) filter(where not won) losses,sum(points_for) points_for,sum(points_against) points_against from facts group by competition_id,competition_name,season_id,season_label,season_start,club_id,club_name),
 recent as (select * from facts order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id limit 30)
 select jsonb_build_object('career',jsonb_build_object('played',(select count(*) from facts),'wins',(select count(*) from facts where won),'losses',(select count(*) from facts where not won),'points_for',coalesce((select sum(points_for) from facts),0),'points_against',coalesce((select sum(points_against) from facts),0)),
 'competitions',coalesce((select jsonb_agg(to_jsonb(g) order by season_start desc nulls last,competition_name,competition_id,club_id) from grouped g),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id) from recent r),'[]'::jsonb));
$function$;
REVOKE ALL ON FUNCTION private.registry_club_records_v1(uuid, uuid) FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION private.registry_directory_reader_v1()
 RETURNS void
 LANGUAGE plpgsql
 STABLE
 SET search_path TO ''
AS $function$
begin
 if not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id where a.user_id=(select auth.uid()) and (g.role='viewer' or (a.role='commissioner' and g.role in('commissioner','technical')))) then raise exception 'Registered Registry access required' using errcode='42501';end if;
end $function$;
REVOKE ALL ON FUNCTION private.registry_directory_reader_v1() FROM PUBLIC,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION public.registry_club_movement_page_v1(p_club uuid, p_offset integer DEFAULT 0, p_limit integer DEFAULT 100)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.registry_directory_reader_v1();
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid movement page';end if;
 if not exists(select 1 from public.teams where id=p_club) then return null;end if;
 return private.registry_club_movement_rows_v1(p_club,p_offset,p_limit);
end $function$;
REVOKE ALL ON FUNCTION public.registry_club_movement_page_v1(uuid, integer, integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_club_movement_page_v1(uuid, integer, integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_club_profile_v1(p_club uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare identity_row jsonb; coach_row jsonb; venue_row jsonb; movement_page jsonb;
begin
 perform private.registry_directory_reader_v1();
 select jsonb_build_object('id',t.id,'name',t.name,'shortName',t.short_name,'category',t.competition_category,'active',t.active) into identity_row from public.teams t where t.id=p_club;
 if identity_row is null then return null;end if;
 select jsonb_build_object('id',c.id,'name',c.name,'tendencies',private.registry_coach_identity_v1(c.tactical_sliders)) into coach_row from public.coaches c where c.team_id=p_club;
 select jsonb_build_object('id',v.venue_id,'version',v.version,'name',v.name,'city',v.city,'district',v.district,'pitchLength',v.pitch_length_m,'pitchWidth',v.pitch_width_m,'effectiveFrom',a.effective_from) into venue_row
 from public.club_venue_assignments a join public.venue_versions v on (a.venue_id,a.venue_version)=(v.venue_id,v.version)
 where a.team_id=p_club and a.effective_from<=(now() at time zone 'America/New_York')::date order by a.effective_from desc limit 1;
 movement_page:=private.registry_club_movement_rows_v1(p_club,0,100);
 return jsonb_build_object('club',identity_row,'coach',coach_row,'venue',venue_row,
 'rosterCount',(select count(*) from public.players where current_team_id=p_club and status='active'),
 'roster',coalesce((select jsonb_agg(to_jsonb(r) order by r.overall_rating desc nulls last,r.last_name,r.first_name,r.id) from (select id,first_name,last_name,player_database_key,player_database_name,best_role,overall_rating,defensive_rating,central_rating,attacking_rating from public.player_registry_scoped where current_team_id=p_club and status='active' order by overall_rating desc nulls last,last_name,first_name,id limit 200) r),'[]'::jsonb),
 'records',private.registry_club_records_v1(p_club,null),
 'divisions',coalesce((select jsonb_agg(jsonb_build_object('planId',p.id,'month',p.season_month,'competitionName',c.name,'division',m.key,'competitionStatus',c.status,
 'finalizationStatus',case when f.plan_id is null then 'pending' when c.status<>'complete' or f.result_snapshot->>'revision' is distinct from c.revision::text or exists(
 select 1 from public.official_result_dispositions d join public.competition_fixtures cf on cf.id=d.fixture_id where cf.competition_id=c.id and d.voided_by is null and not exists(select 1 from jsonb_array_elements(f.result_snapshot->'results') x where x->>'resultId'=d.accepted_event_id::text)
 ) or exists(select 1 from jsonb_array_elements(f.result_snapshot->'results') x where not exists(select 1 from public.official_result_dispositions d join public.competition_fixtures cf on cf.id=d.fixture_id where cf.competition_id=c.id and d.voided_by is null and d.accepted_event_id::text=x->>'resultId')) then 'review' else 'finalized' end,
 'finish',(select case when st->>'champion' is not null then case when st->>'champion'=p_club::text then 1 else 2 end else (
 select (1+coalesce((select sum(jsonb_array_length(prior.value)) from jsonb_array_elements(st->'resolvedOrder') with ordinality prior(value,n) where prior.n<g.n),0))::int from jsonb_array_elements(st->'resolvedOrder') with ordinality g(value,n) where g.value ? p_club::text limit 1) end from jsonb_array_elements(f.projection->'stages') st where st->>'stageId'=m.key limit 1),
 'recordedMovement',(select jsonb_build_object('from',x->>'from','to',x->>'to') from jsonb_array_elements(f.projection->'moves') x where x->>'teamId'=p_club::text limit 1)
 ) order by p.season_month desc,p.id) from private.season_management_plans p join public.competitions c on c.id=p.id join private.official_competition_bindings b on b.competition_id=c.id
 cross join lateral jsonb_each(p.plan->'membership') m left join private.season_movement_finalizations f on f.plan_id=p.id where m.value ? p_club::text),'[]'::jsonb),
 'movementCount',movement_page->'count','movements',movement_page->'rows'
 );
end $function$;
REVOKE ALL ON FUNCTION public.registry_club_profile_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_club_profile_v1(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_coach_profile_v1(p_coach uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare identity_row jsonb;
begin
 perform private.registry_directory_reader_v1();
 select jsonb_build_object('id',c.id,'name',c.name,'clubId',t.id,'clubName',t.name,'category',t.competition_category,'clubActive',t.active,
 'hometown',case when jsonb_typeof(c.profile->'hometown')='string' then left(c.profile->>'hometown',120) else null end,
 'tendencies',private.registry_coach_identity_v1(c.tactical_sliders)) into identity_row
 from public.coaches c join public.teams t on t.id=c.team_id where c.id=p_coach;
 if identity_row is null then return null;end if;
 return jsonb_build_object('coach',identity_row,'records',private.registry_club_records_v1(null,p_coach),
 'appointments',coalesce((select jsonb_agg(jsonb_build_object('seasonId',s.id,'seasonLabel',s.label,'startsOn',s.starts_on,'clubId',t.id,'clubName',t.name,'category',t.competition_category) order by s.starts_on desc nulls last,t.id) from public.team_season_rosters r join public.seasons s on s.id=r.season_id join public.teams t on t.id=r.team_id where r.coach_id=p_coach),'[]'::jsonb));
end $function$;
REVOKE ALL ON FUNCTION public.registry_coach_profile_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_coach_profile_v1(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_competition_catalog_v1()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 perform private.registry_directory_reader_v1();
 return coalesce((select jsonb_agg(to_jsonb(q) order by q.season_start desc nulls last,q.name,q.id) from (
 select c.id,c.name,c.status,c.competition_category category,c.player_database_key pool,s.label season_label,s.starts_on season_start,c.definition->'formatDecision'->>'id' format_id
 from public.competitions c join private.official_competition_bindings b on b.competition_id=c.id join public.seasons s on s.id=c.season_id
 where c.classification='competitive') q),'[]'::jsonb);
end $function$;
REVOKE ALL ON FUNCTION public.registry_competition_catalog_v1() FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_competition_catalog_v1() TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_competition_match_v1(p_competition uuid, p_fixture uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
REVOKE ALL ON FUNCTION public.registry_competition_match_v1(uuid, uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_competition_match_v1(uuid, uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_competition_profile_v1(p_competition uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
REVOKE ALL ON FUNCTION public.registry_competition_profile_v1(uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_competition_profile_v1(uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_player_profile_v1(p_pool text, p_player uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare identity_row jsonb;
begin
 if not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id where a.user_id=(select auth.uid()) and (g.role='viewer' or (a.role='commissioner' and g.role in('commissioner','technical')))) then raise exception 'Registered Registry access required' using errcode='42501';end if;
 select to_jsonb(q) into identity_row from (
 select r.id,r.first_name,r.last_name,r.competition_category,r.player_database_key,r.player_database_name,r.date_of_birth,r.birthplace_city,r.birthplace_region_code,r.birthplace_region_name,r.birthplace_country_code,r.birthplace_country_name,r.nationality_name,r.preferred_side,r.height_cm,r.weight_kg,r.primary_archetype,r.secondary_archetype,r.status,r.current_team_id,r.current_team_name,
 r.speed,r.acceleration,r.agility,r.strength,r.vertical_leap,r.stamina,r.durability,r.recovery,r.kicking_power,r.kicking_accuracy,r.kicking_on_run,r.opposite_side_skill,r.hand_passing,r.ball_carrying,r.evasion,r.aerial_marking,r.contested_possession,r.ground_ball_skill,r.tackling,r.defensive_spoiling,r.awareness,r.decision_making,r.anticipation,r.composure,r.discipline,r.defensive_rating,r.central_rating,r.attacking_rating,r.overall_rating,r.best_role,r.updated_at,p.retired_at,p.pool_exited_at
 from public.player_registry_scoped r join public.players p on p.id=r.id where r.id=p_player and p.player_database_key=p_pool
 ) q;
 if identity_row is null then return null;end if;
 return jsonb_build_object('player',identity_row,
 'snapshots',coalesce((select jsonb_agg(jsonb_build_object('seasonId',s.id,'label',s.label,'startsOn',s.starts_on,'age',round(ps.age_years,1),'status',ps.status,'clubId',ps.team_id,'clubName',t.name,'overall',round(ps.overall_rating)::int,'defensive',round(ps.defensive_rating)::int,'central',round(ps.central_rating)::int,'attacking',round(ps.attacking_rating)::int,'bestRole',ps.best_role) order by s.starts_on asc nulls last,s.id) from public.player_season_snapshots ps join public.seasons s on s.id=ps.season_id left join public.teams t on t.id=ps.team_id where ps.player_id=p_player),'[]'::jsonb),
 'checkpoints',coalesce((select jsonb_agg(jsonb_build_object('month',h.assessment_month,'pool',h.player_database_key,'overall',round((h.outcome->'roleRatings'->>'overallRating')::numeric)::int,'defensive',round((h.outcome->'roleRatings'->>'defensiveRating')::numeric)::int,'central',round((h.outcome->'roleRatings'->>'centralRating')::numeric)::int,'attacking',round((h.outcome->'roleRatings'->>'attackingRating')::numeric)::int) order by h.assessment_month) from private.population_calendar_players h join private.population_calendar_receipts r on r.player_database_key=h.player_database_key and r.assessment_month=h.assessment_month where h.player_id=p_player),'[]'::jsonb),
 'transactions',coalesce((select jsonb_agg(jsonb_build_object('id',h.id,'type',h.transaction_type,'effectiveAt',h.effective_at,'endedAt',h.ended_at,'clubId',h.team_id,'clubName',t.name,'seasonLabel',s.label) order by h.effective_at desc,h.id) from public.player_team_history h left join public.teams t on t.id=h.team_id left join public.seasons s on s.id=h.season_id where h.player_id=p_player),'[]'::jsonb)
 );
end $function$;
REVOKE ALL ON FUNCTION public.registry_player_profile_v1(text, uuid) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_player_profile_v1(text, uuid) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_recent_competitive_results_v1(p_limit integer DEFAULT 8)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
REVOKE ALL ON FUNCTION public.registry_recent_competitive_results_v1(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_recent_competitive_results_v1(integer) TO authenticated;
CREATE OR REPLACE FUNCTION public.registry_upcoming_fixtures_v1(p_limit integer DEFAULT 12)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
end $function$;
REVOKE ALL ON FUNCTION public.registry_upcoming_fixtures_v1(integer) FROM PUBLIC,anon,authenticated,service_role;
GRANT EXECUTE ON FUNCTION public.registry_upcoming_fixtures_v1(integer) TO authenticated;
DROP FUNCTION private.registry_club_records_v1(uuid,uuid,integer);
DROP FUNCTION private.registry_public_season_policy_v1(jsonb);
DO $$ DECLARE r record; BEGIN FOR r IN SELECT schemaname,tablename FROM pg_policies WHERE policyname='registry_projection_read' AND roles=ARRAY['registry_projection_reader_v1']::name[] LOOP EXECUTE format('DROP POLICY registry_projection_read ON %I.%I',r.schemaname,r.tablename); END LOOP; END $$;
ALTER TABLE private.season_management_plans DISABLE ROW LEVEL SECURITY;
ALTER TABLE private.season_movement_finalizations DISABLE ROW LEVEL SECURITY;
DO $$ BEGIN IF EXISTS(SELECT 1 FROM pg_shdepend WHERE refclassid='pg_authid'::regclass AND refobjid=(SELECT oid FROM pg_roles WHERE rolname='registry_projection_reader_v1') AND deptype='o') THEN RAISE EXCEPTION 'Unexpected role ownership'; END IF; END $$;
DROP OWNED BY registry_projection_reader_v1 RESTRICT;
GRANT registry_projection_reader_v1 TO postgres WITH INHERIT FALSE;
DROP ROLE registry_projection_reader_v1;
NOTIFY pgrst, 'reload schema';
COMMIT;
