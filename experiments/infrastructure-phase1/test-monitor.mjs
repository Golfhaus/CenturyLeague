// Disposable PGlite database only. Run from this directory with the repository's locked dependencies.
import {PGlite} from '@electric-sql/pglite';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
const read=name=>readFile(new URL(name,import.meta.url),'utf8');
const [per,agg,inventory,baseline]=await Promise.all(['monitor-per-match.sql','monitor.sql','monitor-inventory.sql','baseline-audits.sql'].map(read));
const db=new PGlite();
const rows=async query=>(await db.query(query)).rows;
const state=async()=> (await rows(per))[0]?.evidence_state;
try{
await db.exec(`
create schema private;
create table public.official_result_dispositions(fixture_id text,stream_id text,accepted_event_id text,voided_by text);
create table public.match_results(fixture_id text,proposal_id text,accepted_at timestamptz,accepted_by text);
create table public.match_proposals(id text,fixture_id text,result jsonb,result_sha256 text,generated_by text);
create table public.competition_fixtures(id text,competition_id text);
create table public.competitions(id text,classification text);
create table private.official_fixture_metadata(fixture_id text,stream_id text,competition_id text);
create table private.official_competition_bindings(competition_id text,stream_id text);
create table private.competition_operation_streams_candidate(id text,purpose text);
create table private.competition_operation_proposals_candidate(id text,stream_id text,fixture_id text,result jsonb,result_sha256 text,generated_by text);
create table private.competition_operation_events_candidate(id text,stream_id text,source_proposal_id text,actor_id text,payload jsonb);
create table private.official_fixture_inputs(fixture_id text,match_input jsonb,input_sha256 text);
create table private.official_v2_weather_pins(payload text);
create table private.official_v2_condition_pins(payload text);
create table private.v2_discipline_tariff_receipts(decision jsonb);
create table private.v2_weather_weekly_profiles_v1(sample_hours int);
create table private.v2_weather_weekly_release_v1(enabled boolean);
insert into public.official_result_dispositions values('f','s','e',null);
insert into public.match_results values('f','p',now(),'a');
insert into public.competitions values('c','competitive');
insert into public.competition_fixtures values('f','c');
insert into private.official_fixture_metadata values('f','s','c');
insert into private.official_competition_bindings values('c','s');
insert into private.competition_operation_streams_candidate values('s','official');
insert into private.competition_operation_proposals_candidate select 'p','s','f',r,encode(sha256(convert_to(r::text,'UTF8')),'hex'),'a' from (values ('{"id":"f","status":"complete","engineVersion":"future","events":[{"type":"score"}],"input":{"teams":[{"id":1,"name":"A"},{"id":2,"name":"B"}]},"scores":[100,99],"winner":0}'::jsonb)) v(r);
insert into private.official_fixture_inputs select 'f',result->'input',encode(sha256(convert_to((result->'input')::text,'UTF8')),'hex') from private.competition_operation_proposals_candidate;
insert into public.match_proposals select id,fixture_id,result,result_sha256,generated_by from private.competition_operation_proposals_candidate;
insert into private.competition_operation_events_candidate select 'e','s','p','a',jsonb_build_object('accepted',jsonb_build_object('fixtureId','f','competitionId','c','proposalId','p','resultSHA256',result_sha256)) from public.match_proposals;
`);
assert.equal(await state(),'full_mirror');
assert.ok((await rows(per))[0].duplicate_stored_bytes>0);
await db.exec("update public.match_proposals set result=(result-'events'-'id'-'status'-'engineVersion')||jsonb_build_object('storage','official-reference-v1')");
assert.equal(await state(),'reference');
const summary=(await rows(agg))[0];
assert.equal(summary.weather_hours_present,false);
assert.equal(summary.weather_hours_bytes,null);
assert.equal(summary.engines[0].verified_references,1);
assert.equal(summary.engines[0].duplicate_stored_bytes,0);
assert.equal(summary.engines[0].total_events,1);
assert.equal((await rows(inventory))[0].engine,'future');
await db.exec(baseline);
for(const [fault,expected] of [
 ["update public.match_proposals set result=result-'scores'",'invalid_public'],
 ["update private.competition_operation_proposals_candidate set result=result-'winner'",'invalid_ledger'],
 ["update private.competition_operation_proposals_candidate set stream_id='other'",'missing_journal'],
 ["delete from private.official_fixture_inputs",'invalid_input'],
 ["delete from private.competition_operation_events_candidate",'invalid_acceptance'],
 ["delete from public.match_results",'missing_registration'],
 ["delete from private.official_competition_bindings",'invalid_scope'],
 ["update public.official_result_dispositions set voided_by='v'",undefined]
]){
 await db.exec('begin;'+fault);
 assert.equal(await state(),expected);
 if(expected) assert.equal((await rows(agg))[0].engines[0].integrity_errors,1);
 await db.exec('rollback');
}
console.log('PASS: legacy mirror, compact reference, missing hourly archive, new engine, seven integrity faults and void exclusion');
}finally{await db.close()}
