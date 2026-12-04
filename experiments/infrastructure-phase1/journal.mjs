// Shadow reducer, never an authority. The backend checkpoint retains compact accepted
// evidence (including voided rows) for corrections; clients receive requested projections only.
import {sha} from './evidence.mjs';
export const MAX_TAIL=64, ZERO='0'.repeat(64);
const copy=structuredClone;
const bytes=x=>Buffer.byteLength(JSON.stringify(x));
function verifyRows(rows,revision,head){
  if(!Array.isArray(rows)||!Number.isSafeInteger(revision)||revision<0||!(/^[a-f0-9]{64}$/).test(head))throw Error('Invalid chain cursor');
  for(const row of rows){
    if(row.revision!==revision+1||row.previousSHA256!==head||sha(head+row.payloadText)!==row.eventSHA256)throw Error('Journal chain mismatch');
    const event=JSON.parse(row.payloadText);
    if(event.revision!==row.revision)throw Error('Journal revision mismatch');
    revision=row.revision;head=row.eventSHA256;
  }
  return {revision,head};
}
function reduce(v,e){
  const op=e.operation;
  switch(op.type){
    case 'accept': {
      if(!e.accepted)throw Error('Missing accepted evidence');
      if(e.accepted.replaces){
        const original=v.results.find(r=>r.id===e.accepted.replaces);
        if(!original)throw Error('Missing replacement source');
        const correctionId=original.voidedBy??e.id;
        for(const r of v.results)if(!r.voidedBy&&r.sequence>original.sequence&&r.matchDate>=original.matchDate&&r.playerIds.some(id=>e.accepted.playerIds.includes(id))&&!v.reviews.some(x=>x.resultId===r.id&&x.correctionId===correctionId))
          v.reviews.push({id:e.id+':'+r.id,resultId:r.id,correctionId,resolvedBy:null});
      }
      v.results.push(copy(e.accepted));break;
    }
    case 'discipline': {
      const source=v.results.find(r=>r.discipline.some(c=>c.id===op.caseId));
      if(!source)throw Error('Missing discipline source');
      const c=source.discipline.find(c=>c.id===op.caseId);
      v.decisions.push({id:e.id,caseId:c.id,sourceResultId:source.id,playerId:c.playerId,matches:op.matches,sequence:e.revision,reason:op.reason});break;
    }
    case 'correct': {
      const source=v.results.find(r=>r.id===op.resultId);
      if(!source)throw Error('Missing correction source');
      source.voidedBy=e.id;
      for(const r of v.results)if(!r.voidedBy&&r.sequence>source.sequence&&r.matchDate>=source.matchDate&&r.playerIds.some(id=>source.playerIds.includes(id)))
        v.reviews.push({id:e.id+':'+r.id,resultId:r.id,correctionId:e.id,resolvedBy:null});
      for(const r of v.reviews)if(r.resultId===source.id&&!r.resolvedBy)r.resolvedBy=e.id;
      break;
    }
    case 'resolve-review': {
      const r=v.reviews.find(r=>r.id===op.reviewId);if(!r)throw Error('Missing review');r.resolvedBy=e.id;break;
    }
    case 'close': if(!v.closedCompetitionIds.includes(op.competitionId))v.closedCompetitionIds.push(op.competitionId);break;
    case 'reopen': v.closedCompetitionIds=v.closedCompetitionIds.filter(id=>id!==op.competitionId);break;
    case 'attempt': break;
    default: throw Error('Unknown journal event');
  }
}
function seal(checkpoint){return {checkpoint,sha256:sha(JSON.stringify(checkpoint))};}
export function createCheckpoint(scope,rows,expected){
  if(typeof scope!=='string'||!scope)throw Error('Missing scope');
  const cursor=verifyRows(rows,0,ZERO);
  if(cursor.revision!==expected.revision||cursor.head!==expected.head)throw Error('Unexpected stream head');
  const view={results:[],decisions:[],reviews:[],closedCompetitionIds:[]};
  for(const r of rows)reduce(view,JSON.parse(r.payloadText));
  return seal({version:1,scope,...cursor,view});
}
export function advanceCheckpoint(saved,trusted,rows,expected){
  // trusted digest and cursor must come from the authoritative transaction, not the caller's blob.
  const c=saved.checkpoint;
  if(saved.sha256!==trusted.sha256||sha(JSON.stringify(c))!==trusted.sha256||c.scope!==trusted.scope||c.head!==trusted.head||c.revision!==trusted.revision||c.version!==1)throw Error('Untrusted checkpoint');
  if(rows.length>MAX_TAIL)throw Error('Tail exceeds bound; refresh checkpoint');
  const cursor=verifyRows(rows,c.revision,c.head);
  if(cursor.revision!==expected.revision||cursor.head!==expected.head)throw Error('Stale or incomplete journal tail');
  const view=copy(c.view);for(const r of rows)reduce(view,JSON.parse(r.payloadText));
  return seal({...c,...cursor,view});
}
export function shadowView(checkpoint,beforeSequence=Infinity){
  const {results,decisions,reviews,closedCompetitionIds}=copy(checkpoint.view);
  const active=results.filter(r=>!r.voidedBy&&r.sequence<beforeSequence),ids=new Set(active.map(r=>r.id));
  return {results,active,injuries:active.flatMap(r=>r.injuries),suspensions:decisions.filter(d=>d.sequence<beforeSequence&&d.matches>0&&ids.has(d.sourceResultId)).map(d=>({
    id:d.id,playerId:d.playerId,sourceResultId:d.sourceResultId,matches:d.matches,servedBy:active.filter(r=>r.sequence>d.sequence&&r.suspensionService.includes(d.id)).map(r=>r.id)
  })),decisions,reviews,closedCompetitionIds};
}
export function fixtureProjection(checkpoint,{playerIds,teamIds,matchDate,competitionId}){
  if(!Array.isArray(playerIds)||playerIds.length>70||new Set(playerIds).size!==playerIds.length||!Array.isArray(teamIds)||teamIds.length!==2||!competitionId||!/^\d{4}-\d{2}-\d{2}$/.test(matchDate))throw Error('Invalid fixture projection scope');
  const v=shadowView(checkpoint),players=new Set(playerIds);
  const availability=playerIds.map(playerId=>{
    const injuryIds=v.injuries.filter(x=>x.playerId===playerId&&x.startsOn<=matchDate&&x.recoveredOn>matchDate).map(x=>x.id).sort();
    const suspensionIds=v.suspensions.filter(x=>x.playerId===playerId&&x.servedBy.length<x.matches).map(x=>x.id).sort();
    return {playerId,eligible:!injuryIds.length&&!suspensionIds.length,injuryIds,suspensionIds};
  });
  const records=teamIds.map(teamId=>{
    const row={teamId,played:0,wins:0,losses:0,pointsFor:0,pointsAgainst:0};
    for(const r of v.active.filter(r=>r.competitionId===competitionId&&r.teamIds.includes(teamId))){
      const side=r.teamIds.indexOf(teamId);row.played++;if(r.winner===side)row.wins++;else row.losses++;
      row.pointsFor+=r.scores[side];row.pointsAgainst+=r.scores[1-side];
    }return row;
  });
  const openReviews=v.reviews.filter(r=>!r.resolvedBy&&v.results.some(x=>x.id===r.resultId&&x.playerIds.some(id=>players.has(id))));
  // No fixed bound on unique applicable injuries/cases: return a fail-closed overflow
  // rather than truncate eligibility or silently omit a review.
  const out={scope:checkpoint.scope,revision:checkpoint.revision,head:checkpoint.head,availability,records,openReviewCount:openReviews.length,competitionClosed:v.closedCompetitionIds.includes(competitionId)};
  if(bytes(out)>65536)throw Error('Projection exceeds response budget; explicit review required');
  return out;
}
// Form eligibility uses official kickoff/acceptance metadata, not journal date alone.
// Keep the verified complete dataset and its evidence digest on the backend; transmit
// only the results of the existing resolver. No replacement of the existing pin digest.
export async function projectForm(fixture,history,cutoff){
  const {resolveStreaks}=await import('../../supabase/functions/manage-matches/v2/conditions.js');
  return resolveStreaks(fixture,history,cutoff);
}
