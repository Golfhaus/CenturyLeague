import assert from 'node:assert/strict';
import {setTimeout as delay} from 'node:timers/promises';
import {read,connect} from './catalog.mjs';
import {align,forward,rollback,sha,one,fingerprint} from './check.mjs';
import {runRegularSeason} from './work/runner/supabase/functions/manage-matches/regular-v2-worker.ts';
import {handleOfficialAction} from './work/manual/supabase/functions/manage-matches/official-service.ts';
export {runRegularSeason,handleOfficialAction};
export {handleTransitionAction} from './work/manual/supabase/functions/manage-matches/season-transition-service.ts';
const rc='814547b8857fd48afe0016fcf8d9c95414f04c4ea92e306da8f42f4f373b5f46';
export const v2='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7';
const version='2.1.0-rc.2';
const stamp='2027-01-04T15:02:00Z';
const source=sha('synthetic movement source');
const query='select public.register_official_v2_season_v1($1,$2) result';
const payload=async(db,jan)=>one(db,`select
 encode(sha256(convert_to(p.plan::text,'UTF8')),'hex') as "planSHA256",
 encode(sha256(convert_to((h.calculated->'rosters')::text,'UTF8')),'hex') as "rosterSHA256",
 h.input_snapshot->>'movementSource' as "movementSource", s.revision, s.head_sha256 as head
 from private.season_management_plans p join private.season_transition_rehearsals h on h.plan_id=p.id
 join private.official_release_gates g on g.category=p.category
 join private.competition_operation_streams_candidate s on s.id=g.stream_id where p.id=$1`,[jan]);
