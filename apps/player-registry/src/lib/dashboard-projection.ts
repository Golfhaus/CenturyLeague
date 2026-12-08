/** Display-only projections; never use the dashboard as a sporting authority. */
export type RunnerJob={fixtureId:string;phase:string;home:string;away:string;stage:string;kickoffAt:string;status:string;emergencyHeld?:boolean};
export type RunnerControl={planId:string;month:string;enabled:boolean;paused:boolean;completedAt:string|null;jobs:RunnerJob[]};
export type Upcoming=RunnerJob & {competitionId:string;month:string;displayStatus:string};
export function upcomingFixtures(controls:RunnerControl[],now:number,limit=8):Upcoming[] {
  return controls.filter(c=>c.enabled&&!c.completedAt).flatMap(c=>c.jobs
    .filter(j=>j.phase==='match'&&!['accepted','superseded','complete','cancelled','voided'].includes(j.status)&&Date.parse(j.kickoffAt)>=now)
    .map(j=>({...j,competitionId:c.planId,month:c.month,displayStatus:j.emergencyHeld?'Emergency suspension':c.paused?'Runner paused':['blocked','failed','retry'].includes(j.status)?'Needs attention':j.status==='queued'?'Scheduled':j.status})))
    .sort((a,b)=>Date.parse(a.kickoffAt)-Date.parse(b.kickoffAt)||a.fixtureId.localeCompare(b.fixtureId))
    .slice(0,limit);
}
export type ResultRow={id:string|null;competition_id:string|null;accepted_at:string|null;teams:unknown;scores:unknown;competitions:{name:string;classification:string;competition_category:string}|null};
export function acceptedResult(row:ResultRow){
  if(!row.id||!row.competition_id||!row.accepted_at||row.competitions?.classification!=='competitive'||!Array.isArray(row.teams)||row.teams.length!==2||!Array.isArray(row.scores)||row.scores.length!==2)return null;
  const names=row.teams.map(t=>t&&typeof t==='object'&&typeof t.name==='string'?t.name:null);
  if(names.some(n=>!n)||row.scores.some(s=>typeof s!=='number'||!Number.isFinite(s)))return null;
  return {id:row.id,competitionId:row.competition_id,competitionName:row.competitions.name,category:row.competitions.competition_category,acceptedAt:row.accepted_at,teams:names as string[],scores:row.scores as number[]};
}
