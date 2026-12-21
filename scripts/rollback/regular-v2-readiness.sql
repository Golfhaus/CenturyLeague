-- Immediate rollback only, before any subsequent wrapper migration. Execute atomically.
-- Preserve all accepted results, job identities, weather evidence, and audit history.
create or replace function private.refresh_regular_v2_jobs_v1(p_plan uuid) returns void language plpgsql security invoker set search_path='' as $$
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

drop trigger regular_v2_capture_discipline_block on private.regular_v2_jobs;
drop function private.commissioner_notices_v1();
alter function private.commissioner_notices_before_preflight_v1() rename to commissioner_notices_v1;
drop function private.regular_v2_requeue_discipline_v1(uuid);
drop function private.regular_v2_capture_discipline_block_v1();
drop function private.regular_v2_preflight_v1(uuid);
drop function private.regular_v2_journal_readiness_v1(uuid,timestamptz);
