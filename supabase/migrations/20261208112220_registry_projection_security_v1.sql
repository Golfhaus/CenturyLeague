-- Phase 6C candidate. No sporting data, release gate, calendar or worker mutation.
-- The dedicated owner cannot log in or bypass RLS and is never granted to API roles.
create role registry_projection_reader_v1 nologin noinherit nocreatedb nocreaterole nobypassrls;
grant registry_projection_reader_v1 to current_user with inherit false, set true;
grant usage on schema public,private to registry_projection_reader_v1;
-- Supabase owns the Auth schema separately. Keep the existing membership check
-- in a private, parameterless, trusted-owner gate using the platform's auth.uid().
-- The projection owner never needs direct Auth or membership-table access;
-- the gate only returns void or denies access. Preserve its empty search path.
alter function private.registry_directory_reader_v1() security definer;
revoke all on function private.registry_directory_reader_v1() from public,anon,authenticated,service_role;
-- Deliberately enumerate dependencies, rather than grant all tables or future defaults.
grant select on public.player_registry,public.player_registry_scoped,public.competition_fixture_status to registry_projection_reader_v1;
-- Read-only table privileges are paired with role-specific SELECT policies. The existing
-- viewer and service-role grants/policies are not modified. Private plan/finalization
-- RLS protects future changes in grants; service_role's established BYPASSRLS is retained.
do $$ declare rel text; begin
 foreach rel in array array[
 'public.players','public.player_ratings_current','public.player_databases',
 'public.teams','public.coaches','public.seasons','public.player_season_snapshots','public.player_team_history',
 'public.competitions','public.competition_rosters','public.competition_fixtures','public.match_proposals','public.match_results',
 'public.official_result_dispositions','public.club_venue_assignments','public.venue_versions','public.team_season_rosters',
 'private.population_calendar_players','private.population_calendar_receipts','private.season_management_plans','private.season_movement_finalizations',
 'private.official_competition_bindings','private.official_fixture_metadata','private.regular_v2_jobs','private.regular_v2_control',
 'private.scheduled_official_jobs','private.scheduled_official_control','private.competition_operation_events_candidate','private.regular_emergency_events_v1'] loop
   execute format('grant select on %s to registry_projection_reader_v1',rel);
   execute format('create policy registry_projection_read on %s for select to registry_projection_reader_v1 using (true)',rel);
 end loop;
