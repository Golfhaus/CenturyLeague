-- Versioned format catalog and prospective season plans. No change to inaugural or gameplay.
create table private.season_format_versions (
 policy_id text not null, version int not null check(version>0), policy jsonb not null,
 primary key(policy_id,version), check(policy->>'id'=policy_id and (policy->>'version')::int=version)
);
create table private.season_management_plans (
 id uuid primary key, league_key text not null, player_pool_key text not null,
 category text not null check(category in ('men','women')), season_month text not null check(season_month ~ '^\d{4}-(0[1-9]|1[0-2])$'),
 policy_id text not null, policy_version int not null, plan jsonb not null, opening_source jsonb not null,
 created_by uuid not null references public.app_users(user_id),created_at timestamptz not null default now(),
 foreign key(policy_id,policy_version) references private.season_format_versions(policy_id,version), unique(league_key,category,season_month)
);
create table private.season_movement_finalizations (
 plan_id uuid primary key references private.season_management_plans(id), result_snapshot jsonb not null,
 public_draws jsonb not null, projection jsonb not null, finalized_by uuid not null references public.app_users(user_id),finalized_at timestamptz not null default now()
);
do $$ declare t text; begin
 foreach t in array array['season_format_versions','season_management_plans','season_movement_finalizations'] loop
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 execute format('grant select,insert on private.%I to service_role',t);
 execute format('create trigger immutable before update or delete on private.%I for each row execute function private.competition_immutable_v1()',t);
 end loop;
end $$;
insert into private.season_format_versions values ('century-league-divisional',1,'{"id":"century-league-divisional","version":1,"label":"Century League divisional season","approvedOn":"2026-11-26","stages":[{"id":"Championship","kind":"series","size":2,"winsRequired":2,"hosting":[0,1,0]},{"id":"Division One","kind":"round-robin","size":4,"legs":2},{"id":"Division Two","kind":"round-robin","size":4,"legs":2},{"id":"Division Three","kind":"round-robin","size":4,"legs":2},{"id":"Division Four","kind":"round-robin","size":4,"legs":2}],"standings":{"unit":"credits","win":2,"loss":0,"sweep":1,"defensive":{"threshold":59,"credit":1},"criteria":["credits","wins","pointDifference","headToHeadWins","headToHeadPointDifference"],"boundaryResolution":"public-draw"},"movement":[{"from":"Championship","position":"loser","to":"Division One"},{"from":"Division One","position":"first","to":"Championship"},{"from":"Division One","position":"last","to":"Division Two"},{"from":"Division Two","position":"first","to":"Division One"},{"from":"Division Two","position":"last","to":"Division Three"},{"from":"Division Three","position":"first","to":"Division Two"},{"from":"Division Three","position":"last","to":"Division Four"},{"from":"Division Four","position":"first","to":"Division Three"}]}'::jsonb);

