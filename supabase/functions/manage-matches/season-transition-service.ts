import {matchRPC,RequestError} from './shared.ts';
import type {MatchDB} from './shared.ts';
import {calculateTransition} from './season-transition.ts';
import {moderateRecruitment} from './recruitment-evidence.ts';
import {normalizeFullName} from '../generate-players/simulation/identity.ts';
/** Public response deliberately excludes hidden development profiles and unsigned exit rolls. */
function report(r:any,saved:boolean){
 return {saved,version:r.version,scope:r.poolKey,outgoingMonth:r.outgoingMonth,nextStart:r.nextStart,lastMatch:r.lastMatch,founding:r.founding,windowStart:r.windowStart,entryClass:r.entryClass,entryCount:r.entryCount,initialPriority:r.initialPriority,finalPriority:r.finalPriority,summary:r.summary,coachMoratorium:r.coachMoratorium,
 clubs:r.rosters.map((x:any)=>({id:x.teamId,name:x.matchTeam.name,coach:x.matchTeam.coach.name,count:x.matchTeam.players.length})),
 playerNames:Object.fromEntries(r.players.map((p:any)=>[p.id,p.firstName+' '+p.lastName])),
 transactions:r.transactions,rounds:r.rounds.map((x:any)=>({day:x.day,priorityBefore:x.priorityBefore,priorityAfter:x.priorityAfter,claimCount:x.claims.length,decisions:x.decisions,tradeCount:x.tradeCount}))};
}
export async function handleTransitionAction(db:MatchDB,actor:{id:string;role:string},body:any){
 if(body.action==='season-transition-history')return matchRPC(db,'season_transition_history_v1',{p_actor:actor.id});
 if(actor.role!=='commissioner')throw new RequestError('Commissioner access required',403);
 if(typeof body.id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(body.id))throw new RequestError('Valid season plan ID required');
 const rpc=(name:string,args:Record<string,unknown>={})=>matchRPC(db,name,{p_actor:actor.id,p_plan:body.id,...args});
 try{
  if(body.action==='season-transition-status')return rpc('season_transition_registration_status_v1');
  if(body.action==='season-transition-register')return rpc('season_transition_register_v1');
  if(!['season-transition-read','season-transition-preview','season-transition-save'].includes(body.action))throw Error('Unknown transition operation');
  const existing=await rpc('season_transition_read_v1');
  if(existing)return report(existing,true);
  if(body.action==='season-transition-read')return null;
  const source=await rpc('season_transition_source_v1');
  if(source.firstMatchday&&body.action==='season-transition-preview')throw Error('Movement is in progress. See Movement History for completed rounds.');
  const input={...source,reservedNames:source.reservedNamePairs.map((p:[string,string])=>normalizeFullName(...p))};
  if(!source.founding&&(source.recruitmentModel!=='moderate-v1'||!Array.isArray(source.recruitmentMatches)||!source.recruitmentMatches.length))throw Error('Canonical accepted recruitment evidence required');
  const calculated=await calculateTransition(input,source.founding?undefined:moderateRecruitment(input.players,source.recruitmentMatches));
  if(body.action==='season-transition-save')await rpc('season_transition_save_v1',{p_input:source,p_calculated:calculated});
  return report(calculated,body.action==='season-transition-save');
 }catch(e){if(e instanceof RequestError)throw e;throw new RequestError(e instanceof Error?e.message:'Transition failed');}
}
