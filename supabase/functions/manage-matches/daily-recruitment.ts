import {matchRPC,type MatchDB} from './shared.ts';
import {runMovementRound} from './movement-worker.ts';
import {moderateRecruitment} from './recruitment-evidence.ts';
import {normalizeFullName} from '../generate-players/simulation/identity.ts';

// The database supplies the date, canonical plan and checkpoint state.
// A full replay is private. Only the one due round can reach the journal.
export async function runDailyRecruitment(db:MatchDB){
 const jobs:{plan:string}[]=await matchRPC(db,'movement_work_v2',{});
 const results=[];
 for(const {plan} of jobs){
  try{
   const ctx=await matchRPC(db,'movement_input_v2',{p_plan:plan});
   const s=ctx.source;
   if(!s.calendarDevelopment||s.recruitmentModel!=='moderate-v1'||!s.recruitmentMatches?.length)
    throw Error('Missing canonical evidence');
   const input={...s,reservedNames:s.reservedNamePairs.map((n:[string,string])=>normalizeFullName(...n))};
   const written=await runMovementRound({
    history:async()=>ctx.history,
    appendOnce:async(_,n,event,digest)=>matchRPC(db,'movement_append_v2',{
     p_plan:plan,p_expected:n,p_event:event,p_digest:digest,p_source:ctx.fingerprint
    })
   },plan,new Date(ctx.at),input,ctx.checkpoint,moderateRecruitment(s.players,s.recruitmentMatches));
   results.push({plan,status:written?'recorded':'unchanged'});
  }catch(error){
   console.error('Movement round held',plan,error instanceof Error?error.message:'Unknown error');
   results.push({plan,status:'technical-attention'});
  }
 }
 return results;
}
