-- Registry UI modernization Phase 2A; changes notification projection, not sporting authority.
create or replace function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security invoker set search_path='' as $$
 with accepted as (
  select p.id plan_id,f.id fixture_id,m.match_date,d.stream_id,d.accepted_event_id,e.created_at,e.payload->'accepted' a,
   f.match_input->'teams'->0->>'name' home,f.match_input->'teams'->1->>'name' away
  from public.official_result_dispositions d join public.competition_fixtures f on f.id=d.fixture_id
  join private.official_fixture_metadata m on m.fixture_id=f.id
  join private.season_management_plans p on p.id=f.competition_id
  join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id
  where d.voided_by is null
 ), day_rows as (
  select a.plan_id,a.match_date,max(a.created_at) happened,
   jsonb_agg(jsonb_build_object('id',a.accepted_event_id,'fixtureId',a.fixture_id,'teams',jsonb_build_array(a.home,a.away),'scores',a.a->'scores',
    'automaticDiscipline',coalesce((select jsonb_agg(t.decision order by t.case_id) from private.v2_discipline_tariff_receipts t where t.stream_id=a.stream_id and t.source_result_id=a.accepted_event_id and t.decision_event_id is not null),'[]'::jsonb)) order by a.fixture_id) matches
  from accepted a group by a.plan_id,a.match_date
  having not exists(select 1 from private.regular_v2_jobs j where j.plan_id=a.plan_id and j.phase='match' and (j.kickoff_at at time zone 'America/New_York')::date=a.match_date and j.status in ('queued','running','retry'))
 ), all_notices as (
 select 'matchday:'||plan_id::text||':'||match_date::text||':'||encode(sha256(convert_to(matches::text,'UTF8')),'hex') id,
 'summary'::text urgency,'matchday'::text kind,happened occurred_at,'Matchday summary — '||match_date::text title,jsonb_build_object('planId',plan_id,'date',match_date,'matches',matches) detail from day_rows
 union all
 select 'discipline:'||t.stream_id::text||':'||t.case_id,'urgent','discipline',a.created_at,'Disciplinary decision required',
 jsonb_build_object('planId',a.plan_id,'fixtureId',a.fixture_id,'caseId',t.case_id,'decision',t.decision,'teams',jsonb_build_array(a.home,a.away))
 from private.v2_discipline_tariff_receipts t join accepted a on a.stream_id=t.stream_id and a.accepted_event_id=t.source_result_id
 where t.decision_event_id is null and not exists(select 1 from private.competition_operation_events_candidate e where e.stream_id=t.stream_id and e.payload->'operation'->>'type'='discipline' and e.payload->'operation'->>'caseId'=t.case_id)
 union all
 select 'job:'||j.id::text||':'||j.max_attempts::text,'urgent',
 case when j.last_code='insufficient_eligible' then 'eligibility' else 'execution' end,j.updated_at,
 case when j.last_code='insufficient_eligible' then 'Insufficient eligible players' else 'Persistent match operation failure' end,
 jsonb_build_object('planId',j.plan_id,'fixtureId',j.fixture_id,'phase',j.phase,'code',j.last_code,'attempts',j.attempts,'teams',jsonb_build_array(f.match_input->'teams'->0->>'name',f.match_input->'teams'->1->>'name'))
 from private.regular_v2_jobs j join public.competition_fixtures f on f.id=j.fixture_id where j.status='failed'
 union all
 select 'emergency:'||e.sequence::text,'urgent','emergency',e.recorded_at,'Declared emergency — match suspended',
 jsonb_build_object('planId',e.plan_id,'fixtureId',e.root_fixture_id,'evidence',e.evidence,'teams',jsonb_build_array(f.match_input->'teams'->0->>'name',f.match_input->'teams'->1->>'name'))
 from private.regular_emergency_events_v1 e join public.competition_fixtures f on f.id=e.root_fixture_id
 where e.held and not exists(select 1 from private.regular_emergency_events_v1 later where later.root_fixture_id=e.root_fixture_id and later.sequence>e.sequence)
 union all
 select 'complete:'||c.plan_id::text||':'||c.completed_at::text,'urgent','season-complete',c.completed_at,'Season completion requires review',
 jsonb_build_object('planId',c.plan_id,'competitionId',c.plan_id,'month',p.season_month,'status','Review closure readiness and outstanding decisions')
 from private.regular_v2_control c join private.season_management_plans p on p.id=c.plan_id
 join public.competitions comp on comp.id=c.plan_id and comp.status='active'
 where c.completed_at is not null
 and exists(select 1 from private.official_fixture_metadata m where m.competition_id=comp.id)
 and not exists(select 1 from private.official_fixture_metadata m where m.competition_id=comp.id
  and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=m.fixture_id)
  and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=m.fixture_id and d.voided_by is null))
 union all
 select 'inaugural-complete:'||c.competition_id::text||':'||c.completed_at::text,'urgent','competition-complete',c.completed_at,'Inaugural competition requires certification',
 jsonb_build_object('competitionId',c.competition_id,'status','Review bracket completion and outstanding decisions')
 from private.scheduled_official_control c join public.competitions comp on comp.id=c.competition_id and comp.status='active'
 where c.completed_at is not null
 and exists(select 1 from private.official_fixture_metadata m where m.competition_id=comp.id)
 and not exists(select 1 from private.official_fixture_metadata m where m.competition_id=comp.id
  and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=m.fixture_id)
  and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=m.fixture_id and d.voided_by is null))
 union all
 select 'finalize:'||p.id::text,'urgent','season-finalization',coalesce(c.completed_at,comp.created_at),'Closed season awaits final movement',
 jsonb_build_object('planId',p.id,'competitionId',p.id,'month',p.season_month,'status','Review standings, public draws and movement finalization')
 from private.season_management_plans p join public.competitions comp on comp.id=p.id and comp.status='complete'
 left join private.regular_v2_control c on c.plan_id=p.id
 where not exists(select 1 from private.season_movement_finalizations f where f.plan_id=p.id)
 union all
 select 'movement:'||r.plan_id::text||':'||(t->>'day'),'summary','movement',r.registered_at,'Registered player movement — '||(t->>'day'),
 jsonb_build_object('planId',r.plan_id,'date',t->>'day','transactions',jsonb_agg(t order by ord))
 from private.season_transition_registrations r join private.season_transition_rehearsals s on s.plan_id=r.plan_id
 cross join lateral jsonb_array_elements(s.calculated->'transactions') with ordinality x(t,ord)
 group by r.plan_id,r.registered_at,t->>'day'
 )
 select * from all_notices
$$;

-- Keep active urgent notices in the Inbox, even after acknowledgement.
-- Acknowledgement still suppresses repeated push delivery for the same notice ID.
create or replace function public.commissioner_inbox_v1(p_actor uuid) returns jsonb language plpgsql volatile security invoker set search_path='' as $$
begin
 perform private.require_match_commissioner_v1(p_actor);
 return coalesce((select jsonb_agg(to_jsonb(n) order by (n.urgency='urgent') desc,n.occurred_at desc,n.id) from (
  select q.*, (a.notice_id is not null) acknowledged from private.commissioner_notices_v1() q
  left join private.commissioner_notice_ack_v1 a on a.actor_id=p_actor and a.notice_id=q.id
  where q.urgency='urgent' or a.notice_id is null
  order by (q.urgency='urgent') desc,q.occurred_at desc,q.id limit 200
 ) n),'[]'::jsonb);
end $$;
-- CREATE OR REPLACE retains privileges; explicitly preserve the original service-only access.
revoke all on function private.commissioner_notices_v1(),public.commissioner_inbox_v1(uuid) from public,anon,authenticated;
grant execute on function private.commissioner_notices_v1(),public.commissioner_inbox_v1(uuid) to service_role;
