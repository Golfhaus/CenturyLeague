import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash,randomUUID} from 'node:crypto';
import {buildPlan,projectSeason,inauguralMembership,validatePolicy} from '../../supabase/functions/manage-matches/season-format.ts';
const policy=JSON.parse(await fs.readFile(new URL('../../docs/season-management/century-league-v1.json',import.meta.url))),cal=JSON.parse(await fs.readFile(new URL('../../docs/season-management/december-calendar-draft.json',import.meta.url)));
const ids=Array.from({length:18},(_,i)=>`00000000-0000-4000-8000-${String(i+1).padStart(12,'0')}`);let i=0;const membership=Object.fromEntries(policy.stages.map(s=>[s.id,ids.slice(i,i+=s.size)]));const customWindows=['2026-12-08','2026-12-11','2026-12-14','2026-12-17','2026-12-21','2026-12-27'].map(x=>x+'T19:00:00-05:00');const args={id:'00000000-0000-4000-8000-000000009999',leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2026-12',timeZone:'America/New_York',policy,membership,openingTuesday:cal.openingTuesday};const p=await buildPlan(args);assert.deepEqual(await buildPlan(args),p);assert.equal(p.slots.length,51);assert.equal(new Set(p.slots.map(f=>f.id)).size,51);assert.equal(p.slots.filter(f=>!f.conditional).length,50);assert.equal(p.slots.filter(f=>f.conditional).length,1);
for(const s of policy.stages.filter(s=>s.kind==='round-robin')){const slots=p.slots.filter(f=>f.stageId===s.id);assert.equal(slots.length,12);for(const id of membership[s.id]){const home=slots.filter(f=>f.homeTeamId===id),away=slots.filter(f=>f.awayTeamId===id);assert.equal(home.length,3);assert.equal(away.length,3);assert.equal(new Set(home.map(f=>f.awayTeamId)).size,3);assert.equal(new Set(away.map(f=>f.homeTeamId)).size,3);const played=slots.filter(f=>[f.homeTeamId,f.awayTeamId].includes(id));assert.deepEqual(played.map(f=>f.round),[1,2,3,4,5,6]);for(let j=1;j<played.length;j++){const prev=new Date(played[j-1].startsAt),cur=new Date(played[j].startsAt);assert.ok((cur-prev)/3600000>=60);}}}
// Exact recovered workbook template: verify dated slots, matchday counts, and prestige pairings.
const original=JSON.parse(await fs.readFile(new URL('../../supabase/functions/manage-matches/season-calendar-v1.json',import.meta.url)));const letterToId=Object.fromEntries(Object.entries(original.teamLabelsByStage).flatMap(([stage,labels])=>labels.map((label,i)=>[label,membership[stage][i]])));
const expectedSlots=original.rows.map(r=>{const date=new Date(Date.parse(cal.openingTuesday+'T00:00:00Z')+r.dayOffset*86400000).toISOString().slice(0,10);return {week:r.week,round:r.round,stageId:r.stageId,startsAt:new Date(date+'T'+r.localTime+':00-05:00').toISOString(),homeTeamId:letterToId[r.homeLabel],awayTeamId:letterToId[r.awayLabel],conditional:r.conditional};});assert.deepEqual(p.slots.map(({id,seed,...r})=>r),expectedSlots);
for(const week of [1,2,3]){const counts={};for(const r of original.rows.filter(r=>r.week===week))counts[r.day+' '+r.localTime]=(counts[r.day+' '+r.localTime]??0)+1;assert.deepEqual(counts,{'Tuesday 19:00':4,'Wednesday 19:00':4,'Friday 19:00':1,'Saturday 14:00':3,'Saturday 19:00':3,'Sunday 14:00':1,'Sunday 18:00':1});}
const prestige=original.rows.filter(r=>r.week===3&&r.round===6).map(r=>[r.homeLabel,r.awayLabel].sort().join(''));for(const pair of ['CD','EF','IJ','KL'])assert.ok(prestige.includes(pair));
const march=await buildPlan({...args,month:'2027-03',openingTuesday:'2027-03-02'});assert.equal(march.slots.find(f=>f.week===1&&f.stageId==='Championship').startsAt,'2027-03-07T23:00:00.000Z');assert.equal(march.slots.find(f=>f.week===2&&f.stageId==='Championship').startsAt,'2027-03-14T22:00:00.000Z');
const cs=p.slots.filter(f=>f.stageId==='Championship'),[champ,challenger]=membership.Championship;assert.deepEqual(cs.map(f=>f.homeTeamId),[champ,challenger,champ]);assert.deepEqual(inauguralMembership({divisions:{...membership,Championship:[challenger,champ]},champion:champ,complete:true}),membership);assert.throws(()=>inauguralMembership({divisions:membership,champion:champ,complete:false}));
const accepted=(f,winnerId,loserScore=60)=>({slotId:f.id,resultId:randomUUID(),fixtureId:f.id,teamIds:[f.homeTeamId,f.awayTeamId],scores:winnerId===f.homeTeamId?[100,loserScore]:[loserScore,100],winner:winnerId===f.homeTeamId?0:1});
const regular=p.slots.filter(f=>f.stageId!=='Championship');const sweep=[accepted(cs[0],champ),accepted(cs[1],champ)];let x=projectSeason(p,sweep);assert.equal(x.stages[0].champion,champ);assert.equal(x.stages[0].slots[2].status,'not-needed');assert.throws(()=>projectSeason(p,[...sweep,accepted(cs[2],challenger)]),/after clinch/);const split=[accepted(cs[0],champ),accepted(cs[1],challenger)];assert.equal(projectSeason(p,split).stages[0].slots[2].status,'scheduled');assert.equal(projectSeason(p,[...split,accepted(cs[2],challenger)]).stages[0].champion,challenger);assert.throws(()=>projectSeason(p,[accepted(cs[2],champ)]),/missing predecessor/);
// Six perfect home wins per group: identical CR, W, GD and mini-table ranking; no extra matches.
const ties=[...sweep,...regular.map(f=>accepted(f,f.homeTeamId))];x=projectSeason(p,ties);assert.equal(x.complete,true);assert.equal(x.finalizable,false);assert.equal(x.pendingDraws.length,4);for(const s of x.stages.slice(1)){assert.ok(s.rows.every(r=>r.credits===6&&r.wins===3&&r.pointDifference===0&&r.rank===1));}
const draws=x.pendingDraws.map(d=>({stageId:d.stageId,teamIds:d.teamIds,order:[...d.teamIds].reverse(),evidence:'Public draw witnessed and recorded by commissioner'}));assert.throws(()=>projectSeason(p,ties,[{...draws[0],order:draws[0].order.slice(1)}]),/Invalid/);assert.throws(()=>projectSeason(p,[],draws),/premature/);const final=projectSeason(p,ties,draws);assert.equal(final.finalizable,true);assert.equal(final.moves.length,8);assert.equal(new Set(final.moves.map(m=>m.teamId)).size,8);assert.deepEqual(Object.values(final.nextMembership).map(x=>x.length),[2,4,4,4,4]);assert.equal(final.nextMembership.Championship[0],champ);assert.equal(final.nextMembership.Championship[1],draws[0].order[0]);assert.ok(final.moves.some(m=>m.teamId===challenger&&m.to==='Division One'));assert.ok(!final.moves.some(m=>m.from==='Division Four'&&m.to!=='Division Three'));
// One club wins every game by >40: 12 win, 3 sweep and 6 defensive credits.
const strong=[...sweep,...regular.map(f=>{const group=membership[f.stageId],a=group.indexOf(f.homeTeamId),b=group.indexOf(f.awayTeamId);return accepted(f,a<b?f.homeTeamId:f.awayTeamId,59);})];const ranked=projectSeason(p,strong);assert.equal(ranked.finalizable,true);assert.equal(ranked.pendingDraws.length,0);for(const s of ranked.stages.slice(1)){const r=s.rows[0];assert.equal(r.credits,21);assert.equal(r.winCredits,12);assert.equal(r.sweepCredits,3);assert.equal(r.defensiveCredits,6);assert.equal(r.wins,6);assert.ok(s.rows.every(x=>x.credits<=21));}assert.equal(projectSeason(p,strong.slice(0,-1)).finalizable,false);assert.throws(()=>projectSeason(p,[strong[0],strong[0]]),/duplicate/);assert.throws(()=>projectSeason(p,[{...strong[0],scores:[99,70]}]),/Invalid accepted/);assert.throws(()=>projectSeason(p,[{...strong[0],slotId:randomUUID()}]),/Unrecognized/);
// Three equal overall records: mini-table wins all equal, A/B tie on mini difference,
// then recursively recomputing their two-team mini-table ranks A above B (A swept B).
const [a,b,c,d]=membership['Division One'],stageGames=regular.filter(f=>f.stageId==='Division One');
const h2h=stageGames.map(f=>{const pair=[f.homeTeamId,f.awayTeamId];if(pair.includes(a)&&pair.includes(b))return accepted(f,a,80);if(pair.includes(b)&&pair.includes(c))return accepted(f,b,75);if(pair.includes(c)&&pair.includes(a))return accepted(f,c,85);const t=pair.find(id=>id!==d),winner=f.homeTeamId===t?t:d;return accepted(f,winner,t===c?(winner===c?70:90):(winner===t?90:80));});
const nested=projectSeason(p,h2h).stages.find(s=>s.stageId==='Division One');assert.deepEqual(nested.rows.map(r=>r.teamId),[a,b,c,d]);assert.deepEqual(nested.rows.slice(0,3).map(r=>[r.credits,r.wins,r.pointDifference]),[[7,3,0],[7,3,0],[7,3,0]]);assert.deepEqual(nested.rows.map(r=>r.rank),[1,2,3,4]);
// A genuine middle-only tie does not require a draw at a promotion/relegation boundary.
const middle=stageGames.map(f=>{const pair=[f.homeTeamId,f.awayTeamId];return accepted(f,pair.includes(a)?a:pair.includes(d)?pair.find(id=>id!==d):f.homeTeamId,60);});const middleTable=projectSeason(p,middle);const middleStage=middleTable.stages.find(s=>s.stageId==='Division One');assert.deepEqual(middleStage.rows.map(r=>r.rank),[1,2,2,4]);assert.equal(middleTable.pendingDraws.length,0);
// Format independence: same player pool, separate event namespace, odd sized single round robin and best of five.
const custom={...policy,id:'regional-cup',version:7,stages:[{id:'Pool A',kind:'round-robin',size:3,legs:1},{id:'Final',kind:'series',size:2,winsRequired:3,hosting:[0,1,0,1,0]}],movement:[],standings:{...policy.standings,win:3,sweep:0,defensive:{threshold:59,credit:0}}};validatePolicy(custom);const cup=await buildPlan({...args,id:randomUUID(),leagueKey:'regional-cup',policy:custom,membership:{'Pool A':ids.slice(0,3),Final:ids.slice(3,5)},windows:{'Pool A':customWindows.slice(0,3),Final:customWindows.slice(0,5)}});assert.equal(cup.slots.length,8);assert.ok(cup.slots.every(s=>!p.slots.some(f=>f.id===s.id)));assert.throws(()=>validatePolicy({...policy,movement:policy.movement.slice(1)}),/preserve/);await assert.rejects(buildPlan({...args,membership:{...membership,'Division Four':[ids[0],...membership['Division Four'].slice(1)]}}),/distinct/);await assert.rejects(buildPlan({...args,openingTuesday:'2026-12-09'}),/Tuesday/);await assert.rejects(buildPlan({...args,openingTuesday:'2026-12-15'}),/fit within/);await assert.rejects(buildPlan({...args,windows:{}}),/Stage windows must match policy/);
console.log(JSON.stringify({status:'passed',slots:51,guaranteed:50,conditional:1,balance:'16 clubs 3 home/3 away; minimum 60 elapsed hours; rematches different weeks',workbookSlotsExact:51,weeklySlotCounts:'passed',daylightSaving:'passed',weekThreePrestige:'passed',maxCredits:21,boundaryDrawCases:4,recursiveMiniTable:'passed',nonBoundarySharedRank:'passed',simultaneousMoves:8,customPolicy:'odd single round robin + best of five',officialWrites:0}));

const flexible=Object.fromEntries(policy.stages.map(s=>[s.id,s.kind==='series'?['2026-12-03','2026-12-13','2026-12-23'].map(d=>d+'T12:00:00-05:00'):customWindows]));
const explicit=await buildPlan({...args,windows:flexible});assert.equal(explicit.calendarPolicy.id,'century-explicit-calendar');assert.equal(explicit.slots.length,51);
const invalid=structuredClone(flexible);invalid['Division One'][1]='2026-12-10T19:00:00-05:00';await assert.rejects(buildPlan({...args,windows:invalid}),/60-hour/);
const gaps=Object.values(membership).flatMap(ids=>ids.flatMap(id=>{const t=p.slots.filter(f=>[f.homeTeamId,f.awayTeamId].includes(id)).map(f=>Date.parse(f.startsAt)).sort((a,b)=>a-b);return t.slice(1).map((x,i)=>(x-t[i])/3600000)}));console.log(JSON.stringify({minimumDecemberGapHours:Math.min(...gaps),gapsChecked:gaps.length,explicitCalendar:'passed'}));

// Frozen synthetic baseline from c3afb9b0. Include fixture IDs, seeds and array order.
const slotDigest=plan=>createHash('sha256').update(JSON.stringify(plan.slots)).digest('hex');
assert.equal(slotDigest(p),'61955cba923f43c2f79b7d22bd9f11bc28fe52c5e251c96fece230c5e8c04507');
const january=await buildPlan({...args,month:'2027-01',openingTuesday:'2027-01-05'});
assert.equal(slotDigest(january),'134a4acdb89fe5e928c33f2d6e46721ec6c382d7f6774ba396b8b6aca395810e');

// Use test-only policies. No changes to the approved format or opening allocations.
function divisionalArgs(count){
 const stages=structuredClone(policy.stages.slice(0,count+1));
 for(const name of ['Five','Six','Seven','Eight','Nine'].slice(0,Math.max(0,count-4))){
  stages.push({id:'Division '+name,kind:'round-robin',size:4,legs:2});
 }
 const movement=stages.slice(1).flatMap(({id},i)=>[
  {from:stages[i].id,position:i===0?'loser':'last',to:id},
  {from:id,position:'first',to:stages[i].id}
 ]);
 let number=0;
 const groups=stages.map(s=>[s.id,Array.from({length:s.size},()=>
  '00000000-0000-4000-8000-'+String(++number).padStart(12,'0'))]);
 return {...args,policy:{...policy,version:2,stages,movement},membership:Object.fromEntries(groups)};
}
const totals={};
for(const count of [1,2,3,4,5,6,7,9]){
 const input=divisionalArgs(count);
 const plan=await buildPlan(input);
 const {slots}=plan;
 totals[count]=slots.length;
 assert.equal(slots.length,12*count+3);
 assert.equal(new Set(slots.map(f=>f.id)).size,slots.length);
 assert.equal(new Set(slots.map(f=>f.seed)).size,slots.length);
 assert.equal(slots.filter(f=>f.conditional).length,1);
 assert.deepEqual(slots.filter(f=>Object.hasOwn(membership,f.stageId)),p.slots.filter(f=>Object.hasOwn(input.membership,f.stageId)));
 const reordered=Object.fromEntries(Object.entries(input.membership).reverse());
 assert.deepEqual((await buildPlan({...input,membership:reordered})).slots,slots);
 for(const stage of input.policy.stages.slice(1)){
  const group=input.membership[stage.id],games=slots.filter(f=>f.stageId===stage.id);
  assert.equal(games.length,12);
  for(const club of group){
   const fixtures=games.filter(f=>f.homeTeamId===club||f.awayTeamId===club);
   assert.deepEqual(fixtures.map(f=>f.round),[1,2,3,4,5,6]);
   assert.deepEqual(fixtures.map(f=>f.week),[1,1,2,2,3,3]);
   for(let j=1;j<fixtures.length;j++)assert.ok(Date.parse(fixtures[j].startsAt)-Date.parse(fixtures[j-1].startsAt)>=60*3600000);
   for(const other of group.filter(t=>t!==club)){
    const pair=fixtures.filter(f=>f.homeTeamId===other||f.awayTeamId===other);
    assert.equal(pair.length,2);
    assert.notEqual(pair[0].week,pair[1].week);
    assert.equal(pair[0].homeTeamId,pair[1].awayTeamId);
   }
  }
 }
 // A sweep leaves exactly the decider unused. Rebuild after simultaneous movement.
 const rankedGames=slots.filter(f=>!f.conditional).map(f=>{
  const group=input.membership[f.stageId];
  return accepted(f,group.indexOf(f.homeTeamId)<group.indexOf(f.awayTeamId)?f.homeTeamId:f.awayTeamId);
 });
 const projected=projectSeason(plan,rankedGames);
 assert.equal(projected.finalizable,true);
 assert.equal(projected.moves.length,count*2);
 const successor=await buildPlan({...input,id:randomUUID(),membership:projected.nextMembership,month:'2027-03',openingTuesday:'2027-03-02'});
 assert.equal(successor.slots.length,slots.length);
}
const short=divisionalArgs(7);
short.membership['Division Seven'].pop();
await assert.rejects(buildPlan(short),/size mismatch/);
const oneLeg=divisionalArgs(7);
oneLeg.policy.stages.at(-1).legs=1;
await assert.rejects(buildPlan(oneLeg),/double round robin/);
const wrongHosts=divisionalArgs(7);
wrongHosts.policy.stages[0].hosting=[1,0,1];
await assert.rejects(buildPlan(wrongHosts),/alternating hosts/);
const missing=divisionalArgs(7);
delete missing.membership['Division Six'];
await assert.rejects(buildPlan(missing),/memberships/);
console.log(JSON.stringify({divisionsToSlots:totals,foundingFixtureParity:'December and January',successor:'passed',invalidPlansRejected:4}));
