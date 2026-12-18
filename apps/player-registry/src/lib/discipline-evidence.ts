import type {MatchEvent,MatchResult} from '@century-league/simulation-core';
import type {Review} from './match-api';

export type IncidentCase = {id:string;playerId:string;fixtureId?:string;eventIds:number[];reason:string};
export type IncidentFixture = {id:string;proposalId:string|null;acceptedId:string|null;status:string;matchDate:string;teams:{id:string;name:string}[];scores:number[]|null};

export type FoulEvidence = {
  eventId:number; playerId:string; offender:string|null; offenderClub:string|null;
  victim:string|null; victimClub:string|null; ballCarrier:boolean;
  quarter:number|null; playingSeconds:number|null; score:[number,number]|null;
  location:string|null; serious:boolean|null; shortHanded:boolean|null;
  durationSeconds:number|null; scoreAllowed:boolean|null;
};
export type MatchFoulEvidence = {fixtureId:string;teamNames:[string,string];fouls:FoulEvidence[]};

const finiteNonnegative=(n:unknown):n is number=>typeof n==='number'&&Number.isFinite(n)&&n>=0;
const flag=(v:unknown)=>typeof v==='boolean'?v:null;
const pair=(v:unknown):v is [number,number]=>Array.isArray(v)&&v.length===2&&v.every(n=>Number.isSafeInteger(n)&&n>=0);

// Use the offending side's direction of play: side 0 advances toward increasing x.
// Coordinates describe the ball's recorded location, not a reconstructed body position.
function fieldLocation(e:MatchEvent,result:MatchResult):string|null {
  const length=result.config?.fieldLength;
  if(!finiteNonnegative(length)||length===0||!finiteNonnegative(e.x)||e.x>length||(e.side!==0&&e.side!==1))return null;
  const distance=e.side===0?e.x:length-e.x;
  const half=distance===length/2?'Midfield':distance<length/2?'Offender’s defensive half':'Offender’s attacking half';
  return half+' · '+Math.round(distance)+' m from own end';
}

/** Project only from an already accepted fixture's existing, integrity-checked proposal.
 * Do not retain, regenerate, or mutate the full match record in the review workspace. */
export function projectMatchFouls(review:Review,fixture:IncidentFixture):MatchFoulEvidence {
  const result=review.result;
  if(fixture.status!=='accepted'||!fixture.acceptedId||!fixture.proposalId||
    review.id!==fixture.proposalId||review.fixtureId!==fixture.id||result?.id!==fixture.id||
    !pair(fixture.scores)||!pair(result?.scores)||result.scores.some((v,i)=>v!==fixture.scores![i])||
    result?.status!=='complete'||!Array.isArray(result.events)||
    result.input?.teams?.length!==2||result.input.teams.some((t,i)=>t.id!==fixture.teams[i]?.id))
    throw Error('Accepted match evidence does not match this fixture.');
  const names:[string,string]=[result.input.teams[0].name,result.input.teams[1].name];
  const players=new Map(result.players.map(p=>[p.id,p]));
  const fouls:FoulEvidence[]=[];
  let score:[number,number]|null=[0,0],previous:MatchEvent|undefined,lastId=0;
  for(const e of result.events){
    if(!Number.isSafeInteger(e.id)||e.id<=lastId)throw Error('Recorded event order is inconsistent.');
    lastId=e.id;
    if(e.type==='score')score=pair(e.data?.scores)?[...e.data.scores]:null;
    if(e.type==='foul'&&typeof e.playerId==='string'){
      const offender=players.get(e.playerId),victim=e.otherPlayerId?players.get(e.otherPlayerId):undefined;
      const club=(side:unknown)=>side===0||side===1?names[side]:null;
      fouls.push({
        eventId:e.id,playerId:e.playerId,offender:offender?.name??null,offenderClub:club(e.side),
        victim:victim?.name??null,victimClub:club(victim?.side),
        ballCarrier:Boolean(e.otherPlayerId&&previous?.type==='carry'&&previous.playerId===e.otherPlayerId),
        quarter:Number.isSafeInteger(e.quarter)&&e.quarter>0?e.quarter:null,
        playingSeconds:finiteNonnegative(e.playingSeconds)?e.playingSeconds:null,
        score:score?[...score]:null,location:fieldLocation(e,result),
        serious:flag(e.data?.serious),shortHanded:flag(e.data?.shortHanded),
        durationSeconds:finiteNonnegative(e.data?.durationSeconds)?e.data.durationSeconds:null,
        scoreAllowed:flag(e.data?.scoreAllowed)
      });
    }
    previous=e;
  }
  return {fixtureId:fixture.id,teamNames:names,fouls};
}

/** A review must refer to the exact accepted set of foul events for this player.
 * Unknown or inconsistent case evidence is not replaced with a guessed incident. */
export function caseFouls(match:MatchFoulEvidence,incident:IncidentCase):FoulEvidence[] {
  if(match.fixtureId!==incident.fixtureId||!incident.playerId||!Array.isArray(incident.eventIds)||!incident.eventIds.length)
    throw Error('No linked foul events in this accepted case.');
  const own=match.fouls.filter(e=>e.playerId===incident.playerId);
  const ids=new Set(incident.eventIds);
  if(ids.size!==incident.eventIds.length||own.length!==ids.size||own.some(e=>!ids.has(e.eventId)))
    throw Error('Recorded foul events do not match this case.');
  return own;
}

export function playingClock(seconds:number|null):string {
  if(seconds===null)return 'Not recorded';
  const whole=Math.floor(seconds);
  return Math.floor(whole/60)+':'+String(whole%60).padStart(2,'0');
}

export function penaltyAssessment(foul:FoulEvidence):string {
  if(foul.shortHanded===false)return 'No short-handed penalty assessed';
  if(foul.shortHanded!==true)return 'Short-handed assessment not recorded';
  return foul.durationSeconds!==null&&foul.durationSeconds>0
    ? playingClock(foul.durationSeconds)+' short-handed penalty assessed'
    : 'Short-handed penalty assessed; duration not recorded';
}

export type EvidenceCache=Map<string,Promise<MatchFoulEvidence>>;
/** Share a single read per immutable accepted source, even when several players have cases.
 * Cache only the projected foul evidence for this mounted workspace; failures can be retried. */
export function readMatchFouls(cache:EvidenceCache,key:string,fixture:IncidentFixture,read:()=>Promise<Review>):Promise<MatchFoulEvidence> {
  const existing=cache.get(key);
  if(existing)return existing;
  const pending=Promise.resolve().then(read).then(review=>projectMatchFouls(review,fixture));
  cache.set(key,pending);
  void pending.catch(()=>{if(cache.get(key)===pending)cache.delete(key);});
  return pending;
}
