-- Run atomically. Only publish the sporting fields of a finalized successor.
-- Catalog registration and activation stay with the world progression worker.
do $$ begin
 if has_any_column_privilege('registry_projection_reader_v1','private.world_approved_calendar_v1','select')
    or has_schema_privilege('registry_projection_reader_v1','public','create')
 then raise exception 'Unexpected pre-existing Registry reader privileges'; end if;
end $$;
grant select (plan_id,month_at,opening_tuesday,league_key,pool_key,policy_id,policy_version)
 on private.world_approved_calendar_v1 to registry_projection_reader_v1;
create policy registry_preseason_calendar_v1 on private.world_approved_calendar_v1
 for select to registry_projection_reader_v1 using
 (league_key='century-league-men' and pool_key='century-men' and policy_id='century-league-divisional');

grant create on schema public to registry_projection_reader_v1;
set local role registry_projection_reader_v1;
create function public.registry_preseason_v1() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 return (
  with approved as (
    select p.season_month, prev.season_month as previous_month, p.plan, prev.plan->'membership' as previous
    from private.world_approved_calendar_v1 c
    join private.season_management_plans p on p.id=c.plan_id and p.league_key=c.league_key
      and p.player_pool_key=c.pool_key and p.policy_id=c.policy_id and p.policy_version=c.policy_version
      and p.season_month=to_char(c.month_at,'YYYY-MM')
    join private.season_management_plans prev on prev.id::text=p.opening_source->>'id'
      and prev.league_key=p.league_key and prev.player_pool_key=p.player_pool_key
      and prev.season_month=to_char(c.month_at-interval '1 month','YYYY-MM')
    join public.competitions old on old.id=prev.id and old.status='complete' and old.classification='competitive'
    join private.official_competition_bindings b on b.competition_id=prev.id
    join private.season_movement_finalizations f on f.plan_id=prev.id
    where c.league_key='century-league-men' and c.pool_key='century-men'
      and c.policy_id='century-league-divisional' and p.category='men'
      and p.opening_source->>'kind'='previous-season'
      and p.plan#>>'{calendarPolicy,id}'='century-three-week-calendar'
      and p.plan#>>'{calendarPolicy,openingTuesday}'=c.opening_tuesday::text
      and f.projection->>'complete'='true' and f.projection->>'finalizable'='true'
      and f.projection->'nextMembership'=p.plan->'membership'
      and not exists (select 1 from public.competitions live where live.id=p.id and live.status<>'draft')
      and f.result_snapshot=private.registry_season_snapshot_v1(prev.id)
    order by c.month_at desc limit 1
  )
  select jsonb_build_object(
    'month',season_month,'previousMonth',previous_month,
    'divisions',(select jsonb_agg(stage->>'id' order by tier)
      from jsonb_array_elements(plan#>'{policy,stages}') with ordinality s(stage,tier)),
    'clubs',(select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'division',m.key,'previous',prior.key) order by t.name,t.id)
      from jsonb_each(plan->'membership') m
      cross join lateral jsonb_array_elements_text(m.value) member(id)
      join public.teams t on t.id=member.id::uuid and t.competition_category='men'
      left join lateral jsonb_each(previous) prior on prior.value ? member.id),
    'fixtures',(select jsonb_agg(jsonb_build_object('division',slot->>'stageId','round',slot->'round',
        'startsAt',slot->>'startsAt','home',slot->>'homeTeamId','away',slot->>'awayTeamId',
        'conditional',slot->'conditional','venue',slot#>>'{venue,name}') order by (slot->>'startsAt')::timestamptz,idx)
      from jsonb_array_elements(plan->'slots') with ordinality slots(slot,idx))
  ) as preview from approved
 );
end $$;
revoke all on function public.registry_preseason_v1() from public,anon,authenticated,service_role;
grant execute on function public.registry_preseason_v1() to authenticated;
-- Reuse the same accepted, non-voided sporting facts as the club profile.
-- A null opponent returns only the index. Page one pairing at a time.
create function public.registry_club_opponents_v1(p_club uuid,p_opponent text default null,p_offset integer default 0)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 if p_club is null or p_offset is null or p_offset<0 then
   raise exception 'Invalid club history request' using errcode='22023';
 end if;
 if p_opponent is null then
   return (
     select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name) order by name,id),'[]'::jsonb)
     from (
       select distinct on (r.opponent_id) r.opponent_id id,
         coalesce(t.name,r.opponent_name,r.opponent_id) as name
       from private.registry_club_match_rows_v1(p_club,null) r
       left join public.teams t on t.id::text=r.opponent_id
       where r.opponent_id<>p_club::text
       order by r.opponent_id,r.accepted_at desc,r.fixture_id
     ) opponents
   );
 end if;
 return (
   with games as materialized (
     select r.* from private.registry_club_match_rows_v1(p_club,null) r
     where r.opponent_id=p_opponent and r.opponent_id<>p_club::text
   ), page as (
     select * from games
     order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,
              accepted_at desc,fixture_id offset p_offset limit 30
   )
   select jsonb_build_object('count',(select count(*) from games),'matches',
     coalesce(jsonb_agg(to_jsonb(p) order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,
       accepted_at desc,fixture_id),'[]'::jsonb)) from page p
 );
end $$;
revoke all on function public.registry_club_opponents_v1(uuid,text,integer) from public,anon,authenticated,service_role;
grant execute on function public.registry_club_opponents_v1(uuid,text,integer) to authenticated;
reset role;
revoke create on schema public from registry_projection_reader_v1;
do $$ begin
 if has_function_privilege('anon','public.registry_club_opponents_v1(uuid,text,integer)','execute')
    or has_function_privilege('service_role','public.registry_club_opponents_v1(uuid,text,integer)','execute')
    or not has_function_privilege('authenticated','public.registry_club_opponents_v1(uuid,text,integer)','execute')
    or has_function_privilege('anon','public.registry_preseason_v1()','execute')
    or has_function_privilege('service_role','public.registry_preseason_v1()','execute')
    or not has_function_privilege('authenticated','public.registry_preseason_v1()','execute')
    or has_schema_privilege('registry_projection_reader_v1','public','create')
 then raise exception 'Invalid Registry preseason reader privileges'; end if;
end $$;
notify pgrst,'reload schema';