end $$;
-- Narrow sensitive source permissions to the columns actually used. In particular,
-- execution credentials, lease state, free-text movement notes, and frozen roster
-- payloads intentionally remain outside this owner role.
revoke select on private.regular_v2_control from registry_projection_reader_v1;
grant select (plan_id,enabled,paused) on private.regular_v2_control to registry_projection_reader_v1;
revoke select on private.scheduled_official_control from registry_projection_reader_v1;
grant select (competition_id,enabled,paused) on private.scheduled_official_control to registry_projection_reader_v1;
revoke select on private.regular_v2_jobs from registry_projection_reader_v1;
grant select (fixture_id,plan_id,kickoff_at,status,phase) on private.regular_v2_jobs to registry_projection_reader_v1;
revoke select on private.scheduled_official_jobs from registry_projection_reader_v1;
grant select (fixture_id,competition_id,scheduled_for,status) on private.scheduled_official_jobs to registry_projection_reader_v1;
revoke select on private.regular_emergency_events_v1 from registry_projection_reader_v1;
grant select (root_fixture_id,held,sequence) on private.regular_emergency_events_v1 to registry_projection_reader_v1;
revoke select on private.competition_operation_events_candidate from registry_projection_reader_v1;
grant select (stream_id,id,payload) on private.competition_operation_events_candidate to registry_projection_reader_v1;
revoke select on private.official_competition_bindings from registry_projection_reader_v1;
grant select (competition_id) on private.official_competition_bindings to registry_projection_reader_v1;
revoke select on private.official_fixture_metadata from registry_projection_reader_v1;
grant select (fixture_id,competition_id,source_fixture_id,match_date) on private.official_fixture_metadata to registry_projection_reader_v1;
revoke select on private.population_calendar_players from registry_projection_reader_v1;
grant select (player_database_key,assessment_month,player_id,outcome) on private.population_calendar_players to registry_projection_reader_v1;
revoke select on private.population_calendar_receipts from registry_projection_reader_v1;
grant select (player_database_key,assessment_month) on private.population_calendar_receipts to registry_projection_reader_v1;
revoke select on public.player_team_history from registry_projection_reader_v1;
grant select (id,player_id,team_id,season_id,transaction_type,effective_at,ended_at) on public.player_team_history to registry_projection_reader_v1;
revoke select on public.team_season_rosters from registry_projection_reader_v1;
grant select (id,season_id,team_id,coach_id) on public.team_season_rosters to registry_projection_reader_v1;
revoke select on public.competition_rosters from registry_projection_reader_v1;
grant select (competition_id,team_id,season_roster_id) on public.competition_rosters to registry_projection_reader_v1;
revoke select on public.coaches from registry_projection_reader_v1;
grant select (id,team_id,name,tactical_sliders,profile) on public.coaches to registry_projection_reader_v1;
revoke select on public.match_proposals from registry_projection_reader_v1;
grant select (id,fixture_id,result_sha256,result) on public.match_proposals to registry_projection_reader_v1;
revoke select on public.match_results from registry_projection_reader_v1;
grant select (fixture_id,proposal_id,accepted_at,accepted_by) on public.match_results to registry_projection_reader_v1;
revoke select on public.competition_fixtures from registry_projection_reader_v1;
grant select (id,competition_id,ordinal,round_id,match_input) on public.competition_fixtures to registry_projection_reader_v1;
revoke select on public.venue_versions from registry_projection_reader_v1;
grant select (venue_id,version,name,city,district,pitch_length_m,pitch_width_m) on public.venue_versions to registry_projection_reader_v1;
revoke select on public.club_venue_assignments from registry_projection_reader_v1;
grant select (team_id,venue_id,venue_version,effective_from) on public.club_venue_assignments to registry_projection_reader_v1;
alter table private.season_management_plans enable row level security;
alter table private.season_movement_finalizations enable row level security;
-- Supporting data helpers remain invoker functions and retain their existing
-- service permissions. Only the dedicated owner gains these private execution
-- grants, including the restricted membership gate above.
grant execute on function private.registry_directory_reader_v1(),private.registry_coach_identity_v1(jsonb),
 private.registry_club_match_rows_v1(uuid,uuid),private.registry_club_movement_rows_v1(uuid,int,int),
 private.registry_inaugural_projection_v1(uuid),private.registry_season_snapshot_v1(uuid),private.registry_registered_kickoffs_v1(),
 private.registry_match_stat_fields_v1(jsonb),private.inaugural_fixture_id_v1(uuid,text),private.inaugural_result_team_v1(uuid,text,boolean),
 private.inaugural_entrant_v1(uuid,text),private.inaugural_slot_teams_v1(uuid,jsonb),private.inaugural_reset_needed_v1(uuid),
 private.regular_emergency_held_v1(uuid),private.v2_root_v1(uuid) to registry_projection_reader_v1;


