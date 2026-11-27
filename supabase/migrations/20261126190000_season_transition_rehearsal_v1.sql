-- Read canonical closed-season state and save immutable isolated transition rehearsals.
-- No mutation of official players, seasons, coaches, fixtures or results.
create table private.season_transition_rehearsals (
 plan_id uuid primary key references private.season_management_plans(id),
 input_snapshot jsonb not null,
 calculated jsonb not null,
 created_by uuid not null references public.app_users(user_id),
 created_at timestamptz not null default now()
);
revoke all on private.season_transition_rehearsals from public,anon,authenticated,service_role;
grant select,insert on private.season_transition_rehearsals to service_role;
create trigger immutable before update or delete on private.season_transition_rehearsals for each row execute function private.competition_immutable_v1();

create function private.transition_camel_v1(p_row jsonb) returns jsonb language sql immutable set search_path='' as $$
 select coalesce(jsonb_object_agg(split_part(key,'_',1)||coalesce((select string_agg(initcap(s),''
 order by n) from unnest(string_to_array(key,'_')) with ordinality as x(s,n) where n>1),''),value),'{}'::jsonb)
 from jsonb_each(p_row);
$$;
revoke all on function private.transition_camel_v1(jsonb) from public,anon,authenticated;
grant execute on function private.transition_camel_v1(jsonb) to service_role;

create function public.season_transition_source_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; previous private.season_management_plans; final private.season_movement_finalizations; c public.competitions; s public.seasons;
 source jsonb; clubs jsonb; population jsonb; names jsonb; placements jsonb:='[]'; stage jsonb; grp jsonb; stage_name text; last_day date; next_day date; founding boolean;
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
 if not found then raise exception 'Official predecessor is not closed';end if;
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
 where a.status='active' and a.competition_category=p.category;
 if jsonb_array_length(population) is distinct from (select count(*)::int from public.players where status='active' and competition_category=p.category) then raise exception 'Incomplete player metadata or ratings';end if;
 select coalesce(jsonb_agg(jsonb_build_array(first_name,last_name) order by id),'[]'::jsonb) into names from public.players where status='active' and competition_category<>p.category;
 return jsonb_build_object('leagueKey',p.league_key,'poolKey',p.player_pool_key,'category',p.category,'outgoingMonth',to_char(s.starts_on,'YYYY-MM'),'nextStart',next_day,'lastMatch',last_day,'founding',founding,'seed','century-transition-v1:'||c.id::text||':'||p.season_month,'clubs',clubs,'players',population,'placements',placements,'reservedNamePairs',names,'targetFreeAgents',270);
end $$;

create function public.season_transition_save_v1(p_actor uuid,p_plan uuid,p_input jsonb,p_calculated jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare existing private.season_transition_rehearsals;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform pg_advisory_xact_lock(hashtext('century-transition-rehearsal-v1'),hashtext(p_plan::text));
 select * into existing from private.season_transition_rehearsals where plan_id=p_plan;
 if found then
  if existing.input_snapshot<>p_input or existing.calculated<>p_calculated then raise exception 'Immutable transition rehearsal differs';end if;
  return jsonb_build_object('id',p_plan,'added',false);
 end if;
 if public.season_transition_source_v1(p_actor,p_plan)<>p_input then raise exception 'Source changed; refresh' using errcode='40001';end if;
 if p_calculated->>'version'<>'century-season-transition-v1' or p_calculated->>'poolKey'<>p_input->>'poolKey' or p_calculated->>'nextStart'<>p_input->>'nextStart'
 or jsonb_array_length(p_calculated->'rosters')<>18
 or exists(select 1 from jsonb_array_elements(p_calculated->'rosters') x where jsonb_array_length(x.value->'matchTeam'->'players')<>35)
 or (select count(distinct y.value->>'id') from jsonb_array_elements(p_calculated->'rosters') x cross join lateral jsonb_array_elements(x.value->'matchTeam'->'players') y)<>630
 then raise exception 'Invalid isolated transition calculation';end if;
 insert into private.season_transition_rehearsals values(p_plan,p_input,p_calculated,p_actor,now());
 return jsonb_build_object('id',p_plan,'added',true);
end $$;
create function public.season_transition_read_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r private.season_transition_rehearsals;
begin
 perform private.require_match_commissioner_v1(p_actor);select * into r from private.season_transition_rehearsals where plan_id=p_plan;
 if not found then return null;end if;
 return r.calculated;
end $$;
revoke all on function public.season_transition_source_v1(uuid,uuid),public.season_transition_save_v1(uuid,uuid,jsonb,jsonb),public.season_transition_read_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.season_transition_source_v1(uuid,uuid),public.season_transition_save_v1(uuid,uuid,jsonb,jsonb),public.season_transition_read_v1(uuid,uuid) to service_role;
