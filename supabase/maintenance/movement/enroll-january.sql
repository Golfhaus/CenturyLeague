-- Run in a single transaction. Existing policy, January calendar and release approvals required.
do $enroll$
declare pid uuid; sc record;
begin
 select c.plan_id into strict pid from private.world_approved_calendar_v1 c
 where c.month_at=date '2027-01-01' and c.pool_key='century-men'
 and c.league_key='century-league-men' and c.opening_tuesday=date '2027-01-05';
 perform pg_advisory_xact_lock(hashtext('movement-v2'),hashtext(pid::text));
 if not private.movement_runner_ready_v2(pid) then raise exception 'January runner authorization or credential unavailable';end if;
 if exists(select 1 from private.season_transition_rehearsals where plan_id=pid)
 or exists(select 1 from private.movement_rounds_v2 where plan_id=pid)
 or exists(select 1 from private.movement_plans_v2 where plan_id<>pid and enabled)
 or exists(select 1 from private.world_progression_policies_v1 where pool_key='century-men' and enabled and league_key<>'century-league-men')
 then raise exception 'Conflicting enrollment or existing evidence. Reconcile first.';end if;
 insert into private.movement_plans_v2 values(pid,true) on conflict(plan_id) do update set enabled=true;
 update private.season_transition_release_gate set ordinary_enabled=true where pool_key='century-men' and enabled;
 select * into strict sc from private.movement_scope_v2() where plan=pid;
 if sc.opening is null or sc.opening>=sc.first_day or sc.opening>sc.month_at then raise exception 'Review calendar overlap';end if;
 perform public.season_transition_source_v1(sc.actor,pid);
end $enroll$;
