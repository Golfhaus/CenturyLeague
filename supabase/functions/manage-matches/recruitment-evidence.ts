/** The same bounded contribution estimator for rehearsals and canonical accepted results. */
import {calculateRoleRatings} from '../generate-players/simulation/roleRatings.ts';
import type {Player,RecruitmentEvidence,RecruitmentPolicy} from './season-transition.ts';
export const MODERATE_RECRUITMENT={freeAgentMargin:.55,exchangeMargin:.65,continuityBase:.25,continuityUsage:.50,performanceWeight:.20,successWeight:.15,changeFriction:.08} as const;
export type EvidenceMatch={fixtureId:string;resultId:string;resultSHA256:string;teamIds:string[];playingSeconds:number;players:{id:string;side:number;secondsPlayed:number;stats:Record<string,number>}[];availability:{playerId:string;eligible:boolean}[]};
const weights:Record<string,number>={completedPasses:1,catches:.5,interceptions:2,recoveries:1,tackles:2,spoils:1.5,ballUpsWon:1.5,points:.5,turnovers:-2};
const check=(v:unknown,m:string)=>{if(!v)throw Error(m);};
export function recruitmentEvidence(players:Player[],matches:EvidenceMatch[]):Record<string,RecruitmentEvidence>{
 const original=new Map(players.map(p=>[p.id,p])),seen=new Set<string>(),accum=new Map<string,{clubId:string;seconds:number;available:number;actions:number;role:string}>();
 for(const m of [...matches].sort((a,b)=>a.fixtureId.localeCompare(b.fixtureId))){
  check(!seen.has(m.fixtureId)&&!!m.resultId&&/^[a-f0-9]{64}$/.test(m.resultSHA256)&&m.teamIds.length===2&&m.teamIds[0]!==m.teamIds[1]&&Number.isFinite(m.playingSeconds)&&m.playingSeconds>0,'Invalid accepted recruitment match');seen.add(m.fixtureId);
  const ids=new Set<string>(),av=new Map(m.availability.map(a=>[a.playerId,a.eligible]));check(m.players.length===70&&av.size===70&&m.availability.length===70,'Incomplete accepted recruitment stats');
  for(const q of m.players){const p=original.get(q.id),clubId=m.teamIds[q.side];check(!ids.has(q.id)&&p&&p.teamId===clubId&&av.has(q.id)&&typeof av.get(q.id)==='boolean'&&Number.isFinite(q.secondsPlayed)&&q.secondsPlayed>=0&&q.secondsPlayed<=m.playingSeconds+1e-6&&Object.values(q.stats).every(v=>Number.isFinite(v)&&v>=0),'Invalid accepted player evidence');ids.add(q.id);
   check(av.get(q.id)||q.secondsPlayed===0,'Unavailable player has playing time');
   const n=accum.get(q.id)??{clubId,seconds:0,available:0,actions:0,role:calculateRoleRatings(p!.ratings).bestRole};n.seconds+=q.secondsPlayed;if(av.get(q.id))n.available+=m.playingSeconds;n.actions+=Object.entries(weights).reduce((s,[k,w])=>s+w*(q.stats[k]??0),0);accum.set(q.id,n);
  }
 }
 const groups=new Map<string,number[]>();for(const n of accum.values())if(n.seconds>=3600){const g=groups.get(n.role)??[];g.push(n.actions/n.seconds*3600);groups.set(n.role,g);}
 return Object.fromEntries([...accum.entries()].map(([id,n])=>{const group=groups.get(n.role)??[],rate=n.seconds?n.actions/n.seconds*3600:0,percentile=group.length?group.filter(x=>x<rate).length/group.length:.5;return [id,{clubId:n.clubId,usage:n.available?Math.min(1,n.seconds/n.available):0,performance:n.seconds?Math.max(-1,Math.min(1,2*percentile-1))*n.seconds/(n.seconds+10800):0}];}));
}
export function moderateRecruitment(players:Player[],matches:EvidenceMatch[]):RecruitmentPolicy{return {...MODERATE_RECRUITMENT,evidence:recruitmentEvidence(players,matches)};}
