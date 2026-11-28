// Shadow-only retrospective analysis; accepted results, rosters and original sanctions remain unchanged.
import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {calculateDisciplineTariff,TARIFF_ID} from '../../supabase/functions/manage-matches/discipline-tariff.ts';
import {operationsView,executeOperation,availabilityFor} from '../../supabase/functions/manage-matches/v2/operations.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
const [dec,contextual,out]=process.argv.slice(2);
const read=(dir,f)=>JSON.parse(fs.readFileSync(path.join(dir,f))),sha=x=>createHash('sha256').update(competitionJSON(x)).digest('hex');
const opening=read(dec,'opening.json'),final=read(contextual,'final-journal.json'),view=operationsView(final),original=sha(final);
const calendar=[{month:'2026-12',dir:dec,id:opening.plan.id},...['2027-01','2027-02','2027-03','2027-04'].map(month=>({month,dir:contextual,id:read(contextual,month+'-transition.json').plan.id}))];
const ids=new Set(calendar.map(x=>x.id)),pastIds=new Set(view.active.filter(r=>!ids.has(r.competitionId)).map(r=>r.id));
const dispositions=view.decisions.filter(d=>pastIds.has(d.sourceResultId)),rows=[],records=[],players=new Map();let verifiedRegistration=false;
for(const period of calendar){
 const stats={month:period.month,matches:0,fouls:0,ordinary:0,standardTimed:0,serious:0,cases:0,warnings:0,automaticSuspensions:0,commissionerReviews:0,automaticBanMatches:0};
 const accepted=view.active.filter(r=>r.competitionId===period.id).sort((a,b)=>a.sequence-b.sequence);
 for(const source of accepted){
  stats.matches++;
  const w=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(period.dir,source.fixtureId+'.json.gz')))),p=w.payload,result=p.result;
  assert.equal(sha(result),source.resultSHA256);assert.equal(sha(w.payload),w.sha256);
  for(const q of result.players)players.set(q.id,q.name);
  for(const e of result.events.filter(e=>e.type==='foul')){stats.fouls++;if(e.data.serious)stats.serious++;else {stats.ordinary++;if(e.data.shortHanded)stats.standardTimed++;}}
  const proposed=calculateDisciplineTariff(source,result.events,view.active,dispositions);
  assert.equal(proposed.length,source.discipline.length);stats.cases+=proposed.length;
  for(const d of proposed){
   records.push({month:period.month,fixtureId:source.fixtureId,matchDate:source.matchDate,playerName:players.get(d.playerId),...d});
   if(d.kind==='commissioner-review'){stats.commissionerReviews++;continue;} // No invented commissioner decisions.
   if(d.kind==='warning')stats.warnings++;else {stats.automaticSuspensions++;stats.automaticBanMatches+=d.matches;}
   const originalDecision=view.decisions.find(x=>x.caseId===d.caseId);assert(originalDecision);
   dispositions.push({caseId:d.caseId,sourceResultId:source.id,playerId:d.playerId,matches:d.matches,reason:d.reason,sequence:originalDecision.sequence});
   // Demonstrate compatibility with the existing audited discipline operation, on an isolated prefix only.
   if(!verifiedRegistration&&period.month==='2026-12'&&d.kind==='automatic-suspension'&&source.discipline.length===1){
    const events=final.events.filter(e=>e.revision<=source.sequence),state={...final,revision:source.sequence,events};
    const op={type:'discipline',caseId:d.caseId,matches:d.matches,reason:d.reason};
    const cmd={id:'isolated-tariff-unit-rehearsal',expectedRevision:state.revision,at:final.events.find(e=>e.revision===source.sequence).at,operation:op};
    const next=executeOperation(state,cmd,{id:'isolated-tariff-commissioner',role:'commissioner'});
    assert(operationsView(next.state).suspensions.some(s=>s.playerId===d.playerId&&s.matches===1&&s.sourceResultId===source.id));
    assert.equal(executeOperation(next.state,cmd,{id:'isolated-tariff-commissioner',role:'commissioner'}).added,false);
    verifiedRegistration=true;
   }
  }
 }
 assert.equal(stats.cases,stats.warnings+stats.automaticSuspensions+stats.commissionerReviews);rows.push(stats);console.log(JSON.stringify(stats));
}
assert(verifiedRegistration);assert.equal(sha(final),original);
const totals=Object.fromEntries(Object.keys(rows[0]).filter(k=>k!=='month').map(k=>[k,rows.reduce((s,r)=>s+r[k],0)]));
const report={status:'passed',policy:TARIFF_ID,scope:'shadow classification of retained accepted league-rehearsal results; historical match eligibility not resimulated; manual review outcomes unresolved, no live writes',priorAcceptedMatches:pastIds.size,rows,totals,isolatedOperationAndRetryPassed:true,originalJournalUnchanged:true};
fs.mkdirSync(out,{recursive:true});fs.writeFileSync(path.join(out,'summary.json'),JSON.stringify(report,null,2)+'\n',{flag:'wx'});fs.writeFileSync(path.join(out,'private-case-decisions.json'),JSON.stringify(records,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify({status:'passed',totals}));
