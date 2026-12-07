import {RequestError} from './shared.ts';
export type RegistryRole='viewer'|'commissioner'|'technical';
const publicRead=new Set(['list','detail','proposal','briefing']);
const sharedRead=new Set(['official-list','official-detail','official-proposal','official-briefing','official-readiness','official-v2-conditions','official-runner-status','official-regular-runner-status']);
const sporting=new Set(['create-exhibition','activate','official-create','official-activate','official-register-inaugural','official-v2-register','official-command','official-regular-emergency-hold','official-regular-makeup-register','official-commissioner-inbox','official-commissioner-ack','official-commissioner-push-config','official-commissioner-push-test','official-commissioner-push-status','official-commissioner-push-subscribe','official-commissioner-push-unsubscribe','season-formats','season-plan-list','season-opening-source','season-detail','season-preview','season-register','season-finalize','season-transition-history','registry-world-plan-status','season-transition-status','season-transition-read','season-transition-preview','season-transition-save','season-transition-register']);
const technicalRead=new Set(['rehearsal-list','rehearsal-detail','rehearsal-proposal','rehearsal-briefing','registry-technical-history','registry-world-progression-status','registry-autonomous-status']);
const technicalWrite=new Set(['simulate','accept','verify','official-simulate','official-accept','official-verify','official-replace','official-advance','official-v2-advance','official-v2-weather','official-runner-control','official-runner-retry','official-regular-runner-control','official-regular-runner-retry','rehearsal-create','rehearsal-simulate','rehearsal-accept','rehearsal-verify','rehearsal-replace','rehearsal-command']);
export function authorizeRegistryAction(legacyRole:string,grants:string[],body:unknown){
 if(!body||typeof body!=='object'||Array.isArray(body))throw new RequestError('Action required');
 const input=body as Record<string,unknown>,action=input.action;
 if(typeof action!=='string')throw new RequestError('Action required');
 const elevated=legacyRole==='commissioner',commissioner=elevated&&grants.includes('commissioner'),technical=elevated&&grants.includes('technical'),viewer=grants.includes('viewer');
 const audit=technicalWrite.has(action);
 const allowed=publicRead.has(action)?viewer||commissioner||technical:sharedRead.has(action)?commissioner||technical:sporting.has(action)?commissioner:technicalRead.has(action)||audit?technical:false;
 if(!allowed)throw new RequestError('Operation not authorized for assigned Registry roles',403);
 let reason:string|undefined;
 if(audit){
   const raw=input.technicalReason;
   if(typeof raw!=='string'||raw.trim().length<10||raw.trim().length>1000)throw new RequestError('Record a technical intervention reason (10–1000 characters)');
   reason=raw.trim();
 }
 const target:Record<string,string>={};
 for(const k of ['competitionId','fixtureId','proposalId','planId','jobId','rehearsalId','newFixtureId','seasonId','commandId']){
   const v=input[k];if(typeof v==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(v))target[k]=v;
 }
 return {action,audit,reason,target};
}
