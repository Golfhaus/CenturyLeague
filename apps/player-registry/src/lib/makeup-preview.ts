// Read-only date suggestions. These are not an approved fixture revision.
export type MakeupJob={fixtureId:string;phase:string;stage:string;round:number;home:string;away:string;kickoffAt:string;status:string};
const local=(t:number)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(t));
const dayNumber=(s:string)=>Date.parse(s+'T00:00:00Z')/86400000;
const weekday=(s:string)=>new Date(s+'T00:00:00Z').getUTCDay();
function fromEastern(date:string,time:string){let value=Date.parse(date+'T'+time+':00Z')+5*3600000;const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});if(fmt.format(new Date(value))!==time)value-=3600000;if(fmt.format(new Date(value))!==time||local(value)!==date)throw Error('Invalid local time');return value;}
export function makeupPreview(target:MakeupJob,jobs:MakeupJob[],month:string,earliestDate:string):string[]{
 if(!/^\d{4}-\d{2}-\d{2}$/.test(earliestDate)||!/^\d{4}-\d{2}$/.test(month))return [];
 const original=Date.parse(target.kickoffAt),related=jobs.filter(j=>j.phase==='match'&&j.fixtureId!==target.fixtureId&&j.status!=='superseded'&&[j.home,j.away].some(t=>t===target.home||t===target.away));
 const prev=related.filter(j=>Date.parse(j.kickoffAt)<original),next=related.filter(j=>Date.parse(j.kickoffAt)>original);
 const previous=Math.max(-Infinity,...prev.map(j=>Date.parse(j.kickoffAt))),following=Math.min(target.stage==='Championship'&&target.round<3?original+7*86400000:Infinity,...next.map(j=>Date.parse(j.kickoffAt)));
 const result:string[]=[];
 // Use normal kickoff hours where possible, or a commissioner-approved weekday exception.
 for(let day=Math.max(dayNumber(earliestDate),dayNumber(local(original))),last=dayNumber(month+'-01')+31;day<last;day++){
  const date=new Date(day*86400000).toISOString().slice(0,10);if(!date.startsWith(month+'-'))break;
  for(const time of (weekday(date)===6?['14:00','19:00']:weekday(date)===0?(target.stage==='Championship'?['18:00']:['14:00']):['19:00'])){
   const stamp=fromEastern(date,time);if(stamp<=Math.max(original,previous)||stamp>=following)continue;
   if(related.some(j=>{const t=Date.parse(j.kickoffAt),other=local(t),gap=dayNumber(date)-dayNumber(other);return gap===0||(Math.abs(gap)===2&&((gap>0&&weekday(other)===3&&weekday(date)===5)||(gap<0&&weekday(date)===3&&weekday(other)===5)||(gap>0&&weekday(other)===0&&weekday(date)===2)||(gap<0&&weekday(date)===0&&weekday(other)===2)));}))continue;
   // No same-week return fixture in the standard calendar.
   if(related.some(j=>[j.home,j.away].includes(target.home)&&[j.home,j.away].includes(target.away)&&Math.floor((day+3)/7)===Math.floor((dayNumber(local(Date.parse(j.kickoffAt)))+3)/7)))continue;
   result.push(new Date(stamp).toISOString());
  }
 }
 return result.sort((a,b)=>Date.parse(a)-Date.parse(b));
}
