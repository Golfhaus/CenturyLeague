import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildPlan,projectSeason} from '../supabase/functions/manage-matches/season-format.ts';
import {runAutonomousCompetitions} from '../supabase/functions/manage-matches/autonomous-competition-worker.ts';
import {dispatchRegistryRequest} from '../supabase/functions/manage-matches/registry-dispatch.ts';
const migration=await readFile(new URL('../supabase/migrations/20261126173000_season_management_v1.sql',import.meta.url),'utf8');
const policy=JSON.parse(migration.match(/'century-league-divisional',1,'(\{.*?\})'::jsonb/)[1]);
const ids=Array.from({length:18},()=>crypto.randomUUID()),a=crypto.randomUUID(),p=crypto.randomUUID(),n=crypto.randomUUID();let offset=0;
const membership=Object.fromEntries(policy.stages.map(s=>[s.id,ids.slice(offset,offset+=s.size)]));
const params={id:p,leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2027-01',timeZone:'America/New_York',policy,membership,openingTuesday:'2027-01-05'};
const plan=await buildPlan(params);
const results=(tie)=>plan.slots.filter(s=>!s.conditional).map(s=>{const winner=s.stageId==='Championship'?Number(s.awayTeamId===membership.Championship[0]):tie?0:Number(ids.indexOf(s.awayTeamId)<ids.indexOf(s.homeTeamId));return {slotId:s.id,resultId:crypto.randomUUID(),fixtureId:s.id,teamIds:[s.homeTeamId,s.awayTeamId],scores:winner===0?[100,50]:[50,100],winner};});
const decided=results(false),draws=results(true);
assert.equal(projectSeason(plan,decided).finalizable,true);assert(projectSeason(plan,draws).pendingDraws.length>0);
const mk=(stage,scopeId=p)=>({scopeId,actorId:a,stage,planId:n,openingTuesday:'2027-02-02',month:'2027-02-01',leagueKey:params.leagueKey,poolKey:params.playerPoolKey,category:params.category,policyId:policy.id,policyVersion:policy.version});
async function test(work,accepted){
 const calls=[];const adapter={async rpc(name,args){calls.push([name,args]);
 if(name==='world_competition_work_v1')return {data:work,error:null};
 if(name==='world_competition_record_v2')return {data:args.p_outcome,error:null};
 const r=args.p_rpc;
 if(r==='season_plan_detail_v1')return {data:{plan,snapshot:{officialStatus:'complete',results:accepted},finalization:null},error:null};
 if(r==='finalize_season_movement_v1'){assert.equal(args.p_args.p_projection.finalizable,true);assert.deepEqual(args.p_args.p_draws,[]);return {data:{added:true},error:null};}
 if(r==='season_formats_v1')return {data:[policy],error:null};
 if(r==='season_opening_source_v1')return {data:{kind:'previous-season',id:p,category:params.category,leagueKey:params.leagueKey,playerPoolKey:params.playerPoolKey,policyId:policy.id,membership},error:null};
 if(r==='season_plan_venues_v1')return {data:Object.fromEntries(args.p_args.p_slots.map(s=>[s.id,{id:s.homeTeamId,version:1,name:'Fixture venue',latitude:38,longitude:-78,timeZone:'America/New_York',pitchBearingDegrees:0}])),error:null};
 if(r==='save_season_plan_v1'){const q=args.p_args.p_plan;assert.equal(q.id,n);assert.equal(q.month,'2027-02');assert.equal(q.calendarPolicy.openingTuesday,'2027-02-02');assert.equal(q.slots.length,51);return {data:{added:true},error:null};}
 if(r==='activate')return args.p_scope===p?{data:{},error:{message:'runner credential unavailable'}}:{data:{added:true},error:null};
 throw Error('Unexpected RPC: '+r);
 }};
 return {calls,receipts:await runAutonomousCompetitions(adapter)};
}
let r=await test([mk('close')],[]);assert.equal(r.receipts[0].outcome,'awaiting-results');assert(!r.calls.some(([_,a])=>a.p_rpc==='append_operation_candidate_v1'));
r=await test([mk('finalize')],draws);assert.equal(r.receipts[0].outcome,'decision-required');assert(!r.calls.some(([_,a])=>a.p_rpc==='finalize_season_movement_v1'));
r=await test([mk('finalize'),mk('prepare'),mk('activate'),mk('activate',n)],decided);assert.deepEqual(r.receipts.map(x=>x.outcome),['completed','completed','technical-attention','completed']);
await assert.rejects(dispatchRegistryRequest({}, {id:a,role:'commissioner'},['commissioner'],{action:'registry-autonomous-status'},async()=>{}),{status:403});
console.log('Autonomous worker: result completion, public-draw hold, exact approved successor calendar, runner failure isolation, role boundary passed.');
