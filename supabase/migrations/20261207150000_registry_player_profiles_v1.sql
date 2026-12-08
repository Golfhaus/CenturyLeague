-- Public sporting read projections only. No new stored player portraits, private
-- development traits, match ledgers or rating mutations.
create function public.registry_player_directory_v1(p_pool text,p_query text default '',p_status text default 'active',p_club uuid default null,p_role text default 'all',p_min int default null,p_sort text default 'rating',p_offset int default 0,p_limit int default 50)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id where a.user_id=(select auth.uid()) and (g.role='viewer' or (a.role='commissioner' and g.role in('commissioner','technical')))) then raise exception 'Registered Registry access required' using errcode='42501';end if;
 if p_pool is null or length(p_pool)>63 or p_query is null or length(p_query)>120
 or p_status is null or p_status not in('active','signed','unsigned','retired','exited_pool','all')
 or p_role is null or p_role not in('all','defensive','central','attacking')
 or p_sort is null or p_sort not in('rating','name','defensive','central','attacking')
 or (p_min is not null and p_min not between 1 and 20)
 or p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 200 then raise exception 'Invalid player directory filter';end if;
 if not exists(select 1 from public.player_databases where database_key=p_pool) then raise exception 'Unknown player database';end if;
 with pool as materialized (
 select id,first_name,last_name,competition_category,player_database_key,player_database_name,birthplace_city,birthplace_region_code,birthplace_country_code,primary_archetype,secondary_archetype,status,current_team_id,current_team_name,overall_rating,defensive_rating,central_rating,attacking_rating,best_role
 from public.player_registry_scoped where player_database_key=p_pool
 ), filtered as materialized (
 select * from pool where (p_status='all' or status=p_status or (p_status='signed' and status='active' and current_team_id is not null) or (p_status='unsigned' and status='active' and current_team_id is null))
 and (p_club is null or current_team_id=p_club)
 and (p_role='all' or best_role=p_role)
 and (p_min is null or overall_rating>=p_min)
 and (btrim(p_query)='' or strpos(lower(concat_ws(' ',first_name,last_name)),lower(btrim(p_query)))>0)
 ), page as (
 select * from filtered order by
 case p_sort when 'rating' then overall_rating when 'defensive' then defensive_rating when 'central' then central_rating when 'attacking' then attacking_rating end desc nulls last,
 lower(last_name),lower(first_name),id offset p_offset limit p_limit
 )
 select jsonb_build_object('populationCount',(select count(*) from pool),'filteredCount',(select count(*) from filtered),
 'clubs',coalesce((select jsonb_agg(jsonb_build_object('id',q.current_team_id,'name',q.current_team_name) order by q.current_team_name,q.current_team_id) from (select distinct current_team_id,current_team_name from pool where current_team_id is not null) q),'[]'::jsonb),
 'rows',coalesce((select jsonb_agg(to_jsonb(q) order by case p_sort when 'rating' then q.overall_rating when 'defensive' then q.defensive_rating when 'central' then q.central_rating when 'attacking' then q.attacking_rating end desc nulls last,lower(q.last_name),lower(q.first_name),q.id) from page q),'[]'::jsonb)) into result;
 return result;
end $$;

-- A narrowly scoped definer is necessary only to read rounded calendar checkpoint
-- results (private source). Authorization is derived from the caller's Auth UID,
-- never from an actor argument. No private baseline/profile/seed is projected.
create function public.registry_player_profile_v1(p_pool text,p_player uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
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
end $$;

-- Accepted competitive statistics, grouped by season, competition and recorded
-- club. The identity gate uses the current population, historical match scope
-- uses the stable player UUID. No proposal-only, rehearsal, exhibition or voided
-- result counts; zeros within a recorded sparse stats object follow the engine.
create function public.registry_player_competitive_stats_v1(p_pool text,p_player uuid)
returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare result jsonb;
begin
 if not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id where a.user_id=(select auth.uid()) and (g.role='viewer' or (a.role='commissioner' and g.role in('commissioner','technical')))) then raise exception 'Registered Registry access required' using errcode='42501';end if;
 if not exists(select 1 from public.players where id=p_player and player_database_key=p_pool) then return null;end if;
 with eligible as materialized (
 select c.id competition_id,c.name competition_name,s.id season_id,s.label season_label,s.starts_on,
 pr.result->'players' player_results,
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
revoke all on function public.registry_player_directory_v1(text,text,text,uuid,text,int,text,int,int),public.registry_player_profile_v1(text,uuid),public.registry_player_competitive_stats_v1(text,uuid) from public,anon,authenticated,service_role;
grant execute on function public.registry_player_directory_v1(text,text,text,uuid,text,int,text,int,int),public.registry_player_profile_v1(text,uuid),public.registry_player_competitive_stats_v1(text,uuid) to authenticated;
