import {RequestError,matchRPC} from './shared.ts';
import type {MatchDB} from './shared.ts';
import {buildPlan,inauguralMembership,projectSeason} from './season-format.ts';
import type {Policy,Plan,Draw} from './season-format.ts';
const uuid=(v:unknown):string=>{if(typeof v!=='string'||!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/.test(v))throw new RequestError('Valid record ID required');return v;};
const candidate={versionLabel:'v2.0 candidate',sourceSHA256:'951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7',weatherMethod:'forecast-with-historical-fallback',activation:'not-authorized'};
export async function handleSeasonAction(db:MatchDB,actor:{id:string;role:string},body:any):Promise<any>{
 if(actor.role!=='commissioner')throw new RequestError('Commissioner access required',403);const rpc=(name:string,args:Record<string,unknown>={})=>matchRPC(db,name,{p_actor:actor.id,...args});
 try{
  if(body.action==='season-formats')return rpc('season_formats_v1');
  if(body.action==='season-plan-list')return rpc('season_plan_list_v1');
  if(body.action==='season-opening-source')return rpc('season_opening_source_v1',{p_kind:body.sourceKind,p_source:uuid(body.sourceId)});
  if(body.action==='season-preview'||body.action==='season-register'){
   const policies:Policy[]=await rpc('season_formats_v1'),policy=policies.find(p=>p.id===body.policyId&&p.version===body.policyVersion);if(!policy)throw Error('Unknown format version');
   let source:any,membership:Record<string,string[]>;
   if(body.sourceKind==='explicit'){if(policy.id==='century-league-divisional')throw Error('Century requires finalized predecessor');membership=body.membership;source={kind:'explicit',membership};}
   else {source=await rpc('season_opening_source_v1',{p_kind:body.sourceKind,p_source:uuid(body.sourceId)});membership=source.kind==='inaugural'?inauguralMembership(source):source.membership;if(source.category!==body.category)throw Error('Opening source category mismatch');if(source.kind==='inaugural'&&(body.month!=='2026-12'||body.leagueKey!=='century-league-men'||body.playerPoolKey!=='century-men'))throw Error('Inaugural allocation belongs to the December founding league');if(source.kind==='previous-season'&&(body.leagueKey!==source.leagueKey||body.playerPoolKey!==source.playerPoolKey||policy.id!==source.policyId))throw Error('Previous-season scope mismatch');}
   const partial=await buildPlan({id:uuid(body.id),leagueKey:body.leagueKey,playerPoolKey:body.playerPoolKey,category:body.category,month:body.month,timeZone:body.timeZone,policy,membership,windows:body.windows,openingTuesday:body.openingTuesday});
   if(source.kind==='inaugural'){for(const s of partial.slots){const day=new Intl.DateTimeFormat('en-CA',{timeZone:partial.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s.startsAt));if(day<source.window.startsOn||day>source.window.endsOn)throw Error('Fixture outside reserved December window');}}
   const venues=await rpc('season_plan_venues_v1',{p_category:partial.category,p_zone:partial.timeZone,p_slots:partial.slots});const plan={...partial,engineTarget:candidate,slots:partial.slots.map(s=>({...s,venue:venues[s.id]}))};
   if(body.action==='season-preview')return {plan,source,projection:projectSeason(plan,[])};
   const receipt=await rpc('save_season_plan_v1',{p_plan:plan,p_source:source});return {...receipt,plan};
  }
  if(body.action==='season-detail'||body.action==='season-finalize'){
   const id=uuid(body.id),detail=await rpc('season_plan_detail_v1',{p_id:id});const plan:Plan=detail.plan,draws:Draw[]=body.draws??[];
   if(!Array.isArray(draws))throw Error('Draws must be an array');
   if(detail.finalization){const stale=JSON.stringify(detail.snapshot)!==JSON.stringify(detail.finalization.result_snapshot);if(body.action==='season-finalize'){if(stale)throw Error('Finalized snapshot differs from current official results; historical finalization preserved for review');return {id,added:false};}return {...detail,projection:detail.finalization.projection,stale};}
   const projection=projectSeason(plan,detail.snapshot.results,draws);
   if(body.action==='season-detail')return {...detail,projection,stale:false};
   if(detail.snapshot.officialStatus!=='complete'||!projection.finalizable)throw Error('Closed official competition, all required results and recorded boundary draws are required');
   return rpc('finalize_season_movement_v1',{p_id:id,p_snapshot:detail.snapshot,p_draws:draws,p_projection:projection});
  }
  throw Error('Unknown season-management action');
 }catch(error){if(error instanceof RequestError)throw error;throw new RequestError(error instanceof Error?error.message:'Invalid season operation');}
}
