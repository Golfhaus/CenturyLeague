/** Presentation and navigation only; the authoritative operations journal decides sporting outcomes. */
export type NoticeTarget={view:'competitions'|'preparation'|'settings'|'discipline';section:'overview'|'closure'|'discipline'|'runner'|'finalization'|'transition'|'technical';competitionId?:string;fixtureId?:string;caseId?:string};
export type NoticeRef={kind:string;urgency:string;detail:{planId?:string;competitionId?:string;fixtureId?:string;caseId?:string}};
const uuid=(s:unknown):s is string=>typeof s==='string'&&/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(s);
export function noticeClass(n:NoticeRef):'decision'|'attention'|'summary'{
 if(n.urgency!=='urgent')return 'summary';
 return ['season-complete','competition-complete','season-finalization','discipline','emergency','eligibility'].includes(n.kind)?'decision':'attention';
}
export function noticeTarget(n:NoticeRef):NoticeTarget|undefined{
 const raw=n.detail.competitionId??n.detail.planId,competitionId=uuid(raw)?raw:undefined;
 const fixtureId=uuid(n.detail.fixtureId)?n.detail.fixtureId:undefined;
 const caseId=typeof n.detail.caseId==='string'?n.detail.caseId:undefined;
 if(competitionId){
   if(['season-complete','competition-complete'].includes(n.kind))return {view:'competitions',section:'closure',competitionId};
   if(n.kind==='season-finalization')return {view:'preparation',section:'finalization',competitionId};
   if(n.kind==='discipline')return {view:'discipline',section:'discipline',competitionId,caseId,fixtureId};
   if(n.kind==='execution')return {view:'settings',section:'runner',competitionId,fixtureId};
   if(['eligibility','emergency'].includes(n.kind))return {view:'competitions',section:'runner',competitionId,fixtureId};
   if(n.kind==='movement')return {view:'preparation',section:'transition',competitionId};
   return {view:'competitions',section:'overview',competitionId};
 }
 if(n.urgency==='urgent'&&['development','development-overdue','population-development'].includes(n.kind))return {view:'settings',section:'technical'};
 return undefined;
}
export type ClosureEvidence={requiredFixtures:number;acceptedFixtures:number;pendingIncidents:number;pendingReviews:number};
export type FormatStatus={competitionId:string;complete:boolean;pendingDraws:number;finalized:boolean;stale:boolean};
export function closurePresentation(status:string,evidence:ClosureEvidence|undefined,formatComplete:boolean|undefined){
 if(status==='closed'||status==='complete')return {label:'Closed',tone:'complete',blocked:true};
 if(status==='draft')return {label:'Draft · activation pending',tone:'waiting',blocked:true};
 if(!evidence)return {label:'Closure readiness not verified',tone:'waiting',blocked:false};
 if(evidence.requiredFixtures===0||evidence.acceptedFixtures<evidence.requiredFixtures||formatComplete===false)return {label:'Active · required matches outstanding',tone:'waiting',blocked:true};
 if(evidence.pendingIncidents||evidence.pendingReviews)return {label:'Pending closure · decisions required',tone:'action',blocked:true};
 if(formatComplete!==true)return {label:'Pending closure · format verification required',tone:'waiting',blocked:false};
 return {label:'Pending closure · ready for commissioner certification',tone:'action',blocked:false};
}

