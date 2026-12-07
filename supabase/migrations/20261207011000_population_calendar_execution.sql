-- Standalone calendar transaction. Enabled only after complete qualification.
create table private.population_calendar_players (
 player_database_key text not null,
 assessment_month date not null,
 player_id uuid not null references public.players(id),
 baseline jsonb not null,
 outcome jsonb not null,
 primary key(player_id,assessment_month),
 foreign key(player_database_key,assessment_month) references private.population_calendar_receipts(player_database_key,assessment_month)
);
alter table private.population_calendar_players enable row level security;
revoke all on private.population_calendar_players from public,anon,authenticated,service_role;
grant select on private.population_calendar_players to service_role;
create trigger population_calendar_player_immutable before update or delete on private.population_calendar_players
for each row execute function private.competition_immutable_v1();

create function private.population_calendar_source_v1(p_pool text) returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'dateOfBirth',p.date_of_birth,
 'overall',r.overall_rating,'ratings',private.transition_camel_v1(to_jsonb(r)-array['player_id','updated_at','defensive_rating','central_rating','attacking_rating','overall_rating','best_role']),
 'profile',private.transition_camel_v1(to_jsonb(m)-array['player_id','created_at','generation_metadata']))
 order by p.id),'[]'::jsonb)
 from public.players p join public.player_ratings_current r on r.player_id=p.id
 join private.player_generation_metadata m on m.player_id=p.id
 where p.player_database_key=p_pool and p.status='active';
$$;

-- Fail closed if any active official competition still has an unfinished due match,
-- or a regular runner holds an execution lease. Upcoming matches are not blockers.
create function private.population_calendar_clear_v1(p_pool text,p_now timestamptz) returns boolean
language sql stable security invoker set search_path='' as $$
 select not exists(select 1 from private.regular_v2_control c where c.pool_key=p_pool and c.active_job is not null)
 and not exists(select 1 from private.regular_v2_jobs j join private.regular_v2_control c on c.plan_id=j.plan_id
 where c.pool_key=p_pool and j.phase='match' and j.due_at<=p_now and j.status not in ('accepted','superseded'))
 and not exists(select 1 from public.competitions c where c.player_database_key=p_pool and c.classification='competitive'
 and c.status='active' and not exists(select 1 from private.regular_v2_control r where r.plan_id=c.id));
$$;

create function public.population_calendar_work_v1() returns jsonb
language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('pool',d.player_database_key,'month',d.assessment_month,
 'clear',private.population_calendar_clear_v1(d.player_database_key,now()),
 'players',private.population_calendar_source_v1(d.player_database_key)) order by d.player_database_key),'[]'::jsonb)
 from private.population_calendar_due_v1(now()) d where d.decision='due';
$$;

create function public.population_calendar_commit_v1(p_pool text,p_month date,p_input jsonb,p_output jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare current_input jsonb; row_in jsonb; row_out jsonb; rid uuid; cols text; vals text; x public.player_ratings_current; n int; prior date;
begin
 -- Only trusted backend role has EXECUTE. Serialize against fixture and legacy registration writers.
 perform pg_advisory_xact_lock(hashtext('century-transition-register-v1'),hashtext(p_pool));
 lock table public.players,public.player_ratings_current in share row exclusive mode;
 lock table private.regular_v2_control,private.regular_v2_jobs,public.competitions in share row exclusive mode;
 if exists(select 1 from private.population_calendar_receipts where player_database_key=p_pool and assessment_month=p_month)
 or exists(select 1 from public.development_runs where player_database_key=p_pool and assessment_month=p_month and status='completed') then
  return jsonb_build_object('status','already-completed');
 end if;
 if not exists(select 1 from private.population_calendar_due_v1(now()) d where d.player_database_key=p_pool and d.assessment_month=p_month and d.decision='due') then raise exception 'Checkpoint not due or released';end if;
 prior:=(p_month-interval '1 month')::date;
 if not exists(select 1 from private.population_calendar_receipts where player_database_key=p_pool and assessment_month=prior)
 and not exists(select 1 from public.development_runs where player_database_key=p_pool and assessment_month=prior and status='completed') then raise exception 'Prior checkpoint missing; reconcile chronologically';end if;
 if not private.population_calendar_clear_v1(p_pool,now()) then raise exception 'Population has unresolved match activity';end if;
 current_input:=private.population_calendar_source_v1(p_pool);
 n:=jsonb_array_length(current_input);
 if current_input is distinct from p_input or n<>(select count(*) from public.players where player_database_key=p_pool and status='active') then raise exception 'Population changed or incomplete' using errcode='40001';end if;
 if n=0 then raise exception 'Empty population requires explicit initialization';end if;
 if n<>jsonb_array_length(p_output) or (select count(distinct value->>'playerId') from jsonb_array_elements(p_output))<>n then raise exception 'Invalid output manifest';end if;
 insert into private.population_calendar_receipts(player_database_key,assessment_month,model_version,seed,input_sha256,output_sha256,player_count)
 values(p_pool,p_month,'1.1.0','century-population-development-v1:'||p_pool||':'||p_month::text,encode(sha256(convert_to(p_input::text,'UTF8')),'hex'),encode(sha256(convert_to(p_output::text,'UTF8')),'hex'),n);
 select string_agg(quote_ident(attname),',' order by attnum),string_agg('($1).'||quote_ident(attname),',' order by attnum)
 into cols,vals from pg_attribute where attrelid='public.player_ratings_current'::regclass and attnum>0 and not attisdropped and attname not in ('player_id','updated_at');
 for row_in in select value from jsonb_array_elements(current_input) loop
  rid:=(row_in->>'id')::uuid;
  select value into strict row_out from jsonb_array_elements(p_output) where value->>'playerId'=rid::text;
  x:=jsonb_populate_record(null::public.player_ratings_current,private.transition_snake_v1((row_out->'ratings')||(row_out->'roleRatings'))||jsonb_build_object('player_id',rid));
  execute 'update public.player_ratings_current set ('||cols||')=('||vals||'),updated_at=now() where player_id=$2' using x,rid;
  insert into private.population_calendar_players values(p_pool,p_month,rid,row_in,row_out);
 end loop;
 return jsonb_build_object('status','completed','players',n,'month',p_month);
end $$;
revoke all on function private.population_calendar_source_v1(text),private.population_calendar_clear_v1(text,timestamptz),public.population_calendar_work_v1(),public.population_calendar_commit_v1(text,date,jsonb,jsonb) from public,anon,authenticated;
grant execute on function private.population_calendar_source_v1(text),private.population_calendar_clear_v1(text,timestamptz),public.population_calendar_work_v1(),public.population_calendar_commit_v1(text,date,jsonb,jsonb) to service_role;
