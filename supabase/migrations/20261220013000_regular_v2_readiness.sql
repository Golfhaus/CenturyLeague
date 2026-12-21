-- Automatic recovery is limited to a retained match whose discipline blocker was
-- recorded by the runner. The sporting journal, pins and normal kickoff gates remain authoritative.
create function private.regular_v2_journal_readiness_v1(p_fixture uuid,p_as_of timestamptz default 'infinity') returns jsonb
language sql stable security invoker set search_path='' as $$
 with target as (
  select m.stream_id,m.match_date,m.replaces_result_id,f.match_input,c.competition_category,
   i.match_input->'availability' pinned
  from private.official_fixture_metadata m join public.competition_fixtures f on f.id=m.fixture_id
  join public.competitions c on c.id=m.competition_id
  left join private.official_fixture_inputs i on i.fixture_id=m.fixture_id where m.fixture_id=p_fixture
 ), events as materialized (
  select e.id,e.revision,e.payload->'operation' op,e.payload->'accepted' a
  from private.competition_operation_events_candidate e join target t on e.stream_id=t.stream_id where e.created_at<=p_as_of
 ), results as materialized (
  select e.*, (a->>'sequence')::int seq, a->>'matchDate' match_day, a->'playerIds' player_ids,
   (select v.revision from events v where v.op->>'type'='correct' and v.op->>'resultId'=e.id::text order by v.revision desc limit 1) void_revision,
   (select v.id from events v where v.op->>'type'='correct' and v.op->>'resultId'=e.id::text order by v.revision desc limit 1) void_id
  from events e where op->>'type'='accept' and a is not null
 ), boundary as (
  select coalesce((select seq from results r where r.id=t.replaces_result_id),2147483647) before_seq from target t
 ), active as materialized (select r.* from results r cross join boundary b where r.void_revision is null and r.seq<b.before_seq),
 roster as materialized (
  select t1.ord side,p.ord pos,p.player->>'id' player_id,p.player->>'name' player_name
  from target t cross join lateral jsonb_array_elements(t.match_input->'teams') with ordinality t1(team,ord)
  cross join lateral jsonb_array_elements(t1.team->'players') with ordinality p(player,ord)
 ), cases as (
  select d->>'id' case_id, d->>'playerId' player_id, d->>'reason' reason, r.id result_id
  from active r cross join lateral jsonb_array_elements(r.a->'discipline') d
 ), pending as (
  select c.case_id,c.player_id,c.reason,c.result_id,p.player_name
  from cases c join roster p on p.player_id=c.player_id
  where not exists(select 1 from events e where e.op->>'type'='discipline' and e.op->>'caseId'=c.case_id)
 ), correction_reviews as (
  select c.id::text||':'||r.id::text review_id,r.id result_id,c.id correction_id
  from events c join results s on s.id::text=c.op->>'resultId' join results r on r.seq>s.seq
  where c.op->>'type'='correct' and r.revision<c.revision and (r.void_revision is null or r.void_revision>c.revision)
   and r.match_day>=s.match_day and r.player_ids ?| array(select jsonb_array_elements_text(s.player_ids))
 ), replacement_reviews as (
  select n.id::text||':'||r.id::text review_id,r.id result_id
  from results n join results s on s.id::text=n.a->>'replaces'
  join results r on r.seq>s.seq and r.revision<n.revision
  where (r.void_revision is null or r.void_revision>n.revision) and r.match_day>=s.match_day
   and r.player_ids ?| array(select jsonb_array_elements_text(n.player_ids))
   and not exists(select 1 from correction_reviews cr where cr.result_id=r.id and cr.correction_id=coalesce(s.void_id,n.id))
   and not exists(select 1 from results n0 join results s0 on s0.id::text=n0.a->>'replaces'
    where n0.revision<n.revision and coalesce(s0.void_id,n0.id)=coalesce(s.void_id,n.id)
    and r.seq>s0.seq and r.revision<n0.revision and (r.void_revision is null or r.void_revision>n0.revision)
    and r.match_day>=s0.match_day and r.player_ids ?| array(select jsonb_array_elements_text(n0.player_ids)))
 ), reviews as (
  select review_id from (select review_id,result_id from correction_reviews union all select review_id,result_id from replacement_reviews) v
  join active r on r.id=v.result_id
  where r.player_ids ?| array(select player_id from roster)
   and not exists(select 1 from events e where e.op->>'type'='resolve-review' and e.op->>'reviewId'=v.review_id)
 ), bans as (
  select c.player_id,e.id::text ban_id
  from cases c join events e on e.op->>'type'='discipline' and e.op->>'caseId'=c.case_id
  cross join boundary b where e.revision<b.before_seq and (e.op->>'matches')::int >
    (select count(*) from active r where r.seq>e.revision and r.a->'suspensionService' ? e.id::text)
 ), injuries as (
  select i->>'playerId' player_id,i->>'id' injury_id from active r
  cross join lateral jsonb_array_elements(r.a->'injuries') i cross join target t
  where (i->>'startsOn')::date<=t.match_date and (i->>'recoveredOn')::date>t.match_date
 ), availability as (
  select p.*,coalesce((select jsonb_agg(i.injury_id order by i.injury_id) from injuries i where i.player_id=p.player_id),'[]') injury_ids,
   coalesce((select jsonb_agg(b.ban_id order by b.ban_id) from bans b where b.player_id=p.player_id),'[]') suspension_ids
  from roster p
 ), eligibility as (
  select a.*, injury_ids='[]'::jsonb and suspension_ids='[]'::jsonb eligible from availability a
 ), snapshot as (
  select jsonb_build_object('version','century-availability-v1-candidate','category',t.competition_category,'matchDate',t.match_date,
   'players',(select jsonb_agg(jsonb_build_object('playerId',player_id,'eligible',eligible,'injuryIds',injury_ids,'suspensionIds',suspension_ids) order by side,pos) from eligibility))
   || case when t.replaces_result_id is null then '{}'::jsonb else jsonb_build_object('replacesResultId',t.replaces_result_id) end value from target t
 )
 select jsonb_build_object(
  'cases',coalesce((select jsonb_agg(jsonb_build_object('id',case_id,'name',player_name,'reason',reason) order by case_id) from pending),'[]'),
  'reviews',coalesce((select jsonb_agg(review_id order by review_id) from reviews),'[]'),
  'eligibleCounts',coalesce((select jsonb_agg(n order by side) from (select side,count(*) filter(where eligible) n from eligibility group by side) q),'[]'),
  'eligibilityChanged',t.pinned is not null and t.pinned is distinct from s.value,
  'closed',coalesce((select e.op->>'type'='close' from events e where e.op->>'competitionId'=(select competition_id::text from private.official_fixture_metadata where fixture_id=p_fixture) and e.op->>'type' in ('close','reopen') order by e.revision desc limit 1),false))
 from target t cross join snapshot s
