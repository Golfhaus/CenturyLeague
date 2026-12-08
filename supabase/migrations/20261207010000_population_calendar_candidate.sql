-- Candidate only: does not install a cron job or enable writes to ratings.
-- A schedule is independent of the owning competition.
create table private.population_development_schedule (
 player_database_key text primary key references public.player_databases(database_key),
 first_assessment_month date not null check(extract(day from first_assessment_month)=1),
 enabled boolean not null default false
);
insert into private.population_development_schedule values ('century-men','2026-12-01',false);
alter table private.population_development_schedule enable row level security;
revoke all on private.population_development_schedule from public,anon,authenticated,service_role;
grant select on private.population_development_schedule to service_role;

-- Calendar receipt is distinct from the historical season transition receipt.
-- The executor must atomically commit ratings + player checkpoints + receipt.
create table private.population_calendar_receipts (
 player_database_key text not null references public.player_databases(database_key),
 assessment_month date not null check(extract(day from assessment_month)=1),
 model_version text not null,
 seed text not null,
 input_sha256 text not null check(input_sha256 ~ '^[a-f0-9]{64}$'),
 output_sha256 text not null check(output_sha256 ~ '^[a-f0-9]{64}$'),
 player_count integer not null check(player_count>=0),
 completed_at timestamptz not null default now(),
 primary key(player_database_key,assessment_month)
);
alter table private.population_calendar_receipts enable row level security;
revoke all on private.population_calendar_receipts from public,anon,authenticated,service_role;
grant select on private.population_calendar_receipts to service_role;
create trigger population_receipt_immutable before update or delete on private.population_calendar_receipts
for each row execute function private.competition_immutable_v1();

create function private.population_calendar_due_v1(p_now timestamptz)
returns table(player_database_key text,assessment_month date,decision text)
language sql stable security invoker set search_path='' as $$
 select s.player_database_key,m.checkpoint_month,
 case when exists(select 1 from public.development_runs r where r.player_database_key=s.player_database_key and r.assessment_month=m.checkpoint_month and r.status='completed')
 or exists(select 1 from private.population_calendar_receipts r where r.player_database_key=s.player_database_key and r.assessment_month=m.checkpoint_month) then 'completed'
 when not s.enabled then 'disabled'
 when p_now < (m.checkpoint_month::timestamp+interval '1 hour') at time zone 'America/New_York' then 'not-due'
 else 'due' end
 from private.population_development_schedule s
 cross join lateral (select date_trunc('month',p_now at time zone 'America/New_York')::date as checkpoint_month) m
 where m.checkpoint_month>=s.first_assessment_month;
$$;
revoke all on function private.population_calendar_due_v1(timestamptz) from public,anon,authenticated;
grant execute on function private.population_calendar_due_v1(timestamptz) to service_role;

-- Exact interval overlap, not merely a kickoff-time check.
create function private.population_maintenance_overlap_v1(p_start timestamptz,p_end timestamptz)
returns boolean language sql stable strict security invoker set search_path='' as $$
 select exists(select 1 from generate_series(
 date_trunc('month',p_start at time zone 'America/New_York'),
 date_trunc('month',p_end at time zone 'America/New_York'),interval '1 month') m
 where p_start < ((m+interval '3 hours') at time zone 'America/New_York')
 and p_end > (m at time zone 'America/New_York'));
$$;
revoke all on function private.population_maintenance_overlap_v1(timestamptz,timestamptz) from public,anon,authenticated;
grant execute on function private.population_maintenance_overlap_v1(timestamptz,timestamptz) to service_role;
