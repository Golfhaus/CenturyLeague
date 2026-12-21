-- Read only. Compare the identity, acceptance, journal and exhibition digests
-- at a quiet boundary before/after. Public bytes count live JSONB only.
with official as (
 select p.*,f.competition_id from public.match_proposals p
 join public.competition_fixtures f on f.id=p.fixture_id
 join public.competitions c on c.id=f.competition_id where c.classification='competitive'
), journal as (
 select j.* from private.competition_operation_proposals_candidate j
 join private.competition_operation_streams_candidate s on s.id=j.stream_id where s.purpose='official'
), inventory as materialized (
 select p.id,p.fixture_id,p.result_sha256,p.generated_by,p.created_at,
  a.accepted_at,a.accepted_by,d.stream_id,d.accepted_event_id,d.voided_by,
  j.id journal_id, j.result_sha256 journal_hash, e.event_sha256, i.input_sha256,
  pg_column_size(p.result) public_bytes,
  case when p.result::text=j.result::text then 'full'
   when p.result=jsonb_build_object('storage','official-reference-v1','scores',j.result->'scores','winner',j.result->'winner',
    'input',jsonb_build_object('teams',jsonb_build_array(
    jsonb_build_object('id',j.result#>'{input,teams,0,id}','name',j.result#>'{input,teams,0,name}'),
    jsonb_build_object('id',j.result#>'{input,teams,1,id}','name',j.result#>'{input,teams,1,name}'))))
   then 'reference' else 'invalid' end storage,
  (j.result_sha256=p.result_sha256 and j.generated_by=p.generated_by and a.accepted_by=e.actor_id
   and j.result_sha256=encode(sha256(convert_to(j.result::text,'UTF8')),'hex')
   and j.result->>'id'=j.fixture_id and j.result->>'status'='complete'
   and j.result->'input'=i.match_input and i.input_sha256=encode(sha256(convert_to(i.match_input::text,'UTF8')),'hex')
   and e.payload#>>'{accepted,proposalId}'=p.id::text and e.payload#>>'{accepted,fixtureId}'=j.fixture_id
   and e.payload#>>'{accepted,competitionId}'=m.competition_id::text
   and e.payload#>>'{accepted,resultSHA256}'=j.result_sha256) verified
 from official p full join journal j on j.id=p.id and j.fixture_id=p.fixture_id::text
 left join private.official_fixture_metadata m on m.fixture_id=p.fixture_id and m.stream_id=j.stream_id and m.competition_id=p.competition_id
 left join private.official_fixture_inputs i on i.fixture_id=m.fixture_id
 left join public.match_results a on a.fixture_id=m.fixture_id and a.proposal_id=p.id
 left join public.official_result_dispositions d on d.fixture_id=a.fixture_id and d.stream_id=m.stream_id
 left join private.competition_operation_events_candidate e on e.stream_id=d.stream_id and e.id=d.accepted_event_id and e.source_proposal_id=p.id
), exhibitions as (
 select p.id,p.fixture_id,p.result_sha256,encode(sha256(convert_to(p.result::text,'UTF8')),'hex') actual
 from public.match_proposals p join public.competition_fixtures f on f.id=p.fixture_id
 join public.competitions c on c.id=f.competition_id where c.classification='exhibition'
)
select count(*) official,count(*) filter(where storage='full') full_rows,
 count(*) filter(where storage='reference') reference_rows,
 count(*) filter(where verified is not true or storage='invalid') failures,
 count(*) filter(where voided_by is not null) voided,sum(public_bytes) live_public_bytes,
 encode(sha256(convert_to(string_agg((to_jsonb(v)-'storage'-'public_bytes')::text,',' order by id),'UTF8')),'hex') official_manifest,
 (select count(*) from exhibitions) exhibitions,
 (select count(*) from exhibitions where actual<>result_sha256) exhibition_errors,
 (select encode(sha256(convert_to(string_agg(to_jsonb(x)::text,',' order by id),'UTF8')),'hex') from exhibitions x) exhibition_manifest,
 (select count(*) from private.regular_v2_control where active_job is not null)
 +(select count(*) from private.scheduled_official_control where active_job is not null) active_jobs,
 pg_total_relation_size('public.match_proposals') allocated_bytes
from inventory v;