$$;

-- The same read-only preflight is used for notification and conservative recovery.
-- Weather-provider and compute failures can only be reported once observed, not predicted.
create function private.regular_v2_preflight_v1(p_fixture uuid) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare m private.official_fixture_metadata; c private.regular_v2_control; j private.regular_v2_jobs; w private.regular_v2_jobs;
 s jsonb; journal jsonb; blockers text[]:='{}'; cases jsonb; counts jsonb;
begin
 select * into m from private.official_fixture_metadata where fixture_id=p_fixture;
 select * into c from private.regular_v2_control where plan_id=m.competition_id;
 select * into j from private.regular_v2_jobs where fixture_id=p_fixture and phase='match';
 select * into w from private.regular_v2_jobs where fixture_id=p_fixture and phase='weather';
 s:=private.v2_slot_v1(p_fixture);
 if s is null or not exists(select 1 from public.competitions co where co.id=m.competition_id and co.definition->>'engineSourceSHA256'='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7') then blockers:=array_append(blockers,'Fixture or engine identity requires review');end if;
 if j.id is null or w.id is null then blockers:=array_append(blockers,'Scheduled runner job missing');end if;
 if not coalesce(c.enabled,false) or c.paused then blockers:=array_append(blockers,'Match runner disabled or paused');end if;
 if not exists(select 1 from public.competitions where id=m.competition_id and status='active') then blockers:=array_append(blockers,'Competition not active');end if;
 if not exists(select 1 from private.season_management_plans p join private.official_v2_release g on g.pool_key=p.player_pool_key where p.id=m.competition_id and g.enabled and p.plan->'engineTarget'->>'sourceSHA256'=g.engine_source) then blockers:=array_append(blockers,'Official engine release not enabled');end if;
 if private.regular_emergency_held_v1(p_fixture) then blockers:=array_append(blockers,'Declared emergency hold');end if;
 if (s->>'conditional')::boolean and private.v2_series_state_v1(m.competition_id)<>'split' then blockers:=array_append(blockers,'Championship series requires review');end if;
 if exists(select 1 from private.official_fixture_metadata where source_fixture_id=p_fixture) or exists(select 1 from public.official_result_dispositions where fixture_id=p_fixture and voided_by is not null) then blockers:=array_append(blockers,'Voided or superseded fixture');end if;
 if m.replaces_result_id is null and exists(select 1 from private.official_fixture_metadata old cross join lateral private.v2_slot_v1(old.fixture_id) x
  where old.competition_id=m.competition_id and private.v2_root_v1(old.fixture_id)<>private.v2_root_v1(p_fixture)
  and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=old.fixture_id)
  and (x->>'startsAt')::timestamptz<(s->>'startsAt')::timestamptz
  and (x->>'homeTeamId' in (s->>'homeTeamId',s->>'awayTeamId') or x->>'awayTeamId' in (s->>'homeTeamId',s->>'awayTeamId'))
  and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=old.fixture_id and d.voided_by is null))
 then blockers:=array_append(blockers,'Earlier match for a participating club remains unaccepted');end if;
 journal:=private.regular_v2_journal_readiness_v1(p_fixture);
 if journal is null then return jsonb_build_object('blockers',jsonb_build_array('Readiness could not be verified'),'cases','[]'::jsonb);end if;
 cases:=journal->'cases';counts:=journal->'eligibleCounts';
 if jsonb_array_length(cases)>0 then blockers:=array_append(blockers,'Disciplinary review required: '||(select string_agg(distinct case coalesce(x->>'name','') when '' then 'unnamed player' else x->>'name' end,', ' order by case coalesce(x->>'name','') when '' then 'unnamed player' else x->>'name' end) from jsonb_array_elements(cases) x));end if;
 if jsonb_array_length(journal->'reviews')>0 then blockers:=array_append(blockers,'Affected match correction review required');end if;
 if (journal->>'closed')::boolean then blockers:=array_append(blockers,'Competition journal closed');end if;
 if jsonb_array_length(counts)<>2 or exists(select 1 from jsonb_array_elements_text(counts) n where n::int<15) then blockers:=array_append(blockers,'Fewer than 15 eligible players on a participating team');end if;
 if (journal->>'eligibilityChanged')::boolean then blockers:=array_append(blockers,'Saved match eligibility changed; audited recovery required');end if;
 if not exists(select 1 from private.official_v2_weather_pins where fixture_id=p_fixture)
  and (w.status in ('failed','blocked','retry') or j.kickoff_at<=private.regular_v2_now_v1()) then blockers:=array_append(blockers,'Weather preparation incomplete' || coalesce(' ('||w.last_code||')',''));end if;
 if j.status in ('failed','blocked','retry') and j.last_code is distinct from 'commissioner_review' then blockers:=array_append(blockers,'Match execution '||j.status||coalesce(' ('||j.last_code||')',''));end if;
 return jsonb_build_object('blockers',to_jsonb(blockers),'cases',cases,'reviews',journal->'reviews','eligibleCounts',counts);
