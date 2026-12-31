CREATE OR REPLACE FUNCTION private.world_progression_candidates_v1(p_now timestamp with time zone)
 RETURNS TABLE(plan_id uuid, actor_id uuid, pool_key text, month_at date, ready text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
$function$
;
