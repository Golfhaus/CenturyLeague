import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {load,inputFor,hash} from '../halftime-boundary/tools.mjs';
import {syntheticTeams,verifyBaseline} from '../v2/tools.mjs';
import {ensureQualifiedStudyProcess,qualifyStudyRuntime} from '../v2/runtime.mjs';
import {auditPolicyResult} from '../holistic/audit-result.mjs';
import {weatherForArm} from '../v2/weather-fixtures.mjs';
import {CANDIDATE,resolveStreaks,playerTolerance,resolveWeatherVector,weatherURL,readForecast,readHistoricalDay,sampleHistory,chooseWeather,buildMatchConditions,verifyPin,championshipSlots,initialEndFor} from './conditions.mjs';
import {prepareWeather,pinConditions,pathsFor} from './persistence.mjs';
ensureQualifiedStudyProcess();const runtime=qualifyStudyRuntime(),e=await load();assert.equal(e.identity.sourceSHA256,CANDIDATE);
const teams=syntheticTeams(e).slice(0,2),[A,B]=teams.map(t=>t.id),C='LAB-C';
const kickoff='2026-12-09T00:00:00Z',cutoff='2026-12-08T23:59:59Z',pre='2026-12-08T23:30:00Z',clock=()=>pre;
const fixture={id:'synthetic-conditions-1',competitionId:'isolated-season',seasonId:'december',historyScopeId:'men-test',purpose:'rehearsal',weatherMethod:'forecast',teamIds:[A,B],homeTeamId:B,kickoffAt:kickoff,engineSourceSHA256:CANDIDATE,venue:{id:'venue-B',name:'Synthetic ground',latitude:39,longitude:-76, pitchBearingDegrees:0,timeZone:'America/New_York'}};
const base=inputFor(e,teams,fixture.id,'conditions-engine-smoke-1','2026-12-08'),baseOriginal=structuredClone(base);
const row=(id,ts,teamIds,winnerTeamId,overrides={})=>({resultId:id,fixtureId:`fixture-${id}`,historyScopeId:'men-test',status:'accepted',countsForForm:true,kickoffAt:ts,acceptedAt:new Date(Date.parse(ts)+3600000).toISOString(),teamIds,winnerTeamId,...overrides});
const history=[row('nov1','2026-11-22T00:00:00Z',[A,C],C),row('nov2','2026-11-25T00:00:00Z',[A,C],A),row('nov3','2026-11-28T00:00:00Z',[A,B],A),row('dec1','2026-12-04T00:00:00Z',[A,B],A),row('b-loss','2026-12-06T00:00:00Z',[B,C],C),row('void','2026-12-07T00:00:00Z',[A,B],B,{status:'voided'}),row('exh','2026-12-07T02:00:00Z',[A,B],B,{countsForForm:false}),row('women','2026-12-07T04:00:00Z',[A,B],B,{historyScopeId:'women-test'}),row('future','2026-12-10T00:00:00Z',[A,B],B),row('late','2026-12-08T21:00:00Z',[A,C],C,{acceptedAt:'2026-12-09T00:02:00Z'})];
assert.deepEqual(resolveStreaks(fixture,history,Date.parse(cutoff)).map(x=>x.streak),[3,-3]);
assert.deepEqual(resolveStreaks(fixture,history.toReversed(),Date.parse(cutoff)),resolveStreaks(fixture,history,Date.parse(cutoff)));
assert.deepEqual(resolveStreaks(fixture,[],Date.parse(cutoff)).map(x=>x.streak),[0,0]);
assert.throws(()=>resolveStreaks(fixture,[...history,history[0]],Date.parse(cutoff)),/duplicate/);
const raw={temperatureC:5,relativeHumidity:78,rainMmPerHour:1.2,windKmh:20,gustKmh:31,windFromDegrees:180};
assert.equal(resolveWeatherVector(raw,0).conditions.windDirectionDegrees,0);assert.equal(resolveWeatherVector({...raw,windFromDegrees:0},0).conditions.windDirectionDegrees,180);
assert.equal(resolveWeatherVector({...raw,windFromDegrees:270},0).conditions.windDirectionDegrees,90);
const extreme=resolveWeatherVector({...raw,temperatureC:-19,windKmh:77,gustKmh:33,rainMmPerHour:19},90);assert.deepEqual(extreme.conditions,{temperatureC:-5,relativeHumidity:78,windKmh:45,gustKmh:45,rainMmPerHour:10,windDirectionDegrees:270});assert.equal(extreme.approximations.length,4);
assert.throws(()=>resolveWeatherVector({...raw,rainMmPerHour:null},0));
const labTraits=weatherForArm(e,base,{swap:false},{weather:{environment:'hot',traits:'normal',endPolicy:'alternate-quarters',thermalCandidate:'reduced-035'}}).traits;
for(const [id,trait] of Object.entries(labTraits))assert.deepEqual(playerTolerance(id),trait);
const weatherRecord=(id,validAt,overrides={})=>({id,venueId:fixture.venue.id,source:'synthetic archive for qualification only',validAt,raw,...overrides});
const archive=[weatherRecord('a','2019-12-09T00:00:00Z'),weatherRecord('b','2021-12-16T00:00:00Z',{raw:{...raw,temperatureC:1,windKmh:2}}),weatherRecord('wrong-season','2020-07-09T00:00:00Z'),weatherRecord('wrong-time','2020-12-09T10:00:00Z'),weatherRecord('future','2027-12-09T00:00:00Z'),weatherRecord('wrong-venue','2020-12-09T00:00:00Z',{venueId:'other'})];
const sampled=sampleHistory(fixture,archive,Date.parse(pre));assert.equal(sampled.archiveSelection.eligibleCount,2);assert.deepEqual(sampled,sampleHistory(fixture,archive.toReversed(),Date.parse(pre)));assert.deepEqual(sampled.raw,archive.find(r=>r.id===sampled.recordId).raw);
assert.throws(()=>sampleHistory(fixture,[],Date.parse(pre)),/No compatible/);
const response={utc_offset_seconds:0,hourly_units:{temperature_2m:'°C',relative_humidity_2m:'%',rain:'mm',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',wind_direction_10m:'°'},hourly:{time:['2026-12-09T00:00','2026-12-09T01:00'],temperature_2m:[5,100],relative_humidity_2m:[78,20],rain:[1.2,0],wind_speed_10m:[20,1],wind_gusts_10m:[31,1],wind_direction_10m:[180,0]}};
let calls=0;const fetcher=async(url)=>{calls++;assert.equal(url.searchParams.get('timezone'),'GMT');assert.equal(url.searchParams.get('start_date'),'2026-12-09');return {ok:true,json:async()=>response};};
const forecast=await readForecast(fixture,{fetcher,now:clock});assert.deepEqual(forecast.raw,raw);assert.equal(Date.parse(forecast.validAt),Date.parse(kickoff));assert.equal(weatherURL(fixture).hostname,'api.open-meteo.com');
const historyDay=await readHistoricalDay(fixture,'2020-12-09',{fetcher:async(url)=>{assert.equal(url.hostname,'archive-api.open-meteo.com');return{ok:true,json:async()=>({...response,hourly:{...response.hourly,time:['2020-12-09T00:00','2020-12-09T01:00']}})};}});assert.equal(historyDay.length,2);
const broken=async()=>{throw new Error('provider network failure');};const fallback=await chooseWeather(fixture,{clock,fetcher:broken,historicalRows:archive});assert.equal(fallback.method,'historical');assert.equal(fallback.fallbackFrom,'forecast');assert.deepEqual(fallback.raw,sampled.raw);
await assert.rejects(chooseWeather(fixture,{clock,fetcher:broken}),/No compatible/);const lateWeather=await chooseWeather(fixture,{clock:()=> '2026-12-09T00:05:00Z',fetcher:()=>{throw new Error('must not fetch');},historicalRows:archive});assert.equal(lateWeather.fallbackReason,'pre-kickoff forecast preparation missed');assert.deepEqual(lateWeather.raw,sampled.raw);await assert.rejects(chooseWeather(fixture,{clock:()=>cutoff.replace('23:59:59','23:00:00'),fetcher}),/pre-kickoff/);
const like=(f,w=forecast)=>buildMatchConditions({fixture:f,base,history,historyAsOf:cutoff,weather:w});
assert.equal(initialEndFor(fixture),initialEndFor({...fixture,homeTeamId:A}));assert.equal(new Set(Array.from({length:30},(_,i)=>initialEndFor({...fixture,id:`fixture-${i}`}))).size,2);
const pin=like(fixture),input=verifyPin(pin,fixture,base);assert.deepEqual(base,baseOriginal);assert.equal(input.lab.psychology.homeSide,1);assert.deepEqual(input.lab.streaks,[3,-3]);assert.deepEqual(input.weather.traits,labTraits);assert.equal(pin.payload.initialAttackEnd,initialEndFor(fixture));assert.deepEqual(input.halftime.sides,['policy','policy']);assert.equal(input.weather.thermalCandidate,'reduced-035');
assert.equal(like({...fixture,homeTeamId:null}).payload.input.lab.psychology.homeSide,null);assert.equal(like({...fixture,homeTeamId:A}).payload.input.lab.psychology.homeSide,0);
assert.throws(()=>like({...fixture,engineSourceSHA256:'old'}),/candidate/);assert.throws(()=>like({...fixture,teamIds:[B,A]}),/side order/);assert.throws(()=>like({...fixture,purpose:'official',weatherMethod:'manual'}, {...forecast,method:'manual'}),/Official/);
assert.throws(()=>buildMatchConditions({fixture,base,history,historyAsOf:'2026-12-10T00:00:00Z',weather:forecast}),/after scheduled/);
assert.throws(()=>verifyPin({...pin,sha256:'bad'},fixture,base),/Corrupt/);assert.throws(()=>verifyPin(pin,fixture,{...base,seed:'different'}),/changed/);
const dirs=await fs.mkdtemp(path.join(os.tmpdir(),'century-conditions-'));
try{
 await assert.rejects(pinConditions(dirs,{fixture,base,history,historyAsOf:cutoff}),/No retained/);
 const first=await prepareWeather(dirs,fixture,{clock,fetcher});const n=calls;
 const recovered=await prepareWeather(dirs,fixture,{clock:()=>kickoff,fetcher:()=>{throw new Error('must never refetch');}});assert.equal(calls,n);assert.deepEqual(first,recovered);
 const [one,two]=await Promise.all([pinConditions(dirs,{fixture,base,history,historyAsOf:cutoff}),pinConditions(dirs,{fixture,base,history,historyAsOf:cutoff})]);assert.deepEqual(one,two);assert.deepEqual(one,pin);
 const restart=await pinConditions(dirs,{fixture,base,history:[],historyAsOf:cutoff});assert.deepEqual(restart,one);
 await assert.rejects(pinConditions(dirs,{fixture,base:{...base,seed:'other'},history,historyAsOf:cutoff}),/changed/);
 await fs.writeFile(pathsFor(dirs,fixture).conditions,'{"corrupt":true}');await assert.rejects(pinConditions(dirs,{fixture,base,history,historyAsOf:cutoff}),/Corrupt/);
}finally{await fs.rm(dirs,{recursive:true,force:true});}
for(const winners of [[],[A],[B],[A,A],[B,B],[A,B],[B,A],[A,B,A],[B,A,B]]){
 const series=championshipSlots(A,B,winners);assert.deepEqual(series.map(x=>x.homeTeamId),[A,B,A]);assert.equal(series[2].status,winners.length===3?'accepted':winners.length===2?(winners[0]===winners[1]?'not-needed':'ready'):'conditional');
}assert.throws(()=>championshipSlots(A,B,[A,A,B]));
// Engineering smoke only, not another sporting calibration sample.
const results=[];for(const [f,w] of [[fixture,forecast],[{...fixture,homeTeamId:null},fallback]]){
 const x=like(f,w).payload.input,r=e.simulate(x);auditPolicyResult(r,e);assert.deepEqual(r,e.simulate(x));assert.deepEqual(r.input,x);results.push({resultSHA256:hash(JSON.stringify(r)),homeSide:x.lab.psychology.homeSide,weather:w.method,score:r.scores});}
assert.deepEqual(e.simulate(base),e.simulateV2(base));verifyBaseline();
console.log(JSON.stringify({status:'passed',sourceSHA256:e.identity.sourceSHA256,runtime,thermalTraitsExact:70,championshipScenarios:9,fullLedgerAudits:2,exactReplays:2,defaultOffParity:1,results,provider:'mocked UTC forecast and archive responses; no live network claim',frozenBaseline:true,scientificOutcomes:0},null,2));
