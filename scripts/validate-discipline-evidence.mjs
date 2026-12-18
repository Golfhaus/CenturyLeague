import assert from 'node:assert/strict';
import {projectMatchFouls,caseFouls,playingClock,penaltyAssessment,readMatchFouls} from '../apps/player-registry/src/lib/discipline-evidence.ts';

const teams=[{id:'a',name:'Fixture A'},{id:'b',name:'Fixture B'}],players=[{id:'p1',name:'Alex Defender',side:0},{id:'p2',name:'Jordan Carrier',side:1}];
const fixture={id:'fixture-a',proposalId:'proposal-a',acceptedId:'accepted-a',status:'accepted',matchDate:'2026-12-01',teams,scores:[100,85]};
const event=(id,type,values={})=>({id,type,quarter:3,playingSeconds:1220,elapsedSeconds:1400,...values});
const foul=(id,playerId,otherPlayerId,side,x,serious,shortHanded,durationSeconds,scoreAllowed)=>event(id,'foul',{side,playerId,otherPlayerId,x,y:30,data:{serious,shortHanded,durationSeconds,scoreAllowed}});
const events=[
 event(1,'carry',{side:1,playerId:'p2'}),
 foul(2,'p1','p2',0,30,false,false,0,false),
 event(3,'score',{data:{scores:[60,52]}}),
 event(4,'carry',{side:1,playerId:'p2'}),
 foul(5,'p1','p2',0,90,true,true,300,true),
 event(6,'score',{data:{scores:[60,52],kind:'bonus'}}),
 event(7,'carry',{side:0,playerId:'p1'}),
 foul(8,'p2','p1',1,160,false,true,120,false),
 foul(9,'p1','p2',0,100,false,false,0,true),
 event(10,'score',{data:{scores:[100,85]}})
];
const review={id:fixture.proposalId,fixtureId:fixture.id,result:{id:fixture.id,status:'complete',scores:fixture.scores,input:{teams},config:{fieldLength:180},players,events}};
const incident={id:'case-a',fixtureId:fixture.id,playerId:'p1',eventIds:[2,5,9],reason:'serious_foul_review'};
const before=JSON.stringify(review),match=projectMatchFouls(review,fixture);
const own=caseFouls(match,incident);
assert.deepEqual(own.map(e=>[e.eventId,e.score,e.serious]),[[2,[0,0],false],[5,[60,52],true],[9,[60,52],false]]);
assert.equal(own[1].victim,'Jordan Carrier');
assert.equal(own[1].victimClub,'Fixture B');
assert.equal(own[1].offenderClub,'Fixture A');
assert.equal(own[1].ballCarrier,true);
assert.equal(own[2].ballCarrier,false);
assert.equal(own[0].location,'Offender’s defensive half · 30 m from own end');
assert.equal(own[1].location,'Midfield · 90 m from own end');
assert.equal(own[2].location,'Offender’s attacking half · 100 m from own end');
assert.equal(own[2].scoreAllowed,true);
assert.equal(penaltyAssessment(own[0]),'No short-handed penalty assessed');
assert.equal(penaltyAssessment(own[1]),'5:00 short-handed penalty assessed');
assert.equal(playingClock(own[1].playingSeconds),'20:20');
const reverse=caseFouls(match,{...incident,playerId:'p2',eventIds:[8]})[0];
assert.equal(reverse.location,'Offender’s defensive half · 20 m from own end');
assert.equal(penaltyAssessment(reverse),'2:00 short-handed penalty assessed');
assert.deepEqual(reverse.score,[60,52]);
assert.equal(JSON.stringify(review),before,'Projection must not change the source record');
for(const invalid of [{status:'voided'},{status:'superseded'},{acceptedId:null},{proposalId:'other'},{scores:[100,84]},{teams:[...teams].reverse()}])
 assert.throws(()=>projectMatchFouls(review,{...fixture,...invalid}),/does not match/);
for(const invalid of [{fixtureId:'other'},{playerId:'p2'},{eventIds:[2,5]},{eventIds:[2,5,8]},{eventIds:[2,5,5]},{eventIds:[]}])
 assert.throws(()=>caseFouls(match,{...incident,...invalid}));
const reordered=structuredClone(review);reordered.result.events[1].id=1;
assert.throws(()=>projectMatchFouls(reordered,fixture),/order/);
const missing=structuredClone(review);delete missing.result.events[4].otherPlayerId;delete missing.result.events[4].x;delete missing.result.events[4].data;delete missing.result.events[2].data.scores;
const unknown=caseFouls(projectMatchFouls(missing,fixture),incident)[1];
assert.equal(unknown.victim,null);assert.equal(unknown.location,null);assert.equal(unknown.score,null);assert.equal(unknown.serious,null);assert.equal(penaltyAssessment(unknown),'Short-handed assessment not recorded');
assert.equal(playingClock(null),'Not recorded');
const cache=new Map();let reads=0;
const first=readMatchFouls(cache,'accepted-source',fixture,async()=>{reads++;return review;});
const second=readMatchFouls(cache,'accepted-source',fixture,async()=>{reads++;throw Error('duplicate read');});
assert.equal(first,second);assert.equal(await first,await second);assert.equal(reads,1);
await assert.rejects(readMatchFouls(cache,'unavailable',fixture,async()=>{throw Error('network failure');}),/network failure/);
assert.equal(cache.has('unavailable'),false);
assert.deepEqual(await readMatchFouls(cache,'unavailable',fixture,async()=>review),match);
console.log(JSON.stringify({status:'passed',checks:'recorded event/score/field/penalty context, repeated fouls, unknown values, accepted source validation, no mutation, deduplication and retry',liveWrites:0}));
