-- Additive. Only the trusted operations watch (postgres) can supply candidates.
-- No trigger on intake. No changes to fixture, hold or notice processing.
create table public.emergency_alerts (
  id uuid primary key default gen_random_uuid(),
  received_at timestamptz not null default clock_timestamp(),
  order_key text not null check (order_key ~ '^[a-z0-9][a-z0-9._:-]{2,159}$'),
  revision text not null check (revision ~ '^[a-z0-9][a-z0-9._:-]{0,119}$'),
  previous_id uuid,
  declaration text not null check (length(btrim(declaration)) between 1 and 240),
  source_url text not null check (length(source_url)<=2048 and source_url ~ '^https://[A-Za-z0-9.-]+(/[[:graph:]]*)?$'),
  scope text not null check (length(btrim(scope)) between 1 and 600),
  fixtures text not null check (length(btrim(fixtures)) between 1 and 600),
  unique (order_key, revision),
  unique (order_key, id),
  foreign key (order_key,previous_id) references public.emergency_alerts(order_key,id),
  check (previous_id is distinct from id),
  -- Exactly one initial alert per order and at most one successor per snapshot.
  unique nulls not distinct (order_key, previous_id)
);
alter table public.emergency_alerts enable row level security;
revoke all on public.emergency_alerts from public, anon, authenticated, service_role;
grant select on public.emergency_alerts to authenticated;
create policy commissioner_read on public.emergency_alerts for select to authenticated
  using (exists (select 1 from public.app_users where user_id=(select auth.uid()) and role='commissioner'));

-- Static SQL, no caller-selected tables or updates. A retry returns the original id.
-- A stale/incorrect predecessor fails closed instead of branching or replacing a review.
create function private.queue_emergency_alert_v1(payload jsonb) returns uuid
language plpgsql security invoker set search_path = '' as $$
declare result uuid;
begin
  insert into public.emergency_alerts(order_key,revision,previous_id,declaration,source_url,scope,fixtures)
  values (payload->>'order_key',payload->>'revision',(payload->>'previous_id')::uuid,
    payload->>'declaration',payload->>'source_url',payload->>'scope',payload->>'fixtures')
  on conflict (order_key,revision) do nothing returning id into result;
  if result is null then
    select id into strict result from public.emergency_alerts
      where order_key=payload->>'order_key' and revision=payload->>'revision';
  end if;
  return result;
end $$;
revoke all on function private.queue_emergency_alert_v1(jsonb) from public, anon, authenticated, service_role;

-- Old manual receipts and manual entry remain valid. A single commissioner
-- decision covers this exact snapshot for the league, never its successor.
alter table public.emergency_reviews add column alert_id uuid unique references public.emergency_alerts(id);
grant insert (alert_id) on public.emergency_reviews to authenticated;

create function private.check_emergency_review_v1() returns trigger
language plpgsql security invoker set search_path = '' as $$
begin
  if not exists (
    select 1 from public.emergency_alerts a
    where a.id = new.alert_id and a.declaration = new.declaration
      and a.source_url = new.source_url and a.scope = new.scope and a.fixtures = new.fixtures
      and not exists (select 1 from public.emergency_alerts b where b.previous_id=a.id)
  ) then
    raise exception 'Declaration missing, changed or superseded' using errcode='23514';
  end if;
  return new;
end $$;
revoke all on function private.check_emergency_review_v1() from public, anon, authenticated, service_role;
create trigger check_emergency_review before insert on public.emergency_reviews
  for each row when (new.alert_id is not null) execute function private.check_emergency_review_v1();

create view public.pending_emergency_alerts with (security_invoker=true) as
  select a.id,a.received_at,a.declaration,a.source_url,a.scope,a.fixtures
  from public.emergency_alerts a
  where not exists (select 1 from public.emergency_alerts b where b.previous_id=a.id)
    and not exists (select 1 from public.emergency_reviews r where r.alert_id=a.id);
revoke all on public.pending_emergency_alerts from public, anon, authenticated, service_role;
grant select on public.pending_emergency_alerts to authenticated;