drop function public.registry_player_profile_v1(text,uuid);
create or replace function public.registry_player_profile_v1(p_pool text,p_player uuid,p_history_offset int default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare identity_row jsonb;
begin
 perform private.registry_directory_reader_v1();
 if p_history_offset is null or p_history_offset<0 then raise exception 'Invalid history page';end if;
 select to_jsonb(q) into identity_row from (
 select r.id,r.first_name,r.last_name,r.competition_category,r.player_database_key,r.player_database_name,r.date_of_birth,r.birthplace_city,r.birthplace_region_code,r.birthplace_region_name,r.birthplace_country_code,r.birthplace_country_name,r.nationality_name,r.preferred_side,r.height_cm,r.weight_kg,r.primary_archetype,r.secondary_archetype,r.status,r.current_team_id,r.current_team_name,
 r.speed,r.acceleration,r.agility,r.strength,r.vertical_leap,r.stamina,r.durability,r.recovery,r.kicking_power,r.kicking_accuracy,r.kicking_on_run,r.opposite_side_skill,r.hand_passing,r.ball_carrying,r.evasion,r.aerial_marking,r.contested_possession,r.ground_ball_skill,r.tackling,r.defensive_spoiling,r.awareness,r.decision_making,r.anticipation,r.composure,r.discipline,r.defensive_rating,r.central_rating,r.attacking_rating,r.overall_rating,r.best_role,r.updated_at,p.retired_at,p.pool_exited_at
 from public.player_registry_scoped r join public.players p on p.id=r.id where r.id=p_player and p.player_database_key=p_pool
 ) q;
 if identity_row is null then return null;end if;
 return jsonb_build_object('player',identity_row,'historyOffset',p_history_offset,'historyCounts',jsonb_build_object(
 'snapshots',(select count(*) from public.player_season_snapshots where player_id=p_player),
 'checkpoints',(select count(*) from private.population_calendar_players h join private.population_calendar_receipts r on r.player_database_key=h.player_database_key and r.assessment_month=h.assessment_month where h.player_id=p_player),
 'transactions',(select count(*) from public.player_team_history where player_id=p_player)),
 'snapshots',coalesce((select jsonb_agg(q.row_data order by sort_date asc nulls last,sort_id) from (select jsonb_build_object('seasonId',s.id,'label',s.label,'startsOn',s.starts_on,'age',round(ps.age_years,1),'status',ps.status,'clubId',ps.team_id,'clubName',t.name,'overall',round(ps.overall_rating)::int,'defensive',round(ps.defensive_rating)::int,'central',round(ps.central_rating)::int,'attacking',round(ps.attacking_rating)::int,'bestRole',ps.best_role) row_data,s.starts_on sort_date,s.id sort_id from public.player_season_snapshots ps join public.seasons s on s.id=ps.season_id left join public.teams t on t.id=ps.team_id where ps.player_id=p_player order by s.starts_on asc nulls last,s.id offset p_history_offset limit 100) q),'[]'::jsonb),
 'checkpoints',coalesce((select jsonb_agg(q.row_data order by sort_date,sort_id) from (select jsonb_build_object('month',h.assessment_month,'pool',h.player_database_key,'overall',round((h.outcome->'roleRatings'->>'overallRating')::numeric)::int,'defensive',round((h.outcome->'roleRatings'->>'defensiveRating')::numeric)::int,'central',round((h.outcome->'roleRatings'->>'centralRating')::numeric)::int,'attacking',round((h.outcome->'roleRatings'->>'attackingRating')::numeric)::int) row_data,h.assessment_month sort_date,h.player_database_key sort_id from private.population_calendar_players h join private.population_calendar_receipts r on r.player_database_key=h.player_database_key and r.assessment_month=h.assessment_month where h.player_id=p_player order by h.assessment_month,h.player_database_key offset p_history_offset limit 100) q),'[]'::jsonb),
 'transactions',coalesce((select jsonb_agg(q.row_data order by sort_date desc,sort_id) from (select jsonb_build_object('id',h.id,'type',h.transaction_type,'effectiveAt',h.effective_at,'endedAt',h.ended_at,'clubId',h.team_id,'clubName',t.name,'seasonLabel',s.label) row_data,h.effective_at sort_date,h.id sort_id from public.player_team_history h left join public.teams t on t.id=h.team_id left join public.seasons s on s.id=h.season_id where h.player_id=p_player order by h.effective_at desc,h.id offset p_history_offset limit 100) q),'[]'::jsonb)
 );
end $$;

create or replace function private.registry_club_match_rows_v1(p_club uuid,p_coach uuid default null)
returns table(fixture_id uuid,competition_id uuid,competition_name text,season_id uuid,season_label text,season_start date,club_id uuid,club_name text,opponent_id text,opponent_name text,match_date date,accepted_at timestamptz,points_for int,points_against int,won boolean)
language sql stable security invoker set search_path='' as $$
 select f.id,c.id,c.name,s.id,s.label,s.starts_on,t.id,t.name,
 f.teams->(1-x.side)->>'id',f.teams->(1-x.side)->>'name',m.match_date,f.accepted_at,
 (f.scores->>x.side)::int,(f.scores->>(1-x.side))::int,(f.winner::int=x.side)
 from public.competition_fixture_status f
 join public.official_result_dispositions d on d.fixture_id=f.id and d.voided_by is null
 join public.competitions c on c.id=f.competition_id and c.classification='competitive'
 join private.official_competition_bindings b on b.competition_id=c.id
 join public.seasons s on s.id=c.season_id
 left join private.official_fixture_metadata m on m.fixture_id=f.id
 cross join lateral (select n side from generate_series(0,1) n) x
 join public.teams t on t.id::text=f.teams->x.side->>'id'
 where f.accepted_at is not null and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=f.id) and (p_club is null or t.id=p_club)
 and jsonb_typeof(f.scores)='array' and jsonb_array_length(f.scores)=2 and f.winner in ('0','1')
 and (p_coach is null or exists(select 1 from public.competition_rosters cr join public.team_season_rosters sr on sr.id=cr.season_roster_id where cr.competition_id=c.id and cr.team_id=t.id and sr.coach_id=p_coach));
