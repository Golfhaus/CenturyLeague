import template from './season-calendar-v1.json' with {type:'json'};
import {validateFixtureRest} from './fixture-rest.ts';
export const CENTURY_CALENDAR=template;
const check=(v:unknown,m:string)=>{if(!v)throw Error(m);};
/** Resolve a civil kickoff in an IANA zone without tying the calendar to a fixed UTC offset. */
function zonedKickoff(day:Date,clock:string,zone:string){
 const [hour,minute]=clock.split(':').map(Number),target=Date.UTC(day.getUTCFullYear(),day.getUTCMonth(),day.getUTCDate(),hour,minute);let guess=target;
 const format=new Intl.DateTimeFormat('en-US',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
 const civil=(ms:number)=>{const p=Object.fromEntries(format.formatToParts(new Date(ms)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));return Date.UTC(p.year,p.month-1,p.day,p.hour,p.minute);};
 for(let i=0;i<4&&civil(guess)!==target;i++)guess+=target-civil(guess);
 check(civil(guess)===target,'Local kickoff cannot be resolved in the selected time zone');return new Date(guess).toISOString();
}
export function centuryCalendarSlots(openingTuesday:string,month:string,zone:string,membership:Record<string,string[]>){
 check(zone==='America/New_York','Century calendar uses Eastern time');
 check(typeof openingTuesday==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(openingTuesday)&&Number.isFinite(Date.parse(openingTuesday+'T00:00:00Z')),'Choose the opening Tuesday');
 const opening=new Date(openingTuesday+'T00:00:00Z');check(opening.toISOString().slice(0,10)===openingTuesday&&opening.getUTCDay()===2&&openingTuesday.startsWith(month+'-'),'Opening date must be a Tuesday within the selected month');
 const entries=Object.entries(membership);
 check(membership.Championship?.length===2&&entries.length>1,'Expected Championship and at least one division');
 const clubs=entries.flatMap(([,teams])=>teams);
 check(clubs.every(id=>typeof id==='string'&&id.length>0)&&new Set(clubs).size===clubs.length,'Invalid or duplicate club');

 // Each workbook division supplies a complete three-week pattern. Keep the original
 // row numbers for fixture IDs, even when other divisions are omitted or added.
 const labelsByStage=new Map(Object.entries(template.teamLabelsByStage));
 const patterns=[...labelsByStage.keys()].filter(id=>id!=='Championship');
 const prefix=`${template.id}:v${template.version}`;
 const kickoffs=new Map<string,string>();
 function kickoff(offset:number,clock:string){
  const key=offset+' '+clock;
  let at=kickoffs.get(key);
  if(!at){
   const day=new Date(opening.getTime()+offset*86400000);
   check(day.toISOString().slice(0,7)===month,'All three weeks must fit within the selected month');
   at=zonedKickoff(day,clock,zone);
   kickoffs.set(key,at);
  }
  return at;
 }
 let additional=0;
 const rows=entries.flatMap(([stageId,teams])=>{
  const original=labelsByStage.has(stageId);
  const pattern=original ? stageId : patterns[additional++ % patterns.length];
  const labels=labelsByStage.get(pattern)!;
  check(Array.isArray(teams)&&teams.length===labels.length,'Century calendar requires canonical stage sizes');
  const members=new Map(labels.map((label,i)=>[label,teams[i]]));
  return template.rows.flatMap((r,index)=>{
   if(r.stageId!==pattern)return [];
   const homeTeamId=members.get(r.homeLabel),awayTeamId=members.get(r.awayLabel);
   if(!homeTeamId||!awayTeamId||homeTeamId===awayTeamId)throw Error('Invalid template pairing');
   const code=original?`${prefix}:${index+1}`:`${prefix}:${stageId}:${index+1}`;
   return [{index,code,stageId,round:r.round,week:r.week,day:r.day,startsAt:kickoff(r.dayOffset,r.localTime),
    homeTeamId,awayTeamId,conditional:r.conditional}];
  });
 }).sort((a,b)=>a.startsAt.localeCompare(b.startsAt)||a.index-b.index)
   .map(({index,...row})=>row);

 const series=rows.filter(r=>r.stageId==='Championship');
 const hosts=membership.Championship;
 check(series.length===3&&series.every((r,i)=>r.round===i+1&&r.week===i+1&&r.conditional===(i===2)&&
  r.homeTeamId===hosts[i%2]&&r.awayTeamId===hosts[1-(i%2)]),'Invalid Championship series');
 for(const [stageId,teams] of entries){
  if(stageId==='Championship')continue;
  const fixtures=rows.filter(r=>r.stageId===stageId);
  // One match for every ordered pair guarantees both legs at opposite venues.
  const pairCount=teams.length*(teams.length-1);
  check(fixtures.length===pairCount&&!fixtures.some(f=>f.conditional),'Invalid divisional slot count');
  for(const team of teams){
   const played=fixtures.filter(f=>f.homeTeamId===team||f.awayTeamId===team);
   check(played.length===2*(teams.length-1)&&played.every((f,i)=>f.round===i+1&&f.week===1+Math.floor(i/2)),
    'Missing weekly matchday');
   for(const other of teams){
    if(team===other)continue;
    const home=played.filter(f=>f.homeTeamId===team&&f.awayTeamId===other);
    const away=played.filter(f=>f.homeTeamId===other&&f.awayTeamId===team);
    check(home.length===1&&away.length===1&&home[0].week!==away[0].week,'Invalid home and away meetings');
   }
  }
 }
 validateFixtureRest(rows);
 return {calendarPolicy:{id:template.id,version:template.version,openingTuesday},rows};
}
