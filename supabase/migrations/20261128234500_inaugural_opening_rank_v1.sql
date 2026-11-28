-- Founding-season seeding only. Inaugural allocations, results and legacy runner remain unchanged.
create function private.rank_inaugural_divisions_v1(p_divisions jsonb,p_matches jsonb) returns jsonb
language plpgsql immutable security invoker set search_path='' as $$
declare g record; answer jsonb:=p_divisions; ordered jsonb; unresolved boolean;
begin
 if jsonb_typeof(p_matches) is distinct from 'array' then raise exception 'Inaugural match evidence required'; end if;
 if exists(select 1 from jsonb_array_elements(p_matches) m where jsonb_array_length(m->'teamIds') is distinct from 2 or jsonb_array_length(m->'scores') is distinct from 2 or (m->>'winner')::int not in (0,1) or m->>'winner' is null or m->'scores'->>0 is null or m->'scores'->>1 is null) then raise exception 'Invalid accepted inaugural match evidence';end if;
 for g in select key,value from jsonb_each(p_divisions) where key<>'Championship' loop
  if jsonb_array_length(g.value)<>4 or (select count(distinct value) from jsonb_array_elements_text(g.value))<>4 then raise exception 'Invalid inaugural division membership';end if;
  with matches as (
   select m->'teamIds' teams,m->'scores' scores,(m->>'winner')::int winner,
   case m->>'stage' when 'Upper preliminary' then 1 when 'Upper round of 16' then 2 when 'Upper quarterfinals' then 3 when 'Upper semifinals' then 4 when 'Upper final' then 5 else 0 end upper_round,
   case m->>'stage' when 'Lower entry' then 1 when 'Lower round 1' then 2 when 'Lower round 2' then 3 when 'Lower round 3' then 4 when 'Lower round 4' then 5 when 'Lower semifinal' then 6 when 'Lower final' then 7 else 0 end lower_round
   from jsonb_array_elements(p_matches) m
  ), played as (
   select teams->>i team,teams->>(1-i) opponent, upper_round,lower_round,(scores->>i)::int pf,(scores->>(1-i))::int pa,(winner=i)::int win
   from matches cross join generate_series(0,1) i
  ), stats as (
   select member team,coalesce(max(upper_round),0) u,coalesce(max(lower_round),0) l, count(played.team) n,avg(pf-pa) pd,avg(pf) pf
   from jsonb_array_elements_text(g.value) member left join played on team=member group by member
  ), mini as (
   select a.*, (select count(*) from stats b where b.u=a.u and b.l=a.l and b.team<>a.team) peers,
   (select count(distinct p.opponent) from played p join stats b on b.team=p.opponent and b.u=a.u and b.l=a.l where p.team=a.team) opponents,
   (select coalesce(sum(p.win),0) from played p join stats b on b.team=p.opponent and b.u=a.u and b.l=a.l where p.team=a.team) wins
   from stats a
  ), ranks as (
   select *,case when bool_and(opponents=peers) over(partition by u,l) then wins else 0 end h2h
   from mini
  ), ordered_ranks as (
   select *,rank() over(order by u desc,l desc,h2h desc,pd desc,pf desc) r from ranks
  )
  select jsonb_agg(team order by r),count(distinct r)<>4 or bool_or(n=0) or bool_or(peers>1 and opponents>0 and opponents<peers)
   into ordered,unresolved from ordered_ranks;
  if unresolved then raise exception 'Unresolved inaugural opening order in %; commissioner determination required',g.key;end if;
  answer:=jsonb_set(answer,array[g.key],ordered);
 end loop;
 return answer;
end $$;

create function private.inaugural_ranked_divisions_v1(p_competition uuid,p_tournament jsonb) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare matches jsonb;
begin
 with recursive chain(code,stage,fixture_id) as (
  select s->>'code',s->>'stage',private.inaugural_fixture_id_v1(p_competition,s->>'code') from jsonb_array_elements(p_tournament->'slots') s
  union all select ch.code,ch.stage,m.fixture_id from chain ch join private.official_fixture_metadata m on m.source_fixture_id=ch.fixture_id and m.competition_id=p_competition
 )
 select coalesce(jsonb_agg(jsonb_build_object('code',ch.code,'stage',ch.stage,'teamIds',e.payload->'accepted'->'teamIds','scores',e.payload->'accepted'->'scores','winner',e.payload->'accepted'->'winner') order by ch.code),'[]'::jsonb) into matches
 from chain ch join public.official_result_dispositions d on d.fixture_id=ch.fixture_id and d.voided_by is null
 join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id
 where not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=ch.fixture_id);
 if jsonb_array_length(matches)<>(select count(*) from jsonb_array_elements(p_tournament->'slots') s where s->>'status'='accepted') then raise exception 'Inaugural ranking evidence does not match active bracket';end if;
 return private.rank_inaugural_divisions_v1(p_tournament->'divisions',matches);
end $$;
revoke all on function private.rank_inaugural_divisions_v1(jsonb,jsonb),private.inaugural_ranked_divisions_v1(uuid,jsonb) from public,anon,authenticated;
grant execute on function private.rank_inaugural_divisions_v1(jsonb,jsonb),private.inaugural_ranked_divisions_v1(uuid,jsonb) to service_role;

create or replace function public.season_opening_source_v1(p_actor uuid,p_kind text,p_source uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.competitions; t jsonb; f private.season_movement_finalizations; p private.season_management_plans; stream uuid;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if p_kind='inaugural' then
  select stream_id into stream from private.official_competition_bindings where competition_id=p_source;
  if stream is null then raise exception 'Unknown official predecessor'; end if;
  perform 1 from private.competition_operation_streams_candidate where id=stream for share;
  select * into c from public.competitions where id=p_source for share;
  if not found or c.status<>'complete' then raise exception 'Complete and close the inaugural competition before assigning December divisions'; end if;
  t:=public.read_official_tournament_v1(p_actor,p_source);
  if t is null or (t->>'complete')::boolean is distinct from true or t->>'champion' is null then raise exception 'Final inaugural placements missing'; end if;
  return jsonb_build_object('kind','inaugural','id',p_source,'category',c.competition_category,'revision',c.revision,'complete',true,'divisions',private.inaugural_ranked_divisions_v1(p_source,t),'rankingPolicy','inaugural-opening-rank-2026-11-28-v1','champion',t->'champion','window',t->'decemberDivisionalWindow');
 elsif p_kind='previous-season' then
  select * into p from private.season_management_plans where id=p_source;
  select * into f from private.season_movement_finalizations where plan_id=p_source;
  if p.id is null or f.plan_id is null then raise exception 'Previous season movement must be finalized'; end if;
  if public.season_result_snapshot_v1(p_actor,p_source)<>f.result_snapshot then raise exception 'Previous season official result snapshot changed; commissioner review required'; end if;
  return jsonb_build_object('kind','previous-season','id',p_source,'category',p.category,'leagueKey',p.league_key,'playerPoolKey',p.player_pool_key,'month',p.season_month,'policyId',p.policy_id,'membership',f.projection->'nextMembership');
 else raise exception 'Unsupported opening source'; end if;
end $$;