create function public.season_formats_v1(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_agg(policy order by policy_id,version) from private.season_format_versions),'[]'::jsonb);
end $$;
create function public.season_opening_source_v1(p_actor uuid,p_kind text,p_source uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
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
  return jsonb_build_object('kind','inaugural','id',p_source,'category',c.competition_category,'revision',c.revision,'complete',true,'divisions',t->'divisions','champion',t->'champion','window',t->'decemberDivisionalWindow');
 elsif p_kind='previous-season' then
  select * into p from private.season_management_plans where id=p_source;
  select * into f from private.season_movement_finalizations where plan_id=p_source;
  if p.id is null or f.plan_id is null then raise exception 'Previous season movement must be finalized'; end if;
  if public.season_result_snapshot_v1(p_actor,p_source)<>f.result_snapshot then raise exception 'Previous season official result snapshot changed; commissioner review required'; end if;
  return jsonb_build_object('kind','previous-season','id',p_source,'category',p.category,'leagueKey',p.league_key,'playerPoolKey',p.player_pool_key,'month',p.season_month,'policyId',p.policy_id,'membership',f.projection->'nextMembership');
 else raise exception 'Unsupported opening source'; end if;
end $$;
create function public.season_plan_venues_v1(p_actor uuid,p_category text,p_zone text,p_slots jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare s jsonb; v public.venue_versions; answer jsonb:='{}'; day date;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if jsonb_typeof(p_slots) is distinct from 'array' or jsonb_array_length(p_slots) not between 1 and 1000 then raise exception 'Explicit season slots required'; end if;
 for s in select value from jsonb_array_elements(p_slots) loop
  if s->>'homeTeamId'=s->>'awayTeamId' or (select count(*) from public.teams where id in((s->>'homeTeamId')::uuid,(s->>'awayTeamId')::uuid) and competition_category=p_category)<>2 then raise exception 'Invalid canonical fixture teams'; end if;
  day:=((s->>'startsAt')::timestamptz at time zone p_zone)::date;
  select vv.* into v from public.club_venue_assignments a join public.venue_versions vv on (a.venue_id,a.venue_version)=(vv.venue_id,vv.version) where a.team_id=(s->>'homeTeamId')::uuid and a.effective_from<=((s->>'startsAt')::timestamptz at time zone vv.time_zone)::date order by a.effective_from desc limit 1;
  if not found then raise exception 'No dated home venue for fixture %',s->>'id'; end if;
  answer:=answer||jsonb_build_object(s->>'id',jsonb_build_object('id',v.venue_id,'version',v.version,'name',v.name,'latitude',v.latitude,'longitude',v.longitude,'timeZone',v.time_zone,'pitchBearingDegrees',v.pitch_bearing_degrees));
 end loop;
 return answer;
end $$;
create function public.save_season_plan_v1(p_actor uuid,p_plan jsonb,p_source jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; policy jsonb; venues jsonb; s jsonb; source jsonb; expected jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 select * into p from private.season_management_plans where id=(p_plan->>'id')::uuid;
 if found then if p.plan<>p_plan or p.opening_source<>p_source then raise exception 'Conflicting immutable season draft'; end if;return jsonb_build_object('id',p.id,'added',false); end if;
 select f.policy into policy from private.season_format_versions f where f.policy_id=p_plan->'policy'->>'id' and f.version=(p_plan->'policy'->>'version')::int;
 if policy is null or policy<>p_plan->'policy' then raise exception 'Unknown or altered versioned policy'; end if;
 if policy->>'id'='century-league-divisional' and (p_plan->'calendarPolicy'->>'id' is distinct from 'century-three-week-calendar' or p_plan->'calendarPolicy'->>'version' is distinct from '1') then raise exception 'Approved divisional calendar policy required';end if;
 if p_source->>'kind' in ('inaugural','previous-season') then
  source:=public.season_opening_source_v1(p_actor,p_source->>'kind',(p_source->>'id')::uuid);
  if source<>p_source or p_plan->>'category'<>source->>'category' then raise exception 'Opening source changed; refresh' using errcode='40001';end if;
  if source->>'kind'='inaugural' then
   if p_plan->>'month'<>'2026-12' or p_plan->>'leagueKey'<>'century-league-men' or p_plan->>'playerPoolKey'<>'century-men' then raise exception 'Inaugural allocations belong to the December founding league'; end if;
   expected:=source->'divisions';expected:=jsonb_set(expected,'{Championship}',jsonb_build_array(source->>'champion',(select value from jsonb_array_elements_text(expected->'Championship') where value<>source->>'champion')));
   if p_plan->'membership'<>expected then raise exception 'Membership differs from finalized inaugural allocation'; end if;
  else
   if p_plan->'membership'<>source->'membership' or p_plan->>'leagueKey'<>source->>'leagueKey' or p_plan->>'playerPoolKey'<>source->>'playerPoolKey' or p_plan->'policy'->>'id'<>source->>'policyId' or ((p_plan->>'month')||'-01')::date<>(((source->>'month')||'-01')::date+interval '1 month')::date then raise exception 'Next-season membership or scope mismatch'; end if;
  end if;
 elsif p_source->>'kind'='explicit' and policy->>'id'<>'century-league-divisional' then
  if p_source->'membership'<>p_plan->'membership' then raise exception 'Explicit opening allocation mismatch';end if;
 else raise exception 'Century divisional seasons require a finalized predecessor';end if;
 venues:=public.season_plan_venues_v1(p_actor,p_plan->>'category',p_plan->>'timeZone',p_plan->'slots');
 for s in select value from jsonb_array_elements(p_plan->'slots') loop
  if s->'venue' is distinct from venues->(s->>'id') then raise exception 'Dated venue changed; refresh' using errcode='40001';end if;
  if p_source->>'kind'='inaugural' and (((s->>'startsAt')::timestamptz at time zone (p_plan->>'timeZone'))::date not between (p_source->'window'->>'startsOn')::date and (p_source->'window'->>'endsOn')::date) then raise exception 'Fixture outside reserved December window'; end if;
 end loop;
 insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values((p_plan->>'id')::uuid,p_plan->>'leagueKey',p_plan->>'playerPoolKey',p_plan->>'category',p_plan->>'month',policy->>'id',(policy->>'version')::int,p_plan,p_source,p_actor) on conflict(id) do nothing;
 if not found then select * into p from private.season_management_plans where id=(p_plan->>'id')::uuid; if p.plan<>p_plan or p.opening_source<>p_source then raise exception 'Conflicting immutable season draft';end if;return jsonb_build_object('id',p.id,'added',false);end if;
 return jsonb_build_object('id',p_plan->>'id','added',true);
end $$;

-- The future official runner must materialize the exact planned root IDs. Read only accepted,
-- non-voided official leaves (including explicit correction/replacement chains).
create function public.season_result_snapshot_v1(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; c public.competitions; results jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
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
create function public.season_plan_list_v1(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$ begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'month',p.season_month,'leagueKey',p.league_key,'playerPoolKey',p.player_pool_key,'category',p.category,'policyId',p.policy_id,'policyVersion',p.policy_version,'finalized',f.plan_id is not null) order by p.season_month desc,p.league_key) from private.season_management_plans p left join private.season_movement_finalizations f on f.plan_id=p.id),'[]'::jsonb);
end $$;
create function public.season_plan_detail_v1(p_actor uuid,p_id uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p private.season_management_plans; f private.season_movement_finalizations;
begin
 perform private.require_match_commissioner_v1(p_actor);select * into p from private.season_management_plans where id=p_id;if not found then raise exception 'Unknown season plan';end if;select * into f from private.season_movement_finalizations where plan_id=p_id;
 return jsonb_build_object('plan',p.plan,'source',p.opening_source,'snapshot',public.season_result_snapshot_v1(p_actor,p_id),'finalization',case when f.plan_id is not null then to_jsonb(f) else null end);
end $$;
create function public.finalize_season_movement_v1(p_actor uuid,p_id uuid,p_snapshot jsonb,p_draws jsonb,p_projection jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare stream uuid; snapshot jsonb; old private.season_movement_finalizations;
begin
 perform private.require_match_commissioner_v1(p_actor);
 select stream_id into stream from private.official_competition_bindings where competition_id=p_id;
 if stream is null then raise exception 'Official competition not registered';end if;
 perform 1 from private.competition_operation_streams_candidate where id=stream for update;
 perform 1 from public.competitions where id=p_id for share;
 snapshot:=public.season_result_snapshot_v1(p_actor,p_id);
 if snapshot<>p_snapshot then raise exception 'Accepted results changed; refresh before finalizing' using errcode='40001';end if;
 if snapshot->>'officialStatus'<>'complete' or p_projection->>'finalizable'<>'true' or jsonb_typeof(p_projection->'nextMembership') is distinct from 'object' then raise exception 'Closed competition, all results, and any boundary draws required';end if;
 select * into old from private.season_movement_finalizations where plan_id=p_id;
 if found then if old.result_snapshot<>snapshot or old.public_draws<>p_draws or old.projection<>p_projection then raise exception 'Existing finalization is immutable';end if;return jsonb_build_object('added',false,'id',p_id);end if;
 insert into private.season_movement_finalizations(plan_id,result_snapshot,public_draws,projection,finalized_by) values(p_id,snapshot,p_draws,p_projection,p_actor);
 return jsonb_build_object('added',true,'id',p_id);
end $$;
-- All RPCs are backend-only. Browser submits only intent, not authoritative result vectors.
do $$ declare sig text;begin
 foreach sig in array array['season_formats_v1(uuid)','season_opening_source_v1(uuid,text,uuid)','season_plan_venues_v1(uuid,text,text,jsonb)','save_season_plan_v1(uuid,jsonb,jsonb)','season_result_snapshot_v1(uuid,uuid)','season_plan_list_v1(uuid)','season_plan_detail_v1(uuid,uuid)','finalize_season_movement_v1(uuid,uuid,jsonb,jsonb,jsonb)'] loop
 execute format('revoke all on function public.%s from public,anon,authenticated,service_role',sig);
 execute format('grant execute on function public.%s to service_role',sig);
 end loop;
end $$;
