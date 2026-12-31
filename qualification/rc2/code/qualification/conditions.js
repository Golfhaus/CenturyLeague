/** Operational adapter, deliberately outside every frozen gameplay source tree. */
import {createHash} from 'node:crypto';
import {createRandom} from '../simulation/random.ts';

export const POLICY = 'century-match-conditions-v1';
import {RC_SOURCE as CANDIDATE} from './identity.ts';
export {CANDIDATE};
export const FORECAST_FIELDS = ['temperature_2m','relative_humidity_2m','rain','wind_speed_10m','wind_gusts_10m','wind_direction_10m'];
export const digest = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const requireThat = (ok,message) => {if(!ok)throw new Error(message);};
const finite = x => typeof x==='number' && Number.isFinite(x);
const nonempty = x => typeof x==='string' && x.trim().length>0;
const instant = x => {requireThat(typeof x==='string' && /(?:Z|[+-]\d\d:\d\d)$/.test(x) && Number.isFinite(Date.parse(x)),'Explicit timestamp with zone required');return Date.parse(x);};
const degrees = x => ((x%360)+360)%360;
const clamp = (x,a,b) => Math.max(a,Math.min(b,x));
const civilFormatters=new Map();
const civil = (timestamp,timeZone) => {if(!civilFormatters.has(timeZone))civilFormatters.set(timeZone,new Intl.DateTimeFormat('en-US',{timeZone,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'}));return Object.fromEntries(civilFormatters.get(timeZone).formatToParts(new Date(timestamp)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));};
const localDate = (timestamp,timeZone) => {const d=civil(timestamp,timeZone);return `${d.year}-${String(d.month).padStart(2,'0')}-${String(d.day).padStart(2,'0')}`;};

export function validateFixture(f,base){
 requireThat(f && nonempty(f.id) && f.id===base.id && nonempty(f.competitionId) && nonempty(f.seasonId) && nonempty(f.historyScopeId), 'Fixture, competition, season and history scope required');
 requireThat(f.engineSourceSHA256===CANDIDATE,'Fixture not pinned to the qualified v2 candidate');
 requireThat(['forecast','historical','manual'].includes(f.weatherMethod),'Unknown weather method');
 requireThat(Array.isArray(f.teamIds)&&f.teamIds.length===2&&new Set(f.teamIds).size===2&&f.teamIds.every(x=>nonempty(x))&&f.teamIds.every((id,i)=>id===base.teams[i]?.id),'Fixture teams must match engine side order');
 requireThat(f.homeTeamId===null||f.teamIds.includes(f.homeTeamId),'Host must be a participating team or null');
 const v=f.venue;
 requireThat(v&&nonempty(v.id)&&nonempty(v.name)&&finite(v.latitude)&&Math.abs(v.latitude)<=90&&finite(v.longitude)&&Math.abs(v.longitude)<=180&&finite(v.pitchBearingDegrees)&&v.pitchBearingDegrees>=0&&v.pitchBearingDegrees<180&&nonempty(v.timeZone),'Valid venue and pitch bearing (0–179.999 degrees) required');
 const kickoff=instant(f.kickoffAt);
 requireThat(['official','rehearsal','exhibition','research'].includes(f.purpose),'Explicit fixture purpose required');
 requireThat(f.purpose!=='official'||f.weatherMethod==='forecast','Official fixtures must use forecast policy with historical fallback');
 requireThat(f.weatherMethod!=='manual'||['research','exhibition'].includes(f.purpose),'Manual weather restricted to research and exhibitions');
 requireThat(base.availability?.matchDate===localDate(kickoff,v.timeZone),'Availability date does not match venue-local fixture date');
 requireThat(nonempty(base.seed)&&Array.isArray(base.teams)&&base.teams.length===2,'Pinned gameplay input required');
 requireThat(!base.lab&&!base.weather&&!base.halftime,'Base input must not already contain modifiers');
 return kickoff;
}

/** A complete authoritative as-of journal is supplied by the caller, not inferred from UI standings. */
export function resolveStreaks(f,history,cutoff){
 requireThat(Array.isArray(history),'History journal required (empty only for new history scope)');
 const seen=new Set(),fixtures=new Set();
 const rows=history.filter(r=>r.historyScopeId===f.historyScopeId&&r.status==='accepted'&&r.countsForForm===true).filter(r=>{
  const played=instant(r.kickoffAt),accepted=instant(r.acceptedAt);
  requireThat(accepted>=played,'Result accepted before kickoff');
  return played<instant(f.kickoffAt)&&accepted<=cutoff&&r.fixtureId!==f.id;
 }).map(r=>{
  requireThat(nonempty(r.resultId)&&nonempty(r.fixtureId)&&Array.isArray(r.teamIds)&&r.teamIds.length===2&&new Set(r.teamIds).size===2&&r.teamIds.every(nonempty)&&r.teamIds.includes(r.winnerTeamId)&&!seen.has(r.resultId)&&!fixtures.has(r.fixtureId),'Malformed or duplicate active history result');
  seen.add(r.resultId);fixtures.add(r.fixtureId);return r;
 }).sort((a,b)=>instant(b.kickoffAt)-instant(a.kickoffAt)||instant(b.acceptedAt)-instant(a.acceptedAt)||a.resultId.localeCompare(b.resultId));
 return f.teamIds.map(teamId=>{
  const matches=rows.filter(r=>r.teamIds.includes(teamId));
  // Ambiguous simultaneous games cannot silently choose a streak ordering.
  for(let i=1;i<matches.length;i++)requireThat(instant(matches[i-1].kickoffAt)!==instant(matches[i].kickoffAt),'Overlapping history for club');
  const direction=matches.length?(matches[0].winnerTeamId===teamId?1:-1):0;
  let count=0;while(count<matches.length&&(matches[count].winnerTeamId===teamId?1:-1)===direction)count++;
  requireThat(count<=1000,'Streak exceeds engine input range');
  return {teamId,streak:direction*count||0,resultIds:matches.slice(0,count).map(r=>r.resultId),boundaryResultId:matches[count]?.resultId??null};
 });
}
export function playerTolerance(playerId){
 requireThat(nonempty(playerId),'Stable player ID required');
 const rng=createRandom('century-independent-thermal-traits-v1:'+playerId);
 return {heat:clamp(.5+rng.normal(0,.15),.1,.9),cold:clamp(.5+rng.normal(0,.15),.1,.9)};
}

export function validateRawWeather(w){
 requireThat(w&&['temperatureC','relativeHumidity','rainMmPerHour','windKmh','gustKmh','windFromDegrees'].every(k=>finite(w[k])),'Complete finite weather vector required');
 requireThat(w.relativeHumidity>=0&&w.relativeHumidity<=100&&w.rainMmPerHour>=0&&w.windKmh>=0&&w.gustKmh>=0&&w.windFromDegrees>=0&&w.windFromDegrees<=360,'Invalid raw weather');
 return Object.fromEntries(['temperatureC','relativeHumidity','rainMmPerHour','windKmh','gustKmh','windFromDegrees'].map(k=>[k,w[k]]));
}
export function resolveWeatherVector(raw,attackBearing){
 const w=validateRawWeather(raw);
 const conditions={temperatureC:clamp(w.temperatureC,-5,40),relativeHumidity:w.relativeHumidity,windKmh:clamp(w.windKmh,0,45),gustKmh:clamp(w.gustKmh,0,65),rainMmPerHour:clamp(w.rainMmPerHour,0,10),windDirectionDegrees:degrees(w.windFromDegrees+180-attackBearing)};
 conditions.gustKmh=Math.max(conditions.windKmh,conditions.gustKmh);
 const approximations=['temperatureC','windKmh','gustKmh','rainMmPerHour'].filter(k=>conditions[k]!==w[k]).map(k=>({field:k,raw:w[k],used:conditions[k]}));
 return {raw:w,conditions,approximations};
}
const unbiasedIndex=(seed,n)=>{const size=1n<<256n,limit=size-size%BigInt(n);for(let i=0;;i++){const x=BigInt('0x'+digest([seed,i]));if(x<limit)return Number(x%BigInt(n));}};
/** Match local time and seasonal day; keep each historical multivariate row intact. */
export function sampleHistory(f,rows,cutoff){
 requireThat(Array.isArray(rows),'Historical weather archive required');
 const target=civil(instant(f.kickoffAt),f.venue.timeZone),day=x=>Date.UTC(2000,x.month-1,x.day)/86400000;
 const seen=new Set();
 const eligible=rows.filter(r=>r.venueId===f.venue.id&&(f.venue.version===undefined||r.venueVersion===f.venue.version)&&instant(r.validAt)<cutoff).filter(r=>{
  const d=civil(instant(r.validAt),f.venue.timeZone),days=Math.abs(day(d)-day(target));return Math.min(days,366-days)<=15&&Math.abs(d.hour*60+d.minute-target.hour*60-target.minute)<=30;
 }).map(r=>{requireThat(nonempty(r.source)&&nonempty(r.id)&&!seen.has(r.id),'Invalid or duplicate historical record identity');seen.add(r.id);return {...r,raw:validateRawWeather(r.raw)};}).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
 requireThat(eligible.length>0,'No compatible historical weather observations');
 const seed=JSON.stringify([POLICY,'historical-weather',f.competitionId,f.id,f.kickoffAt,f.venue.id]);
 const index=unbiasedIndex(seed,eligible.length),record=eligible[index];
 return {method:'historical',source:record.source,validAt:record.validAt,raw:record.raw,recordId:record.id,archiveSelection:{eligibleCount:eligible.length,eligibleSHA256:digest(eligible),seed,index}};
}

/** Build explicit UTC API request and use the hour containing kickoff. Rain is mm per hourly interval. */
export function weatherURL(f,archiveDay){
 const url=new URL(archiveDay?'https://archive-api.open-meteo.com/v1/archive':'https://api.open-meteo.com/v1/forecast');
 const date=archiveDay??new Date(instant(f.kickoffAt)).toISOString().slice(0,10);
 url.search=new URLSearchParams({latitude:String(f.venue.latitude),longitude:String(f.venue.longitude),hourly:FORECAST_FIELDS.join(','),timezone:'GMT',wind_speed_unit:'kmh',temperature_unit:'celsius',precipitation_unit:'mm',start_date:date,end_date:date});
 return url;
}
function hourlyRows(payload){
 requireThat(payload?.utc_offset_seconds===0&&payload.hourly&&Array.isArray(payload.hourly.time),'Expected UTC hourly weather response');
 const h=payload.hourly,u=payload.hourly_units;
 requireThat(u?.temperature_2m==='°C'&&u.relative_humidity_2m==='%'&&u.rain==='mm'&&u.wind_speed_10m==='km/h'&&u.wind_gusts_10m==='km/h'&&u.wind_direction_10m==='°','Unexpected provider units');
 requireThat(FORECAST_FIELDS.every(k=>Array.isArray(h[k])&&h[k].length===h.time.length),'Incomplete hourly weather response');
 return h.time.map((t,i)=>({validAt:new Date(instant(t+'Z')).toISOString(),raw:{temperatureC:h.temperature_2m[i],relativeHumidity:h.relative_humidity_2m[i],rainMmPerHour:h.rain[i],windKmh:h.wind_speed_10m[i],gustKmh:h.wind_gusts_10m[i],windFromDegrees:h.wind_direction_10m[i]}}));
}
export async function readForecast(f,{fetcher=fetch,now=()=>new Date().toISOString()}={}){
 const url=weatherURL(f),requestedAt=now(),res=await fetcher(url,{signal:AbortSignal.timeout(10000)});
 requireThat(res.ok,'Forecast service unavailable');const payload=await res.json(),retrievedAt=now();
 const hour=Math.floor(instant(f.kickoffAt)/3600000)*3600000;
 const rows=hourlyRows(payload).filter(r=>instant(r.validAt)===hour);
 requireThat(rows.length===1,'Missing or duplicate kickoff weather hour');
 return {method:'forecast',source:'Open-Meteo hourly forecast',requestedAt,retrievedAt,validAt:rows[0].validAt,request:url.href,responseSHA256:digest(payload),raw:validateRawWeather(rows[0].raw)};
}
export async function readHistoricalDay(f,day,{fetcher=fetch}={}){
 requireThat(/^\d{4}-\d{2}-\d{2}$/.test(day),'Historical UTC date required');
 const url=weatherURL(f,day),res=await fetcher(url,{signal:AbortSignal.timeout(10000)});requireThat(res.ok,'Historical weather service unavailable');const payload=await res.json(),source=`Open-Meteo historical archive: ${url.href}`,responseSHA256=digest(payload);
 return hourlyRows(payload).filter(r=>Object.values(r.raw).every(finite)).map(r=>({id:digest([f.venue.id,r.validAt,responseSHA256]),venueId:f.venue.id,source,responseSHA256,...r,raw:validateRawWeather(r.raw)}));
}

// Independent fixture-domain coin toss; no gameplay RNG is consumed.
export function initialEndFor(f){return unbiasedIndex([POLICY,'initial-end',f.competitionId,f.id,f.kickoffAt],2);}

/** Fixture weather normally freezes ~30 min before kickoff; form freezes at dispatch. */
export async function chooseWeather(f,{clock=()=>new Date().toISOString(),fetcher=fetch,historicalRows=[],manualWeather,resolveForecastFallback}={}){
 const now=instant(clock()),kickoff=instant(f.kickoffAt);
 if(f.weatherMethod==='manual'){
  requireThat(['research','exhibition'].includes(f.purpose),'Manual weather restricted to research and exhibitions');
  requireThat(manualWeather&&nonempty(manualWeather.source),'Manual weather needs an explicit source/reason');
  return {method:'manual',source:manualWeather.source,raw:validateRawWeather(manualWeather.raw),validAt:f.kickoffAt};
 }
 if(f.weatherMethod==='historical'){requireThat(f.purpose!=='official','Official weather must attempt forecast');return sampleHistory(f,historicalRows,Math.min(now,kickoff));}
 requireThat(f.weatherMethod==='forecast','Unknown weather method');
 requireThat(now>=kickoff-30*60000,'Forecast acquisition must occur in the pre-kickoff window');
 const fallback=async(code,reason)=>resolveForecastFallback
  ? resolveForecastFallback({code,reason,cutoff:Math.min(now,kickoff)})
  : {...sampleHistory(f,historicalRows,Math.min(now,kickoff)),fallbackFrom:'forecast',fallbackReason:reason};
 // If a scheduler missed preparation, never fetch retrospective forecast data.
 if(now>kickoff)return fallback('preparation-missed','pre-kickoff forecast preparation missed');
 let weather;
 try{weather=await readForecast(f,{fetcher,now:clock});}
 catch{return fallback('forecast-unavailable','forecast unavailable or invalid');}
 if(instant(weather.retrievedAt)>kickoff)return fallback('preparation-missed','pre-kickoff forecast preparation missed');
 return weather;
}

export function buildMatchConditions({fixture:f,base,history,historyAsOf,weather,initialAttackEnd=initialEndFor(f)}){
 requireThat(base.provenance?.engineSourceSHA256===CANDIDATE,'Source mismatch');
 const kickoff=validateFixture(f,base),cutoff=instant(historyAsOf);
 requireThat(cutoff<=kickoff,'Cannot use history after scheduled kickoff');
 requireThat(initialAttackEnd===0||initialAttackEnd===1,'Initial attack end must be 0 or 1');
 requireThat(weather&&nonempty(weather.source)&&['forecast','historical','weekly-average','manual'].includes(weather.method),'Weather provenance required');
 requireThat(weather.method===f.weatherMethod||(f.weatherMethod==='forecast'&&['historical','weekly-average'].includes(weather.method)&&weather.fallbackFrom==='forecast'),'Weather method differs from fixture policy');
 if(weather.method==='forecast')requireThat(instant(weather.retrievedAt)<=kickoff&&instant(weather.retrievedAt)>=instant(weather.requestedAt)&&instant(weather.requestedAt)>=kickoff-30*60000&&instant(weather.validAt)===Math.floor(kickoff/3600000)*3600000,'Invalid forecast timing');
 if(weather.method==='historical')requireThat(instant(weather.validAt)<cutoff&&nonempty(weather.recordId)&&weather.archiveSelection,'Invalid historical provenance');
 if(weather.method==='weekly-average')requireThat(f.purpose==='official'&&weather.validAt===f.kickoffAt&&
  weather.weeklyProfile?.policy==='venue-weekly-era5-v1'&&Number.isInteger(weather.weeklyProfile.week)&&
  weather.weeklyProfile.week>=1&&weather.weeklyProfile.week<=53&&
  Number.isInteger(weather.weeklyProfile.sampleHours)&&weather.weeklyProfile.sampleHours>0&&
  nonempty(weather.fallbackFixtureId)&&['forecast-unavailable','preparation-missed'].includes(weather.fallbackCode),'Invalid weekly weather provenance');
 const form=resolveStreaks(f,history,cutoff),angle=degrees(f.venue.pitchBearingDegrees+180*initialAttackEnd),w=resolveWeatherVector(weather.raw,angle);
 const ids=base.teams.flatMap(t=>t.players.map(p=>p.id));requireThat(ids.length===new Set(ids).size,'Duplicate player identity');
 const traits=Object.fromEntries(ids.map(id=>[id,playerTolerance(id)]));
 const homeSide=f.homeTeamId===null?null:f.teamIds.indexOf(f.homeTeamId);
 const lab={enabled:['confidence','frustration','home-support'],streaks:form.map(x=>x.streak),confidenceScale:.2,frustrationScale:1,psychology:{version:'shared-psych-v1',homeSide,homeOddsBonus:.004,maximumOddsBonus:.006}};
 const rules={version:'fixed-weather-v1',enabled:['weather','temperature-tolerance'],endPolicy:'alternate-quarters',thermalCandidate:'reduced-035',conditions:w.conditions,traits};
 const payload={policy:POLICY,engineSourceSHA256:CANDIDATE,fixture:structuredClone(f),historyAsOf,form,weather:{...structuredClone(weather),...w},initialAttackEnd,initialSide0AttackBearing:angle,baseSHA256:digest(base),input:{...structuredClone(base),lab,weather:rules,halftime:{sides:['policy','policy']}}};
 return {sha256:digest(payload),payload};
}
export function verifyPin(pin,fixture,base){
 requireThat(pin?.payload&&pin.sha256===digest(pin.payload),'Corrupt condition snapshot');
 requireThat(pin.payload.policy===POLICY&&pin.payload.engineSourceSHA256===CANDIDATE&&digest(pin.payload.fixture)===digest(fixture)&&pin.payload.baseSHA256===digest(base),'Pinned fixture or base input changed');
 requireThat(base.provenance?.engineSourceSHA256===CANDIDATE && pin.payload.input?.provenance?.engineSourceSHA256===CANDIDATE,'Source mismatch');
 return structuredClone(pin.payload.input);
}

/** Championship host mapping is independent of engine side order and result order. */
export function championshipSlots(champion,challenger,acceptedWinners=[]){
 requireThat(nonempty(champion)&&nonempty(challenger)&&champion!==challenger&&Array.isArray(acceptedWinners)&&acceptedWinners.length<=3&&acceptedWinners.every(x=>[champion,challenger].includes(x)),'Invalid championship series');
 requireThat(!(acceptedWinners.length===3&&acceptedWinners[0]===acceptedWinners[1]),'Third match forbidden after sweep');
 const decided=acceptedWinners.find(x=>acceptedWinners.filter(y=>x===y).length===2)??null;
 return [champion,challenger,champion].map((host,i)=>({number:i+1,homeTeamId:host,awayTeamId:host===champion?challenger:champion,status:i<acceptedWinners.length?'accepted':decided?'not-needed':i===acceptedWinners.length?'ready':'conditional'}));
}
