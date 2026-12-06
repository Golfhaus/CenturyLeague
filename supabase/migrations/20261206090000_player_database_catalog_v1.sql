-- Additive catalog only. Existing category-scoped writers remain authoritative.
-- Do not activate additional databases until all lifecycle/official adapters are scoped.
create table public.player_databases (
  database_key text primary key check (database_key ~ '^[a-z][a-z0-9-]{1,62}$'),
  display_name text not null check (length(btrim(display_name)) > 0),
  competition_category text not null check (competition_category in ('men','women')),
  legacy_category text unique check (legacy_category = competition_category),
  created_at timestamptz not null default now(),
  unique(database_key, competition_category)
);
insert into public.player_databases(database_key,display_name,competition_category,legacy_category)
values ('century-men','Century League — Men','men','men'),
       ('century-women','Century League — Women','women','women');

-- Existing rows and future legacy inserts get a catalog identity without changing
-- UUIDs, snapshots, eligibility, ratings, or any existing journal.
alter table public.players add column player_database_key text;
update public.players p set player_database_key=d.database_key
from public.player_databases d where d.legacy_category=p.competition_category;
alter table public.players alter column player_database_key set not null,
  add constraint players_database_category_fk foreign key(player_database_key,competition_category)
  references public.player_databases(database_key,competition_category);
create index players_database_status_idx on public.players(player_database_key,status);

alter table public.competitions add column player_database_key text;
update public.competitions c set player_database_key=d.database_key
from public.player_databases d where d.legacy_category=c.competition_category;
alter table public.competitions alter column player_database_key set not null,
  add constraint competitions_database_category_fk foreign key(player_database_key,competition_category)
  references public.player_databases(database_key,competition_category);
create index competitions_player_database_idx on public.competitions(player_database_key);

-- Explicit nonlegacy scope is rejected, not silently routed into today's
-- category-scoped generation, season advancement or official streams.
create function private.guard_legacy_player_database_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
declare expected text;
begin
  select database_key into strict expected from public.player_databases
  where legacy_category=new.competition_category;
  if new.player_database_key is null then new.player_database_key:=expected; end if;
  if new.player_database_key is distinct from expected then
    raise exception 'Nonlegacy player database writes require scoped lifecycle cutover';
  end if;
  if tg_op='UPDATE' then
    if new.player_database_key is distinct from old.player_database_key then
      raise exception 'Player database reassignment requires approved combination';
    end if;
  end if;
  return new;
end $$;
create trigger player_database_guard before insert or update of player_database_key,competition_category
on public.players for each row execute function private.guard_legacy_player_database_v1();
create trigger competition_database_guard before insert or update of player_database_key,competition_category
on public.competitions for each row execute function private.guard_legacy_player_database_v1();

alter table public.player_databases enable row level security;
revoke all on public.player_databases from public,anon,authenticated,service_role;
grant select on public.player_databases to authenticated,service_role;
create policy player_databases_read_registered on public.player_databases
for select to authenticated using(exists(select 1 from public.app_users u where u.user_id=(select auth.uid())));

-- Existing rounded read view remains unchanged; scoped reads use the new view.
create view public.player_registry_scoped with (security_invoker=true) as
select r.*,p.player_database_key,d.display_name as player_database_name
from public.player_registry r join public.players p on p.id=r.id
join public.player_databases d on d.database_key=p.player_database_key;
revoke all on public.player_registry_scoped from public,anon,authenticated;
grant select on public.player_registry_scoped to authenticated,service_role;

-- Read-only absorption preflight. No ownership, player names, roster or history
-- is modified. An empty independent catalog is valid but not an active league.
create function public.preview_player_database_combination_v1(p_actor uuid,p_source text,p_target text)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare src public.player_databases; dst public.player_databases;
begin
 perform private.require_match_commissioner_v1(p_actor);
 select * into strict src from public.player_databases where database_key=p_source;
 select * into strict dst from public.player_databases where database_key=p_target;
 if p_source=p_target or src.competition_category<>dst.competition_category then
   raise exception 'Combination requires two different databases of the same category';
 end if;
 return jsonb_build_object('source',p_source,'target',p_target,
   'sourcePlayers',(select count(*) from public.players where player_database_key=p_source),
   'targetPlayers',(select count(*) from public.players where player_database_key=p_target),
   'sourceAssigned',(select count(*) from public.players where player_database_key=p_source and current_team_id is not null),
   'activeNameConflicts',(select count(*) from public.players a join public.players b
     on lower(btrim(a.first_name))=lower(btrim(b.first_name)) and lower(btrim(a.last_name))=lower(btrim(b.last_name))
     where a.player_database_key=p_source and b.player_database_key=p_target and a.status='active' and b.status='active'),
   'executionEnabled',false,'blocker','Scoped lifecycle and official journal cutover required');
end $$;
revoke all on function public.preview_player_database_combination_v1(uuid,text,text) from public,anon,authenticated;
grant execute on function public.preview_player_database_combination_v1(uuid,text,text) to service_role;