$$;

create or replace function private.registry_club_records_v1(p_club uuid,p_coach uuid,p_history_offset int) returns jsonb
language sql stable security invoker set search_path='' as $$
 with facts as materialized (select * from private.registry_club_match_rows_v1(p_club,p_coach)),
 grouped as (select competition_id,competition_name,season_id,season_label,season_start,club_id,club_name,count(*) played,count(*) filter(where won) wins,count(*) filter(where not won) losses,sum(points_for) points_for,sum(points_against) points_against from facts group by competition_id,competition_name,season_id,season_label,season_start,club_id,club_name),
 grouped_page as (select * from grouped order by season_start desc nulls last,competition_name,competition_id,club_id offset p_history_offset limit 100),
 recent as (select * from facts order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id limit 30)
 select jsonb_build_object('career',jsonb_build_object('played',(select count(*) from facts),'wins',(select count(*) from facts where won),'losses',(select count(*) from facts where not won),'points_for',coalesce((select sum(points_for) from facts),0),'points_against',coalesce((select sum(points_against) from facts),0)),
 'competitionCount',(select count(*) from grouped),'competitions',coalesce((select jsonb_agg(to_jsonb(g) order by season_start desc nulls last,competition_name,competition_id,club_id) from grouped_page g),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id) from recent r),'[]'::jsonb));
$$;
revoke all on function private.registry_club_records_v1(uuid,uuid,int) from public,anon,authenticated,service_role;
grant execute on function private.registry_club_records_v1(uuid,uuid,int) to registry_projection_reader_v1;

