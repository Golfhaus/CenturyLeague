import assert from 'node:assert/strict';
import {resolveClaims,AWARD_RELEASE_START} from '../supabase/functions/manage-matches/season-transition.ts';

const day='2026-12-29';
assert.equal(AWARD_RELEASE_START,day);
const player=(id,teamId,value)=>({id,teamId,status:'active',value});
const claim=(clubId,playerId,rank)=>({clubId,playerId,rank});
function run({values,targets,claims,priority=Object.keys(values),score=p=>p.value,margin=()=>0.55}){
 const clubs=Object.keys(values).map(id=>({id}));
 const players=clubs.flatMap(({id})=>values[id].map((v,i)=>player(id+i,id,v)));
 players.push(...Object.entries(targets).map(([id,v])=>player(id,null,v)));
 const copy=structuredClone(claims);
 const result=resolveClaims(players,priority,claims,day,{clubs,evaluator:{score,margin}});
 assert.deepEqual(claims,copy);
 assert.ok(clubs.every(c=>players.filter(p=>p.teamId===c.id).length<=35));
 const awards=result.decisions.filter(d=>d.outcome.endsWith('award')).map(d=>d.claim);
 const cuts=result.transactions.filter(t=>t.kind==='release').map(t=>t.playerId);
 assert.deepEqual(cuts,awards.flatMap(a=>a.releaseId?[a.releaseId]:[]));
 assert.ok(cuts.every(id=>players.find(p=>p.id===id).availableOn==='2026-12-30'));
 return {cuts,awards,players,priority,...result};
}
const full=(...weak)=>[...weak,...Array(35-weak.length).fill(18)];
{
 // A loses its first eight bids. Its ninth target must use the best live cut.
 const values={A:full(5,6,7,8,9,10,11,12,13)},targets={},claims=[],priority=[];
 for(let i=1;i<=9;i++){
  const club='B'+i,target='target'+i;
  values[club]=full(4);targets[target]=20-i/2;
  claims.push(claim('A',target,i),claim(club,target,1));
  if(i!==9)priority.push(club);
 }
 priority.push('A','B9');
 const r=run({values,targets,claims,priority});
 assert.deepEqual(r.awards.find(a=>a.clubId==='A'),{...claim('A','target9',9),releaseId:'A0'});
 assert.equal(r.players.find(p=>p.id==='A8').teamId,'A');
 assert.equal(r.priority.at(-1),'A');
}
{
 // Both alternatives use identical teammates. The first signing changes role needs.
 const r=run({values:{A:full(5,6,7)},targets:{x:12,y:11},claims:[claim('A','x',1),claim('A','y',2)],
  score:(p,c,peers)=>p.id==='A1' && peers.some(t=>t.id==='x')?15:p.value});
 assert.deepEqual(r.cuts,['A0','A2']);
}
{
 // A wins x. Its raised disruption cost invalidates y, leaving B uncontested.
 const r=run({values:{A:full(5,6),B:full(5)},targets:{x:10,y:6.6},
  claims:[claim('A','x',1),claim('A','y',2),claim('B','y',1)],
  margin:(c,team)=>0.55+(team.some(p=>p.id==='x')?0.08:0)});
 assert.deepEqual(r.cuts,['A0','B0']);
 assert.deepEqual(r.priority,['A','B']);
 assert.equal(r.transactions.at(-1).contested,false);
}
{
 const r=run({values:{A:full(5).slice(0,34)},targets:{x:1,y:12},claims:[claim('A','x',1),claim('A','y',2)]});
 assert.deepEqual(r.cuts,['A0']);
 assert.equal(r.awards[0].releaseId,undefined);
 assert.ok(r.players.some(p=>p.id==='x' && p.teamId==='A'));
}
{
 const r=run({values:{A:full(7,7)},targets:{x:7.55},claims:[claim('A','x',1)]});
 assert.equal(r.transactions.length,0);
 const t=run({values:{A:full(7,7)},targets:{x:8},claims:[claim('A','x',1),claim('A','x',2)]});
 assert.deepEqual(t.cuts,['A0']);
 const paired=run({values:{A:full(7,7.1)},targets:{x:8},claims:[claim('A','x',1)],
  score:(p,c,peers)=>p.id==='x' && !peers.some(q=>q.id==='A1')?9:p.value});
 assert.deepEqual(paired.cuts,['A1']);
}
console.log('PASS award-time release, priority, role changes, margin, capacity, tie and eligibility');
