import {projectSeason} from '../../../../supabase/functions/manage-matches/season-format.ts';
import type {Plan,Accepted,Draw,Row} from '../../../../supabase/functions/manage-matches/season-format.ts';
export type Team={id:string;name:string};
export type CompetitionSummary={id:string;name:string;status:string;category:string;pool:string;season_label:string;season_start:string|null;format_id:string|null};
export type Fixture={id:string;ordinal:number;round_id:string;teams:Team[];match_date:string|null;source_fixture_id:string|null;kickoff_at:string|null;sport_status:string|null;status:string;scores:number[]|null;accepted_at:string|null};
export type UpcomingFixture={fixture_id:string;competition_id:string;competition_name:string;category:string;kickoff_at:string;sport_status:string;round_id:string;teams:Team[]};
export type SeasonReference={plan:Plan;results:Accepted[];draws:Draw[];finalizationStatus:'pending'|'review'|'finalized'};
export type BracketSlot={code:string;stage:string;startsAt:string;fixtureId:string;routes:string[];teamIds:(string|null)[];status:string};
export type Bracket={formatId:string;startsOn:string;endsOn:string;slots:BracketSlot[];seeds:{seed:string;name:string;teamId:string}[];divisions:Record<string,(string|null)[]>;complete:boolean;champion:string|null};
export type CompetitionProfile={competition:{id:string;name:string;category:string;status:string;pool:string;seasonLabel:string;seasonStart:string|null;formatId:string|null};teams:Record<string,string>;season:SeasonReference|null;bracket:Bracket|null;fixtures:Fixture[]};
export type SportingMatch={fixtureId:string;competitionId:string;matchDate:string|null;acceptedAt:string;scores:number[];winner:number;playingSeconds:number|null;winningPlay:{playerId:string|null;playerName:string|null;quarter:number|null;playingSeconds:number|null;awardedPoints:number|null}|null;teams:Team[];quarters:{quarter:number;points:number[];cumulative:number[]}[];teamStats:(Record<string,number>|null)[];players:{id:string;name:string;side:number;secondsPlayed:number;stats:Record<string,number>|null;pool:string|null}[]};
export function seasonProjection(season:SeasonReference){return projectSeason(season.plan,season.results,season.draws);}
export function rankedRows(stage:{stageId:string;rows:Row[];resolvedOrder:string[][]},draws:Draw[]){
 let rank=1;const rows=new Map(stage.rows.map(r=>[r.teamId,r]));
 return stage.resolvedOrder.flatMap(group=>{const first=rank;rank+=group.length;const resolved=draws.find(d=>d.stageId===stage.stageId&&d.teamIds.length===group.length&&d.teamIds.every(id=>group.includes(id)));
 return group.map((id,i)=>({...rows.get(id)!,rank:resolved?first+i:first}));});
}
export const statusLabel=(status:string)=>({registered:'Registered',accepted:'Final',superseded:'Superseded',voided:'Voided',scheduled:'Scheduled',paused:'Paused',suspended:'Suspended','pending review':'Pending review',processing:'Processing','awaiting-results':'Awaiting prior results','ready-to-prepare':'Awaiting fixture registration','not-needed':'Not needed',conditional:'Conditional'}[status]??status);
export function formatKickoff(at:string|null){return at?new Date(at).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',hour:'numeric',minute:'2-digit',timeZoneName:'short'}):'—';}
export function scoreText(scores:number[]|null){return scores?.length===2?scores.join('–'):'—';}
export function eligibleResult(f:Fixture){return f.status==='accepted'&&f.scores?.length===2;}

const fixtureTime=(f:Fixture)=>Date.parse(f.kickoff_at??f.match_date??f.accepted_at??'')||0;
export function sortedFixtures(fixtures:Fixture[],latest=false){return [...fixtures].sort((a,b)=>(latest?-1:1)*(fixtureTime(a)-fixtureTime(b))||a.ordinal-b.ordinal||a.id.localeCompare(b.id));}

/** A season plan's independent member stages are its divisions. Bracket allocation
 * is tournament placement, not a set of fixture divisions. */
export function competitionDivisions(profile:Pick<CompetitionProfile,'season'|'bracket'>|null):string[]{
 const stages=profile?.season?.plan.policy.stages??[];
 return !profile?.bracket&&stages.length>1?stages.map(s=>s.id):[];
}
/** Use canonical schedule slots and walk replacement lineage, never parse round
 * names or infer from the current clubs' possibly changed membership. */
export function fixtureDivisions(profile:CompetitionProfile|null):Map<string,string>{
 const assigned=new Map<string,string>(), slots=new Map(profile?.season?.plan.slots.map(s=>[s.id,s.stageId])), fixtures=new Map(profile?.fixtures.map(f=>[f.id,f]));
 for(const f of fixtures.values()){
  let id:string|null=f.id;const seen=new Set<string>();
  while(id&&!seen.has(id)){
   const stage=slots.get(id);if(stage!==undefined){assigned.set(f.id,stage);break;}
   seen.add(id);id=fixtures.get(id)?.source_fixture_id??null;
  }
 }
 return assigned;
}
export function filterRegisteredFixtures(fixtures:Fixture[],status:string,division:string,assignments:ReadonlyMap<string,string>){
 return fixtures.filter(f=>(!division||assignments.get(f.id)===division)&&(status==='all'||(status==='accepted'?eligibleResult(f):!eligibleResult(f)&&!['superseded','voided'].includes(f.status))));
}
