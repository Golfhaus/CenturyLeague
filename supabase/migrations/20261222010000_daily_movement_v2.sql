-- No plan is enabled by installing this migration. Use only after registration qualification.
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

-- Supply the same canonical input to daily replay, final save and registration recheck.
alter function public.season_transition_source_v1(uuid,uuid) rename to season_transition_source_calendar_v1;
create function public.season_transition_source_v1(p_actor uuid,p_plan uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare src jsonb; sc record;
begin
 if private.movement_required_v2(p_plan) and not exists(select 1 from private.movement_plans_v2 where plan_id=p_plan and enabled) then
  raise exception 'January daily movement enrollment required';end if;
 src:=public.season_transition_source_calendar_v1(p_actor,p_plan);
 if not exists(select 1 from private.movement_plans_v2 where plan_id=p_plan) then return src; end if;
 select * into sc from private.movement_scope_v2() where plan=p_plan and actor=p_actor;
 if not found or sc.opening is distinct from (src->>'lastMatch')::date+1 or sc.month_at is distinct from (src->>'nextStart')::date
 or sc.opening>=sc.first_day or sc.pool<>'century-men' or jsonb_array_length(src->'clubs')<>18 then raise exception 'Movement scope unavailable';end if;
 return src||jsonb_build_object('movementSource',encode(sha256(convert_to(src::text,'UTF8')),'hex'),'firstMatchday',sc.first_day,'targetFreeAgents',greatest(300,ceil(jsonb_array_length(src->'clubs')*35*0.30)));
end $$;
create function public.movement_work_v2() returns jsonb language sql stable security definer set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('plan',s.plan)),'[]') from private.movement_scope_v2() s
 cross join lateral (select now() at time zone 'America/New_York' t) clock
 cross join lateral (select s.opening+count(*)::int due from private.movement_rounds_v2 r where r.plan_id=s.plan) next_round
 where due<s.first_day and t>=due+time '10:00'
 and private.movement_before_buffer_v2(s.plan,now())
 and not exists(select 1 from private.season_transition_registrations r where r.plan_id=s.plan)
