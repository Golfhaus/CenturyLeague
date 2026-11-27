-- Independent regular-season runner. No control rows, credentials, cron jobs or live execution installed.
create function private.regular_v2_now_v1() returns timestamptz language sql stable security invoker set search_path='' as $$ select now() $$;
create table private.regular_v2_control (
 plan_id uuid primary key references private.season_management_plans(id),
 pool_key text not null, actor_id uuid not null references public.app_users(user_id),
 stream_id uuid not null references private.competition_operation_streams_candidate(id),
 enabled boolean not null default false, paused boolean not null default false,
 token_sha256 text not null unique check(token_sha256 ~ '^[a-f0-9]{64}$'),
 vault_secret_id uuid not null, endpoint_url text not null check(endpoint_url ~ '^https://[a-z0-9]+[.]supabase[.]co/functions/v1/run-regular-season$'),
 active_job uuid,lease_id uuid,lease_until timestamptz,last_dispatch_at timestamptz,last_claim_at timestamptz,last_finish_at timestamptz,completed_at timestamptz,
 check ((active_job is null and lease_id is null and lease_until is null) or (active_job is not null and lease_id is not null and lease_until is not null))
);
create unique index regular_v2_one_enabled_pool on private.regular_v2_control(pool_key) where enabled and completed_at is null;
create table private.regular_v2_jobs (
 id uuid primary key default gen_random_uuid(),plan_id uuid not null references private.regular_v2_control(plan_id),
 fixture_id uuid not null references public.competition_fixtures(id),phase text not null check(phase in ('weather','match')),
 due_at timestamptz not null,kickoff_at timestamptz not null,stage_id text not null,round_number int not null,
 command_id uuid not null unique,status text not null default 'queued' check(status in ('queued','running','retry','blocked','failed','prepared','accepted','superseded')),
 attempts int not null default 0 check(attempts>=0),max_attempts int not null default 3 check(max_attempts>=1),
 next_attempt_at timestamptz not null,last_code text,updated_at timestamptz not null default private.regular_v2_now_v1(),
 unique(fixture_id,phase),check(due_at=case phase when 'weather' then kickoff_at-interval '30 minutes' else kickoff_at end)
);
create index regular_v2_due_idx on private.regular_v2_jobs(plan_id,status,due_at,next_attempt_at);
create table private.regular_v2_audit (
 id uuid primary key default gen_random_uuid(),plan_id uuid not null references private.regular_v2_control(plan_id),
 job_id uuid references private.regular_v2_jobs(id),actor_id uuid not null references public.app_users(user_id),
 action text not null, detail jsonb not null default '{}',created_at timestamptz not null default private.regular_v2_now_v1()
);
do $$ declare t text;begin
 foreach t in array array['regular_v2_control','regular_v2_jobs','regular_v2_audit'] loop
 execute format('alter table private.%I enable row level security',t);
 execute format('revoke all on private.%I from public,anon,authenticated,service_role',t);
 execute format('grant select on private.%I to service_role',t);
 end loop;
end $$;
grant update(paused,active_job,lease_id,lease_until,last_claim_at,last_finish_at,completed_at) on private.regular_v2_control to service_role;
grant insert,update on private.regular_v2_jobs to service_role;
grant insert on private.regular_v2_audit to service_role;
create trigger regular_v2_audit_immutable before update or delete on private.regular_v2_audit for each row execute function private.competition_immutable_v1();

create function private.regular_v2_control_guard_v1() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from private.season_management_plans p join public.competitions c on c.id=p.id join private.official_competition_bindings b on b.competition_id=c.id join public.app_users a on a.user_id=new.actor_id
 where p.id=new.plan_id and p.player_pool_key=new.pool_key and b.stream_id=new.stream_id and a.role='commissioner' and c.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7') then raise exception 'Canonical v2 plan and official stream required';end if;
 return new;
