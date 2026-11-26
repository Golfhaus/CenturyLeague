import template from './season-calendar-v1.json' with {type:'json'};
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
 const members=new Map<string,string>();for(const [stage,labels] of Object.entries(template.teamLabelsByStage)){const teams=membership[stage];check(teams?.length===labels.length,'Century calendar requires canonical stage sizes');labels.forEach((label,i)=>members.set(label,teams[i]));}
 const rows=template.rows.map((r,i)=>{const day=new Date(opening.getTime()+r.dayOffset*86400000);check(day.toISOString().slice(0,7)===month,'All three weeks must fit within the selected month');return {code:`${template.id}:v${template.version}:${i+1}`,stageId:r.stageId,round:r.round,week:r.week,day:r.day,startsAt:zonedKickoff(day,r.localTime,zone),homeTeamId:members.get(r.homeLabel)!,awayTeamId:members.get(r.awayLabel)!,conditional:r.conditional};});
 // Verify the original template's sporting constraints before returning any dates.
 const lower=rows.filter(r=>r.stageId!=='Championship');check(lower.length===48&&rows.length===51,'Invalid calendar slot count');
 for(const team of [...members.values()].filter(id=>!membership.Championship.includes(id))){const fixtures=lower.filter(r=>r.homeTeamId===team||r.awayTeamId===team);check(fixtures.length===6&&fixtures.filter(r=>r.homeTeamId===team).length===3,'Home/away imbalance');const played=new Map<string,Set<number>>(),hosts=new Set<string>();for(let i=0;i<fixtures.length;i++){const f=fixtures[i],prev=fixtures[i-1],other=f.homeTeamId===team?f.awayTeamId:f.homeTeamId;const weeks=played.get(other)??new Set();check(!weeks.has(f.week),'Two meetings with the same opponent in one week');weeks.add(f.week);played.set(other,weeks);if(f.homeTeamId===team){check(!hosts.has(other),'Home rematch not reversed');hosts.add(other);}if(prev)check(!(prev.day==='Wednesday'&&f.day==='Friday'&&prev.week===f.week)&&!(prev.day==='Sunday'&&f.day==='Tuesday'&&f.week===prev.week+1),'Forbidden short turnaround');}check(played.size===3&&hosts.size===3&&[...played.values()].every(w=>w.size===2),'Invalid opponent coverage');for(const wk of [1,2,3])check(fixtures.filter(f=>f.week===wk&&f.round===(wk-1)*2+1).length===1&&fixtures.filter(f=>f.week===wk&&f.round===(wk-1)*2+2).length===1,'Missing weekly matchday');}
 return {calendarPolicy:{id:template.id,version:template.version,openingTuesday},rows};
}
