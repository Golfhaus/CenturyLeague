// Frozen control, explicit alternative policies, no database writes.
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
import {calculateRoleRatings} from '../../supabase/functions/generate-players/simulation/roleRatings.ts';
const [dec,jan,out]=process.argv.slice(2);
const read=(d,f)=>JSON.parse(fs.readFileSync(path.join(d,f)));
const hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:competitionJSON(x)).digest('hex');
const input=read(jan,'input.json'),manifest=read(jan,'manifest.json'),baseline=read(jan,'transition.json').result;
assert.equal(hash(input),manifest.inputSHA256);
for(const [f,h] of Object.entries(manifest.decemberSourceSHA256))assert.equal(hash(fs.readFileSync(path.join(dec,f))),h);
const summary=read(dec,'summary.json'),journal=read(dec,'final-journal.json');
const accepted=new Map(journal.events.filter(e=>e.accepted&&!e.accepted.voidedBy).map(e=>[e.accepted.fixtureId,e.accepted]));
const original=new Map(input.players.map(p=>[p.id,p]));
const accum=new Map();const weights={completedPasses:1,catches:.5,interceptions:2,recoveries:1,tackles:2,spoils:1.5,ballUpsWon:1.5,points:.5,turnovers:-2};
for(const row of summary.rows){
 const id=row.accepted.slotId,a=accepted.get(row.accepted.fixtureId);assert(a);assert.equal(a.resultSHA256,row.resultSHA256);
 const wrapped=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dec,id+'.json.gz'))));
 const p=wrapped.payload,r=p.result;assert.equal(hash(r),row.resultSHA256);assert.equal(p.acceptedEvent.accepted.id,row.accepted.resultId);
 for(const q of r.players){const person=original.get(q.id),clubId=r.input.teams[q.side].id;assert.equal(person.teamId,clubId);
  const n=accum.get(q.id)??{clubId,seconds:0,available:0,actions:0,role:calculateRoleRatings(person.ratings).bestRole};
  n.seconds+=q.secondsPlayed;if(a.availability.players.find(v=>v.playerId===q.id)?.eligible)n.available+=r.playingSeconds;
  n.actions+=Object.entries(weights).reduce((s,[k,w])=>s+w*(q.stats[k]??0),0);accum.set(q.id,n);
 }
}
assert.equal(summary.rows.length,50);assert.equal(accum.size,630);
// Compare action rates only within rating-derived roles; shrink short playing samples toward neutral.
const groups=new Map();
for(const n of accum.values())if(n.seconds>=3600){const group=groups.get(n.role)??[];group.push(n.actions/n.seconds*3600);groups.set(n.role,group);}
const evidence={};for(const [id,n] of accum){const group=groups.get(n.role)??[];const rate=n.seconds?n.actions/n.seconds*3600:0;
 const percentile=group.length?group.filter(x=>x<rate).length/group.length:.5;
 evidence[id]={clubId:n.clubId,usage:n.available?Math.min(1,n.seconds/n.available):0,performance:n.seconds?Math.max(-1,Math.min(1,2*percentile-1))*n.seconds/(n.seconds+10800):0};
}
// Independently replay transactions and priority from outcomes; compare every player and club.
function verifyTransactions(r){
 const membership=new Map(input.players.map(p=>[p.id,p.teamId]));const retired=new Set(),released=new Map();
 for(const p of r.players)if(!membership.has(p.id))membership.set(p.id,null);
 let priority=[...r.initialPriority];for(const round of r.rounds){
  assert.deepEqual(round.priorityBefore,priority);
  for(const d of round.decisions){if(d.outcome==='contested award'){priority.splice(priority.indexOf(d.claim.clubId),1);priority.push(d.claim.clubId);}}
  assert.deepEqual(round.priorityAfter,priority);
 }
 assert.deepEqual(priority,r.finalPriority);
 for(const t of r.transactions){assert.equal(membership.get(t.playerId),t.from);
  if(t.kind==='release'){released.set(t.playerId,t.day);assert(r.transactions.some(q=>q.kind==='signing'&&q.day===t.day&&q.to===t.from&&q.conditional));}
  if(t.kind==='signing')assert.notEqual(released.get(t.playerId),t.day);
  if(t.kind==='exchange')assert(r.transactions.some(q=>q.kind==='exchange'&&q.day===t.day&&q.playerId===t.counterpartyPlayerId&&q.counterpartyPlayerId===t.playerId&&q.from===t.to&&q.to===t.from));
  if(t.kind==='retirement'||t.kind==='pool-exit')retired.add(t.playerId);
  membership.set(t.playerId,t.to);
 }
 for(const p of r.players){assert.equal(p.teamId,membership.get(p.id));assert.equal(p.status!=='active',retired.has(p.id));}
}
const measure=r=>{const final=new Map(r.players.map(p=>[p.id,p]));const clubRows=input.clubs.map(c=>{
 const old=input.players.filter(p=>p.teamId===c.id),retained=old.filter(p=>final.get(p.id)?.teamId===c.id).length;
 const most=old.sort((a,b)=>(accum.get(b.id)?.seconds??0)-(accum.get(a.id)?.seconds??0)||a.id.localeCompare(b.id)).slice(0,15);
 return {name:c.name,changed:35-retained,coreLost:most.filter(p=>final.get(p.id)?.teamId!==c.id).length};});
 return {summary:r.summary,changed:clubRows.reduce((s,c)=>s+c.changed,0),coreLost:clubRows.reduce((s,c)=>s+c.coreLost,0),maxClub:Math.max(...clubRows.map(c=>c.changed)),clubRows,contested:r.transactions.filter(t=>t.contested).length};
};
const control=await calculateTransition(input);assert.equal(hash(control),hash(baseline),'frozen baseline changed');const controlStats=measure(control);verifyTransactions(control);
const variants=[
 {name:'light',freeAgentMargin:.35,exchangeMargin:.45,continuityBase:.15,continuityUsage:.35,performanceWeight:.20,successWeight:.10,changeFriction:.05},
 {name:'moderate',freeAgentMargin:.55,exchangeMargin:.65,continuityBase:.25,continuityUsage:.50,performanceWeight:.20,successWeight:.15,changeFriction:.08},
 {name:'strong',freeAgentMargin:.75,exchangeMargin:.85,continuityBase:.35,continuityUsage:.65,performanceWeight:.20,successWeight:.20,changeFriction:.10},
 {name:'very-strong',freeAgentMargin:.95,exchangeMargin:1.05,continuityBase:.45,continuityUsage:.80,performanceWeight:.20,successWeight:.25,changeFriction:.12}
];
fs.mkdirSync(out,{recursive:true});const results=[];
for(const {name,...params} of variants){const r=await calculateTransition(input,{...params,evidence});const m=measure(r);verifyTransactions(r);
 assert.equal(r.summary.rostered,630);assert.equal(r.summary.active,900);assert.deepEqual(r.development,control.development);assert.deepEqual(r.attrition,control.attrition);assert.equal(r.entryCount,control.entryCount);
 assert.equal(r.rosters.length,18);assert(r.rosters.every(c=>c.matchTeam.players.length===35));assert(r.rosters.every(c=>c.coachId===input.clubs.find(t=>t.id===c.teamId).coachId));
 const replay=await calculateTransition(input,{...params,evidence});assert.equal(hash(replay),hash(r));
 fs.writeFileSync(path.join(out,name+'.json'),competitionJSON(r));results.push({name,params,...m});console.log(JSON.stringify({name,changed:m.changed,coreLost:m.coreLost,signings:m.summary.signings,exchanges:m.summary.exchanges,maxClub:m.maxClub}));
}
fs.writeFileSync(path.join(out,'comparison.json'),JSON.stringify({control:controlStats,variants:results,evidenceCount:Object.keys(evidence).length,verification:'passed: canonical replay, lifecycle equality, transaction and priority reconstruction, all rosters and coaches',inputSHA256:hash(input),baselineSHA256:hash(control),sourceCommit:'58e83a4f22d25fdb06e66b68915a03ee2768f021'},null,2)+'\n');
