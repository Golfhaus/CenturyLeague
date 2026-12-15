-- Stage without changing forecast/fallback behavior until all Edge callers are updated.
-- No destructive archive changes; official pins remain immutable and replayable.
create function private.v2_weather_week_v1(p_day date) returns integer
language sql immutable strict security invoker set search_path='' as $$
 select 1+(make_date(2000,extract(month from p_day)::int,extract(day from p_day)::int)-date '2000-01-01')/7
$$;

create table private.v2_weather_weekly_profiles_v1 (
 venue_id text not null, venue_version integer not null, venue_week integer not null check (venue_week between 1 and 53),
 sample_hours integer not null check(sample_hours>0), raw jsonb not null check(jsonb_typeof(raw)='object'),
 primary key(venue_id,venue_version,venue_week),
 foreign key(venue_id,venue_version) references public.venue_versions(venue_id,version)
);
create table private.v2_weather_weekly_release_v1 (
 singleton boolean primary key default true check(singleton), enabled boolean not null default false
);
insert into private.v2_weather_weekly_release_v1 default values;
alter table private.v2_weather_weekly_profiles_v1 enable row level security;
alter table private.v2_weather_weekly_release_v1 enable row level security;
revoke all on private.v2_weather_weekly_profiles_v1,private.v2_weather_weekly_release_v1 from public,anon,authenticated,service_role;
grant select on private.v2_weather_weekly_profiles_v1,private.v2_weather_weekly_release_v1 to service_role;
create trigger immutable before update or delete on private.v2_weather_weekly_profiles_v1
 for each row execute function private.competition_immutable_v1();

-- Match on local month/day with fixed seven-day bins (Feb 29 has a fixed
-- position; Dec 30–31 form bin 53). Average the hourly rain rate, not totals.
-- Speed-weighted circular mean avoids, e.g., averaging 350° and 10° to south.
insert into private.v2_weather_weekly_profiles_v1(venue_id,venue_version,venue_week,sample_hours,raw)
with averages as (
 select w.venue_id,w.venue_version,private.v2_weather_week_v1((w.valid_at at time zone v.time_zone)::date) venue_week,
 count(*)::integer sample_hours,round(avg(w.temperature),2) temperature,round(avg(w.humidity),2) humidity,
 round(avg(w.rain),3) rain,round(avg(w.wind),2) wind,round(avg(w.gust),2) gust,
 avg(w.wind*cos(radians(w.direction::double precision))) north,
 avg(w.wind*sin(radians(w.direction::double precision))) east
 from private.v2_weather_hours_v1 w join public.venue_versions v on (v.venue_id,v.version)=(w.venue_id,w.venue_version)
 where w.valid_at>='2021-01-01T00:00:00Z'::timestamptz and w.valid_at<'2026-01-01T00:00:00Z'::timestamptz
 group by 1,2,3
)
select venue_id,venue_version,venue_week,sample_hours,jsonb_build_object(
 'temperatureC',temperature,'relativeHumidity',humidity,'rainMmPerHour',rain,'windKmh',wind,
 'gustKmh',greatest(wind,gust),'windFromDegrees',
 case when abs(north)<1e-9 and abs(east)<1e-9 then 0 else mod(round(degrees(atan2(east,north))::numeric,2)+360,360) end)
from averages;

do $$ begin
 if exists(select 1 from private.v2_weather_weekly_profiles_v1 group by venue_id,venue_version having count(*)<>53)
 or exists(select 1 from private.v2_weather_hours_v1 h where not exists(
   select 1 from private.v2_weather_weekly_profiles_v1 p where (p.venue_id,p.venue_version)=(h.venue_id,h.venue_version)))
 then raise exception 'Weekly weather backfill is incomplete';end if;
end $$;

create function private.v2_weather_weekly_profile_v1(f jsonb) returns jsonb
language sql stable security invoker set search_path='' as $$
 select jsonb_build_object('policy','venue-weekly-era5-v1','week',p.venue_week,'sampleHours',p.sample_hours,'raw',p.raw)
 from private.v2_weather_weekly_profiles_v1 p
 where (p.venue_id,p.venue_version)=(f->'venue'->>'id',(f->'venue'->>'version')::int)
 and p.venue_week=private.v2_weather_week_v1(((f->>'kickoffAt')::timestamptz at time zone (f->'venue'->>'timeZone'))::date)
$$;

alter function public.v2_weather_candidates_v1(uuid,uuid) set schema private;
alter function private.v2_weather_candidates_v1(uuid,uuid) rename to v2_weather_hourly_candidates_v1;
create function public.v2_weather_candidates_v1(p_actor uuid,p_fixture uuid) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare f jsonb;
begin
 if not exists(select 1 from private.v2_weather_weekly_release_v1 where enabled) then
  return private.v2_weather_hourly_candidates_v1(p_actor,p_fixture);
 end if;
 perform private.require_match_commissioner_v1(p_actor);
 f:=private.v2_fixture_v1(p_fixture);
 return jsonb_build_object('policy','venue-weekly-era5-v1','profile',private.v2_weather_weekly_profile_v1(f));
