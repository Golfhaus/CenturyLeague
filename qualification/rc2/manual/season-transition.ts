// Isolated deterministic season transition calculation. Never writes live competition data.
import {advanceRatingsOneSeason, retirementProbability, shouldRetire} from '../generate-players/simulation/development.ts';
import type {DevelopmentProfile} from '../generate-players/simulation/development.ts';
import {ageYearsOnDate, isEntryWindowTriggerMonth} from '../generate-players/simulation/calendar.ts';
import {evaluateUnsignedPoolExit, marketPercentiles} from '../generate-players/simulation/poolLifecycle.ts';
import {generatePlayerBatch} from '../generate-players/simulation/batch.ts';
import {calculateRoleRatings} from '../generate-players/simulation/roleRatings.ts';
import {normalizeFullName} from '../generate-players/simulation/identity.ts';
import {createRandom} from '../generate-players/simulation/random.ts';
import {ATTRIBUTE_KEYS} from '../generate-players/simulation/types.ts';
import type {Ratings,CompetitionCategory} from '../generate-players/simulation/types.ts';
import {assessPopulation} from './population-calendar.ts';
import {reserveFloor} from './movement-calendar.ts';
export const TRANSITION_VERSION='century-season-transition-v1';
export const ROSTER_SIZE=35;
export type Player={id:string;firstName:string;lastName:string;dateOfBirth:string;ratings:Ratings;profile:DevelopmentProfile;teamId:string|null;status:'active'|'retired'|'exited_pool';peakOverall:number;unsignedMonths:number;previouslyRostered:boolean;monthsSinceRelease:number|null;twelveMonthOverallTrend:number;recentPerformance?:number;entryClass?:string;availableOn?:string;generated?:unknown};
export type Club={id:string;name:string;coachId:string;coachName:string;tactics:Record<string,number>};
export type Input={firstMatchday?:string;otherSignedIds?:string[];otherAvailableIds?:string[];calendarDevelopment?:boolean;poolKey:string;leagueKey:string;category:CompetitionCategory;outgoingMonth:string;nextStart:string;lastMatch:string;founding:boolean;seed:string;clubs:Club[];placements:string[][];players:Player[];reservedNames:string[];targetFreeAgents:number};
// Experimental recruitment policy, separate from frozen v1 receipts and lifecycle randomness.
export type RecruitmentEvidence={clubId:string;usage:number;performance:number};
export type ClubRecruitmentContext={relativeFinish:number;movement:"promoted"|"relegated"|"unchanged";roleNeed:Record<string,number>};
export type RecruitmentPolicy={freeAgentMargin:number;exchangeMargin:number;continuityBase:number;continuityUsage:number;performanceWeight:number;successWeight:number;changeFriction:number;evidence:Record<string,RecruitmentEvidence>;context?:Record<string,ClubRecruitmentContext>};
export type Claim={clubId:string;playerId:string;releaseId?:string;rank:number};
export type Transaction={day:string;kind:'signing'|'release'|'exchange'|'retirement'|'pool-exit';playerId:string;from:string|null;to:string|null;counterpartyPlayerId?:string;contested?:boolean;conditional?:boolean;supplementary?:boolean;reason?:string};
const check=(value:unknown,message:string)=>{if(!value)throw Error(message);};
const order=(a:string,b:string)=>a<b?-1:a>b?1:0;
const date=(d:string)=>{check(/^\d{4}-\d{2}-\d{2}$/.test(d)&&new Date(d+'T00:00:00Z').toISOString().slice(0,10)===d,'Invalid calendar date');return d;};
const dayAfter=(d:string)=>new Date(Date.parse(date(d)+'T00:00:00Z')+86400000).toISOString().slice(0,10);
const byId=<T extends {id:string}>(a:T,b:T)=>order(a.id,b.id);
const active=(p:Player)=>p.status==='active';
const roster=(players:Player[],id:string)=>players.filter(p=>active(p)&&p.teamId===id);
const eligible=(p:Player,day:string)=>active(p)&&p.teamId===null&&(!p.availableOn||p.availableOn<=day);
const mean=(a:number[])=>a.reduce((s,x)=>s+x,0)/a.length;
function seededGroup(group:string[],seed:string){const a=[...group].sort(order),rng=createRandom(seed);for(let i=a.length-1;i>0;i--){const j=Math.floor(rng.next()*(i+1));[a[i],a[j]]=[a[j],a[i]];}return a;}
export function initialPriority(placements:string[][],seed:string){return placements.flatMap((g,i)=>seededGroup(g,seed+':tie:'+i));}
function release(p:Player,day:string){p.teamId=null;p.previouslyRostered=true;p.monthsSinceRelease=0;p.unsignedMonths=0;p.availableOn=dayAfter(day);}
function sign(p:Player,club:string){p.teamId=club;p.previouslyRostered=true;p.monthsSinceRelease=null;p.unsignedMonths=0;delete p.availableOn;}
// Replay by effective league date, never wall time. The Dec 28 receipt is final.
export const AWARD_RELEASE_START='2026-12-29';
type AwardSelection={club:Club;team:Player[];eligibleCuts:Set<string>};
type AwardContext={clubs:Club[];evaluator:Pick<Evaluator,'score'|'margin'>};

