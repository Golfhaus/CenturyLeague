"""Create reviewed migration from adopted catalog (no database connection)."""
from pathlib import Path
import json
ROOT=Path(__file__).resolve().parents[1]
cat=json.loads((ROOT/'docs/venues/founding-venues-v1.json').read_text())
output=ROOT/'supabase/migrations/20261126160000_founding_venues_v1.sql'
prefix='''-- Additive, versioned venue catalog. Does not alter tournament fixtures or engines.
create table public.venue_versions (
  venue_id text not null check (venue_id ~ '^[a-z0-9-]+$'),
  version integer not null check (version > 0),
  name text not null check (length(btrim(name)) > 0),
  founding_club_name text,
  founding_category text check (founding_category in ('men','women')),
  city text not null,
  district text not null,
  latitude double precision not null check (latitude between -90 and 90),
  longitude double precision not null check (longitude between -180 and 180),
  time_zone text not null,
  pitch_bearing_degrees double precision not null check (pitch_bearing_degrees >= 0 and pitch_bearing_degrees < 180),
  pitch_length_m integer not null check (pitch_length_m > 0),
  pitch_width_m integer not null check (pitch_width_m > 0),
  metadata jsonb not null check (jsonb_typeof(metadata)='object'),
  created_at timestamptz not null default now(),
  primary key (venue_id,version),
  unique (founding_category,founding_club_name,version)
);
create table public.club_venue_assignments (
  team_id uuid not null references public.teams(id),
  effective_from date not null,
  venue_id text not null,
  venue_version integer not null,
  created_at timestamptz not null default now(),
  primary key (team_id,effective_from),
  foreign key (venue_id,venue_version) references public.venue_versions(venue_id,version)
);
alter table public.venue_versions enable row level security;
alter table public.club_venue_assignments enable row level security;
revoke all on public.venue_versions, public.club_venue_assignments from public,anon,authenticated,service_role;
grant select on public.venue_versions, public.club_venue_assignments to authenticated;
grant select,insert on public.venue_versions, public.club_venue_assignments to service_role;
create policy venue_versions_read_app_users on public.venue_versions for select to authenticated
using (exists (select 1 from public.app_users u where u.user_id = (select auth.uid())));
create policy club_venue_assignments_read_app_users on public.club_venue_assignments for select to authenticated
using (exists (select 1 from public.app_users u where u.user_id = (select auth.uid())));

-- Approved provisional fictional references. Future changes insert a new version;
-- existing match pins and historic venue assignments are never rewritten.
'''
def q(x): return "'"+str(x).replace("'","''")+"'"
cols='venue_id,version,name,founding_club_name,founding_category,city,district,latitude,longitude,time_zone,pitch_bearing_degrees,pitch_length_m,pitch_width_m,metadata'
values=[]
for v in cat['venues']:
 keys=['id','version','name','club','category','city','district','latitude','longitude','timeZone','pitchBearingDegrees','pitchLengthM','pitchWidthM']; fixed=[str(v[k]) if isinstance(v[k],(float,int)) else q(v[k]) for k in keys];meta={k:x for k,x in v.items() if k not in keys};fixed.append(q(json.dumps(meta,ensure_ascii=False,separators=(',',':')))+'::jsonb');values.append('  ('+', '.join(fixed)+')')
suffix='''
-- Reusable, backend-only idempotent linker, including for fresh installations
-- where the founding roster import is performed after migrations.
create function public.link_founding_venues_v1() returns integer
language plpgsql security invoker set search_path='' as $$
declare n integer;
begin
  if exists (
    select 1 from public.teams t join public.venue_versions v
      on t.name=v.founding_club_name and t.competition_category=v.founding_category
    join public.club_venue_assignments a on a.team_id=t.id and a.effective_from=date '2026-12-08'
    where v.version=1 and v.founding_category='men'
      and (a.venue_id,a.venue_version) is distinct from (v.venue_id,v.version)
  ) then raise exception 'Conflicting founding venue assignment; preserve existing history'; end if;
  insert into public.club_venue_assignments(team_id,effective_from,venue_id,venue_version)
  select t.id,date '2026-12-08',v.venue_id,v.version
  from public.teams t join public.venue_versions v
    on t.name=v.founding_club_name and t.competition_category=v.founding_category
  where v.version=1 and v.founding_category='men'
  on conflict (team_id,effective_from) do nothing;
  get diagnostics n=row_count;
  return n;
end $$;
revoke all on function public.link_founding_venues_v1() from public,anon,authenticated,service_role;
grant execute on function public.link_founding_venues_v1() to service_role;
select public.link_founding_venues_v1();
'''
output.write_text(prefix+f'insert into public.venue_versions({cols}) values\n'+',\n'.join(values)+';\n'+suffix)