$$;
create function public.movement_input_v2(p_plan uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare sc record; src jsonb; fp text;
begin
 select * into sc from private.movement_scope_v2() where plan=p_plan;
 if not found or not(public.movement_work_v2() @> jsonb_build_array(jsonb_build_object('plan',p_plan))) then raise exception 'Movement not due';end if;
 src:=public.season_transition_source_v1(sc.actor,p_plan);
 fp:=src->>'movementSource';
 if exists(select 1 from private.movement_rounds_v2 where plan_id=p_plan and fingerprint<>fp) then raise exception 'Canonical source changed';end if;
 return jsonb_build_object('at',now(),'source',src,'fingerprint',fp,
 'checkpoint',exists(select 1 from private.population_calendar_receipts where player_database_key=sc.pool and assessment_month=sc.month_at),
 'history',coalesce((select jsonb_agg(jsonb_build_object('day',r.day,'digest',r.digest) order by r.day) from private.movement_rounds_v2 r where plan_id=p_plan),'[]'));
end $$;
create function public.movement_append_v2(p_plan uuid,p_expected int,p_event jsonb,p_digest text,p_source text)
returns boolean language plpgsql security definer set search_path='' as $$
declare ctx jsonb; d date:=(p_event->>'day')::date;
begin
 perform pg_advisory_xact_lock(hashtext('movement-v2'),hashtext(p_plan::text));
 if exists(select 1 from private.movement_rounds_v2 where plan_id=p_plan and day=d and digest=p_digest and event=p_event and fingerprint=p_source) then return false;end if;
 if not private.movement_before_buffer_v2(p_plan,clock_timestamp()) then raise exception 'January kickoff buffer elapsed';end if;
 ctx:=public.movement_input_v2(p_plan);
 if ctx->>'fingerprint' is distinct from p_source or jsonb_array_length(ctx->'history') is distinct from p_expected
 or (ctx->'source'->>'lastMatch')::date+1+p_expected<>d or d is null or d>=(ctx->'source'->>'firstMatchday')::date or (now() at time zone 'America/New_York')<d+time '10:00'
 or p_event->'round'->>'day' is distinct from d::text or jsonb_typeof(p_event->'transactions') is distinct from 'array'
 or exists(select 1 from jsonb_array_elements(p_event->'transactions') t where t->>'day' is distinct from d::text)
 or (d>=(ctx->'source'->>'nextStart')::date and not (ctx->>'checkpoint')::boolean)
 then raise exception 'Invalid daily round or pending checkpoint';end if;
 insert into private.movement_rounds_v2 values(p_plan,d,p_source,p_digest,p_event,now());
 return true;
end $$;
revoke all on function public.season_transition_source_v1(uuid,uuid),public.movement_work_v2(),public.movement_input_v2(uuid),public.movement_append_v2(uuid,int,jsonb,text,text) from public,anon,authenticated;
grant execute on function public.season_transition_source_v1(uuid,uuid),public.movement_work_v2(),public.movement_input_v2(uuid),public.movement_append_v2(uuid,int,jsonb,text,text) to service_role;

create function private.movement_guard_v2() returns trigger language plpgsql security definer set search_path='' as $$
declare sc record; calc jsonb; src jsonb; n int; tx jsonb; rounds jsonb;
begin
 if private.movement_required_v2(new.plan_id) and not exists(select 1 from private.movement_plans_v2 where plan_id=new.plan_id and enabled) then
  raise exception 'January daily movement enrollment required';end if;
 if not exists(select 1 from private.movement_plans_v2 where plan_id=new.plan_id) then return new;end if;
 -- Recheck wall time at the final database write, including after waiting on locks.
 if not private.movement_before_buffer_v2(new.plan_id,clock_timestamp()) then raise exception 'January kickoff buffer elapsed';end if;
 select * into sc from private.movement_scope_v2() where plan=new.plan_id;
 if not found then raise exception 'Movement plan not eligible';end if;
 if tg_table_name='season_transition_rehearsals' then
  src:=new.input_snapshot;calc:=new.calculated;
 else
  select input_snapshot,calculated into src,calc from private.season_transition_rehearsals where plan_id=new.plan_id;
  if (select count(*) from public.players where player_database_key=sc.pool and status='active' and current_team_id is null)<300 then raise exception 'Insufficient open reserve';end if;
 end if;
 select count(*),jsonb_agg(event->'round' order by day) into n,rounds from private.movement_rounds_v2
 where plan_id=new.plan_id and fingerprint=src->>'movementSource' and day>=sc.opening and day<sc.first_day;
 select coalesce(jsonb_agg(t.value order by r.day,t.ordinality),'[]') into tx from private.movement_rounds_v2 r
 cross join lateral jsonb_array_elements(r.event->'transactions') with ordinality t where r.plan_id=new.plan_id;
 if n<>sc.first_day-sc.opening or rounds is distinct from calc->'rounds' or tx is distinct from calc->'transactions'
 or calc->>'firstMatchday' is distinct from sc.first_day::text then raise exception 'Incomplete or divergent movement journal count %, rounds %, transactions %, date %',n,rounds is distinct from calc->'rounds',tx is distinct from calc->'transactions',calc->>'firstMatchday';end if;
 return new;
end $$;
revoke all on function private.movement_guard_v2() from public,anon,authenticated,service_role;
create trigger check_rounds before insert on private.season_transition_rehearsals for each row execute function private.movement_guard_v2();
create trigger check_rounds before insert on private.season_transition_registrations for each row execute function private.movement_guard_v2();
-- Also check the clock at commit, so a transaction begun before the buffer
-- cannot commit a new receipt after waiting for a lock or slow database write.
create function private.movement_commit_buffer_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if private.movement_required_v2(new.plan_id)
 and not private.movement_before_buffer_v2(new.plan_id,clock_timestamp())
 then raise exception 'January kickoff buffer elapsed';end if;
 return new;
end $$;
revoke all on function private.movement_commit_buffer_v2() from public,anon,authenticated,service_role;
create constraint trigger movement_round_commit_v2 after insert on private.movement_rounds_v2
 deferrable initially deferred for each row execute function private.movement_commit_buffer_v2();
create constraint trigger movement_registration_commit_v2 after insert on private.season_transition_registrations
 deferrable initially deferred for each row execute function private.movement_commit_buffer_v2();

-- A deferred constraint trigger checks at transaction completion, after all
-- fixture setup or activation work. This protects direct and automated RPCs.
create function private.movement_competition_buffer_v2() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 if private.movement_required_v2(new.id) then
  if not exists(select 1 from private.movement_scope_v2() where plan=new.id)
   or not exists(select 1 from private.season_transition_registrations where plan_id=new.id)
   or not private.movement_before_buffer_v2(new.id,clock_timestamp())
  then raise exception 'January competition setup or activation gate unavailable (enrollment, release or kickoff buffer)';end if;
 end if;
 return new;
end $$;
revoke all on function private.movement_competition_buffer_v2() from public,anon,authenticated,service_role;
create trigger movement_competition_setup_start_v2 before insert on public.competitions
 for each row execute function private.movement_competition_buffer_v2();
create trigger movement_competition_activation_start_v2 before update on public.competitions
 for each row when (old.status is distinct from new.status and new.status='active' and old.status='draft')
 execute function private.movement_competition_buffer_v2();
create constraint trigger movement_competition_setup_v2 after insert on public.competitions
 deferrable initially deferred for each row execute function private.movement_competition_buffer_v2();
create constraint trigger movement_competition_activation_v2 after update on public.competitions
 deferrable initially deferred for each row when (old.status is distinct from new.status and new.status='active' and old.status='draft')
 execute function private.movement_competition_buffer_v2();

create or replace function private.world_progression_candidates_v1(p_now timestamptz)
returns table(plan_id uuid,actor_id uuid,pool_key text,month_at date,ready text)
language sql stable security definer set search_path='' as $$
 select p.id,w.actor_id,p.player_pool_key,(p.season_month||'-01')::date,
 case
 when c.id is not null and c.classification='competitive' and c.player_database_key=p.player_pool_key
 and c.definition->'formatDecision'->>'seasonPlanId'=p.id::text
 and c.definition->'formatDecision'->>'id'=p.policy_id
 and c.definition->'formatDecision'->>'version'=p.policy_version::text
 and c.definition->>'engineSourceSHA256'=p.plan->'engineTarget'->>'sourceSHA256'
 and exists(select 1 from private.season_transition_registrations tr where tr.plan_id=p.id and tr.next_season_id=c.season_id)
 and exists(select 1 from private.official_competition_bindings b where b.competition_id=p.id) then 'registered'
 when c.id is not null then 'review-required'
 when ws.status='review-required' then 'review-required'
 when private.movement_required_v2(p.id) and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id and m.enabled)
 or not private.movement_runner_ready_v2(p.id)) then 'waiting-release'
 when private.movement_required_v2(p.id) and not private.movement_before_buffer_v2(p.id,p_now) then 'technical-attention'
 when not exists(select 1 from public.app_users a join public.registry_account_roles_v1 g on g.user_id=a.user_id and g.role='commissioner' where a.user_id=w.actor_id and a.role='commissioner') then 'waiting-release'
 when not exists(select 1 from private.season_transition_release_gate g where g.pool_key=p.player_pool_key and g.enabled and g.ordinary_enabled)
 or not exists(select 1 from private.official_v2_release g where g.pool_key=p.player_pool_key and g.enabled and g.engine_source=p.plan->'engineTarget'->>'sourceSHA256')
 or not exists(select 1 from private.population_development_schedule s where s.player_database_key=p.player_pool_key and s.enabled) then 'waiting-release'
 when not exists(select 1 from private.population_calendar_receipts r where r.player_database_key=p.player_pool_key and r.assessment_month=(p.season_month||'-01')::date) then 'waiting-checkpoint'
 when not exists(select 1 from private.season_movement_finalizations f join public.competitions pred on pred.id=f.plan_id and pred.status='complete' where f.plan_id=(p.opening_source->>'id')::uuid) then 'decision-required'
 when not exists(select 1 from jsonb_array_elements(p.plan->'slots') x where (x->>'startsAt')::timestamptz>p_now)
 or exists(select 1 from jsonb_array_elements(p.plan->'slots') x where (x->>'startsAt')::timestamptz<=p_now) then 'technical-attention'
 else 'ready' end
 from private.season_management_plans p join private.world_progression_policies_v1 w
 on w.league_key=p.league_key and w.pool_key=p.player_pool_key and w.policy_id=p.policy_id and w.policy_version=p.policy_version and w.enabled
 left join public.competitions c on c.id=p.id
 left join private.world_progression_status_v1 ws on ws.plan_id=p.id
 where p.opening_source->>'kind'='previous-season'
 and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id)
 or exists(select 1 from private.movement_scope_v2() s where s.plan=p.id and (select count(*) from private.movement_rounds_v2 r where r.plan_id=p.id)=s.first_day-s.opening)
 or (private.movement_required_v2(p.id) and (not exists(select 1 from private.movement_plans_v2 m where m.plan_id=p.id and m.enabled)
 or not private.movement_runner_ready_v2(p.id) or not private.movement_before_buffer_v2(p.id,p_now))))
 and p.season_month=to_char(p_now at time zone 'America/New_York','YYYY-MM')
 and p_now>=((p.season_month||'-01')::date::timestamp+interval '1 hour') at time zone 'America/New_York';