export async function prepareSource(db){
 // The existing test has a monthly transition. Attach a deterministic receipt to its
 // synthetic source before the first save. Registration must still re-read it exactly.
 await db.exec(`reset role;
 alter function public.season_transition_source_v1(uuid,uuid) rename to qualification_source_before_rounds;
 create function public.season_transition_source_v1(p_actor uuid,p_plan uuid) returns jsonb language sql
 set search_path='' as $$select public.qualification_source_before_rounds(p_actor,p_plan)
 ||jsonb_build_object('movementSource','${source}'::text)$$;
 revoke all on function public.season_transition_source_v1(uuid,uuid) from public,anon,authenticated;
 grant execute on function public.season_transition_source_v1(uuid,uuid) to service_role;
 set role service_role`);
}
async function install(db,cert){
 // Only a generated fixture can be authorized. No real plan, clock override or production endpoint.
 const sql=forward.slice(forward.indexOf('CREATE FUNCTION private.rc2_release_record_v1()')).split('-- Read exactly the approved plan')[0]
   .replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION').replace('select null::jsonb',()=>'select $data$'+JSON.stringify(cert)+'$data$::jsonb');
 assert(sql.includes('disposable-only'));
 await db.exec(sql);
}
async function verify(db,jan,plan,source){
 const matches=(await db.query(`select f.id,f.match_input as i,c.definition as d
 from public.competitions c join public.competition_fixtures f on f.competition_id=c.id where c.id=$1`,[jan])).rows;
 assert.equal(matches.length,50);
 assert.equal((await one(db,"select count(*)::int n from public.competition_rosters where competition_id=$1",[jan])).n,18);
 for(const {id,i,d} of matches){
   const item=plan.slots.find(x=>x.id===id);
   assert(item&&!item.conditional);
   assert.equal(i.seed,item.seed);
   assert.deepEqual(i.teams.map(t=>t.id),[item.homeTeamId,item.awayTeamId]);
   assert.equal(d.engineVersion,source===rc?version:'2.0.0-lab');
   assert.equal(d.engineSourceSHA256,source);
   assert.equal(i.provenance.engineSourceSHA256,source);
   assert.equal(!!d.engineDecision,source===rc);
 }
}
let cert;
export async function prepare(db,jan,actor,actualPlan){
 assert.equal(process.env.CENTURY_QUALIFICATION_ALLOW_DISPOSABLE,'1');
 assert.equal(process.env.GITHUB_ACTIONS,'true');
 assert.equal((await one(db,'select current_database() d')).d,'century_qualification_ci');
 await db.exec("reset role");
 await align(db,'native');
 // Pin the clock only on the pre-existing kickoff buffer test adapter.
 await db.exec(read('fixtures/buffer.sql').replaceAll('clock_timestamp()','private.qualification_now()'));
 await db.query("select set_config('qualification.clock',$1,false)",[stamp]);
 const evidence=await payload(db,jan);
 assert.equal(evidence.movementSource,source);
 const rounds=Array.from({length:8},(_,i)=>({day:new Date(Date.UTC(2026,11,28+i)).toISOString().slice(0,10),digest:sha('test-day-'+i)}));
 await db.query('insert into private.movement_plans_v2 values ($1,true)',[jan]);
 for(const {day,digest} of rounds)await db.query("insert into private.movement_rounds_v2(plan_id,day,digest,fingerprint,event) values ($1,$2,$3,$4,jsonb_build_object('day',$2::date))",[jan,day,digest,source]);
 assert.equal((await one(db,"select count(*)::int n from private.movement_scope_v2() where plan=$1",[jan])).n,1);
 cert={...evidence,rounds,plan:jan,version,source:rc,enabled:true,approval:'disposable-only',qualification:sha(forward),until:new Date(Date.now()+3600000).toISOString()};
 const initial=await fingerprint(db);
 const protectedRows=async()=>one(db,`select
 (select md5(string_agg(t::text,'|' order by t.id)) from public.team_season_rosters t) as rosters,
 (select md5(string_agg(e::text,'|' order by e.id)) from private.competition_operation_events_candidate e) as journal,
 (select md5(string_agg(t::text,'|' order by t.fixture_id)) from public.match_results t) as results,
 (select md5(string_agg(p::text,'|' order by p.id)) from private.season_management_plans p) as plans`);
 const initialRows=await protectedRows();
 await db.exec(forward);
 await db.exec(rollback);
 assert.deepEqual(await fingerprint(db),initial);
 assert.deepEqual(await protectedRows(),initialRows);
 await db.exec(forward);
 console.log('PASS populated rollback preserves journal, rosters, plans, results, functions and permissions');
 await db.exec('set role service_role');
}
async function testFallbacks(db,jan,actor,actualPlan){
 const {rounds,revision}=cert;
 await db.exec('reset role');
 for(const [label,changes,reason] of [
   ['no approval',null,'original-plan'],
   ['expired',{until:'2000-01-01T00:00:00Z'},'no-current-approval'],
   ['plan drift',{planSHA256:sha('different')},'planning-check'],
   ['roster drift',{rosterSHA256:sha('different')},'roster-mismatch'],
   ['missing round',{rounds:rounds.slice(1)},'movement-changed'],
   ['journal drift',{revision:revision+1},'journal-changed']
 ]){
  await db.exec('begin');
  try{
   if(changes)await install(db,{...cert,...changes});
   await db.exec('set local role service_role');
   assert.equal((await one(db,query,[actor,jan])).result.added,true);
   await db.exec('reset role');
   await verify(db,jan,actualPlan,v2);
   const record=await one(db,"select detail->>'engineSelection' reason from public.competition_audit where competition_id=$1 and action='created'",[jan]);
   assert.equal(record.reason,reason);
   await install(db,cert);
   assert.equal((await one(db,query,[actor,jan])).result.added,false);
   await verify(db,jan,actualPlan,v2);
   console.log('PASS v2.0 retained for '+label+' and after late approval');
  } finally {await db.exec('rollback')}
 }
 await install(db,cert);
 await db.exec('set role service_role');
 assert.equal((await one(db,'select private.rc2_movement_matches_v1($1) ok',[jan])).ok,true);
 assert.equal((await one(db,"select has_table_privilege(current_user,'private.movement_rounds_v2','select') raw")).raw,false);
}
export async function race(db,jan,actor,actualPlan,step){
 await testFallbacks(db,jan,actor,actualPlan);
 const peer=await connect('native');
 try{
  await peer.query("set role service_role;set statement_timeout='20s'");
  await peer.query("select set_config('qualification.clock',$1,false)",[stamp]);
  await db.exec('begin');
  const rpc=await step();
  assert.equal(rpc.error,null,JSON.stringify(rpc.error));
  const first=rpc.data;
  assert.equal(first.added,true);
  const second=one(peer,query,[actor,jan]).then(r=>r.result,err=>({error:err.message}));
  let waiting=false;
  for(let i=0;i<100&&!waiting;i++){
   waiting=(await one(db,'select pg_backend_pid()=any(pg_blocking_pids($1)) waiting',[peer.processID])).waiting;
   if(!waiting)await delay(30);
  }
  assert(waiting,'Second registration must actually wait for the first transaction');
  await db.exec('commit');
  assert.deepEqual(await second,{...first,added:false});
  await db.exec('reset role');
  await verify(db,jan,actualPlan,rc);
  const receipt=await one(db,"select count(*)::int n from public.competition_audit where action='created' and competition_id=$1 and detail->>'engineSelection'='qualified'",[jan]);
  assert.equal(receipt.n,1);
  console.log('PASS simultaneous registration blocked and retried safely, one decision, 18 bindings, 50 original fixtures');
  await assert.rejects(db.exec(rollback),/Function baseline changed/);
  await db.exec('rollback');
  // Isolate the guard that protects existing bindings even under the original helper.
  await db.exec('begin');
  await db.exec(forward.slice(forward.indexOf('CREATE FUNCTION private.rc2_release_record_v1()')).split('-- Read exactly the approved plan')[0].replace('CREATE FUNCTION','CREATE OR REPLACE FUNCTION'));
  await assert.rejects(db.exec(rollback),/already bound/);
  await db.exec('rollback');
  await verify(db,jan,actualPlan,rc);
  console.log('PASS bound-season rollback refused');
  await db.exec('set role service_role');
  return {data:first,error:null};
 }catch(e){await db.exec('rollback');throw e}finally{await peer.end()}
}
export async function manual(db,adapter,actor,jan,fixtureId){
 await db.exec('begin');
 try{
  const invoke=(action,args={})=>handleOfficialAction(adapter,{id:actor,role:'commissioner'},{action,competitionId:jan,...args});
  const {id:proposalId}=await invoke('official-simulate',{fixtureId});
  const repeat=await invoke('official-simulate',{fixtureId});
  assert.deepEqual(repeat,{id:proposalId,added:false});
  const verified=await invoke('official-verify',{proposalId});
  assert(verified.replay.equivalent);
  const detail=await invoke('official-detail');
  const cmd={proposalId,commandId:crypto.randomUUID(),expectedRevision:detail.revision};
  await invoke('official-accept',cmd);
  assert.equal((await invoke('official-accept',cmd)).added,false);
  const result=await accepted(db,jan,'manual');
  assert.equal(result,verified.sha256);
  return result;
 }finally{await db.exec('rollback')}
}
export async function accepted(db,jan,route='scheduled',expectedDigest){
 await db.exec('reset role');
 const {digest,...r}=await one(db,`select p.result_sha256 as digest,p.result->>'engineVersion' as version,
 p.result->'input'->'provenance'->>'engineSourceSHA256' as pinned,
 p.result_sha256=e.payload->'accepted'->>'resultSHA256' as confirmed
 from public.competition_fixtures f join private.competition_operation_proposals_candidate p on f.id::text=p.fixture_id
 join private.competition_operation_events_candidate e on e.source_proposal_id=p.id and e.stream_id=p.stream_id
 where f.competition_id=$1 and e.payload->'operation'->>'type'='accept'`,[jan]);
 assert.deepEqual(r,{version,pinned:rc,confirmed:true});
 if(expectedDigest)assert.equal(digest,expectedDigest,'Scheduled and manual PostgreSQL result digests must agree');
 console.log('PASS '+route+' RC2 simulation and replay accepted, exact source, version and PostgreSQL proposal digest');
 return digest;
}