end $$;
create trigger regular_v2_control_guard before insert or update of plan_id,pool_key,stream_id,actor_id on private.regular_v2_control for each row execute function private.regular_v2_control_guard_v1();
create function private.regular_v2_token_plan_v1(p_token text) returns uuid language plpgsql security invoker set search_path='' as $$
declare result uuid;
begin
 if p_token is null or p_token !~ '^[a-f0-9]{64}$' then raise exception 'Runner authentication required' using errcode='28000';end if;
 select plan_id into result from private.regular_v2_control where token_sha256=encode(sha256(convert_to(p_token,'UTF8')),'hex');
 if result is null then raise exception 'Runner authentication required' using errcode='28000';end if;
 return result;
end $$;

-- Called with the control row locked. All mandatory slots exist; only a genuine split materializes the third.
create function private.refresh_regular_v2_jobs_v1(p_plan uuid) returns void language plpgsql security invoker set search_path='' as $$
declare c private.regular_v2_control; series text;
begin
 select * into c from private.regular_v2_control where plan_id=p_plan for update;
 if not found or not c.enabled or c.paused or not exists(select 1 from public.competitions where id=p_plan and status='active') then return;end if;
 perform private.require_v2_release_v1(p_plan);
 perform public.advance_official_v2_series_v1(c.actor_id,p_plan);
 series:=private.v2_series_state_v1(p_plan);
 insert into private.regular_v2_jobs(plan_id,fixture_id,phase,due_at,kickoff_at,stage_id,round_number,command_id,next_attempt_at)
 select p_plan,m.fixture_id,k.phase,(s.slot->>'startsAt')::timestamptz-case k.phase when 'weather' then interval '30 minutes' else interval '0' end,
 (s.slot->>'startsAt')::timestamptz,s.slot->>'stageId',(s.slot->>'round')::int,md5(m.fixture_id::text||':regular-v2:'||k.phase)::uuid,
 (s.slot->>'startsAt')::timestamptz-case k.phase when 'weather' then interval '30 minutes' else interval '0' end
 from private.official_fixture_metadata m cross join lateral (select private.v2_slot_v1(m.fixture_id) slot) s cross join (values('weather'),('match')) k(phase)
 where m.competition_id=p_plan
 and not exists(select 1 from private.official_fixture_metadata x where x.source_fixture_id=m.fixture_id)
 on conflict(fixture_id,phase) do nothing;

 -- Reconciliation is authoritative: external commissioner acceptance, retained weather, and replacement all win over queue state.
 update private.regular_v2_jobs j set status='superseded',last_code='replacement_registered',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and status<>'superseded' and exists(select 1 from private.official_fixture_metadata x where x.source_fixture_id=j.fixture_id);
 update private.regular_v2_jobs j set status='accepted',last_code='accepted_source_recovered',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and phase='match' and status<>'accepted' and exists(select 1 from public.official_result_dispositions d where d.fixture_id=j.fixture_id and d.voided_by is null);
 update private.regular_v2_jobs j set status='prepared',last_code='weather_source_recovered',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and phase='weather' and status not in ('prepared','superseded') and exists(select 1 from private.official_v2_weather_pins w where w.fixture_id=j.fixture_id);
 update private.regular_v2_jobs j set status='blocked',last_code='voided_source',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and phase='match' and status<>'superseded' and exists(select 1 from public.official_result_dispositions d where d.fixture_id=j.fixture_id and d.voided_by is not null) and not exists(select 1 from private.official_fixture_metadata x where x.source_fixture_id=j.fixture_id);
 -- If a correction changes the series, never play an invalid third slot automatically.
 update private.regular_v2_jobs j set status=case when status in ('prepared','accepted','superseded') then status else 'blocked' end,last_code='series_review',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and status<>'superseded' and (private.v2_slot_v1(j.fixture_id)->>'conditional')::boolean and series<>'split' and last_code is distinct from 'series_review';
 -- Do not silently erase accepted third-match history after a changed series. A commissioner must reconcile it.
 update private.regular_v2_jobs j set last_code='series_restored',updated_at=private.regular_v2_now_v1()
 where plan_id=p_plan and last_code='series_review' and status in ('prepared','accepted') and series='split';

 if series in ('sweep','split') and not exists(select 1 from private.season_management_plans p cross join lateral jsonb_array_elements(p.plan->'slots') x
 where p.id=p_plan and (not (x.value->>'conditional')::boolean or series='split')
 and not exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=(x.value->>'id')::uuid and d.voided_by is null))
 and not exists(select 1 from private.regular_v2_jobs j where j.plan_id=p_plan and j.last_code='series_review') then
 update private.regular_v2_control set completed_at=coalesce(completed_at,private.regular_v2_now_v1()) where plan_id=p_plan;
 else update private.regular_v2_control set completed_at=null where plan_id=p_plan and completed_at is not null;end if;
