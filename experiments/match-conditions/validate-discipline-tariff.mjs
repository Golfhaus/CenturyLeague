import assert from 'node:assert/strict';
import {calculateDisciplineTariff,WARNING_REASON} from '../../supabase/functions/manage-matches/discipline-tariff.ts';
const player='player-a';
function fixture(i,fouls=[],opts={}){
 const id='result-'+i,events=fouls.map((serious,j)=>({id:j+1,type:'foul',playerId:player,data:{serious,shortHanded:serious||j===1}}));
 const discipline=fouls.some(Boolean)||fouls.length>=3?[{id:id+':case',playerId:player,eventIds:events.map(e=>e.id),reason:fouls.some(Boolean)?'serious_foul_review':'repeated_fouls_review'}]:[];
 return {source:{id,sequence:i*10,matchDate:'2026-12-'+String(i).padStart(2,'0'),voidedBy:opts.voided?'void':null,availability:{players:[{playerId:player,eligible:opts.eligible!==false}]},discipline},events};
}
function decide(current,history=[],decisions=[]){return calculateDisciplineTariff(current.source,current.events,[...history.map(x=>x.source),current.source],decisions);}
function receipt(f,matches,reason='Recorded commissioner decision'){return {caseId:f.source.discipline[0].id,sourceResultId:f.source.id,playerId:player,matches,sequence:f.source.sequence+1,reason};}
const ordinary=fixture(1,[false,false]),warning=fixture(1,[false,false,false]),serious=fixture(2,[true]),repeat=fixture(2,[false,false,false]),multiple=fixture(2,[true,true]),mixed=fixture(2,[true,false,false]),extreme=fixture(2,[false,false,false,false,false]);
assert.deepEqual(decide(ordinary),[]);assert.equal(decide(warning)[0].kind,'warning');assert.equal(decide(serious)[0].matches,1);assert.equal(decide(repeat,[warning],[receipt(warning,0,WARNING_REASON)])[0].matches,1);
assert.equal(decide(serious,[warning],[receipt(warning,0,WARNING_REASON)])[0].kind,'commissioner-review');
assert.equal(decide(multiple)[0].kind,'commissioner-review');assert.equal(decide(mixed)[0].kind,'commissioner-review');assert.equal(decide(extreme)[0].kind,'commissioner-review');
const prior=fixture(1,[true]);assert.equal(decide(serious,[prior],[receipt(prior,1)])[0].kind,'commissioner-review');assert.equal(decide(serious,[prior],[receipt(prior,0)])[0].matches,1);
assert.equal(decide(serious,[prior],[])[0].kind,'commissioner-review');
const expired=fixture(8,[true]),played=Array.from({length:6},(_,j)=>fixture(j+2,[]));assert.equal(decide(expired,[prior,...played],[receipt(prior,1)])[0].matches,1);
const unavailable=played.map(x=>({...x,source:{...x.source,availability:{players:[{playerId:player,eligible:false}]}}}));assert.equal(decide(expired,[prior,...unavailable],[receipt(prior,1)])[0].kind,'commissioner-review');
const voided=fixture(1,[true],{voided:true});assert.equal(decide(serious,[voided],[receipt(voided,1)])[0].matches,1);
assert.deepEqual(decide(serious,[],[receipt(serious,1)]),[]);assert.throws(()=>calculateDisciplineTariff(serious.source,[],[serious.source],[]),/incident evidence/);
assert.throws(()=>calculateDisciplineTariff(serious.source,serious.events,[],[]),/Active accepted/);
const bad=structuredClone(serious);bad.events[0].data.shortHanded=false;assert.throws(()=>decide(bad),/short-handed/);
assert.deepEqual(decide(serious,[prior],[receipt(prior,1)]),decide(serious,[prior],[receipt(prior,1)]));
console.log(JSON.stringify({status:'passed',cases:19,inMatchUnchanged:true,caseRetryNoDuplicate:true,voidedAndUnavailableHistoryExcluded:true,missingEvidenceRejected:true}));
