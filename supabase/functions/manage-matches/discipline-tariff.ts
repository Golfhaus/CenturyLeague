/** Isolated post-match tariff candidate. No engine changes, persistence or live decision authority. */
import type { AcceptedEvidence } from './v2/operations.ts';
import type { MatchEvent } from './simulation/match/types.ts';
export const TARIFF_ID='century-discipline-v2-interim-v1';
export const LOOKBACK_ELIGIBLE_MATCHES=6;
export const WARNING_REASON='[century-discipline-v2-interim-v1:warning] Recorded warning for repeated ordinary fouls; no additional suspension.';
type Case=AcceptedEvidence['discipline'][number];
export type Disposition={caseId:string;sourceResultId:string;playerId:string;matches:number;sequence:number;reason:string};
export type TariffDecision={caseId:string;playerId:string;kind:'warning'|'automatic-suspension'|'commissioner-review';matches:number|null;reason:string;priorWarnings:number;priorSuspensions:number;ordinary:number;serious:number;reviewRange?:[number,number]};
const check=(ok:unknown,message:string)=>{if(!ok)throw Error(message);};
/** Six prior eligible rostered competitive matches, independent of season/team. Exclude voided results and future evidence. */
export function calculateDisciplineTariff(source:AcceptedEvidence,events:MatchEvent[],active:AcceptedEvidence[],decisions:Disposition[]):TariffDecision[]{
 check(!source.voidedBy&&active.some(r=>r.id===source.id&&!r.voidedBy),'Active accepted source required');
 const out:TariffDecision[]=[];
 for(const c of source.discipline){
  if(decisions.some(d=>d.caseId===c.id))continue; // Existing dispositions are immutable.
  const own=events.filter(e=>e.type==='foul'&&e.playerId===c.playerId);
  check(own.length===c.eventIds.length&&new Set(c.eventIds).size===own.length&&own.every(e=>c.eventIds.includes(e.id)&&typeof e.data?.serious==='boolean'&&typeof e.data?.shortHanded==='boolean'),'Incomplete or inconsistent incident evidence');
  const serious=own.filter(e=>e.data!.serious===true).length,ordinary=own.length-serious;
  check((serious>0&&c.reason==='serious_foul_review')||(!serious&&ordinary>=3&&c.reason==='repeated_fouls_review'),'Case classification differs from accepted incident evidence');
  check(own.filter(e=>e.data!.serious===true).every(e=>e.data!.shortHanded===true),'Serious foul without recorded short-handed assessment');
  const prior=active.filter(r=>!r.voidedBy&&r.sequence<source.sequence&&r.matchDate<=source.matchDate&&r.availability.players.some(p=>p.playerId===c.playerId&&p.eligible)).sort((a,b)=>b.sequence-a.sequence).slice(0,LOOKBACK_ELIGIBLE_MATCHES);
  const priorIds=new Set(prior.map(r=>r.id)),pastCases=prior.flatMap(r=>r.discipline.filter(d=>d.playerId===c.playerId));
  const past=decisions.filter(d=>d.playerId===c.playerId&&d.sequence<source.sequence&&priorIds.has(d.sourceResultId)&&pastCases.some(p=>p.id===d.caseId));
  const priorWarnings=past.filter(d=>d.matches===0&&d.reason===WARNING_REASON).length,priorSuspensions=past.filter(d=>d.matches>0).length;
  const unresolved=pastCases.some(p=>!past.some(d=>d.caseId===p.id));
  const base={caseId:c.id,playerId:c.playerId,priorWarnings,priorSuspensions,ordinary,serious};
  const review=(why:string,reviewRange:[number,number]):TariffDecision=>({...base,kind:'commissioner-review',matches:null,reason:why,reviewRange});
  if(source.replaces){out.push(review('Replacement result requires commissioner review of disciplinary effect.',[0,3]));continue;}
  if(unresolved){out.push(review('Earlier eligible-match incident has no confirmed disposition.',[0,3]));continue;}
  if(serious>=2||(serious&&own.length>=3)){out.push(review('Multiple serious fouls or serious foul combined with repeated fouls in one match.',[2,3]));continue;}
  if(priorSuspensions){out.push(review('New referred incident after a suspension within the recent eligible-match window.',serious?[2,3]:[1,2]));continue;}
  if(serious&&priorWarnings){out.push(review('Serious foul following a recorded recent warning.',[1,2]));continue;}
  if(ordinary>=5){out.push(review('Five or more ordinary fouls in the same match; exceptional accumulation.',[0,2]));continue;}
  if(serious===1){out.push({...base,kind:'automatic-suspension',matches:1,reason:'['+TARIFF_ID+':serious] Single engine-classified serious foul; no recent escalating circumstances. One-match suspension.'});continue;}
  if(priorWarnings){out.push({...base,kind:'automatic-suspension',matches:1,reason:'['+TARIFF_ID+':repeat-warning] Repeated ordinary-foul referral following a recorded recent warning. One-match suspension.'});continue;}
  out.push({...base,kind:'warning',matches:0,reason:WARNING_REASON});
 }
 return out;
}