end $$;

create function public.claim_regular_v2_v1(p_token text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p uuid:=private.regular_v2_token_plan_v1(p_token);c private.regular_v2_control;j private.regular_v2_jobs;lease uuid;now_at timestamptz:=private.regular_v2_now_v1();
begin
 select * into c from private.regular_v2_control where plan_id=p for update;
 if not c.enabled or c.paused or not exists(select 1 from public.competitions where id=p and status='active') then return jsonb_build_object('status','paused');end if;
 perform private.require_v2_release_v1(p);
 if c.lease_until>now_at then return jsonb_build_object('status','busy');end if;
 if c.active_job is not null then
  update private.regular_v2_jobs set status=case when attempts>=max_attempts then 'failed' else 'retry' end,last_code='lease_expired',next_attempt_at=now_at,updated_at=now_at where id=c.active_job and status='running';
  insert into private.regular_v2_audit(plan_id,job_id,actor_id,action) values(p,c.active_job,c.actor_id,'lease-expired');
 end if;
 update private.regular_v2_control set active_job=null,lease_id=null,lease_until=null where plan_id=p;
 perform private.refresh_regular_v2_jobs_v1(p);
 if exists(select 1 from private.regular_v2_control where plan_id=p and completed_at is not null) then return jsonb_build_object('status','complete');end if;
 select * into j from private.regular_v2_jobs where plan_id=p and status in ('queued','retry') and next_attempt_at<=now_at and due_at<=now_at order by due_at,phase desc,fixture_id for update limit 1;
 if not found then return jsonb_build_object('status','idle');end if;
 lease:=gen_random_uuid();
 update private.regular_v2_jobs set status='running',attempts=attempts+1,updated_at=now_at where id=j.id;
 update private.regular_v2_control set active_job=j.id,lease_id=lease,lease_until=now_at+interval '180 seconds',last_claim_at=now_at where plan_id=p;
 insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail) values(p,j.id,c.actor_id,'claimed',jsonb_build_object('attempt',j.attempts+1,'phase',j.phase));
 return jsonb_build_object('status','claimed','jobId',j.id,'leaseId',lease,'competitionId',p,'fixtureId',j.fixture_id,'actorId',c.actor_id,'commandId',j.command_id,'phase',j.phase,'kickoffAt',j.kickoff_at);
end $$;

