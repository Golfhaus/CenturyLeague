import type {V2Execution} from './v2/execution.ts';
import {handleOfficialAction} from './official-service.ts';
import {prepareOfficialWeather} from './v2/official.ts';
import {matchRPC,RequestError} from './shared.ts';
import type {MatchDB} from './shared.ts';
type Claim={status:string;jobId:string;leaseId:string;competitionId:string;fixtureId:string;actorId:string;commandId:string;phase:'weather'|'match';kickoffAt:string};
export async function runRegularSeason(db:MatchDB,token:string,options:{clock?:()=>string;fetcher?:typeof fetch;compute?:V2Execution}={}){
 const claim:Claim=await matchRPC(db,'claim_regular_v2_v1',{p_token:token});
 if(claim.status!=='claimed')return {status:claim.status};
 const scoped:MatchDB={rpc:(name,args)=>db.rpc('regular_v2_rpc_v1',{p_token:token,p_job:claim.jobId,p_lease:claim.leaseId,p_rpc:name,p_args:args})};
 const actor={id:claim.actorId,role:'commissioner'},act=(body:Record<string,unknown>)=>handleOfficialAction(scoped,actor,{competitionId:claim.competitionId,...body},options.compute);
 let outcome=claim.phase==='weather'?'prepared':'accepted',code='completed';
 try{
  if(claim.phase==='weather'){await prepareOfficialWeather(scoped,actor,claim.fixtureId,options);}
  else{
   const detail=await act({action:'official-detail'}),fixture=detail.fixtures.find((f:{id:string})=>f.id===claim.fixtureId);
   if(!fixture)throw new RequestError('Unknown scheduled fixture');
   if(fixture.status==='superseded'){outcome='superseded';code='superseded';}
   else if(fixture.status==='voided')throw new RequestError('Voided source requires commissioner replacement');
   else if(fixture.status!=='accepted'){
    if(fixture.eligibleCounts?.some((count:number)=>count<15))throw new RequestError('Insufficient eligible players; commissioner decision required',409);
    if(fixture.blocked)throw new RequestError('Commissioner review required',409);
    const proposal=await act({action:'official-simulate',fixtureId:claim.fixtureId}),fresh=await act({action:'official-detail'});
    await act({action:'official-accept',proposalId:proposal.id,commandId:claim.commandId,expectedRevision:fresh.revision});
   }
  }
 }catch(e){
  const message=e instanceof Error?e.message:'';
  if(/insufficient eligible players/i.test(message)){outcome='failed';code='insufficient_eligible';}
  else if(/review required|match reviews|earlier match|incident/i.test(message)){outcome='blocked';code='commissioner_review';}
  else if(/eligibility changed|roster|engine source|aborted|safety|voided|reopen|superseded/i.test(message)){outcome='failed';code='commissioner_recovery';}
  else if(/weather|forecast|archive/i.test(message)){outcome='retry';code='weather_unavailable';}
  else if(e instanceof RequestError&&e.status===400){outcome='failed';code='invalid_operation';}
  else{outcome='retry';code='transient_failure';}
 }
 const receipt=await matchRPC(db,'finish_regular_v2_v1',{p_token:token,p_job:claim.jobId,p_lease:claim.leaseId,p_outcome:outcome,p_code:code});
 return {status:receipt.status,jobId:claim.jobId,phase:claim.phase};
}