$$;
create or replace function private.dispatch_population_calendar_v1() returns void
language plpgsql security definer set search_path='' as $$
declare d private.population_calendar_dispatch; bearer text; request_id bigint;
begin
 select * into d from private.population_calendar_dispatch where singleton and enabled for update;
 if not found or d.last_dispatch_at>now()-interval '2 minutes' then return;end if;
 if not exists(select 1 from private.population_calendar_due_v1(now()) where decision='due')
 and public.movement_work_v2()='[]'::jsonb
 and not exists(select 1 from private.world_progression_candidates_v1(now()) where ready='ready')
 and not exists(select 1 from private.world_competition_candidates_v1(now())) then return;end if;
 select decrypted_secret into bearer from vault.decrypted_secrets where id=d.vault_secret_id;
 if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>d.token_sha256 then raise exception 'Calendar worker credential unavailable';end if;
 select net.http_post(url:=d.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}',timeout_milliseconds:=120000) into request_id;
 update private.population_calendar_dispatch set last_dispatch_at=now() where singleton;
end $$;

-- The Registry shows the effective daily changes until the permanent registration replaces them.
alter function public.season_transition_history_v1(uuid) rename to season_transition_history_registered_v1;
create function public.season_transition_history_v1(p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare registered jsonb; ongoing jsonb;
begin
 registered:=public.season_transition_history_registered_v1(p_actor);
 with names as (
  select r.plan_id,e->>'id' id,e->>'name' full_name from private.movement_rounds_v2 r
  cross join lateral jsonb_array_elements(r.event->'entrants') e
 ), days as (
  select r.plan_id,max(day) latest,count(*) total from private.movement_rounds_v2 r
  where not exists(select 1 from private.season_transition_registrations reg where reg.plan_id=r.plan_id)
  group by r.plan_id
 ), moves as (
  select r.plan_id,r.day,t.ordinality n,t.value tx,coalesce(nm.full_name,p.first_name||' '||p.last_name) player_name,
   a.name old_team,b.name new_team from days d join private.movement_rounds_v2 r using(plan_id)
  cross join lateral jsonb_array_elements(r.event->'transactions') with ordinality t
  left join names nm on nm.plan_id=r.plan_id and nm.id=t.value->>'playerId'
  left join public.players p on p.id=(t.value->>'playerId')::uuid
  left join public.teams a on a.id=(t.value->>'from')::uuid left join public.teams b on b.id=(t.value->>'to')::uuid
 )
 select coalesce(jsonb_agg(jsonb_build_object('seasonId',d.plan_id,'nextStart',c.month_at,'through',d.latest,
 'roundCount',d.total,'summary',jsonb_build_object('signings',(select count(*) from moves m where m.plan_id=d.plan_id and tx->>'kind'='signing'),
 'exchanges',(select count(*)/2 from moves m where m.plan_id=d.plan_id and tx->>'kind'='exchange')),
 'transactions',coalesce((select jsonb_agg(jsonb_build_object('day',m.day,'kind',tx->>'kind','playerId',tx->>'playerId',
 'playerName',player_name,'from',old_team,'to',new_team,'conditional',tx->'conditional','contested',tx->'contested') order by m.day,m.n)
 from moves m where m.plan_id=d.plan_id),'[]')) order by d.latest desc),'[]') into ongoing
 from days d join private.world_approved_calendar_v1 c using(plan_id);
 return ongoing||registered;
end $$;
revoke all on function public.season_transition_history_v1(uuid) from public,anon,authenticated;
grant execute on function public.season_transition_history_v1(uuid) to service_role;

-- Calendar consumer with explicit Eastern effective timestamps for movement plans.
create or replace function public.season_transition_register_v1(p_actor uuid,p_plan uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
declare r private.season_transition_rehearsals; receipt jsonb; inp jsonb; calc jsonb; next_id uuid; old_id uuid; run_id uuid; entry_id uuid; gen uuid; batch uuid; payload jsonb; p jsonb; rr jsonb; t jsonb; tx jsonb; a jsonb; pid uuid; actual uuid; old_team uuid; new_team uuid; next_date date; old_date date; status_text text; mapped jsonb:='{}'; columns text; vals text; x public.player_ratings_current; summary jsonb;
begin
 perform private.require_match_commissioner_v1(p_actor);
 perform pg_advisory_xact_lock(hashtext('century-transition-register-v1'),hashtext('century-men'));
 select sr.receipt into receipt from private.season_transition_registrations sr where plan_id=p_plan;
 if found then return receipt;end if;
 if private.movement_required_v2(p_plan) and not private.movement_before_buffer_v2(p_plan,clock_timestamp()) then raise exception 'January kickoff buffer elapsed';end if;
 select * into r from private.season_transition_rehearsals where plan_id=p_plan;
 if not found then raise exception 'Saved transition rehearsal required';end if;
 inp:=r.input_snapshot;calc:=r.calculated;
 if exists(select 1 from private.population_development_schedule s where s.player_database_key=inp->>'poolKey' and s.enabled) and not coalesce((inp->>'calendarDevelopment')::boolean,false) then raise exception 'Calendar-aware transition preview required';end if;
 if not exists(select 1 from private.season_transition_release_gate where pool_key=inp->>'poolKey' and enabled and ((inp->>'founding')::boolean or ordinary_enabled)) then raise exception 'Season registration is not released';end if;
 -- Serialize current player and name writes while verifying the exact saved canonical input.
 lock table public.players,public.player_ratings_current,public.league_state in share row exclusive mode;
 if public.season_transition_source_v1(p_actor,p_plan)<>inp then raise exception 'Canonical source changed; review required' using errcode='40001';end if;
 select current_season_id,active_generator_version_id into old_id,gen from public.league_state where competition_category=inp->>'category' for update;
 old_date:=(inp->>'outgoingMonth'||'-01')::date;next_date:=(inp->>'nextStart')::date;
 if exists(select 1 from public.seasons where competition_category=inp->>'category' and starts_on=next_date) then raise exception 'Incoming season already exists; reconcile before registration';end if;
 insert into public.seasons(season_number,season_year,season_month,starts_on,ends_on,label,status,competition_category)
 select season_number+1,extract(year from next_date)::int,extract(month from next_date)::int,next_date,(next_date+interval '1 month - 1 day')::date,'Season '||(season_number+1)||' — '||to_char(next_date,'FMMonth YYYY'),'setup',competition_category from public.seasons where id=old_id returning id into next_id;
 if coalesce((inp->>'calendarDevelopment')::boolean,false) then
  if not exists(select 1 from private.population_calendar_receipts where player_database_key=inp->>'poolKey' and assessment_month=next_date) then raise exception 'Calendar development checkpoint required before registration';end if;
  if exists(select 1 from jsonb_array_elements(calc->'players') q
   left join private.population_calendar_players h on h.player_id=(q.value->>'id')::uuid and h.assessment_month=next_date and h.player_database_key=inp->>'poolKey'
   where not (q.value?'generated') and (h.player_id is null or h.outcome->'ratings' is distinct from q.value->'ratings' or h.outcome->'roleRatings' is distinct from q.value->'roleRatings')) then raise exception 'Saved preview differs from completed checkpoint';end if;
  -- Do not register a historical preview if any checkpointed rating drifted.
  if exists(select 1 from private.population_calendar_players h join public.player_ratings_current ratings on ratings.player_id=h.player_id
   where h.player_database_key=inp->>'poolKey' and h.assessment_month=next_date
   and (to_jsonb(ratings)-array['player_id','updated_at']) is distinct from
       (to_jsonb(jsonb_populate_record(null::public.player_ratings_current,private.transition_snake_v1((h.outcome->'ratings')||(h.outcome->'roleRatings'))))-array['player_id','updated_at'])) then raise exception 'Checkpoint ratings changed after assessment';end if;
  end if;
 insert into public.development_runs(from_season_id,to_season_id,model_version,seed,status,summary,created_by,completed_at,competition_category,player_database_key,calendar_assessment_month) values(old_id,next_id,'1.1.0',case when coalesce((inp->>'calendarDevelopment')::boolean,false) then 'century-population-development-v1:'||(inp->>'poolKey')||':'||next_date::text else inp->>'seed' end,'completed',calc->'summary',p_actor,now(),inp->>'category',inp->>'poolKey',case when coalesce((inp->>'calendarDevelopment')::boolean,false) then next_date end) returning id into run_id;
 -- Retire and exit first, to release names before any entry batch is generated.
 for p in select value from jsonb_array_elements(calc->'players') where not (value?'generated') loop
  pid:=(p->>'id')::uuid;status_text:=p->>'status';
  if status_text<>'active' then
   update public.players set status=status_text,current_team_id=null,retired_at=case when status_text='retired' then case when inp?'firstMatchday' then (next_date+time '01:00') at time zone 'America/New_York' else next_date::timestamptz end else null end,pool_exited_at=case when status_text='exited_pool' then case when inp?'firstMatchday' then ((calc->>'windowStart')::date+time '10:00') at time zone 'America/New_York' else next_date::timestamptz end else null end where id=pid;
  end if;
 end loop;
 if calc->>'entryClass' is not null then
  insert into public.entry_windows(trigger_season_id,available_season_id,window_name,class_label,status,target_active_population,target_free_agent_population,generated_count,opened_at,closed_at,competition_category)
  values(old_id,next_id,calc->>'entryClass',calc->>'entryClass','closed',630+(inp->>'targetFreeAgents')::int,(inp->>'targetFreeAgents')::int,(calc->>'entryCount')::int,case when inp?'firstMatchday' then ((calc->>'windowStart')::date+time '10:00') at time zone 'America/New_York' else (calc->>'windowStart')::date::timestamptz end,case when inp?'firstMatchday' then ((inp->>'firstMatchday')::date-1+time '10:00') at time zone 'America/New_York' else next_date::timestamptz end,inp->>'category') returning id into entry_id;
  select coalesce(jsonb_agg(value->'generated'),'[]') into payload from jsonb_array_elements(calc->'players') where value?'generated';
  if jsonb_array_length(payload)>0 then
   receipt:=public.commit_generated_players(gen,next_id,inp->>'seed'||':entry',payload,p_actor,jsonb_build_object('transitionPlan',p_plan));
   batch:=(receipt->>'batchId')::uuid;
   select jsonb_object_agg(e.value->>'id',a.id) into mapped from jsonb_array_elements(calc->'players') e join public.players a on a.generation_batch_id=batch and a.first_name=e.value->>'firstName' and a.last_name=e.value->>'lastName' where e.value?'generated';
   if (select count(*) from jsonb_object_keys(mapped))<>jsonb_array_length(payload) then raise exception 'Entry class identity mapping mismatch';end if;
  end if;
 end if;
 -- Map calculated next-season attributes onto actual typed columns, preserving all old snapshots.
 select string_agg(quote_ident(attname),',' order by attnum),string_agg('($1).'||quote_ident(attname),',' order by attnum) into columns,vals
 from pg_attribute where attrelid='public.player_ratings_current'::regclass and attnum>0 and not attisdropped and attname not in ('player_id','updated_at');
 for p in select value from jsonb_array_elements(calc->'players') loop
  pid:=(p->>'id')::uuid;actual:=coalesce((mapped->>pid::text)::uuid,pid);status_text:=p->>'status';new_team:=(p->>'teamId')::uuid;
  rr:=private.transition_snake_v1((p->'ratings')||(p->'roleRatings'));
  x:=jsonb_populate_record(null::public.player_ratings_current,rr||jsonb_build_object('player_id',actual));
  if not coalesce((inp->>'calendarDevelopment')::boolean,false) or p?'generated' then
   execute 'update public.player_ratings_current set ('||columns||')=('||vals||'),updated_at=now() where player_id=$2' using x,actual;
  end if;
  if status_text='active' then
   update public.players set current_team_id=new_team where id=actual and status='active';
   if p?'generated' then
    update public.player_season_snapshots set team_id=new_team where player_id=actual and season_id=next_id;
   else
    execute 'insert into public.player_season_snapshots(player_id,season_id,age_years,team_id,status,model_version,'||columns||') select $2,$3,$4,$5,''active'',''1.1.0'','||vals using x,actual,next_id,(p->>'ageYears')::numeric,new_team;
   end if;
  elsif status_text='retired' then
   insert into public.retirements(player_id,season_id,retirement_age_years,final_overall,development_run_id) values(actual,old_id,(p->>'ageYears')::numeric,(rr->>'overall_rating')::numeric,run_id);
  elsif status_text='exited_pool' then
   insert into public.player_pool_exits(player_id,season_id,entry_window_id,exit_age_years) values(actual,old_id,entry_id,(p->>'ageYears')::numeric);
  end if;
 end loop;
 for a in select value from jsonb_array_elements(calc->'attrition') loop
  insert into private.player_pool_exit_evaluations(player_id,season_id,entry_window_id,age_years,unsigned_months,market_percentile,twelve_month_overall_trend,previously_rostered,months_since_release,career_persistence,free_agent_count,target_free_agent_count,base_probability,pool_pressure_multiplier,exit_probability,random_roll,exited,components)
  values((a->>'playerId')::uuid,old_id,entry_id,(a->>'ageYears')::numeric,(a->>'unsignedMonths')::int,(a->>'marketPercentile')::numeric,(a->>'twelveMonthOverallTrend')::numeric,(a->>'previouslyRostered')::boolean,(a->>'monthsSinceRelease')::int,(a->>'careerPersistence')::numeric,(a->>'freeAgentCount')::int,(a->>'targetFreeAgentCount')::int,(a->>'baseProbability')::numeric,(a->>'poolPressureMultiplier')::numeric,(a->>'exitProbability')::numeric,(a->>'randomRoll')::numeric,(a->>'exited')::boolean,a->'components');
 end loop;
 -- Apply chronological transaction audit, including release/signing pairs and exchange legs.
 for tx in select value from jsonb_array_elements(calc->'transactions') loop
  pid:=(tx->>'playerId')::uuid;actual:=coalesce((mapped->>pid::text)::uuid,pid);new_team:=(tx->>'to')::uuid;
  update public.player_team_history set ended_at=case when inp?'firstMatchday' then ((tx->>'day')::date+case when tx->>'kind'='retirement' then time '01:00' else time '10:00' end) at time zone 'America/New_York' else (tx->>'day')::date::timestamptz end where player_id=actual and ended_at is null;
  insert into public.player_team_history(player_id,team_id,season_id,transaction_type,effective_at,notes) values(actual,new_team,next_id,tx->>'kind',case when inp?'firstMatchday' then ((tx->>'day')::date+case when tx->>'kind'='retirement' then time '01:00' else time '10:00' end) at time zone 'America/New_York' else (tx->>'day')::date::timestamptz end,tx::text);
 end loop;
 -- Register the exact prepared rosters with generated IDs mapped to canonical identities.
 for t in select value from jsonb_array_elements(calc->'rosters') loop
  select jsonb_agg(jsonb_set(e.value,'{id}',to_jsonb(coalesce(mapped->>(e.value->>'id'),e.value->>'id'))) order by e.n) into payload from jsonb_array_elements(t->'matchTeam'->'players') with ordinality e(value,n);
  insert into public.team_season_rosters(season_id,team_id,coach_id,transition_plan_id,match_team) values(next_id,(t->>'teamId')::uuid,(t->>'coachId')::uuid,p_plan,jsonb_set(t->'matchTeam','{players}',payload));
 end loop;
 if (select count(*) from public.team_season_rosters where season_id=next_id)<>18 or (select count(*) from public.players where status='active' and player_database_key=inp->>'poolKey' and current_team_id is not null)<>630 then raise exception 'Starting roster completeness check failed';end if;
 if exists(select 1 from public.team_season_rosters z cross join lateral jsonb_array_elements(z.match_team->'players') e left join public.players a on a.id=(e.value->>'id')::uuid where z.season_id=next_id and (a.current_team_id is distinct from z.team_id or a.status is distinct from 'active')) then raise exception 'Roster membership mismatch';end if;
 update public.seasons set status='complete',updated_at=now() where id=old_id;
 update public.league_state set current_season_id=next_id,updated_at=now() where competition_category=inp->>'category';
 receipt:=jsonb_build_object('planId',p_plan,'seasonId',next_id,'developmentRunId',run_id,'entryWindowId',entry_id,'generatedPlayerIds',mapped,'summary',calc->'summary');
 insert into private.season_transition_registrations values(p_plan,next_id,receipt,p_actor,now());
 return receipt;
end $$;
revoke all on function public.season_transition_register_v1(uuid,uuid) from public,anon,authenticated;
grant execute on function public.season_transition_register_v1(uuid,uuid) to service_role;

-- Stable recovery notices are derived from durable receipts. Existing acknowledgments still apply.
create function private.movement_recoveries_v2() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security definer set search_path='' as $$
 select 'movement-recovered:'||plan_id::text||':'||day::text,'summary','movement-recovery',recorded_at,
 'Missed recruitment round recovered for '||day::text,
 jsonb_build_object('planId',plan_id,'roundDate',day,'recordedAt',recorded_at,'transactions',jsonb_array_length(event->'transactions'))
 from private.movement_rounds_v2 where (recorded_at at time zone 'America/New_York')::date>day
$$;
alter function private.commissioner_notices_v1() rename to commissioner_notices_before_movement_v2;
create function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security invoker set search_path='' as $$
 select * from private.commissioner_notices_before_movement_v2()
 union all select * from private.movement_recoveries_v2()
$$;
revoke all on function private.commissioner_notices_v1(),private.movement_recoveries_v2() from public,anon,authenticated;
grant execute on function private.commissioner_notices_v1(),private.movement_recoveries_v2() to service_role;
