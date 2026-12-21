-- Isolated candidate only. No public data reads, no automatic release to open recruitment.
create table public.expansion_batches_v1 (
 id uuid primary key, created_at timestamptz not null default now(),
 created_by uuid not null, category text not null check(category in ('men','women')),
 season_id uuid not null references public.seasons(id), generator_id uuid not null references public.generator_versions(id),
 preview_hash text not null, players jsonb not null check(jsonb_typeof(players)='array' and jsonb_array_length(players) between 1 and 2000)
);
alter table public.expansion_batches_v1 enable row level security;
revoke all on public.expansion_batches_v1 from public, anon, authenticated, service_role;
grant insert on public.expansion_batches_v1 to service_role;
