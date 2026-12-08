-- Read-only sporting projections. Private season-plan/finalization evidence is
-- selectively exposed; no raw match ledger, hidden player trait or coach slider.
create function private.registry_directory_reader_v1() returns void
language plpgsql stable security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id where a.user_id=(select auth.uid()) and (g.role='viewer' or (a.role='commissioner' and g.role in('commissioner','technical')))) then raise exception 'Registered Registry access required' using errcode='42501';end if;
end $$;
revoke all on function private.registry_directory_reader_v1() from public,anon,authenticated,service_role;

-- Qualitative descriptions of recorded tactical tendencies. The numeric
-- simulation settings and unreviewed profile text are not returned.
create function private.registry_coach_identity_v1(p_tactics jsonb) returns jsonb
language sql immutable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('label',q.label,'tendency',case when (p_tactics->>q.key)::numeric>=4 then q.high when (p_tactics->>q.key)::numeric<=2 then q.low else 'Balanced' end) order by q.n),'[]'::jsonb)
 from (values (1,'tempo','Tempo','Patient','High tempo'),(2,'physicality','Physicality','Less physical','Physical'),(3,'defensive_posture','Defensive posture','Attack-oriented','Defense-oriented'),(4,'pressure','Pressure','Measured pressure','High pressure'),(5,'transition_emphasis','Transitions','Controlled buildup','Transition emphasis'),(6,'width','Width','Narrow','Wide'),(7,'aerial_emphasis','Aerial play','Ground emphasis','Aerial emphasis'),(8,'ball_risk','Ball risk','Conservative','Risk-taking'),(9,'running_movement_emphasis','Movement','Positional','High movement'),(10,'defensive_aggression','Defensive aggression','Measured','Aggressive')) q(n,key,label,low,high)
 where jsonb_typeof(p_tactics->q.key)='number';
$$;
revoke all on function private.registry_coach_identity_v1(jsonb) from public,anon,authenticated,service_role;

-- Only active accepted competitive dispositions. For coach records the
-- registered competition roster must reference that coach's season snapshot.
create function private.registry_club_match_rows_v1(p_club uuid,p_coach uuid default null)
returns table(fixture_id uuid,competition_id uuid,competition_name text,season_id uuid,season_label text,season_start date,club_id uuid,club_name text,opponent_id text,opponent_name text,match_date date,accepted_at timestamptz,points_for int,points_against int,won boolean)
language sql stable security invoker set search_path='' as $$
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
$$;
revoke all on function private.registry_club_match_rows_v1(uuid,uuid) from public,anon,authenticated,service_role;
create function private.registry_club_records_v1(p_club uuid,p_coach uuid default null) returns jsonb
language sql stable security invoker set search_path='' as $$
 with facts as materialized (select * from private.registry_club_match_rows_v1(p_club,p_coach)),
 grouped as (select competition_id,competition_name,season_id,season_label,season_start,club_id,club_name,count(*) played,count(*) filter(where won) wins,count(*) filter(where not won) losses,sum(points_for) points_for,sum(points_against) points_against from facts group by competition_id,competition_name,season_id,season_label,season_start,club_id,club_name),
 recent as (select * from facts order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id limit 30)
 select jsonb_build_object('career',jsonb_build_object('played',(select count(*) from facts),'wins',(select count(*) from facts where won),'losses',(select count(*) from facts where not won),'points_for',coalesce((select sum(points_for) from facts),0),'points_against',coalesce((select sum(points_against) from facts),0)),
 'competitions',coalesce((select jsonb_agg(to_jsonb(g) order by season_start desc nulls last,competition_name,competition_id,club_id) from grouped g),'[]'::jsonb),
 'recent',coalesce((select jsonb_agg(to_jsonb(r) order by coalesce(match_date,(accepted_at at time zone 'America/New_York')::date) desc,accepted_at desc,fixture_id) from recent r),'[]'::jsonb));
$$;
revoke all on function private.registry_club_records_v1(uuid,uuid) from public,anon,authenticated,service_role;

-- Club history can be paged independently of the rest of the profile.
create function private.registry_club_movement_rows_v1(p_club uuid,p_offset int,p_limit int) returns jsonb
language sql stable security invoker set search_path='' as $$
 with facts as materialized (
 select h.id,h.player_id,p.first_name,p.last_name,p.player_database_key,h.transaction_type,h.effective_at,h.ended_at,h.team_id as destination_team_id,dest.name destination_team_name,s.label season_label
 from public.player_team_history h join public.players p on p.id=h.player_id left join public.seasons s on s.id=h.season_id left join public.teams dest on dest.id=h.team_id
 where h.team_id=p_club or (h.transaction_type in('release','retirement','pool-exit','exchange') and exists(select 1 from public.player_team_history prior where prior.player_id=h.player_id and prior.team_id=p_club and prior.ended_at=h.effective_at and prior.id<>h.id))
 ), page as (select * from facts order by effective_at desc,id offset p_offset limit p_limit)
 select jsonb_build_object('count',(select count(*) from facts),'rows',coalesce((select jsonb_agg(to_jsonb(q) order by effective_at desc,id) from page q),'[]'::jsonb));
$$;
revoke all on function private.registry_club_movement_rows_v1(uuid,int,int) from public,anon,authenticated,service_role;
create function public.registry_club_movement_page_v1(p_club uuid,p_offset int default 0,p_limit int default 100) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 perform private.registry_directory_reader_v1();
 if p_offset is null or p_offset<0 or p_limit is null or p_limit not between 1 and 100 then raise exception 'Invalid movement page';end if;
 if not exists(select 1 from public.teams where id=p_club) then return null;end if;
 return private.registry_club_movement_rows_v1(p_club,p_offset,p_limit);
end $$;
revoke all on function public.registry_club_movement_page_v1(uuid,int,int) from public,anon,authenticated,service_role;
grant execute on function public.registry_club_movement_page_v1(uuid,int,int) to authenticated;

create function public.registry_club_profile_v1(p_club uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
end $$;

create function public.registry_coach_profile_v1(p_coach uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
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
end $$;
revoke all on function public.registry_club_profile_v1(uuid),public.registry_coach_profile_v1(uuid) from public,anon,authenticated,service_role;
grant execute on function public.registry_club_profile_v1(uuid),public.registry_coach_profile_v1(uuid) to authenticated;
