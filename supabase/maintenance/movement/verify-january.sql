-- Read only. No secret values.
select c.month_at,c.opening_tuesday,c.plan_id,w.enabled policy_enabled,m.enabled enrolled,
 g.ordinary_enabled,sc.opening,sc.first_day,r.enabled runner_enabled,
 private.movement_runner_ready_v2(c.plan_id) runner_credential_ready,
 (select enabled from private.population_calendar_dispatch where singleton) dispatcher_enabled,
 (select count(*) from private.movement_rounds_v2 d where d.plan_id=c.plan_id) rounds,
 (select max(day) from private.movement_rounds_v2 d where d.plan_id=c.plan_id) latest,
 exists(select 1 from private.population_calendar_receipts pr where pr.player_database_key=c.pool_key and pr.assessment_month=c.month_at) checkpoint_complete,
 exists(select 1 from private.season_transition_registrations sr where sr.plan_id=c.plan_id) registered
from private.world_approved_calendar_v1 c
join private.world_progression_policies_v1 w using(league_key,pool_key,policy_id,policy_version)
join private.season_transition_release_gate g using(pool_key)
left join private.movement_plans_v2 m on m.plan_id=c.plan_id
left join private.movement_scope_v2() sc on sc.plan=c.plan_id
left join private.world_runner_release_v1 r on r.plan_id=c.plan_id
where c.month_at=date '2027-01-01' and c.pool_key='century-men';
