import {assessPopulation,type CheckpointPlayer} from './population-calendar.ts';
import {matchRPC,type MatchDB} from './shared.ts';
export async function runPopulationCalendar(db:MatchDB){
 const work=await matchRPC(db,'population_calendar_work_v1',{});
 if(!Array.isArray(work))throw Error('Invalid checkpoint work list');
 const receipts=[];
 for(const item of work as {pool:string;month:string;clear:boolean;players:CheckpointPlayer[]}[]){
  let status='deferred-match-activity';
  if(item.clear){
   try{
    const output=assessPopulation(item.pool,item.month,item.players);
    const receipt=await matchRPC(db,'population_calendar_commit_v1',{p_pool:item.pool,p_month:item.month,p_input:item.players,p_output:output});
    status=receipt.status;
   }catch{status='technical-attention';}
  }
  try{status=await matchRPC(db,'world_population_record_v2',{p_pool:item.pool,p_month:item.month,p_outcome:status});}
  catch{status='technical-attention';}
  receipts.push({pool:item.pool,month:item.month,status});
 }
 return receipts;
}
