import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {MODERATE_RECRUITMENT} from '../supabase/functions/manage-matches/recruitment-evidence.ts';
import {transitionSteps} from '../supabase/functions/manage-matches/season-transition.ts';
import {generatePlayerBatch} from '../supabase/functions/generate-players/simulation/batch.ts';
const clubs=Array.from({length:18},(_,i)=>({id:'club-'+String(i).padStart(2,'0'),name:'Club '+i,coachId:'coach-'+i,coachName:'Coach '+i,tactics:{tempo:1+i%5,physicality:1+(i+1)%5,aerial_emphasis:1+(i+2)%5,defensive_posture:1+(i+3)%5,running_movement_emphasis:1+(i+4)%5}}));
const generated=generatePlayerBatch({seed:'qualification-900',competitionCategory:'men',count:900,seasonStart:'2026-11-01',entryType:'founding_pool',entryClassLabel:'Founding Player Pool'}).players;
const players=generated.map((p,i)=>({id:'p'+i,firstName:p.firstName,lastName:p.lastName,dateOfBirth:p.dateOfBirth,ratings:p.ratings,profile:p.metadata,teamId:clubs[Math.floor(i/35)]?.id??null,status:'active',peakOverall:p.roleRatings.overall,unsignedMonths:0,previouslyRostered:i<630,monthsSinceRelease:null,twelveMonthOverallTrend:0}));
const input={poolKey:'century-men',leagueKey:'century-league-men',category:'men',outgoingMonth:'2026-11',nextStart:'2026-12-01',lastMatch:'2026-12-04',founding:true,seed:'founding',clubs,placements:[],players,reservedNames:[],targetFreeAgents:270};
const placements=clubs.map(c=>[c.id]);placements.splice(1,2,[clubs[1].id,clubs[2].id]);
const older=structuredClone(players);older[0].dateOfBirth='1970-01-01';older[1].dateOfBirth='1970-01-01';
const request={...input,founding:false,outgoingMonth:'2026-12',nextStart:'2027-01-01',firstMatchday:'2027-01-05',lastMatch:'2026-12-27',seed:'quarterly',placements,players:older};

const digest=o=>createHash('sha256').update(JSON.stringify(o)).digest('hex');
const stressed=structuredClone(players);
for(const p of stressed){p.dateOfBirth='2005-05-01';p.twelveMonthOverallTrend=30;}
for(const p of stressed.slice(630,640)){p.dateOfBirth='1920-01-01';for(const k of Object.keys(p.ratings))p.ratings[k]=20;}
for(const p of stressed.slice(655,680))p.twelveMonthOverallTrend=-35;
const moderate={...MODERATE_RECRUITMENT,evidence:Object.fromEntries(players.filter(p=>p.teamId).map((p,i)=>[p.id,{clubId:p.teamId,usage:(i%36)/35,performance:((i%17)-8)/8}]))};
const scenarios=[['quarterly',request,undefined],['ordinary-moderate',{...request,calendarDevelopment:true},moderate],['postponed-stress',{...request,calendarDevelopment:true,lastMatch:'2026-12-29',players:stressed},undefined]];
async function collect(steps,input,policy){
 const iterator=steps(input,policy),events=[];
 for(;;){const next=await iterator.next();if(next.done)return {events,result:next.value};events.push(next.value);}
}
// SHA-256 of the complete dated event sequence and final calculation from
// award-time resolution from 2026-12-29, Node 24, generated fixtures only.
const expected={
 quarterly:'8b5207dd5be180ff8da47e18bbc505efc28f7f68422a46cd9d9b4fc4f3dc49d5',
 'ordinary-moderate':'f9436630247b02fdb9d342d810545d42836fc483eb9438ed5c4e60d1360d89d3',
 'postponed-stress':'742f8900fb0e05970d166d2b9f413137656089d0f8d219cf862484fef1eadbcc'
};
for(const [name,input,policy] of scenarios){
 const cpu=process.cpuUsage(),at=performance.now();
 const current=await collect(transitionSteps,input,policy);
 const used=process.cpuUsage(cpu);
 assert.equal(digest(current),expected[name],name+' changed canonical results');
 console.log(JSON.stringify({name,digest:digest(current),cpuMs:(used.user+used.system)/1000,wallMs:performance.now()-at,summary:current.result.summary}));
}