drop function public.registry_club_profile_v1(uuid);
create or replace function public.registry_club_profile_v1(p_club uuid,p_history_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare identity_row jsonb; coach_row jsonb; venue_row jsonb; movement_page jsonb;
begin
 perform private.registry_directory_reader_v1();
 if p_history_offset is null or p_history_offset<0 then raise exception 'Invalid history page';end if;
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
 'records',private.registry_club_records_v1(p_club,null,p_history_offset),'historyOffset',p_history_offset,
 'divisionCount',(select count(*) from private.season_management_plans p join public.competitions c on c.id=p.id join private.official_competition_bindings b on b.competition_id=c.id cross join lateral jsonb_each(p.plan->'membership') m where m.value ? p_club::text),
 'divisions',coalesce((select jsonb_agg(q.row_data order by q.sort_month desc,q.plan_id,q.stage) from (select jsonb_build_object('planId',p.id,'month',p.season_month,'competitionName',c.name,'division',m.key,'competitionStatus',c.status,
 'finalizationStatus',case when f.plan_id is null then 'pending' when c.status<>'complete' or f.result_snapshot->>'revision' is distinct from c.revision::text or exists(
 select 1 from public.official_result_dispositions d join public.competition_fixtures cf on cf.id=d.fixture_id where cf.competition_id=c.id and d.voided_by is null and not exists(select 1 from jsonb_array_elements(f.result_snapshot->'results') x where x->>'resultId'=d.accepted_event_id::text)
 ) or exists(select 1 from jsonb_array_elements(f.result_snapshot->'results') x where not exists(select 1 from public.official_result_dispositions d join public.competition_fixtures cf on cf.id=d.fixture_id where cf.competition_id=c.id and d.voided_by is null and d.accepted_event_id::text=x->>'resultId')) then 'review' else 'finalized' end,
 'finish',(select case when st->>'champion' is not null then case when st->>'champion'=p_club::text then 1 else 2 end else (
 select (1+coalesce((select sum(jsonb_array_length(prior.value)) from jsonb_array_elements(st->'resolvedOrder') with ordinality prior(value,n) where prior.n<g.n),0))::int from jsonb_array_elements(st->'resolvedOrder') with ordinality g(value,n) where g.value ? p_club::text limit 1) end from jsonb_array_elements(f.projection->'stages') st where st->>'stageId'=m.key limit 1),
 'recordedMovement',(select jsonb_build_object('from',x->>'from','to',x->>'to') from jsonb_array_elements(f.projection->'moves') x where x->>'teamId'=p_club::text limit 1)
 ) row_data,p.season_month sort_month,p.id plan_id,m.key stage from private.season_management_plans p join public.competitions c on c.id=p.id join private.official_competition_bindings b on b.competition_id=c.id
 cross join lateral jsonb_each(p.plan->'membership') m left join private.season_movement_finalizations f on f.plan_id=p.id where m.value ? p_club::text order by p.season_month desc,p.id,m.key offset p_history_offset limit 100) q),'[]'::jsonb),
 'movementCount',movement_page->'count','movements',movement_page->'rows'
 );
end $$;

drop function public.registry_coach_profile_v1(uuid);
create or replace function public.registry_coach_profile_v1(p_coach uuid,p_history_offset int default 0) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare identity_row jsonb;
begin
 perform private.registry_directory_reader_v1();
 if p_history_offset is null or p_history_offset<0 then raise exception 'Invalid history page';end if;
 select jsonb_build_object('id',c.id,'name',c.name,'clubId',t.id,'clubName',t.name,'category',t.competition_category,'clubActive',t.active,
 'hometown',case when jsonb_typeof(c.profile->'hometown')='string' then left(c.profile->>'hometown',120) else null end,
 'tendencies',private.registry_coach_identity_v1(c.tactical_sliders)) into identity_row
 from public.coaches c join public.teams t on t.id=c.team_id where c.id=p_coach;
 if identity_row is null then return null;end if;
 return jsonb_build_object('coach',identity_row,'records',private.registry_club_records_v1(null,p_coach,p_history_offset),'historyOffset',p_history_offset,
 'appointmentCount',(select count(*) from public.team_season_rosters where coach_id=p_coach),
 'appointments',coalesce((select jsonb_agg(q.row_data order by q.sort_date desc nulls last,q.sort_club,q.sort_season) from (select jsonb_build_object('seasonId',s.id,'seasonLabel',s.label,'startsOn',s.starts_on,'clubId',t.id,'clubName',t.name,'category',t.competition_category) row_data,s.starts_on sort_date,t.id sort_club,s.id sort_season from public.team_season_rosters r join public.seasons s on s.id=r.season_id join public.teams t on t.id=r.team_id where r.coach_id=p_coach order by s.starts_on desc nulls last,t.id,s.id offset p_history_offset limit 100) q),'[]'::jsonb));
end $$;