-- Strong phase/fixture/stream allowlist. Weather jobs cannot stage or accept results.
create function public.regular_v2_rpc_v1(p_token text,p_job uuid,p_lease uuid,p_rpc text,p_args jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p uuid:=private.regular_v2_token_plan_v1(p_token);c private.regular_v2_control;j private.regular_v2_jobs;event_type text;
begin
 select * into c from private.regular_v2_control where plan_id=p for share;
 if not c.enabled or c.paused or not exists(select 1 from public.competitions where id=p and status='active') or c.active_job is distinct from p_job or c.lease_id is distinct from p_lease or c.lease_until is null or c.lease_until<=private.regular_v2_now_v1() then raise exception 'Regular-season lease expired or paused' using errcode='40001';end if;
 perform private.require_v2_release_v1(p);
 select * into j from private.regular_v2_jobs where id=p_job and plan_id=p and status='running';
 if not found or p_args->>'p_actor' is distinct from c.actor_id::text then raise exception 'Invalid regular-season request scope';end if;
 if (private.v2_slot_v1(j.fixture_id)->>'conditional')::boolean and private.v2_series_state_v1(p)<>'split' then raise exception 'Championship series review required';end if;
 if p_rpc in ('v2_fixture_context_v1','v2_weather_candidates_v1','v2_save_weather_v1','v2_pin_official_input_v1','check_official_tournament_fixture_v1') and p_args->>'p_fixture' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled fixture scope';end if;
 if j.phase='weather' and p_rpc not in ('v2_fixture_context_v1','v2_weather_candidates_v1','v2_save_weather_v1') then raise exception 'Weather job cannot execute sporting operations';end if;
 if j.phase='match' and private.regular_v2_now_v1()<j.kickoff_at then raise exception 'Scheduled kickoff has not arrived';end if;
 case p_rpc
 when 'v2_fixture_context_v1' then return public.v2_fixture_context_v1(c.actor_id,j.fixture_id);
 when 'v2_weather_candidates_v1' then return public.v2_weather_candidates_v1(c.actor_id,j.fixture_id);
 when 'v2_save_weather_v1' then return public.v2_save_weather_v1(c.actor_id,j.fixture_id,p_args->>'p_payload',p_args->>'p_sha');
 when 'v2_pin_official_input_v1' then return public.v2_pin_official_input_v1(c.actor_id,j.fixture_id,(p_args->>'p_revision')::int,p_args->>'p_head',p_args->>'p_payload',p_args->>'p_sha');
 when 'read_official_competition_v1' then
  if p_args->>'p_id' is distinct from p::text then raise exception 'Invalid scheduled competition scope';end if;
  return public.read_official_competition_v1(c.actor_id,p);
 when 'read_official_tournament_v1' then
  if p_args->>'p_competition' is distinct from p::text then raise exception 'Invalid scheduled competition scope';end if;
  return public.read_official_tournament_v1(c.actor_id,p);
 when 'check_official_tournament_fixture_v1' then
  perform public.check_official_tournament_fixture_v1(c.actor_id,j.fixture_id);return null;
 when 'stage_operations_proposal_candidate_v1' then
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or p_args->'p_result'->>'id' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled proposal scope';end if;
  return public.stage_operations_proposal_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_proposal_id')::uuid,p_args->'p_result');
 when 'read_operations_proposal_candidate_v1' then
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or not exists(select 1 from private.competition_operation_proposals_candidate a where a.stream_id=c.stream_id and a.id=(p_args->>'p_proposal_id')::uuid and a.fixture_id=j.fixture_id::text) then raise exception 'Invalid scheduled proposal scope';end if;
  return public.read_operations_proposal_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_proposal_id')::uuid);
 when 'append_operation_candidate_v1' then
  event_type:=p_args->'p_event'->'operation'->>'type';
  if p_args->>'p_stream_id' is distinct from c.stream_id::text or event_type is null or event_type not in ('accept','attempt') then raise exception 'Scheduled runner cannot make commissioner decisions';end if;
  if event_type='accept' and (p_args->'p_event'->>'id' is distinct from j.command_id::text or p_args->'p_event'->'accepted'->>'fixtureId' is distinct from j.fixture_id::text or p_args->'p_event'->'accepted'->>'competitionId' is distinct from p::text) then raise exception 'Invalid scheduled acceptance scope';end if;
  if event_type='attempt' and p_args->'p_event'->'operation'->'evidence'->>'fixtureId' is distinct from j.fixture_id::text then raise exception 'Invalid scheduled attempt scope';end if;
  return public.append_operation_candidate_v1(c.actor_id,c.stream_id,(p_args->>'p_expected_revision')::int,p_args->>'p_expected_head',p_args->'p_event');
 else raise exception 'RPC not allowed for regular-season runner';
 end case;
end $$;

create function public.finish_regular_v2_v1(p_token text,p_job uuid,p_lease uuid,p_outcome text,p_code text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare p uuid:=private.regular_v2_token_plan_v1(p_token);c private.regular_v2_control;j private.regular_v2_jobs;outcome text;now_at timestamptz:=private.regular_v2_now_v1();
begin
 select * into c from private.regular_v2_control where plan_id=p for update;
 if c.active_job is distinct from p_job or c.lease_id is distinct from p_lease or c.lease_until is null or c.lease_until<=now_at then raise exception 'Regular-season lease expired' using errcode='40001';end if;
 select * into j from private.regular_v2_jobs where id=p_job and plan_id=p for update;
 if not found or j.status<>'running' or p_outcome not in ('prepared','accepted','blocked','failed','retry','superseded') or coalesce(length(p_code),0) not between 1 and 80 then raise exception 'Invalid regular-season completion';end if;
 if j.phase='weather' and exists(select 1 from private.official_v2_weather_pins where fixture_id=j.fixture_id) then outcome:='prepared';
 elsif j.phase='match' and exists(select 1 from public.official_result_dispositions where fixture_id=j.fixture_id and voided_by is null) then outcome:='accepted';
 elsif exists(select 1 from private.official_fixture_metadata where source_fixture_id=j.fixture_id) then outcome:='superseded';
 elsif p_outcome in ('prepared','accepted','superseded') then raise exception 'No retained source exists for scheduled completion';
 elsif p_outcome='retry' and j.attempts>=j.max_attempts then outcome:='failed';
 else outcome:=p_outcome;end if;
 update private.regular_v2_jobs set status=outcome,last_code=p_code,next_attempt_at=now_at+interval '2 minutes',updated_at=now_at where id=j.id;
 update private.regular_v2_control set active_job=null,lease_id=null,lease_until=null,last_finish_at=now_at where plan_id=p;
 insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail) values(p,j.id,c.actor_id,'finished',jsonb_build_object('outcome',outcome,'phase',j.phase,'code',p_code,'attempt',j.attempts));
 -- Do not couple successful acceptance to the next outbound request. The recurring tick advances the series and queue.
 return jsonb_build_object('status',outcome);
end $$;

create function public.regular_v2_status_v1(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_agg(jsonb_build_object('planId',c.plan_id,'month',p.season_month,'enabled',c.enabled,'paused',c.paused,'busy',coalesce(c.lease_until>private.regular_v2_now_v1(),false),'completedAt',c.completed_at,'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'fixtureId',j.fixture_id,'phase',j.phase,'stage',j.stage_id,'round',j.round_number,'home',f.match_input->'teams'->0->>'name','away',f.match_input->'teams'->1->>'name','dueAt',j.due_at,'kickoffAt',j.kickoff_at,'status',j.status,'attempts',j.attempts,'code',j.last_code) order by j.due_at,j.fixture_id,j.phase) from private.regular_v2_jobs j join public.competition_fixtures f on f.id=j.fixture_id where j.plan_id=c.plan_id),'[]')) order by p.season_month desc) from private.regular_v2_control c join private.season_management_plans p on p.id=c.plan_id),'[]');
end $$;
create function public.control_regular_v2_v1(p_actor uuid,p_plan uuid,p_paused boolean,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if p_paused is null or coalesce(length(trim(p_reason)),0) not between 10 and 1000 then raise exception 'Specific commissioner reason required';end if;
 update private.regular_v2_control set paused=p_paused where plan_id=p_plan and enabled;
 if not found then raise exception 'Enabled regular-season runner required';end if;
 insert into private.regular_v2_audit(plan_id,actor_id,action,detail) values(p_plan,p_actor,case when p_paused then 'paused' else 'resumed' end,jsonb_build_object('reason',p_reason));
 return jsonb_build_object('paused',p_paused);
end $$;
create function public.retry_regular_v2_v1(p_actor uuid,p_plan uuid,p_job uuid,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if coalesce(length(trim(p_reason)),0) not between 10 and 1000 then raise exception 'Specific retry reason required';end if;
 perform 1 from private.regular_v2_control where plan_id=p_plan and enabled for update;
 if not found then raise exception 'Enabled regular-season runner required';end if;
 update private.regular_v2_jobs set status='queued',next_attempt_at=private.regular_v2_now_v1(),max_attempts=attempts+3,last_code='manual_retry',updated_at=private.regular_v2_now_v1()
 where id=p_job and plan_id=p_plan and status in ('failed','blocked','retry');
 if not found then raise exception 'Only a retained failed, blocked or retry job may be retried';end if;
 insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail) values(p_plan,p_job,p_actor,'manual-retry',jsonb_build_object('reason',p_reason));
 return jsonb_build_object('queued',true);
end $$;

-- A recurring clock invokes this narrow no-argument dispatcher; no caller chooses a URL or credential.
-- No cron installation or external request is made by applying the migration.
create function private.dispatch_regular_v2_v1() returns void language plpgsql security definer set search_path='' as $$
declare c private.regular_v2_control;bearer text;request_id bigint;now_at timestamptz:=private.regular_v2_now_v1();
begin
 for c in select * from private.regular_v2_control where enabled and not paused and (lease_until is null or lease_until<=now_at) order by plan_id for update loop
  if not exists(select 1 from public.competitions where id=c.plan_id and status='active') or not exists(select 1 from private.official_v2_release where pool_key=c.pool_key and enabled) then continue;end if;
  -- Refresh only when no expired active job needs recovery by claim.
  if c.active_job is null then perform private.refresh_regular_v2_jobs_v1(c.plan_id);end if;
  if c.active_job is null and (not exists(select 1 from private.regular_v2_jobs where plan_id=c.plan_id and status in ('queued','retry') and due_at<=now_at and next_attempt_at<=now_at)) then continue;end if;
  if c.last_dispatch_at>now_at-interval '10 seconds' and (c.last_finish_at is null or c.last_finish_at<=c.last_dispatch_at) then continue;end if;
  select decrypted_secret into bearer from vault.decrypted_secrets where id=c.vault_secret_id;
  if bearer is null or encode(sha256(convert_to(bearer,'UTF8')),'hex')<>c.token_sha256 then raise exception 'Regular-season runner credential unavailable';end if;
  select net.http_post(url:=c.endpoint_url,headers:=jsonb_build_object('Content-Type','application/json','Authorization','Bearer '||bearer),body:='{}'::jsonb,timeout_milliseconds:=120000) into request_id;
  update private.regular_v2_control set last_dispatch_at=now_at where plan_id=c.plan_id;
 end loop;
end $$;

do $$ declare fn record;begin
 for fn in select p.oid::regprocedure signature from pg_proc p join pg_namespace n on n.oid=p.pronamespace where
 (n.nspname='private' and p.proname in ('regular_v2_now_v1','regular_v2_control_guard_v1','regular_v2_token_plan_v1','refresh_regular_v2_jobs_v1','dispatch_regular_v2_v1')) or
 (n.nspname='public' and p.proname in ('claim_regular_v2_v1','regular_v2_rpc_v1','finish_regular_v2_v1','regular_v2_status_v1','control_regular_v2_v1','retry_regular_v2_v1')) loop
 execute format('revoke all on function %s from public,anon,authenticated,service_role',fn.signature);
 if fn.signature::text not like '%dispatch_regular_v2_v1%' then execute format('grant execute on function %s to service_role',fn.signature);end if;
 end loop;
end $$;
