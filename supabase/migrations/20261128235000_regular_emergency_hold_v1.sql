-- A verified declaration is entered by the commissioner; no weather threshold or automatic forfeit.
create table private.regular_emergency_events_v1 (
 sequence bigint generated always as identity primary key,
 plan_id uuid not null references private.season_management_plans(id),
 root_fixture_id uuid not null references public.competition_fixtures(id),
 actor_id uuid not null references public.app_users(user_id),
 held boolean not null, evidence text not null check(length(trim(evidence)) between 10 and 2000),
 recorded_at timestamptz not null default now()
);
alter table private.regular_emergency_events_v1 enable row level security;
revoke all on private.regular_emergency_events_v1 from public,anon,authenticated,service_role;
grant select,insert on private.regular_emergency_events_v1 to service_role;
grant usage on sequence private.regular_emergency_events_v1_sequence_seq to service_role;
create index regular_emergency_fixture_idx on private.regular_emergency_events_v1(root_fixture_id,sequence desc);
create trigger regular_emergency_immutable before update or delete on private.regular_emergency_events_v1 for each row execute function private.competition_immutable_v1();
create function private.regular_emergency_held_v1(p_fixture uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select coalesce((select held from private.regular_emergency_events_v1 where root_fixture_id=private.v2_root_v1(p_fixture) order by sequence desc limit 1),false)
$$;
create function public.regular_emergency_hold_v1(p_actor uuid,p_plan uuid,p_fixture uuid,p_held boolean,p_evidence text) returns jsonb language plpgsql security invoker set search_path='' as $$
declare root uuid; c private.regular_v2_control; m private.official_fixture_metadata; kickoff timestamptz;
begin
 perform private.require_match_commissioner_v1(p_actor);
 if p_held is null or coalesce(length(trim(p_evidence)),0) not between 10 and 2000 then raise exception 'Declaration or decision evidence required';end if;
 select * into c from private.regular_v2_control where plan_id=p_plan for update;
 if not found then raise exception 'Regular-season runner not configured';end if;
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture and competition_id=p_plan;
 if not found then raise exception 'Official regular-season fixture required';end if;
 perform 1 from private.competition_operation_streams_candidate where id=c.stream_id for update;
 root:=private.v2_root_v1(p_fixture);kickoff:=(private.v2_slot_v1(p_fixture)->>'startsAt')::timestamptz;
 if exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=root and d.voided_by is null) then raise exception 'Accepted fixture cannot be suspended';end if;
 if private.regular_emergency_held_v1(p_fixture)=p_held then return jsonb_build_object('held',p_held,'added',false);end if;
 if not p_held and private.regular_v2_now_v1()>=kickoff then raise exception 'Original kickoff passed: approved makeup or other disposition required; hold remains active';end if;
 insert into private.regular_emergency_events_v1(plan_id,root_fixture_id,actor_id,held,evidence) values(p_plan,root,p_actor,p_held,p_evidence);
 if p_held then
  update private.regular_v2_jobs set status='blocked',last_code='declared_emergency',updated_at=private.regular_v2_now_v1() where plan_id=p_plan and private.v2_root_v1(fixture_id)=root and status in ('queued','retry','running','failed','blocked');
  if c.active_job is not null and exists(select 1 from private.regular_v2_jobs where id=c.active_job and private.v2_root_v1(fixture_id)=root) then
   update private.regular_v2_control set active_job=null,lease_id=null,lease_until=null where plan_id=p_plan;
  end if;
 else
  update private.regular_v2_jobs set status='queued',last_code='emergency_cleared',next_attempt_at=greatest(due_at,private.regular_v2_now_v1()),updated_at=private.regular_v2_now_v1() where plan_id=p_plan and private.v2_root_v1(fixture_id)=root and status='blocked' and last_code='declared_emergency';
 end if;
 return jsonb_build_object('held',p_held,'added',true);
end $$;
-- Prevent newly materialized jobs and generic retries from bypassing a hold.
create function private.regular_emergency_job_guard_v1() returns trigger language plpgsql security invoker set search_path='' as $$
begin
 if new.status in ('queued','retry','running') and private.regular_emergency_held_v1(new.fixture_id) then
  if new.status='running' then raise exception 'Declared emergency: suspended fixture';end if;
  new.status:='blocked';new.last_code:='declared_emergency';
 end if;return new;