create function private.registry_public_season_policy_v1(p_policy jsonb) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select jsonb_strip_nulls(jsonb_build_object('id',p_policy->>'id','version',p_policy->'version','label',p_policy->>'label','approvedOn',p_policy->>'approvedOn',
 'stages',coalesce((select jsonb_agg(jsonb_strip_nulls(jsonb_build_object('id',s->>'id','kind',s->>'kind','size',s->'size','legs',s->'legs','winsRequired',s->'winsRequired','hosting',case when s->>'kind'='series' then coalesce((select jsonb_agg(h.value order by h.n) from jsonb_array_elements(s->'hosting') with ordinality h(value,n) where jsonb_typeof(h.value)='number'),'[]'::jsonb) end)) order by n) from jsonb_array_elements(p_policy->'stages') with ordinality v(s,n)),'[]'::jsonb),
 'standings',jsonb_build_object('unit',p_policy->'standings'->>'unit','win',p_policy->'standings'->'win','loss',p_policy->'standings'->'loss','sweep',p_policy->'standings'->'sweep',
 'defensive',jsonb_build_object('threshold',p_policy->'standings'->'defensive'->'threshold','credit',p_policy->'standings'->'defensive'->'credit'),
 'criteria',coalesce((select jsonb_agg(k.value order by k.n) from jsonb_array_elements(p_policy->'standings'->'criteria') with ordinality k(value,n) where jsonb_typeof(k.value)='string'),'[]'::jsonb),'boundaryResolution',p_policy->'standings'->>'boundaryResolution'),
 'movement',coalesce((select jsonb_agg(jsonb_build_object('from',m->>'from','position',m->>'position','to',m->>'to') order by n) from jsonb_array_elements(p_policy->'movement') with ordinality v(m,n)),'[]'::jsonb)))
$$;
revoke all on function private.registry_public_season_policy_v1(jsonb) from public,anon,authenticated,service_role;
grant execute on function private.registry_public_season_policy_v1(jsonb) to registry_projection_reader_v1;


create or replace function public.registry_competition_profile_v1(p_competition uuid) returns jsonb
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
  canonical_plan:=jsonb_build_object('id',p.id,'leagueKey',p.league_key,'playerPoolKey',p.player_pool_key,'category',p.category,'month',p.season_month,'timeZone',p.plan->>'timeZone','policy',private.registry_public_season_policy_v1(p.plan->'policy'),'membership',coalesce((select jsonb_object_agg(stage.key,coalesce((select jsonb_agg(member.value order by member.n) from jsonb_array_elements(stage.value) with ordinality member(value,n) where jsonb_typeof(member.value)='string'),'[]'::jsonb)) from jsonb_each(p.plan->'membership') stage where exists(select 1 from jsonb_array_elements(p.plan->'policy'->'stages') as allowed(stage_def) where allowed.stage_def->>'id'=stage.key)), '{}'::jsonb),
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

-- Explicit ACL after signature changes. No API role is a member of the owner role.
grant create on schema public to registry_projection_reader_v1;
alter function public.registry_player_profile_v1(text,uuid,int) owner to registry_projection_reader_v1;
alter function public.registry_club_profile_v1(uuid,int) owner to registry_projection_reader_v1;
alter function public.registry_coach_profile_v1(uuid,int) owner to registry_projection_reader_v1;
alter function public.registry_competition_profile_v1(uuid) owner to registry_projection_reader_v1;
alter function public.registry_club_movement_page_v1(uuid,int,int) owner to registry_projection_reader_v1;
alter function public.registry_competition_catalog_v1() owner to registry_projection_reader_v1;
alter function public.registry_competition_match_v1(uuid,uuid) owner to registry_projection_reader_v1;
alter function public.registry_recent_competitive_results_v1(int) owner to registry_projection_reader_v1;
alter function public.registry_upcoming_fixtures_v1(int) owner to registry_projection_reader_v1;
revoke create on schema public from registry_projection_reader_v1;
revoke all on function public.registry_player_profile_v1(text,uuid,int),public.registry_club_profile_v1(uuid,int),public.registry_coach_profile_v1(uuid,int),public.registry_competition_profile_v1(uuid),public.registry_club_movement_page_v1(uuid,int,int),public.registry_competition_catalog_v1(),public.registry_competition_match_v1(uuid,uuid),public.registry_recent_competitive_results_v1(int),public.registry_upcoming_fixtures_v1(int) from public,anon,authenticated,service_role;
grant execute on function public.registry_player_profile_v1(text,uuid,int),public.registry_club_profile_v1(uuid,int),public.registry_coach_profile_v1(uuid,int),public.registry_competition_profile_v1(uuid),public.registry_club_movement_page_v1(uuid,int,int),public.registry_competition_catalog_v1(),public.registry_competition_match_v1(uuid,uuid),public.registry_recent_competitive_results_v1(int),public.registry_upcoming_fixtures_v1(int) to authenticated;
