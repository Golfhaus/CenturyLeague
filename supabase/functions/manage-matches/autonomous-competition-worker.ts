import {handleSeasonAction} from './season-service.ts';
import {handleOfficialAction} from './official-service.ts';
import {simulateMatch} from './simulation/match/engine.ts';
import {validateCompetitionFixtureResult} from './simulation/competition/index.ts';
import {matchRPC,type MatchDB} from './shared.ts';
type Work={scopeId:string;actorId:string;stage:'close'|'finalize'|'prepare'|'activate'|'exhibition';planId:string;openingTuesday:string;month:string;leagueKey:string;poolKey:string;category:string;policyId:string;policyVersion:number};
async function commandId(scope:string,revision:number){const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode('world-close-v1:'+scope+':'+revision))).slice(0,16);b[6]=(b[6]&15)|128;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
export async function runAutonomousCompetitions(db:MatchDB){
 const work:Work[]=await matchRPC(db,'world_competition_work_v1',{});
 if(!Array.isArray(work)||work.length>12)throw Error('Invalid autonomous work list');
 const receipts=[];
 for(const w of work){
  let outcome='completed',fixtureId:string|null=null;
  const scoped:MatchDB={rpc:(name,args)=>db.rpc('world_competition_step_v1',{p_scope:w.scopeId,p_actor:w.actorId,p_stage:w.stage,p_rpc:name,p_args:args})};
  const actor={id:w.actorId,role:'commissioner'};
  try{
   if(w.stage==='close'||w.stage==='finalize'){
    const detail=await handleSeasonAction(scoped,actor,{action:'season-detail',id:w.scopeId});
    if(detail.stale)outcome='review-required';
    else if(!detail.projection?.complete)outcome='awaiting-results';
    else if(w.stage==='close'){
     const official=await handleOfficialAction(scoped,actor,{action:'official-detail',competitionId:w.scopeId});
     const ready=official.closureReadiness;
     if(!ready||!ready.requiredFixtures||ready.acceptedFixtures!==ready.requiredFixtures)outcome='awaiting-results';
     else if(ready.pendingIncidents||ready.pendingReviews)outcome='decision-required';
     else await handleOfficialAction(scoped,actor,{action:'official-command',competitionId:w.scopeId,commandId:await commandId(w.scopeId,official.revision),expectedRevision:official.revision,operation:{type:'close',reason:'Automatic certification under the approved recurring competition policy.'}});
    }else if(detail.projection.pendingDraws?.length||!detail.projection.finalizable)outcome='decision-required';
    else await handleSeasonAction(scoped,actor,{action:'season-finalize',id:w.scopeId,draws:[]});
   }else if(w.stage==='prepare'){
    await handleSeasonAction(scoped,actor,{action:'season-register',id:w.planId,leagueKey:w.leagueKey,playerPoolKey:w.poolKey,category:w.category,month:w.month.slice(0,7),timeZone:'America/New_York',policyId:w.policyId,policyVersion:w.policyVersion,sourceKind:'previous-season',sourceId:w.scopeId,openingTuesday:w.openingTuesday});
   }else if(w.stage==='activate'){
    await matchRPC(scoped,'activate',{});
   }else if(w.stage==='exhibition'){
    const fixture=await matchRPC(scoped,'load',{});fixtureId=fixture.fixtureId;
    let result;
    if(!fixture.proposalId){result=simulateMatch(fixture.input);validateCompetitionFixtureResult(fixture.definition,result,false);}
    await matchRPC(scoped,'accept',{fixtureId:fixture.fixtureId,result:result??null});
   }else throw Error('Unknown autonomous stage');
  }catch(e){
   const msg=e instanceof Error?e.message:'';
   outcome=/predecessor changed|snapshot differs|canonical source changed|approved successor scope/i.test(msg)?'review-required':/public draw|review required|unresolved incident/i.test(msg)?'decision-required':'technical-attention';
  }
  try{outcome=await matchRPC(db,'world_competition_record_v2',{p_scope:w.scopeId,p_stage:w.stage,p_outcome:outcome,p_fixture:fixtureId});}catch{outcome='technical-attention';}
  receipts.push({scopeId:w.scopeId,stage:w.stage,outcome});
 }
 return receipts;
}