exception when others then
 -- A diagnostic failure must never permit execution or hide the Inbox's other notices.
 return jsonb_build_object('blockers',jsonb_build_array('Readiness could not be verified; technical attention required'),'cases','[]'::jsonb);
end $$;

-- Record exactly which reviews were outstanding during this attempt. If the
-- decision raced the block receipt, recover the cases at the claim timestamp.
create function private.regular_v2_capture_discipline_block_v1() returns trigger
language plpgsql security invoker set search_path='' as $$
declare cases jsonb; claimed timestamptz; claim_cases jsonb;
begin
 if new.phase<>'match' or new.status<>'blocked' or new.last_code is distinct from 'commissioner_review' or old.status<>'running' then return new;end if;
 select created_at into claimed from private.regular_v2_audit where job_id=new.id and action='claimed' and (detail->>'attempt')::int=new.attempts order by created_at desc limit 1;
 cases:=private.regular_v2_journal_readiness_v1(new.fixture_id)->'cases';
 if claimed is not null then
  claim_cases:=private.regular_v2_journal_readiness_v1(new.fixture_id,claimed)->'cases';
  cases:=(select coalesce(jsonb_agg(x order by x->>'id'),'[]') from (select distinct on (x->>'id') x from jsonb_array_elements(coalesce(cases,'[]')||coalesce(claim_cases,'[]')) x order by x->>'id') u);
 end if;
 if jsonb_array_length(cases)>0 then
  insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail)
  select new.plan_id,new.id,c.actor_id,'discipline-blocked',jsonb_build_object('attempt',new.attempts,'cases',cases) from private.regular_v2_control c where c.plan_id=new.plan_id;
 end if;
 return new;