// Compare both players with exactly the same teammates. Only opening incumbents
// can be cut in this round. Rebuild after each signing, including vacancy fills.
function awardChoices(players:Player[],context:AwardContext){
 const states=new Map<string,AwardSelection>();
 for(const club of context.clubs){
  const team=roster(players,club.id);
  states.set(club.id,{club,team,eligibleCuts:new Set(team.map(p=>p.id))});
 }
 const cache=new Map<Claim,Claim|null>();
 function choose(claim:Claim,incoming:Player):Claim|null{
  if(cache.has(claim))return cache.get(claim)!;
  const state=states.get(claim.clubId);
  if(!state)return null;
  const {club,team,eligibleCuts}=state;
  if(team.length<ROSTER_SIZE)return claim;
  const {evaluator}=context;
  const margin=evaluator.margin(club,team,false);
  let best:Player|undefined,bestGain=-Infinity;
  for(const incumbent of team){
   if(!eligibleCuts.has(incumbent.id))continue;
   const peers=team.filter(p=>p!==incumbent);
   const offered=evaluator.score(incoming,club,peers);
   const retained=evaluator.score(incumbent,club,peers);
   const gain=offered-retained;
   if(offered>retained+margin && (gain>bestGain ||
      (gain===bestGain && best && byId(incumbent,best)<0))){
    best=incumbent;bestGain=gain;
   }
  }
  const choice=best?{...claim,releaseId:best.id}:null;
  cache.set(claim,choice);
  return choice;
 }
 function refresh(id:string){
  const state=states.get(id)!;
  state.team=roster(players,id);
  for(const claim of cache.keys())if(claim.clubId===id)cache.delete(claim);
 }
 return {choose,refresh};
}
/** Simultaneous submission; consume priority only for a still-contested successful award. */
export function resolveClaims(players:Player[],priority:string[],claims:Claim[],day:string,context?:AwardContext){
 const choices=context?awardChoices(players,context):null;
 const transactions:Transaction[]=[],decisions:{claim:Claim;outcome:string}[]=[];
 const pending=[...claims].sort((a,b)=>a.rank-b.rank||order(a.clubId,b.clubId)||order(a.playerId,b.playerId));
 const ids=new Map(players.map(p=>[p.id,p]));
 const seen=new Set<string>(),releaseSeen=new Set<string>(),vacancyCount=new Map<string,number>();
 // Validate submissions against opening inventory. Distinct release targets and vacant positions.
 for(let i=0;i<pending.length;){const c=pending[i],p=ids.get(c.playerId),r=c.releaseId?ids.get(c.releaseId):undefined;
  const key=c.clubId+'|'+c.playerId,releaseKey=c.clubId+'|'+c.releaseId;
  if(!priority.includes(c.clubId)||!Number.isSafeInteger(c.rank)||c.rank<1||!p||!eligible(p,day)||seen.has(key)||(c.releaseId&&(!r||!active(r)||r.teamId!==c.clubId||releaseSeen.has(releaseKey)))){decisions.push({claim:c,outcome:'invalid'});pending.splice(i,1);continue;}
  if(choices && c.releaseId)throw Error('Ranked claims cannot preselect a release');
  if(!choices && !c.releaseId){const n=(vacancyCount.get(c.clubId)??0)+1;if(n>ROSTER_SIZE-roster(players,c.clubId).length){decisions.push({claim:c,outcome:'invalid capacity'});pending.splice(i,1);continue;}vacancyCount.set(c.clubId,n);}
  seen.add(key);if(c.releaseId)releaseSeen.add(releaseKey);i++;
 }
 const valid=(c:Claim)=>{const p=ids.get(c.playerId),r=c.releaseId?ids.get(c.releaseId):null;return !!p&&eligible(p,day)&&(choices?!!choices.choose(c,p):c.releaseId?!!r&&active(r)&&r.teamId===c.clubId:roster(players,c.clubId).length<ROSTER_SIZE);};
 while(pending.length){
  for(let i=pending.length-1;i>=0;i--)if(!valid(pending[i])){decisions.push({claim:pending[i],outcome:'unavailable or invalidated'});pending.splice(i,1);}
  if(!pending.length)break;
  const counts=new Map<string,number>();for(const c of pending)counts.set(c.playerId,(counts.get(c.playerId)??0)+1);
  const submitted=pending.find(c=>counts.get(c.playerId)===1)??pending.find(c=>c.clubId===priority.find(id=>pending.some(q=>q.clubId===id)))!;
  // Invalidated alternatives have already been removed from the contest count.
  const c=choices?choices.choose(submitted,ids.get(submitted.playerId)!)!:submitted;
  const contested=counts.get(c.playerId)!>1;
  if(c.releaseId){release(ids.get(c.releaseId)!,day);transactions.push({day,kind:'release',playerId:c.releaseId,from:c.clubId,to:null,conditional:true});}
  sign(ids.get(c.playerId)!,c.clubId);transactions.push({day,kind:'signing',playerId:c.playerId,from:null,to:c.clubId,contested,conditional:!!c.releaseId});
  decisions.push({claim:c,outcome:contested?'contested award':'uncontested award'});
  if(contested){priority.splice(priority.indexOf(c.clubId),1);priority.push(c.clubId);}
  pending.splice(pending.indexOf(submitted),1);
  choices?.refresh(c.clubId);
 }
 return {transactions,decisions};
}
const roleCache=new WeakMap<Ratings,ReturnType<typeof calculateRoleRatings>>();
function roleOf(p:Player){let r=roleCache.get(p.ratings);if(!r){r=calculateRoleRatings(p.ratings);roleCache.set(p.ratings,r);}return r;}
function valuation(p:Player,club:Club,same:number){
 const r=p.ratings,t=club.tactics,f=(key:string)=>(t[key]??3)/5;
 const role=roleOf(p),roles=[role.defensiveRating,role.centralRating,role.attackingRating];
 const fit=mean([r.aerialMarking*f('aerial_emphasis')+r.groundBallSkill*(1-f('aerial_emphasis')),r.strength*f('physicality')+r.agility*(1-f('physicality')),r.tackling*f('defensive_posture')+r.kickingAccuracy*(1-f('defensive_posture')),r.speed*f('tempo')+r.awareness*(1-f('tempo')),r.stamina*f('running_movement_emphasis')+r.decisionMaking*(1-f('running_movement_emphasis'))]);
 const depth=Math.max(-2,Math.min(2,(11-same)/4)),versatility=mean(roles)-role.overallRating;
 // Founding quality / fit / need / upside weighting; performance evidence optional (not invented).
 return .55*role.overallRating+.25*fit+.12*(role.overallRating+depth+versatility*.25)+.08*p.profile.developmentPotential+(p.recentPerformance??0)*.035;
}
function recruitmentEvaluator(input:Input,policy?:RecruitmentPolicy){
 const original=new Map(input.players.map(p=>[p.id,p.teamId]));
 const placements=input.placements.flat(),contextScores=new Map<string,number>(),coachStyle=new Map<string,number>();
 // Stable individual coach tendencies and bounded monthly scouting impressions.
 const unit=(s:string)=>{let h=2166136261;for(let i=0;i<s.length;i++)h=Math.imul(h^s.charCodeAt(i),16777619);h^=h>>>16;h=Math.imul(h,0x85ebca6b);h^=h>>>13;h=Math.imul(h,0xc2b2ae35);return ((h^(h>>>16))>>>0)/4294967295;};
 const contextValue=(p:Player,c:Club)=>{const x=policy?.context?.[c.id];if(!x)return 0;
  const key=c.id+'|'+p.id;let value=contextScores.get(key);if(value!==undefined)return value;
  let style=coachStyle.get(c.id);if(style===undefined){style=unit('coach-development-v1:'+c.coachId);coachStyle.set(c.id,style);}
  const role=roleOf(p),need=x.roleNeed[role.bestRole]??0,age=ageYearsOnDate(p.dateOfBirth,input.nextStart);
  // Need rewards attainable skill in the relevant role, not just a generic new-player bonus.
  const roleQuality=role[role.bestRole+'Rating' as 'defensiveRating'|'centralRating'|'attackingRating'];
  const upside=Math.max(0,Math.min(1,(25-age)/7))*Math.max(0,Math.min(1,(p.profile.developmentPotential-8)/12));
  const scouting=(unit('coach-fit-v1:'+c.coachId+':'+p.id)-.5)*.30+(unit('coach-scouting-v1:'+input.outgoingMonth+':'+c.coachId+':'+p.id)-.5)*(original.get(p.id)===c.id?.16:.36);
  value=.30*need*Math.max(-1,Math.min(1,(roleQuality-10)/5)) + (.25+.35*style)*upside + scouting;
  contextScores.set(key,value);return value;
 };
 // A valuation depends on roster composition only through the count of players
 // in the candidate's best role. Keep the exact floating-point scoring order.
 const valuationCache=new WeakMap<Player,Map<Club,number[]>>();
 function scoreWithSameRole(p:Player,c:Club,same:number){
  // Ratings and evidence are fixed throughout the recruitment rounds. The
  // mutable assignment affects which roster is scored, never the score itself.
  let clubs=valuationCache.get(p);if(!clubs){clubs=new Map();valuationCache.set(p,clubs);}
  let counts=clubs.get(c);if(!counts){counts=[];clubs.set(c,counts);}
  const cached=counts[same];if(cached!==undefined)return cached;
  const base=valuation(p,c,same);if(!policy)return counts[same]=base;
  const e=policy.evidence[p.id],observed=e?.performance??0;
  // Reward observed contribution only; missing evidence is neutral. Continuity belongs to the incumbent club.
  const established=original.get(p.id)===c.id;
  const success=Math.max(0,placements.indexOf(c.id))/Math.max(1,placements.length-1);
  const ctx=policy.context?.[c.id],relative=ctx?.relativeFinish??success;
  return counts[same]=base+policy.performanceWeight*observed+contextValue(p,c)+(established?policy.continuityBase+policy.continuityUsage*(e?.clubId===c.id?e.usage:0)+policy.successWeight*relative:0);
 }
 return {scoreWithSameRole,score(p:Player,c:Club,team:Player[]){
  const role=roleOf(p).bestRole;
  return scoreWithSameRole(p,c,team.reduce((n,q)=>n+Number(roleOf(q).bestRole===role),0));
 },margin(c:Club,team:Player[],exchange:boolean){
  if(!policy)return .20;
  // Increasing disruption cost, not a cap: a sufficiently valuable move still wins.
  const changes=team.filter(p=>original.get(p.id)!==c.id).length;
  const ctx=policy.context?.[c.id],urgency=ctx?(.10*(2*ctx.relativeFinish-1)+(ctx.movement==='relegated'?-.10:ctx.movement==='promoted'?-.06:0)):0;
  const margin=(exchange?policy.exchangeMargin:policy.freeAgentMargin)+urgency+policy.changeFriction*changes;return ctx?Math.max(.15,margin):margin;
 }};
}
type Evaluator=ReturnType<typeof recruitmentEvaluator>;
function proposeClaims(players:Player[],clubs:Club[],day:string,evaluator:Evaluator,rankOnly:boolean){
 const pool=players.filter(p=>eligible(p,day)),claims:Claim[]=[];
 for(const c of clubs){const team=roster(players,c.id),ranked=pool.map(p=>({p,score:evaluator.score(p,c,team)})).sort((a,b)=>b.score-a.score||byId(a.p,b.p)),weak=team.map(p=>({p,score:evaluator.score(p,c,team.filter(q=>q.id!==p.id))})).sort((a,b)=>a.score-b.score||byId(a.p,b.p));
  const vacancies=ROSTER_SIZE-team.length;let i=0;
  for(;i<Math.min(vacancies,ranked.length);i++)claims.push({clubId:c.id,playerId:ranked[i].p.id,rank:i+1});
  // Keep the opening shortlist and bid order. In the new policy the depth
  // comparison screens bids only. It never commits a particular release.
  for(let j=0;i<ranked.length&&j<weak.length;i++,j++){if(ranked[i].score<=weak[j].score+evaluator.margin(c,team,false))break;claims.push(rankOnly?{clubId:c.id,playerId:ranked[i].p.id,rank:i+1}:{clubId:c.id,playerId:ranked[i].p.id,releaseId:weak[j].p.id,rank:i+1});}
 }
 return claims;
}
function exchanges(players:Player[],clubs:Club[],day:string,evaluator:Evaluator){
 const transactions:Transaction[]=[],moved=new Set<string>();
 // Each pair may agree multiple independent exchanges; no player moves twice in this phase.
 for(let i=0;i<clubs.length;i++)for(let j=i+1;j<clubs.length;j++){
  const a=clubs[i],b=clubs[j],ra=roster(players,a.id),rb=roster(players,b.id);
  const candidates: {p:Player;q:Player;gain:number}[]=[];const ma=evaluator.margin(a,ra,true),mb=evaluator.margin(b,rb,true);
  // Precompute both incoming valuations and incumbent removal valuations.
  // Before the pair's trades the roster and role counts are fixed. An incoming
  // player's score varies only if the removed player has that same best role.
  // The existing live-roster recheck below still governs every accepted trade.
  const counts=(team:Player[])=>{const n={defensive:0,central:0,attacking:0};for(const p of team)n[roleOf(p).bestRole]++;return n;};
  const ca=counts(ra),cb=counts(rb);
  const values=(team:Player[],own:Club,other:Club,ownCount:typeof ca,otherCount:typeof ca)=>team.filter(p=>!moved.has(p.id)).map(p=>{
   const role=roleOf(p).bestRole;
   return {p,role,own:evaluator.scoreWithSameRole(p,own,ownCount[role]-1),
    incoming:evaluator.scoreWithSameRole(p,other,otherCount[role]),
    incomingSame:otherCount[role]>0?evaluator.scoreWithSameRole(p,other,otherCount[role]-1):0};
  });
  const av=values(ra,a,b,ca,cb),bv=values(rb,b,a,cb,ca);
  for(const p of av)for(const q of bv){
   const same=p.role===q.role;
   const ga=(same?q.incomingSame:q.incoming)-p.own,gb=(same?p.incomingSame:p.incoming)-q.own;
   if(ga>ma&&gb>mb)candidates.push({p:p.p,q:q.p,gain:ga+gb});
  }
  candidates.sort((x,y)=>y.gain-x.gain||byId(x.p,y.p)||byId(x.q,y.q));
  for(const {p,q} of candidates){if(moved.has(p.id)||moved.has(q.id))continue;
   const av=roster(players,a.id).filter(x=>x.id!==p.id),bv=roster(players,b.id).filter(x=>x.id!==q.id);
   if(evaluator.score(q,a,av)-evaluator.score(p,a,av)<=evaluator.margin(a,roster(players,a.id),true)||evaluator.score(p,b,bv)-evaluator.score(q,b,bv)<=evaluator.margin(b,roster(players,b.id),true))continue;
   sign(p,b.id);sign(q,a.id);moved.add(p.id);moved.add(q.id);transactions.push({day,kind:'exchange',playerId:p.id,from:a.id,to:b.id,counterpartyPlayerId:q.id},{day,kind:'exchange',playerId:q.id,from:b.id,to:a.id,counterpartyPlayerId:p.id});
  }
 }
 return transactions;
}
async function uuid(seed:string){const b=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(seed))).slice(0,16);b[6]=(b[6]&15)|128;b[8]=(b[8]&63)|128;const h=Array.from(b,x=>x.toString(16).padStart(2,'0')).join('');return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);}
// The rehearsal drains the iterator. A daily worker must stop at the current date.
export async function calculateTransition(input:Input,policy?:RecruitmentPolicy){
 const steps=transitionSteps(input,policy);
 let result=await steps.next();
 while(!result.done) result=await steps.next();
 return result.value;
}
export async function* transitionSteps(input:Input,policy?:RecruitmentPolicy){
 if(policy){check([policy.freeAgentMargin,policy.exchangeMargin,policy.continuityBase,policy.continuityUsage,policy.performanceWeight,policy.successWeight,policy.changeFriction].every(x=>Number.isFinite(x)&&x>=0)&&policy.exchangeMargin>policy.freeAgentMargin,'Invalid recruitment policy');check(Object.values(policy.evidence).every(e=>Number.isFinite(e.usage)&&e.usage>=0&&e.usage<=1&&Number.isFinite(e.performance)&&Math.abs(e.performance)<=1),'Invalid recruitment evidence');if(policy.context){check(input.clubs.every(c=>{const x=policy.context![c.id];return x&&Number.isFinite(x.relativeFinish)&&x.relativeFinish>=0&&x.relativeFinish<=1&&['promoted','relegated','unchanged'].includes(x.movement)&&['defensive','central','attacking'].every(r=>Number.isFinite(x.roleNeed[r])&&x.roleNeed[r]>=0&&x.roleNeed[r]<=1);})&&Object.keys(policy.context).length===input.clubs.length,'Invalid recruitment context');}}
 const evaluator=recruitmentEvaluator(input,policy);
 const {poolKey,leagueKey,category,outgoingMonth,nextStart,lastMatch,founding,seed}=input;
 // Historical receipts use the original month boundary. New previews supply an approved fixture date.
 const revised=!founding && input.firstMatchday!==undefined;
 const end=revised?date(input.firstMatchday!):nextStart;
 if(revised) check(end>=nextStart && end.slice(0,7)===nextStart.slice(0,7),'Invalid opening fixture');
 const localIds=new Set(input.players.map(p=>p.id));
 const otherSigned=new Set((input.otherSignedIds??[]).filter(id=>!localIds.has(id)));
 const otherAvailable=new Set((input.otherAvailableIds??[]).filter(id=>!localIds.has(id)&&!otherSigned.has(id)));
 const minimum=reserveFloor(input.clubs.length*ROSTER_SIZE+otherSigned.size);
 const targetFreeAgents=revised?minimum:input.targetFreeAgents;
 check(poolKey&&leagueKey&&seed&&['men','women'].includes(category),'Invalid transition scope');
 date(outgoingMonth+'-01');date(nextStart);date(lastMatch);
 const expectedNext=new Date(outgoingMonth+'-01T00:00:00Z');expectedNext.setUTCMonth(expectedNext.getUTCMonth()+1);
 check(nextStart===expectedNext.toISOString().slice(0,10),'Next season must be the next calendar month');
 check(founding?outgoingMonth==='2026-11'&&poolKey==='century-men'&&category==='men':lastMatch.startsWith(outgoingMonth)&&dayAfter(lastMatch)<end,'Invalid transition dates');
 check(Number.isSafeInteger(targetFreeAgents)&&targetFreeAgents>0&&(revised||targetFreeAgents<=2000),'Invalid pool target');
 const clubs=structuredClone(input.clubs).sort(byId),players=structuredClone(input.players).sort(byId),clubIds=clubs.map(c=>c.id);
 check(clubs.length>0&&new Set(clubIds).size===clubs.length&&new Set(clubs.map(c=>c.coachId)).size===clubs.length,'Invalid club/coach set');
 check(new Set(players.map(p=>p.id)).size===players.length&&players.every(p=>active(p)&&(!p.teamId||clubIds.includes(p.teamId))&&ATTRIBUTE_KEYS.every(k=>Number.isFinite(p.ratings[k])&&p.ratings[k]>=1&&p.ratings[k]<=20)),'Invalid active player population');
 check(clubIds.every(id=>roster(players,id).length===ROSTER_SIZE),'Outgoing roster must contain 35 players');
 const placed=input.placements.flat();
 check(founding||placed.length===clubs.length&&new Set(placed).size===clubs.length&&placed.every(id=>clubIds.includes(id)),'Final placements required for every club');
 const priority=founding?[]:initialPriority(input.placements,seed),initial=[...priority],transactions:Transaction[]=[],development=[],attrition=[],rounds=[];
 const start=founding?null:dayAfter(lastMatch),effective=start??nextStart;
 const calendarResults=input.calendarDevelopment?new Map(assessPopulation(poolKey,nextStart,players).map(p=>[p.playerId,p])):null;
 const retiring=new Set<string>();
 const checkpoint=()=>{
  for(const p of players) if(retiring.has(p.id)){
   transactions.push({day:nextStart,kind:'retirement',playerId:p.id,from:p.teamId,to:null});
   p.status='retired';p.teamId=null;
  }
 };
 for(const p of players){const age=ageYearsOnDate(p.dateOfBirth,outgoingMonth+'-01'),before=calculateRoleRatings(p.ratings).overallRating;
  const calendarResult=calendarResults?.get(p.id);
  const result=calendarResult?{ratings:calendarResult.ratings,overallRating:calendarResult.overallAfter,breakoutAttributes:calendarResult.breakoutAttributes}:advanceRatingsOneSeason(p.ratings,age,p.profile,seed+':development:'+p.id);
  p.ratings=Object.fromEntries(ATTRIBUTE_KEYS.map(k=>[k,Math.round(result.ratings[k]*10000)/10000])) as Ratings;const nextAge=ageYearsOnDate(p.dateOfBirth,nextStart);
  p.peakOverall=Math.max(p.peakOverall,before,result.overallRating);
  const probability=founding?0:retirementProbability({ageYears:nextAge,peakOverall:p.peakOverall,currentOverall:result.overallRating,longevity:p.profile.longevity,recovery:p.ratings.recovery,retirementTendency:p.profile.retirementTendency});
  const retired=!founding&&shouldRetire(probability,seed+':retirement:'+p.id);
  development.push({playerId:p.id,ageYears:nextAge,probability,retired,overallBefore:before,overallAfter:result.overallRating,breakoutAttributes:result.breakoutAttributes});
  if(retired&&revised) retiring.add(p.id);
  else if(retired){transactions.push({day:effective,kind:'retirement',playerId:p.id,from:p.teamId,to:null});p.status='retired';p.teamId=null;}
  else if(!p.teamId){p.unsignedMonths++;if(p.monthsSinceRelease!==null)p.monthsSinceRelease++;}
 }
 const month=Number(outgoingMonth.slice(5)),quarterly=!founding&&isEntryWindowTriggerMonth(month);
 let entryClass:string|null=null,entryCount=0;
 if(quarterly||revised){
  const unsigned=players.filter(p=>active(p)&&!p.teamId&&!retiring.has(p.id)),percentiles=marketPercentiles(unsigned.map(p=>({id:p.id,overallRating:calculateRoleRatings(p.ratings).overallRating})));
  if(quarterly) for(const p of unsigned){const args={ageYears:ageYearsOnDate(p.dateOfBirth,nextStart),unsignedMonths:p.unsignedMonths,marketPercentile:percentiles.get(p.id)!,twelveMonthOverallTrend:p.twelveMonthOverallTrend,previouslyRostered:p.previouslyRostered,monthsSinceRelease:p.monthsSinceRelease,careerPersistence:p.profile.careerPersistence,freeAgentCount:unsigned.length+(revised?otherAvailable.size:0),targetFreeAgentCount:targetFreeAgents};
   const result=evaluateUnsignedPoolExit(args,seed+':attrition:'+p.id);attrition.push({playerId:p.id,...args,...result});if(result.exited){p.status='exited_pool';transactions.push({day:effective,kind:'pool-exit',playerId:p.id,from:null,to:null});}
  }
  const monthName=(d:string)=>new Intl.DateTimeFormat('en-US',{month:'long',timeZone:'UTC'}).format(new Date(d+'T00:00:00Z'));
  entryClass=monthName(outgoingMonth+'-01')+'–'+monthName(nextStart)+' '+nextStart.slice(0,4)+' Entry Class';
  entryCount=Math.max(0,clubs.length*ROSTER_SIZE+targetFreeAgents-players.filter(active).length
    +(revised?retiring.size-otherAvailable.size:0));
  if(!quarterly) entryClass=entryCount?nextStart.slice(0,7)+' Reserve Supplement':null;
  if(entryCount){const names=new Set([...input.reservedNames,...players.filter(active).map(p=>normalizeFullName(p.firstName,p.lastName))]);const batch=generatePlayerBatch({seed:seed+':entry',competitionCategory:category,count:entryCount,seasonStart:nextStart,entryType:'entry_window',entryClassLabel:entryClass!,reservedFullNames:[...names]});
   for(let i=0;i<batch.players.length;i++){const p=batch.players[i];p.ratings=Object.fromEntries(ATTRIBUTE_KEYS.map(k=>[k,Math.round(p.ratings[k]*10000)/10000])) as Ratings;const role=calculateRoleRatings(p.ratings);p.roleRatings={defensive:role.defensiveRating,central:role.centralRating,attacking:role.attackingRating,overall:role.overallRating,bestRole:role.bestRole};players.push({id:await uuid(seed+':entry-id:'+i),firstName:p.firstName,lastName:p.lastName,dateOfBirth:p.dateOfBirth,ratings:p.ratings,profile:p.metadata,teamId:null,status:'active',peakOverall:p.roleRatings.overall,unsignedMonths:0,previouslyRostered:false,monthsSinceRelease:null,twelveMonthOverallTrend:0,entryClass:entryClass!,availableOn:effective,generated:p});}
  }
 }
 if(start){for(let day=start;day<end;day=dayAfter(day)){
   if(revised && day===nextStart) checkpoint();
   const rankOnly=revised && day>=AWARD_RELEASE_START;
   const before=[...priority],claims=proposeClaims(players,clubs,day,evaluator,rankOnly);
   const result=resolveClaims(players,priority,claims,day,rankOnly?{clubs,evaluator}:undefined);
   transactions.push(...result.transactions);const trades=exchanges(players,clubs,day,evaluator);transactions.push(...trades);
   if(dayAfter(day)===end){for(const id of priority){const c=clubs.find(c=>c.id===id)!;while(roster(players,id).length<ROSTER_SIZE){const team=roster(players,id),best=players.filter(p=>eligible(p,day)).map(p=>({p,score:evaluator.score(p,c,team)})).sort((a,b)=>b.score-a.score||byId(a.p,b.p))[0]?.p;check(best,'Insufficient eligible free agents: registration blocked');sign(best,id);transactions.push({day,kind:'signing',playerId:best.id,from:null,to:id,supplementary:true});}}}
   rounds.push({day,priorityBefore:before,priorityAfter:[...priority],claims,decisions:result.decisions,tradeCount:trades.length/2});
   if(revised) yield structuredClone({day,round:rounds[rounds.length-1],
     transactions:transactions.filter(t=>t.day===day),
     entrants:day===start?players.filter(p=>p.generated&&p.entryClass===entryClass).map(p=>({id:p.id,name:p.firstName+" "+p.lastName})):[]});
  }}
 if(revised && end===nextStart) checkpoint();
 if(revised) check(players.filter(p=>active(p)&&!p.teamId).length+otherAvailable.size>=minimum,'Reserve below floor');
 check(clubIds.every(id=>roster(players,id).length===ROSTER_SIZE),'Incomplete starting roster');
 check(new Set(players.map(p=>p.id)).size===players.length,'Duplicate player ID');
 const rosters=clubs.map(c=>({teamId:c.id,coachId:c.coachId,matchTeam:{id:c.id,name:c.name,coach:{name:c.coachName,tactics:c.tactics},players:roster(players,c.id).sort(byId).map(p=>({id:p.id,name:p.firstName+' '+p.lastName,ratings:p.ratings}))}}));
 const registrationPlayers=players.map(p=>({...p,roleRatings:calculateRoleRatings(p.ratings),ageYears:ageYearsOnDate(p.dateOfBirth,nextStart)}));
 return {...(revised?{firstMatchday:end,minimum,roundTime:'10:00 America/New_York'}:{}),version:policy?'century-season-transition-v1-recruitment-candidate':TRANSITION_VERSION,...(policy?{recruitmentPolicy:policy}:{}),poolKey,leagueKey,category,outgoingMonth,nextStart,lastMatch,founding,windowStart:start,entryClass,entryCount,initialPriority:initial,finalPriority:priority,development,attrition,rounds,transactions,players:registrationPlayers,rosters,coachMoratorium:nextStart<'2027-05-01',summary:{players:players.length,active:players.filter(active).length,freeAgents:players.filter(p=>active(p)&&!p.teamId).length,retired:development.filter(p=>p.retired).length,exited:attrition.filter(p=>p.exited).length,developed:development.length,clubs:clubs.length,rostered:rosters.length*ROSTER_SIZE,signings:transactions.filter(t=>t.kind==='signing').length,exchanges:transactions.filter(t=>t.kind==='exchange').length/2}};
}
