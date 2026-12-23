import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {buildPlan,projectSeason} from '../supabase/functions/manage-matches/season-format.ts';
import {seasonProjection,rankedRows,eligibleResult,sortedFixtures,statusLabel} from '../apps/player-registry/src/lib/competition-reference.ts';
const migration=await readFile(new URL('../supabase/migrations/20261126173000_season_management_v1.sql',import.meta.url),'utf8');
const policy=JSON.parse(migration.match(/'century-league-divisional',1,'(\{.*?\})'::jsonb/)[1]);
const ids=Array.from({length:18},()=>crypto.randomUUID());let offset=0;
const membership=Object.fromEntries(policy.stages.map(s=>[s.id,ids.slice(offset,offset+=s.size)]));
const plan=await buildPlan({id:crypto.randomUUID(),leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2027-01',timeZone:'America/New_York',policy,membership,openingTuesday:'2027-01-05'});
const result=(tie)=>plan.slots.filter(s=>!s.conditional).map(s=>{const winner=s.stageId==='Championship'?Number(s.awayTeamId===membership.Championship[0]):tie?0:Number(ids.indexOf(s.awayTeamId)<ids.indexOf(s.homeTeamId));return {slotId:s.id,resultId:crypto.randomUUID(),fixtureId:s.id,teamIds:[s.homeTeamId,s.awayTeamId],scores:winner?[50,100]:[100,50],winner};});
const accepted=result(false),ref={plan,results:accepted,draws:[],finalizationStatus:'finalized'};
const projection=seasonProjection(ref);assert.deepEqual(projection,projectSeason(plan,accepted));assert.equal(projection.finalizable,true);assert.equal(projection.stages[0].slots.at(-1).status,'not-needed');
const d=projection.stages[1],r=rankedRows(d,[]);assert.equal(r[0].rank,1);assert(r[0].credits>r.at(-1).credits);
const ties=seasonProjection({...ref,results:result(true),finalizationStatus:'pending'});assert(ties.pendingDraws.length>0);assert.equal(ties.finalizable,false);
const group=ties.stages.find(s=>s.stageId===ties.pendingDraws[0].stageId);const rows=rankedRows(group,[]);assert(rows.some((x,i)=>i>0&&x.rank===rows[i-1].rank));
assert.equal(eligibleResult({status:'accepted',scores:[100,50]}),true);assert.equal(eligibleResult({status:'voided',scores:[100,50]}),false);assert.equal(eligibleResult({status:'registered',scores:[100,50]}),false);
const f=[{id:'a',ordinal:1,match_date:'2027-01-05',kickoff_at:null},{id:'b',ordinal:0,match_date:'2027-01-04',kickoff_at:'2027-01-07T00:00:00Z'}];assert.equal(sortedFixtures(f)[0].id,'a');assert.equal(sortedFixtures(f,true)[0].id,'b');assert.equal(statusLabel('not-needed'),'Not needed');
console.log('Competition reference: exact approved credits/series projection, tied standings, conditional slots, accepted-result filtering and chronological effective fixtures passed.');

import {divisionOutcomes} from '../apps/player-registry/src/lib/division-outcomes.ts';
const marksFor=season=>divisionOutcomes(season,seasonProjection(season).stages);
const marks=marksFor(ref);
assert.equal(marks.size,16);
for(const s of policy.stages.slice(1)){
 assert.deepEqual(membership[s.id].map(id=>marks.get(id)),['x','y','y',s.id==='Division Four'?'y':'z']);
}
assert.equal(marksFor({...ref,finalizationStatus:'review'}).size,0);
assert.equal(marksFor({...ref,results:[]}).size,0);
const tied={...ref,results:result(true),finalizationStatus:'pending'};
assert.equal(marksFor(tied).size,0);
const draws=ties.pendingDraws.map(({stageId,teamIds})=>({stageId,teamIds,order:[...teamIds].reverse(),evidence:'Fixture public draw'}));
const decided=marksFor({...tied,draws});
for(const draw of draws){
 assert.equal(decided.get(draw.order[0]),'x');
 assert.equal(decided.get(draw.order.at(-1)),draw.stageId==='Division Four'?'y':'z');
}
const division=membership['Division One'];
const games=accepted.filter(g=>division.includes(g.teamIds[0]));
const partial=results=>({...ref,results,finalizationStatus:'pending'});
// A sweep plus six defensive wins secures the top club before other clubs finish.
const early=marksFor(partial(games.filter(g=>g.teamIds.includes(division[0]))));
assert.equal(early.get(division[0]),'x');
assert.equal(early.size,1);
assert.equal(marksFor(partial(games.filter(g=>g.teamIds.includes(division[3])))).get(division[3]),'z');
const bottom=membership['Division Four'];
const retained=marksFor(partial(accepted.filter(g=>g.teamIds.includes(bottom[0]))));
assert.deepEqual(bottom.map(id=>retained.get(id)),['x','y','y','y']);
// Compare every legal final margin against the official ranking for the last game.
for(const season of [ref,tied]){
 const matches=season.results.filter(g=>division.includes(g.teamIds[0]));
 for(const last of matches){
  const rest=matches.filter(g=>g!==last);
  const possible=new Map(division.map(id=>[id,new Set()]));
  for(const winner of [0,1])for(let loser=0;loser<100;loser++){
   const scores=winner?[loser,100]:[100,loser];
   const table=projectSeason(plan,[...rest,{...last,winner,scores}]).stages[1];
   let pos=0;
   for(const group of table.resolvedOrder){
    for(const team of group)for(let j=pos;j<pos+group.length;j++)possible.get(team).add(['x','y','y','z'][j]);
    pos+=group.length;
   }
  }
  const before=marksFor(partial(rest));
  for(const [team,options] of possible)assert.equal(before.get(team),options.size===1?[...options][0]:undefined);
 }
}
console.log('Division outcomes passed, including 4,800 last-match score projections.');