exception when others then
 -- Preserve the original blocked result even if the supplemental diagnostic fails.
 return new;
end $$;
create trigger regular_v2_capture_discipline_block after update on private.regular_v2_jobs for each row execute function private.regular_v2_capture_discipline_block_v1();

create function private.regular_v2_requeue_discipline_v1(p_plan uuid) returns void
language plpgsql security invoker set search_path='' as $$
declare c private.regular_v2_control; j private.regular_v2_jobs; recorded jsonb; ready jsonb; now_at timestamptz:=private.regular_v2_now_v1();
begin
 select * into c from private.regular_v2_control where plan_id=p_plan for update;
 if not found or not c.enabled or c.paused or c.active_job is not null then return;end if;
 for j in select * from private.regular_v2_jobs where plan_id=p_plan and phase='match' and status='blocked' and last_code='commissioner_review' order by due_at,fixture_id for update loop
  select detail->'cases' into recorded from private.regular_v2_audit where job_id=j.id and action='discipline-blocked' and (detail->>'attempt')::int=j.attempts order by created_at desc limit 1;
  if recorded is null or jsonb_array_length(recorded)=0 then continue;end if;
  -- Require a specific actual disposition for every observed case. A voided
  -- result, unrelated decision or generic review clearance is not sufficient.
  if exists(select 1 from jsonb_array_elements(recorded) x where not exists(select 1 from private.competition_operation_events_candidate e where e.stream_id=c.stream_id and e.payload->'operation'->>'type'='discipline' and e.payload->'operation'->>'caseId'=x->>'id')) then continue;end if;
  ready:=private.regular_v2_preflight_v1(j.fixture_id);
  if ready->'blockers' is distinct from '[]'::jsonb or not exists(select 1 from private.official_v2_weather_pins where fixture_id=j.fixture_id) then continue;end if;
  update private.regular_v2_jobs set status='queued',last_code='discipline_cleared',next_attempt_at=greatest(due_at,now_at),
   max_attempts=greatest(max_attempts,attempts+3),updated_at=now_at where id=j.id and status='blocked' and last_code='commissioner_review';
  if found then insert into private.regular_v2_audit(plan_id,job_id,actor_id,action,detail)
   values(p_plan,j.id,c.actor_id,'discipline-auto-requeue',jsonb_build_object('attempt',j.attempts,'cases',recorded));end if;
 end loop;
