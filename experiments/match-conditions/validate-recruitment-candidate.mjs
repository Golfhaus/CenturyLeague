import fs from 'node:fs';
import assert from 'node:assert/strict';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
const frozen=JSON.parse(fs.readFileSync(process.argv[2]));
const moderate={freeAgentMargin:.55,exchangeMargin:.65,continuityBase:.25,continuityUsage:.50,performanceWeight:.20,successWeight:.15,changeFriction:.08,evidence:{}};
// Synthetic 2-club stress: markedly different tactical preferences, not new empirical history.
const clubs=frozen.clubs.slice(0,2).map((c,i)=>({...c,tactics:Object.fromEntries(Object.keys(c.tactics).map(k=>[k,i?5:1]))}));
const players=frozen.players.slice(0,100).map((p,i)=>({...p,teamId:clubs[Math.floor(i/35)]?.id??null,dateOfBirth:'2002-01-01',ratings:Object.fromEntries(Object.keys(p.ratings).map(k=>[k,i<70?10:2]))}));
const pair1=['aerialMarking','strength','tackling','speed','stamina'],pair2=['groundBallSkill','agility','kickingAccuracy','awareness','decisionMaking'];
for(const [i,a,b] of [[0,18,2],[35,2,18]]){for(const k of pair1)players[i].ratings[k]=a;for(const k of pair2)players[i].ratings[k]=b;}
const base={...frozen,clubs,players,placements:clubs.map(c=>[c.id]),outgoingMonth:'2027-01',nextStart:'2027-02-01',lastMatch:'2027-01-30',targetFreeAgents:30,seed:'recruitment-stress-fixed'};
const r=await calculateTransition(base,moderate);
assert(r.summary.exchanges>0,'Strong mutual benefit must still permit exchanges');assert.equal(r.summary.rostered,70);assert.equal(r.summary.signings,0);
assert.deepEqual(await calculateTransition(base,moderate),r);
const f=await calculateTransition({...frozen,founding:true,outgoingMonth:'2026-11',nextStart:'2026-12-01',lastMatch:'2026-12-04',placements:[]},moderate);
assert.equal(f.transactions.length,0);assert.equal(f.summary.rostered,630);
await assert.rejects(calculateTransition(base,{...moderate,exchangeMargin:.4}),/Invalid recruitment policy/);
await assert.rejects(calculateTransition(base,{...moderate,evidence:{x:{clubId:'x',usage:2,performance:0}}}),/Invalid recruitment evidence/);
console.log(JSON.stringify({status:'passed',strongMutualExchange:r.summary.exchanges,foundingMovement:f.transactions.length}));
