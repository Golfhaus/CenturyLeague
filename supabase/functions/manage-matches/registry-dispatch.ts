import {authorizeRegistryAction} from './registry-access.ts';
import {RequestError} from './shared.ts';
type DB={rpc:(name:string,args:Record<string,unknown>)=>PromiseLike<{data:any;error:any}>};
type Actor={id:string;role:string};
async function receipt(db:DB,name:string,args:Record<string,unknown>,message:string){
 try{const {data,error}=await db.rpc(name,args);if(error)throw error;return data;}
 catch{throw new RequestError(message,503);}
}
export async function dispatchRegistryRequest(db:DB,actor:Actor,grants:string[],body:unknown,handle:()=>Promise<any>){
 const access=authorizeRegistryAction(actor.role,grants,body);
 if(access.action==='registry-technical-history')return receipt(db,'registry_technical_history_v1',{p_actor:actor.id},'Technical audit history unavailable');
 if(access.action==='registry-autonomous-status')return receipt(db,'registry_autonomous_status_v1',{p_actor:actor.id},'Autonomous competition status unavailable');
 if(access.action==='registry-world-progression-status')return receipt(db,'registry_world_progression_status_v1',{p_actor:actor.id},'World progression status unavailable');
 if(access.action==='registry-world-plan-status'){
  const id=(body as Record<string,unknown>).id;
  if(typeof id!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id))throw new RequestError('Valid plan ID required');
  return receipt(db,'registry_world_plan_status_v1',{p_actor:actor.id,p_plan:id},'World progression plan status unavailable');
 }
 if(['season-transition-save','season-transition-register','official-v2-register'].includes(access.action)){
  const input=body as Record<string,unknown>,id=access.action==='official-v2-register'?input.planId:input.id;
  if(typeof id==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(id)){
   const policy=await receipt(db,'registry_world_plan_status_v1',{p_actor:actor.id,p_plan:id},'World progression plan status unavailable');
   if(policy?.automatic)throw new RequestError('This plan is governed by automatic progression. Review its status rather than manually register.',409);
  }
 }
 if(!access.audit)return handle();
 const attempt=crypto.randomUUID();
 await receipt(db,'registry_technical_begin_v1',{p_actor:actor.id,p_id:attempt,p_action:access.action,p_reason:access.reason,p_target:access.target},'Technical audit receipt unavailable; operation not started');
 let result:any;
 try{result=await handle();}
 catch(error){
  await receipt(db,'registry_technical_finish_v1',{p_actor:actor.id,p_id:attempt,p_outcome:'failed'},'Technical outcome not recorded; inspect retained attempt before retrying');
  throw error;
 }
 await receipt(db,'registry_technical_finish_v1',{p_actor:actor.id,p_id:attempt,p_outcome:'succeeded'},'Operation may have completed; inspect the retained attempt before retrying');
 return result;
}
