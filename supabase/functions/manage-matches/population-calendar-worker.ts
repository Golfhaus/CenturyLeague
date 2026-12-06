import {assessPopulation,type CheckpointPlayer} from './population-calendar.ts';
import {matchRPC,type MatchDB} from './shared.ts';
export async function runPopulationCalendar(db:MatchDB){
 const work=await matchRPC(db,'population_calendar_work_v1',{});
 if(!Array.isArray(work))throw Error('Invalid checkpoint work list');
 const receipts=[];
 for(const item of work as {pool:string;month:string;clear:boolean;players:CheckpointPlayer[]}[]){
  if(!item.clear){receipts.push({pool:item.pool,month:item.month,status:'deferred-match-activity'});continue;}
  const output=assessPopulation(item.pool,item.month,item.players);
  const receipt=await matchRPC(db,'population_calendar_commit_v1',{p_pool:item.pool,p_month:item.month,p_input:item.players,p_output:output});
  receipts.push({pool:item.pool,month:item.month,...receipt});
 }
 return receipts;
}