end $$;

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

 perform private.regular_v2_requeue_discipline_v1(p_plan);

 if series in ('sweep','split') and not exists(select 1 from private.season_management_plans p cross join lateral jsonb_array_elements(p.plan->'slots') x
 where p.id=p_plan and (not (x.value->>'conditional')::boolean or series='split')
 and not exists(select 1 from public.official_result_dispositions d where private.v2_root_v1(d.fixture_id)=(x.value->>'id')::uuid and d.voided_by is null))
 and not exists(select 1 from private.regular_v2_jobs j where j.plan_id=p_plan and j.last_code='series_review') then
 update private.regular_v2_control set completed_at=coalesce(completed_at,private.regular_v2_now_v1()) where plan_id=p_plan;
 else update private.regular_v2_control set completed_at=null where plan_id=p_plan and completed_at is not null;end if;
end $$;

-- Readiness begins at the scheduled weather preparation boundary even if the
-- runner itself is paused or unable to start. Notices clear when the cause clears.
alter function private.commissioner_notices_v1() rename to commissioner_notices_before_preflight_v1;
create function private.commissioner_notices_v1() returns table(id text,urgency text,kind text,occurred_at timestamptz,title text,detail jsonb)
language sql stable security invoker set search_path='' as $$
 with due as materialized (
  select m.fixture_id,m.competition_id plan_id,j.status,
   (s.slot->>'startsAt')::timestamptz kickoff_at,
   (s.slot->>'startsAt')::timestamptz-interval '30 minutes' weather_due,f.match_input
  from private.official_fixture_metadata m
  join public.competition_fixtures f on f.id=m.fixture_id
  join public.competitions c on c.id=m.competition_id and c.status='active'
  join private.regular_v2_control ctrl on ctrl.plan_id=m.competition_id
  left join private.regular_v2_jobs j on j.fixture_id=m.fixture_id and j.phase='match'
  cross join lateral (select private.v2_slot_v1(m.fixture_id) slot) s
  where coalesce(j.status,'missing') not in ('accepted','superseded')
  and (s.slot->>'startsAt')::timestamptz-interval '30 minutes'<=private.regular_v2_now_v1()
  and not ((s.slot->>'conditional')::boolean and private.v2_series_state_v1(m.competition_id)='sweep')
  and not exists(select 1 from private.official_fixture_metadata child where child.source_fixture_id=m.fixture_id)
  and not exists(select 1 from public.official_result_dispositions d where d.fixture_id=m.fixture_id and d.voided_by is null)
 ), readiness as materialized (
  select d.*,private.regular_v2_preflight_v1(fixture_id) ready from due d
 ), actionable as (
  select r.*,case when ready->'blockers'='[]' and status='blocked' then
   jsonb_build_array('Match remains blocked pending retry or commissioner recovery') else ready->'blockers' end reasons from readiness r
 )
 select * from private.commissioner_notices_before_preflight_v1()
 union all
 select 'preflight:'||j.fixture_id::text||':'||encode(sha256(convert_to(j.reasons::text||(j.ready->'cases')::text,'UTF8')),'hex'),
 'urgent','execution',j.weather_due,'Match readiness — action required',
 jsonb_build_object('planId',j.plan_id,'fixtureId',j.fixture_id,'teams',jsonb_build_array(j.match_input#>>'{teams,0,name}',j.match_input#>>'{teams,1,name}'),
 'code','preflight','status',(select string_agg(b,'; ' order by ord) from jsonb_array_elements_text(j.reasons) with ordinality x(b,ord)),
 'kickoffAt',j.kickoff_at,'cases',j.ready->'cases','eligibleCounts',j.ready->'eligibleCounts')
 from actionable j where jsonb_array_length(j.reasons)>0
$$;
revoke all on function private.regular_v2_journal_readiness_v1(uuid,timestamptz),private.regular_v2_preflight_v1(uuid),
 private.regular_v2_capture_discipline_block_v1(),private.regular_v2_requeue_discipline_v1(uuid),private.commissioner_notices_v1() from public,anon,authenticated,service_role;
grant execute on function private.regular_v2_journal_readiness_v1(uuid,timestamptz),private.regular_v2_preflight_v1(uuid),
 private.regular_v2_capture_discipline_block_v1(),private.regular_v2_requeue_discipline_v1(uuid),private.commissioner_notices_v1() to service_role;
