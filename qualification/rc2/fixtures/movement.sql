create table private.movement_plans_v2 (
 plan_id uuid primary key references private.world_approved_calendar_v1(plan_id),
 enabled boolean not null default false
);
create table private.movement_rounds_v2 (
 plan_id uuid references private.movement_plans_v2, day date,
 fingerprint text not null, digest text not null check(digest ~ '^[0-9a-f]{64}$'),
 event jsonb not null, recorded_at timestamptz not null default now(),
 primary key(plan_id,day), check ((event->>'day')::date=day)
);
alter table private.movement_plans_v2 enable row level security;
alter table private.movement_rounds_v2 enable row level security;
revoke all on private.movement_plans_v2,private.movement_rounds_v2 from public,anon,authenticated,service_role;

-- This release requires enrollment specifically for the January founding-men
-- transition. It does not initialize other populations or authorize February.
create function private.movement_required_v2(p_plan uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.season_management_plans p where p.id=p_plan
  and p.season_month='2027-01' and p.player_pool_key='century-men'
  and p.league_key='century-league-men' and p.opening_source->>'kind'='previous-season')
$$;
create function private.movement_before_buffer_v2(p_plan uuid,p_now timestamptz) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce(p_now+interval '30 minutes'<min((slot->>'startsAt')::timestamptz),false)
 from private.season_management_plans p cross join lateral jsonb_array_elements(p.plan->'slots') slot
 where p.id=p_plan
$$;
-- Inspect the credential only inside the database. Return a boolean, never
-- the bearer or a credential reference. An enabled row alone is insufficient.
create function private.movement_runner_ready_v2(p_plan uuid) returns boolean
language sql stable security definer set search_path='' as $$
 select exists(select 1 from private.world_runner_release_v1 r
 join vault.decrypted_secrets v on v.id=r.vault_secret_id
 where r.plan_id=p_plan and r.enabled and v.decrypted_secret ~ '^[a-f0-9]{64}$'
 and encode(sha256(convert_to(v.decrypted_secret,'UTF8')),'hex')=r.token_sha256)
$$;
revoke all on function private.movement_required_v2(uuid),private.movement_before_buffer_v2(uuid,timestamptz),private.movement_runner_ready_v2(uuid) from public,anon,authenticated,service_role;
grant execute on function private.movement_required_v2(uuid),private.movement_before_buffer_v2(uuid,timestamptz) to service_role;

create function private.movement_scope_v2() returns table(plan uuid,actor uuid,opening date,first_day date,month_at date,pool text)
language sql stable security definer set search_path='' as $$
 select p.id,w.actor_id,accepted.last_day+1,c.opening_tuesday,c.month_at,c.pool_key
 from private.movement_plans_v2 m
 join private.world_approved_calendar_v1 c on c.plan_id=m.plan_id
 join private.season_management_plans p on p.id=c.plan_id and p.league_key=c.league_key and p.player_pool_key=c.pool_key
  and p.policy_id=c.policy_id and p.policy_version=c.policy_version and p.season_month=to_char(c.month_at,'YYYY-MM')
 join private.world_progression_policies_v1 w on w.league_key=c.league_key and w.pool_key=c.pool_key
  and w.policy_id=c.policy_id and w.policy_version=c.policy_version and w.enabled
 join public.competitions pred on pred.id=(p.opening_source->>'id')::uuid and pred.status='complete'
 join private.season_movement_finalizations f on f.plan_id=pred.id
 cross join lateral (select max(md.match_date) last_day from private.official_fixture_metadata md
  join public.official_result_dispositions d on d.fixture_id=md.fixture_id and d.voided_by is null where md.competition_id=pred.id) accepted
 where m.enabled and private.movement_runner_ready_v2(p.id) and p.opening_source->>'kind'='previous-season'
 and p.plan->'calendarPolicy'->>'openingTuesday'=c.opening_tuesday::text
 and (select min((s->>'startsAt')::timestamptz at time zone 'America/New_York')::date from jsonb_array_elements(p.plan->'slots') s)=c.opening_tuesday
 and exists(select 1 from private.season_transition_release_gate g where g.pool_key=c.pool_key and g.enabled and g.ordinary_enabled)
 and exists(select 1 from private.population_development_schedule d where d.player_database_key=c.pool_key and d.enabled)
 and exists(select 1 from private.official_v2_release r where r.pool_key=c.pool_key and r.enabled and r.engine_source=p.plan->'engineTarget'->>'sourceSHA256')
 and exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on a.user_id=g.user_id where a.user_id=w.actor_id and a.role='commissioner' and g.role='commissioner')
 and not exists(select 1 from private.world_progression_status_v1 ws where ws.plan_id=p.id and ws.status='review-required')
$$;
revoke all on function private.movement_scope_v2() from public,anon,authenticated,service_role;
