import assert from 'node:assert/strict';
import {runPopulationCycle} from '../supabase/functions/run-population-calendar/cycle.ts';
async function cycle({checkpoint=false,movement=false,failed=false}={}){
 const calls=[];
 const db={rpc:async(name,args)=>{
  calls.push(name);
  switch(name){
   case 'population_calendar_work_v1':return {data:checkpoint?[{pool:'century-men',month:'2027-01-01',clear:true,players:[]}]:[]};
   case 'population_calendar_commit_v1':return {data:{status:'completed'}};
   case 'world_population_record_v2':return {data:'completed'};
   case 'movement_work_v2':return failed?{error:{message:'temporary failure'}}:{data:movement?[{plan:'synthetic'}]:[]};
   case 'movement_input_v2':return {error:{message:'simulated interruption'}};
   case 'world_progression_work_v1':return {data:[]};
   case 'world_competition_work_v1':return {data:[]};
   default:throw Error('Unexpected RPC '+name);
  }
 }};
 return {calls,result:await runPopulationCycle(db)};
}
const checkpoint=await cycle({checkpoint:true});
assert.equal(checkpoint.result.receipts[0].status,'completed');
assert(!checkpoint.calls.includes('movement_work_v2'));
assert(!checkpoint.calls.includes('world_progression_work_v1'));
assert(checkpoint.calls.includes('world_competition_work_v1'));
for(const state of [{movement:true},{failed:true}]){
 const held=await cycle(state);
 assert.equal(held.result.movement[0].status,'technical-attention');
 assert(!held.calls.includes('world_progression_work_v1'));
 assert(held.calls.includes('world_competition_work_v1'));
}
const clear=await cycle();
assert.deepEqual(clear.calls,['population_calendar_work_v1','movement_work_v2','world_progression_work_v1','world_competition_work_v1']);
console.log('Population cycle separation passed.');