end $$;

create or replace function public.v2_save_weather_v1(p_actor uuid,p_fixture uuid,p_payload text,p_sha text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare f jsonb; w private.official_v2_weather_pins; body jsonb; kickoff timestamptz;
 weather jsonb; method text; weekly jsonb; enabled boolean; inherited boolean; reason text;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);
 perform private.require_v2_release_v1((f->>'competitionId')::uuid);
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 if found then return jsonb_build_object('payload',w.payload,'sha256',w.sha256);end if;
 kickoff:=(f->>'kickoffAt')::timestamptz;body:=p_payload::jsonb;weather:=body->'weather';method:=weather->>'method';
 if now()<kickoff-interval '30 minutes' or body->'fixture' is distinct from f or method is null or method not in ('forecast','historical','weekly-average') then
  raise exception 'Invalid official v2 weather window or fixture';end if;
 if method in ('historical','weekly-average') then
  enabled:=exists(select 1 from private.v2_weather_weekly_release_v1 r where r.enabled);
  -- Existing same-kickoff corrections survive both a cutover and archive retirement.
  -- The existing context resolver enforces authoritative ancestry and same kickoff.
  if exists(select 1 from private.official_fixture_metadata m where m.fixture_id=p_fixture and m.source_fixture_id is not null) then
   inherited:= (public.v2_fixture_context_v1(p_actor,p_fixture)#>>'{inheritedWeather,payload}')::jsonb->'weather' = weather;
  end if;
  if not coalesce(inherited,false) then
   if method='historical' then
    if enabled or not exists(select 1 from private.official_v2_weather_archive_read_v1 a
     where a.venue_id=f->'venue'->>'id' and a.venue_version=(f->'venue'->>'version')::int
     and a.record->>'id'=weather->>'recordId' and a.record->'raw'=weather->'raw') then
     raise exception 'Unrecognized historical weather record';end if;
   else
    weekly:=private.v2_weather_weekly_profile_v1(f);
    reason:=case weather->>'fallbackCode'
     when 'forecast-unavailable' then 'forecast unavailable or invalid'
     when 'preparation-missed' then 'pre-kickoff forecast preparation missed' end;
    if not enabled or weekly is null or reason is null or weather is distinct from jsonb_build_object(
     'method','weekly-average','source','Open-Meteo ERA5 weekly venue average (2021–2025)','validAt',f->>'kickoffAt',
     'raw',weekly->'raw','weeklyProfile',weekly-'raw','fallbackFrom','forecast',
     'fallbackCode',weather->>'fallbackCode','fallbackReason',reason,'fallbackFixtureId',p_fixture)
    then raise exception 'Unrecognized weekly weather fallback';end if;
   end if;
  end if;
 end if;
 insert into private.official_v2_weather_pins(fixture_id,payload,sha256) values(p_fixture,p_payload,p_sha) on conflict do nothing;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 return jsonb_build_object('payload',w.payload,'sha256',w.sha256);
end $$;

-- Project a dismissible informational notice from the immutable winning pin.
-- Retries and same-kickoff corrections cannot create another notice.
alter function private.commissioner_notices_v1() rename to commissioner_notices_before_weekly_weather_v1;
create function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security invoker set search_path='' as $$
 select * from private.commissioner_notices_before_weekly_weather_v1()
 union all
 select 'weather-fallback:'||p.fixture_id::text,'summary','weather-fallback',p.created_at,
 'Weekly venue weather used — '||coalesce(v.name,b.j#>>'{fixture,venue,id}'),
 jsonb_build_object('competitionId',f.competition_id,'fixtureId',p.fixture_id,
  'teams',jsonb_build_array(f.match_input#>>'{teams,0,name}',f.match_input#>>'{teams,1,name}'),
  'weatherReason',b.j#>>'{weather,fallbackCode}',
  'status',case b.j#>>'{weather,fallbackCode}' when 'preparation-missed'
    then 'The pre-kickoff forecast window was missed. The fixture uses the venue’s weekly average; no action is needed.'
    else 'The live forecast was unavailable or invalid. The fixture uses the venue’s weekly average; no action is needed.' end)
 from private.official_v2_weather_pins p
 join public.competition_fixtures f on f.id=p.fixture_id
 cross join lateral (select p.payload::jsonb j) b
 left join public.venue_versions v on (v.venue_id,v.version)=(b.j#>>'{fixture,venue,id}',(b.j#>>'{fixture,venue,version}')::int)
 where b.j#>>'{weather,method}'='weekly-average' and b.j#>>'{weather,fallbackFixtureId}'=p.fixture_id::text
$$;
revoke all on function private.v2_weather_week_v1(date),private.v2_weather_weekly_profile_v1(jsonb),
 public.v2_weather_candidates_v1(uuid,uuid),private.commissioner_notices_v1() from public,anon,authenticated;
grant execute on function private.v2_weather_week_v1(date),private.v2_weather_weekly_profile_v1(jsonb),
 public.v2_weather_candidates_v1(uuid,uuid),private.commissioner_notices_v1() to service_role;