end $$;
create trigger regular_emergency_job_guard before insert or update on private.regular_v2_jobs for each row execute function private.regular_emergency_job_guard_v1();
-- Official pin/proposal/acceptance paths must not be able to bypass the scheduler.
create function private.regular_emergency_sport_guard_v1() returns trigger language plpgsql security invoker set search_path='' as $$
declare fixture uuid;
begin
 if new.fixture_id::text !~ '^[a-f0-9-]{36}$' then return new;end if;
 fixture:=new.fixture_id::text::uuid;
 if exists(select 1 from private.official_fixture_metadata m join private.season_management_plans p on p.id=m.competition_id where m.fixture_id=fixture) and private.regular_emergency_held_v1(fixture) then raise exception 'Declared emergency: suspended fixture';end if;
 return new;
end $$;
create trigger emergency_condition_guard before insert on private.official_v2_condition_pins for each row execute function private.regular_emergency_sport_guard_v1();
create trigger emergency_proposal_guard before insert on private.competition_operation_proposals_candidate for each row execute function private.regular_emergency_sport_guard_v1();
create trigger emergency_acceptance_guard before insert on public.official_result_dispositions for each row execute function private.regular_emergency_sport_guard_v1();
revoke all on function private.regular_emergency_held_v1(uuid),private.regular_emergency_job_guard_v1(),private.regular_emergency_sport_guard_v1(),public.regular_emergency_hold_v1(uuid,uuid,uuid,boolean,text) from public,anon,authenticated;
grant execute on function private.regular_emergency_held_v1(uuid),private.regular_emergency_job_guard_v1(),private.regular_emergency_sport_guard_v1(),public.regular_emergency_hold_v1(uuid,uuid,uuid,boolean,text) to service_role;
create or replace function public.regular_v2_status_v1(p_actor uuid) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_agg(jsonb_build_object('planId',c.plan_id,'month',p.season_month,'enabled',c.enabled,'paused',c.paused,'busy',coalesce(c.lease_until>private.regular_v2_now_v1(),false),'completedAt',c.completed_at,'jobs',coalesce((select jsonb_agg(jsonb_build_object('id',j.id,'fixtureId',j.fixture_id,'phase',j.phase,'stage',j.stage_id,'round',j.round_number,'home',f.match_input->'teams'->0->>'name','away',f.match_input->'teams'->1->>'name','dueAt',j.due_at,'kickoffAt',j.kickoff_at,'status',j.status,'attempts',j.attempts,'code',j.last_code,'emergencyHeld',private.regular_emergency_held_v1(j.fixture_id)) order by j.due_at,j.fixture_id,j.phase) from private.regular_v2_jobs j join public.competition_fixtures f on f.id=j.fixture_id where j.plan_id=c.plan_id),'[]')) order by p.season_month desc) from private.regular_v2_control c join private.season_management_plans p on p.id=c.plan_id),'[]');
end $$;
create or replace function public.retry_regular_v2_v1(p_actor uuid,p_plan uuid,p_job uuid,p_reason text) returns jsonb language plpgsql security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 if coalesce(length(trim(p_reason)),0) not between 10 and 1000 then raise exception 'Specific retry reason required';end if;
 perform 1 from private.regular_v2_control where plan_id=p_plan and enabled for update;
 if not found then raise exception 'Enabled regular-season runner required';end if;
 if exists(select 1 from private.regular_v2_jobs where id=p_job and plan_id=p_plan and private.regular_emergency_held_v1(fixture_id)) then raise exception 'Declared emergency: suspended fixture';end if;
 update private.regular_v2_jobs set status='queued',next_attempt_at=private.regular_v2_now_v1(),max_attempts=attempts+3,last_code='manual_retry',updated_at=private.regular_v2_now_v1()
 where id=p_job and plan_id=p_plan and status in ('failed','blocked','retry');
 if not found then raise exception 'Only a retained failed, blocked or retry job may be retried';end if;
 insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail) values(p_plan,p_job,p_actor,'manual-retry',jsonb_build_object('reason',p_reason));
 return jsonb_build_object('queued',true);
end $$;
