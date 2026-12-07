import {handleTransitionAction} from './season-transition-service.ts';
import {matchRPC,type MatchDB} from './shared.ts';
type Work={planId:string;actorId:string;pool:string;month:string;status:string};
/** Only pre-approved immutable plans may enter the automatic path. SQL rechecks
 * scope, release gates, date and checkpoint before every RPC. No human overrides. */
export async function runWorldProgression(db:MatchDB){
 const work:Work[]=await matchRPC(db,'world_progression_work_v1',{});
 if(!Array.isArray(work))throw Error('Invalid progression work list');
 const result=[];
 for(const item of work){
  let outcome=item.status;
  if(item.status==='ready'){
   const scoped:MatchDB={rpc:(name,args)=>db.rpc('world_progression_step_v1',{p_plan:item.planId,p_actor:item.actorId,p_rpc:name,p_args:args})};
   const actor={id:item.actorId,role:'commissioner'};
   try{
    await handleTransitionAction(scoped,actor,{action:'season-transition-save',id:item.planId});
    await handleTransitionAction(scoped,actor,{action:'season-transition-register',id:item.planId});
    await matchRPC(scoped,'register_official_v2_season_v1',{p_actor:actor.id,p_plan:item.planId});
    outcome='registered';
   }catch(e){
    // Existing canonical source guards detect a changed sporting predecessor.
    outcome=/predecessor changed|previous season official result snapshot changed|canonical source changed|final standings required/i.test(e instanceof Error?e.message:'')?'review-required':'technical-attention';
   }
  }
  try{outcome=await matchRPC(db,'world_progression_record_v2',{p_plan:item.planId,p_status:outcome});}
  catch{outcome='technical-attention';}
  result.push({planId:item.planId,pool:item.pool,month:item.month,status:outcome});
 }
 return result;
}
