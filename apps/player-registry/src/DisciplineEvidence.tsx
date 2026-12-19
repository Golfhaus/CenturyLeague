import {useEffect,useState} from 'react';
import {request} from './lib/match-api';
import type {Review} from './lib/match-api';
import {caseFouls,penaltyAssessment,playingClock,readMatchFouls} from './lib/discipline-evidence';
import type {EvidenceCache,IncidentCase,IncidentFixture,MatchFoulEvidence,FoulEvidence} from './lib/discipline-evidence';

function participant(name:string|null,club:string|null) {
  return name?(club?name+' ('+club+')':name):'Not recorded';
}

export default function DisciplineEvidence({incident,fixture,competition,official,cache}:{incident:IncidentCase;fixture?:IncidentFixture;competition:string;official:boolean;cache:EvidenceCache}){
  const [attempt,setAttempt]=useState(0);
  const [state,setState]=useState<{key:string;match?:MatchFoulEvidence;fouls?:FoulEvidence[];error?:boolean}|null>(null);
  const sourceKey=fixture?.status==='accepted'&&fixture.proposalId&&fixture.acceptedId
    ? JSON.stringify([official,competition,fixture.id,fixture.acceptedId,fixture.proposalId]):null;
  const caseKey=sourceKey?JSON.stringify([sourceKey,incident.id,incident.playerId,incident.eventIds,attempt]):null;
  useEffect(()=>{
    if(!sourceKey||!caseKey||!fixture)return;
    let active=true;
    const body=official
      ? {action:'official-proposal',competitionId:competition,proposalId:fixture.proposalId}
      : {action:'rehearsal-proposal',rehearsalId:competition,proposalId:fixture.proposalId};
    readMatchFouls(cache,sourceKey,fixture,()=>request<Review>(body)).then(match=>{
      const fouls=caseFouls(match,incident);
      if(active)setState({key:caseKey,match,fouls});
    }).catch(()=>{if(active)setState({key:caseKey,error:true});});
    return()=>{active=false;};
  },[sourceKey,caseKey,cache]);
  if(!sourceKey||!caseKey)return <p className="match-note">Recorded incident detail is unavailable for this case. The original referral remains unchanged.</p>;
  const loaded=state?.key===caseKey?state:null;
  if(!loaded)return <p className="match-note" role="status">Loading recorded foul evidence…</p>;
  if(loaded.error||!loaded.match||!loaded.fouls)return <div className="discipline-evidence" role="status"><p>Recorded incident detail could not be verified. The original referral remains unchanged.</p><button className="link-button" onClick={()=>setAttempt(n=>n+1)}>Retry incident details</button></div>;
  const {match,fouls}=loaded,serious=fouls.filter(e=>e.serious===true).length,ordinary=fouls.filter(e=>e.serious===false).length;
  return <div className="discipline-evidence" aria-label="Recorded foul evidence">
    <h5>Recorded match evidence</h5>
    <p>{fixture!.matchDate} · {match.teamNames.join(' vs ')} · {fouls.length} foul{fouls.length===1?'':'s'} ({serious} serious, {ordinary} ordinary{serious+ordinary<fouls.length?', '+(fouls.length-serious-ordinary)+' unclassified':''})</p>
    {fouls.map(foul=><div className="discipline-foul" key={foul.eventId}>
      <h6>{foul.serious===true?'Serious foul':foul.serious===false?'Ordinary foul':'Foul — severity not recorded'} · Event {foul.eventId}</h6>
      <dl>
        <dt>Offending player</dt><dd>{participant(foul.offender,foul.offenderClub)}</dd>
        <dt>Player fouled</dt><dd>{participant(foul.victim,foul.victimClub)}{foul.ballCarrier?' · ball carrier':''}</dd>
        <dt>Match time</dt><dd>{foul.quarter===null?'Quarter not recorded':'Q'+foul.quarter}{foul.playingSeconds!==null?' · '+playingClock(foul.playingSeconds)+' cumulative playing time':''}</dd>
        <dt>Score at incident</dt><dd>{foul.score?match.teamNames.map((team,i)=>team+' '+foul.score![i]).join(' – '):'Not recorded'}</dd>
        <dt>Field location</dt><dd>{foul.location??'Not recorded'}</dd>
        <dt>In-match penalty</dt><dd>{penaltyAssessment(foul)}</dd>
        <dt>Free-kick entitlement</dt><dd>{foul.scoreAllowed===true?'Score allowed (advantage may apply)':foul.scoreAllowed===false?'No direct score (advantage may apply)':'Not recorded'}</dd>
      </dl>
    </div>)}
    <p className="match-note">The current engine does not record a specific foul type, intent, or injury causation. No additional misconduct is inferred.</p>
  </div>;
}
