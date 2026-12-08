// Calendar checkpoint primitives. Independent of season and competition identity.
import {advanceRatingsOneSeason,type DevelopmentProfile} from '../generate-players/simulation/development.ts';
import {ageYearsOnDate} from '../generate-players/simulation/calendar.ts';
import {calculateRoleRatings} from '../generate-players/simulation/roleRatings.ts';
import {ATTRIBUTE_KEYS,type Ratings} from '../generate-players/simulation/types.ts';

const zone='America/New_York';
const formatter=new Intl.DateTimeFormat('en-CA',{timeZone:zone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
export function localParts(at:Date){
 if(!Number.isFinite(at.getTime()))throw Error('Invalid timestamp');
 return Object.fromEntries(formatter.formatToParts(at).filter(p=>p.type!=='literal').map(p=>[p.type,p.value]));
}
export function checkpoint(at:Date){
 const p=localParts(at); const repeated=Number(p.hour)===1 && localParts(new Date(at.getTime()+3600000)).hour==='01';
 return {month:p.year+'-'+p.month+'-01',due:Number(p.day)>1||Number(p.hour)>=1&&!repeated};
}
export function overlapsMaintenance(start:Date,end:Date){
 if(!Number.isFinite(start.getTime())||!Number.isFinite(end.getTime())||end<=start)throw Error('Invalid match interval');
 // The actual interval is small; check each local calendar month touched, including DST.
 const cursor=new Date(start);cursor.setUTCSeconds(0,0);
 for(;cursor<end;cursor.setUTCMinutes(cursor.getUTCMinutes()+1)){
  const p=localParts(cursor);if(p.day==='01'&&Number(p.hour)<3)return true;
 }
 return false;
}
export type CheckpointPlayer={id:string;dateOfBirth:string;ratings:Ratings;profile:DevelopmentProfile};
export function assessPopulation(pool:string,month:string,players:CheckpointPlayer[]){
 if(!/^[a-z][a-z0-9-]+$/.test(pool)||!/^\d{4}-(0[1-9]|1[0-2])-01$/.test(month)||new Set(players.map(p=>p.id)).size!==players.length)throw Error('Invalid population checkpoint');
 const previous=new Date(month+'T00:00:00Z');previous.setUTCMonth(previous.getUTCMonth()-1);
 const prior=previous.toISOString().slice(0,10),seed='century-population-development-v1:'+pool+':'+month;
 return [...players].sort((a,b)=>a.id.localeCompare(b.id)).map(p=>{
  if(!ATTRIBUTE_KEYS.every(k=>Number.isFinite(p.ratings[k])&&p.ratings[k]>=1&&p.ratings[k]<=20))throw Error('Invalid baseline ratings');
  const result=advanceRatingsOneSeason(p.ratings,ageYearsOnDate(p.dateOfBirth,prior),p.profile,seed+':development:'+p.id);
  const ratings=Object.fromEntries(ATTRIBUTE_KEYS.map(k=>[k,Math.round(result.ratings[k]*10000)/10000])) as Ratings;
  return {playerId:p.id,ageYears:ageYearsOnDate(p.dateOfBirth,month),ratings,roleRatings:calculateRoleRatings(ratings),overallAfter:result.overallRating,breakoutAttributes:result.breakoutAttributes};
 });
}
