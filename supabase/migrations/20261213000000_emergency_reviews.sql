-- Receipt only. No trigger or write path to fixtures, holds or the inbox.
create table public.emergency_reviews (
  id uuid primary key default gen_random_uuid(),
  reviewer uuid not null default auth.uid(),
  reviewed_at timestamptz not null default clock_timestamp(),
  declaration text not null check (length(btrim(declaration)) between 1 and 240),
  source_url text not null check (length(source_url)<=2048 and source_url ~ '^https://[A-Za-z0-9.-]+(/[^[:space:]]*)?$'),
  scope text not null check (length(btrim(scope)) between 1 and 600),
  fixtures text not null check (length(btrim(fixtures)) between 1 and 600),
  reason text not null check (length(btrim(reason)) between 1 and 1200),
  disposition text not null default 'no_action_required' check (disposition='no_action_required'),
  fingerprint text generated always as (md5(declaration)||md5(source_url)||md5(scope)||md5(fixtures)||md5(reason)) stored,
  unique (reviewer, fingerprint)
);
create index emergency_reviews_recent on public.emergency_reviews (reviewed_at desc);
alter table public.emergency_reviews enable row level security;
revoke all on public.emergency_reviews from public, anon, authenticated, service_role;
grant select, insert (declaration, source_url, scope, fixtures, reason) on public.emergency_reviews to authenticated;
create policy commissioner_read on public.emergency_reviews for select to authenticated
  using (exists (select 1 from public.app_users where user_id=(select auth.uid()) and role='commissioner'));
create policy commissioner_record on public.emergency_reviews for insert to authenticated
  with check (reviewer=(select auth.uid()) and exists
    (select 1 from public.app_users where user_id=(select auth.uid()) and role='commissioner'));