-- Compact archive: normalize shared source provenance without changing a single observation.
-- Preserve the existing immutable archive table for previously loaded/controlled records.
create table private.v2_weather_sources_v1 (
 source_id smallint primary key, source text not null, response_sha256 text not null check(response_sha256 ~ '^[a-f0-9]{64}$'), unique(source,response_sha256)
);
create table private.v2_weather_hours_v1 (
 venue_id text not null,venue_version int not null,valid_at timestamptz not null,record_id bytea not null check(octet_length(record_id)=32),
 source_id smallint not null references private.v2_weather_sources_v1(source_id), temperature numeric not null, humidity numeric not null, rain numeric not null, wind numeric not null, gust numeric not null, direction numeric not null,
 primary key(venue_id,venue_version,valid_at),foreign key(venue_id,venue_version) references public.venue_versions(venue_id,version)
);
do $$ declare t text;begin
 foreach t in array array['v2_weather_sources_v1','v2_weather_hours_v1'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on private.%I to service_role',t);
 execute format('create trigger immutable before update or delete on private.%I for each row execute function private.competition_immutable_v1()',t);
 end loop;
end $$;
-- Only the authorized import connection writes compact rows. The API retains read access only.
create view private.official_v2_weather_archive_read_v1 with (security_invoker=true) as
 select w.venue_id,w.venue_version,w.valid_at,
 jsonb_build_object('id',encode(w.record_id,'hex'),'venueId',w.venue_id,'venueVersion',w.venue_version,'validAt',to_char(w.valid_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),'source',s.source,'responseSHA256',s.response_sha256,'raw',jsonb_build_object('temperatureC',w.temperature,'relativeHumidity',w.humidity,'rainMmPerHour',w.rain,'windKmh',w.wind,'gustKmh',w.gust,'windFromDegrees',w.direction)) record
 from private.v2_weather_hours_v1 w join private.v2_weather_sources_v1 s using(source_id)
 where not exists(select 1 from private.official_v2_weather_archive a where (a.venue_id,a.venue_version,a.valid_at)=(w.venue_id,w.venue_version,w.valid_at))
 union all select venue_id,venue_version,valid_at,record from private.official_v2_weather_archive;
revoke all on private.official_v2_weather_archive_read_v1 from public,anon,authenticated,service_role;
grant select on private.official_v2_weather_archive_read_v1 to service_role;

create or replace function public.v2_weather_candidates_v1(p_actor uuid,p_fixture uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; tz text; target timestamp; cutoff timestamptz; answer jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);tz:=f->'venue'->>'timeZone';target:=(f->>'kickoffAt')::timestamptz at time zone tz;cutoff:=least(now(),(f->>'kickoffAt')::timestamptz);
 select coalesce(jsonb_agg(a.record order by a.valid_at),'[]') into answer from private.official_v2_weather_archive_read_v1 a cross join lateral (select a.valid_at at time zone tz local_time) x
 where a.venue_id=f->'venue'->>'id' and a.venue_version=(f->'venue'->>'version')::int and a.valid_at<cutoff
 and abs(extract(hour from x.local_time)*60+extract(minute from x.local_time)-extract(hour from target)*60-extract(minute from target))<=30
 and least(abs(make_date(2000,extract(month from x.local_time)::int,extract(day from x.local_time)::int)-make_date(2000,extract(month from target)::int,extract(day from target)::int)),366-abs(make_date(2000,extract(month from x.local_time)::int,extract(day from x.local_time)::int)-make_date(2000,extract(month from target)::int,extract(day from target)::int)))<=15;
 return answer;
end $$;
create or replace function public.v2_save_weather_v1(p_actor uuid,p_fixture uuid,p_payload text,p_sha text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare f jsonb; w private.official_v2_weather_pins; body jsonb; kickoff timestamptz;
begin
 perform private.require_match_commissioner_v1(p_actor);f:=private.v2_fixture_v1(p_fixture);perform private.require_v2_release_v1((f->>'competitionId')::uuid);
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;
 if found then return jsonb_build_object('payload',w.payload,'sha256',w.sha256);end if;
 kickoff:=(f->>'kickoffAt')::timestamptz;body:=p_payload::jsonb;
 if now()<kickoff-interval '30 minutes' or body->'fixture'<>f or body->'weather'->>'method' not in ('forecast','historical') or body->'weather'->>'method' is null then raise exception 'Invalid official v2 weather window or fixture';end if;
 if body->'weather'->>'method'='historical' and not exists(select 1 from private.official_v2_weather_archive_read_v1 a where a.venue_id=f->'venue'->>'id' and a.venue_version=(f->'venue'->>'version')::int and a.record->>'id'=body->'weather'->>'recordId' and a.record->'raw'=body->'weather'->'raw') then raise exception 'Unrecognized historical weather record';end if;
 insert into private.official_v2_weather_pins(fixture_id,payload,sha256) values(p_fixture,p_payload,p_sha) on conflict do nothing;
 select * into w from private.official_v2_weather_pins where fixture_id=p_fixture;return jsonb_build_object('payload',w.payload,'sha256',w.sha256);
end $$;
