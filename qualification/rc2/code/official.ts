import {chooseWeather,digest,initialEndFor,sampleHistory,validateRawWeather} from './conditions.js';
import {matchRPC,RequestError} from '../shared.ts';
import type {MatchDB} from '../shared.ts';
import {competitionJSON} from '../simulation/competition/index.ts';
import type {CompetitiveMatchInput} from '../simulation/competitive/index.ts';
import {V2_SOURCE} from './dispatch.ts';
import * as v20 from './conditions.js';
import * as rc2 from '../qualification/conditions.js';
import {RC_SOURCE} from '../qualification/identity.ts';
type Actor={id:string;role:string};
const rpc=(db:MatchDB,actor:Actor,name:string,params:Record<string,unknown>)=>matchRPC(db,name,{p_actor:actor.id,...params});
const stable=(x:any):any=>Array.isArray(x)?x.map(stable):x&&typeof x==='object'?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;
export const canonical=(x:any)=>stable(x);
export async function prepareOfficialWeather(db:MatchDB,actor:Actor,fixtureId:string,options:{clock?:()=>string;fetcher?:typeof fetch}={}){
 const src=await rpc(db,actor,'v2_fixture_context_v1',{p_fixture:fixtureId});
 const f=canonical(src.fixture);
 if(src.weather){const payload=JSON.parse(src.weather.payload);if(digest(payload)!==src.weather.sha256||competitionJSON(payload.fixture)!==competitionJSON(f))throw new RequestError('Corrupt retained weather evidence');return payload.weather;}
 // Corrections at the same kickoff retain their original weather. Normal
 // forecast successes never read either historical store.
 const inherited=src.inheritedWeather?JSON.parse(src.inheritedWeather.payload):null;
 if(inherited&&digest(inherited)!==src.inheritedWeather.sha256)throw new RequestError('Corrupt inherited weather evidence');
 const samplingFixture=src.rootId===f.id?f:{...f,id:src.rootId};
 const weatherOptions={
  clock:options.clock,fetcher:options.fetcher,
  resolveForecastFallback:async ({code,reason,cutoff}:{code:string;reason:string;cutoff:number})=>{
   const candidates=await rpc(db,actor,'v2_weather_candidates_v1',{p_fixture:fixtureId});
   if(Array.isArray(candidates)){
    // Backward-compatible while the database release switch is off.
    const rows=candidates.map((r:any)=>({id:r.id,venueId:r.venueId,venueVersion:r.venueVersion,source:r.source,...(r.responseSHA256?{responseSHA256:r.responseSHA256}:{}),validAt:r.validAt,raw:r.raw}));
    return {...sampleHistory(samplingFixture,rows,cutoff),fallbackFrom:'forecast',fallbackReason:reason};
   }
   if(candidates?.policy!=='venue-weekly-era5-v1'||!candidates.profile)throw new RequestError('No weekly weather profile for this venue and week');
   const {raw,...weeklyProfile}=canonical(candidates.profile);
   return {method:'weekly-average',source:'Open-Meteo ERA5 weekly venue average (2021–2025)',validAt:f.kickoffAt,
    raw:validateRawWeather(raw),weeklyProfile,fallbackFrom:'forecast',fallbackCode:code,fallbackReason:reason,fallbackFixtureId:f.id};
  }
 };
 const weather=inherited?inherited.weather:await chooseWeather(samplingFixture,weatherOptions);
 const payload={fixture:f,weather},saved=await rpc(db,actor,'v2_save_weather_v1',{p_fixture:fixtureId,p_payload:JSON.stringify(payload),p_sha:digest(payload)});
 const retained=JSON.parse(saved.payload);if(digest(retained)!==saved.sha256||competitionJSON(retained.fixture)!==competitionJSON(f))throw new RequestError('Corrupt retained weather evidence');return retained.weather;
}
export async function pinOfficialV2(db:MatchDB,actor:Actor,fixtureId:string,base:CompetitiveMatchInput,revision:number,head:string){
 const src=await rpc(db,actor,'v2_fixture_context_v1',{p_fixture:fixtureId});
 const f=canonical(src.fixture),b=canonical(base);
 const selected=f.engineSourceSHA256;
 if((selected!==V2_SOURCE&&selected!==RC_SOURCE)||b.provenance?.engineSourceSHA256!==selected)
   throw new RequestError('Unknown or mismatched regular-season engine source',409);
 const {verifyPin,buildMatchConditions}=selected===RC_SOURCE?rc2:v20;
 if(src.pin){const p=JSON.parse(src.pin.payload);return {input:verifyPin({payload:p,sha256:src.pin.sha256},f,b),sha256:src.pin.inputSHA256};}
 if(!src.weather)await prepareOfficialWeather(db,actor,fixtureId);
 const fresh=await rpc(db,actor,'v2_fixture_context_v1',{p_fixture:fixtureId});
 if(fresh.revision!==revision||fresh.head!==head)throw new RequestError('The category journal changed. Refresh before pinning.',409);
 if(!fresh.weather)throw new RequestError('No retained v2 weather');
 const weatherPayload=JSON.parse(fresh.weather.payload);
 if(digest(weatherPayload)!==fresh.weather.sha256||competitionJSON(weatherPayload.fixture)!==competitionJSON(f))throw new RequestError('Corrupt retained weather evidence');
 const pin=buildMatchConditions({fixture:f,base:b,history:fresh.history,historyAsOf:fresh.historyAsOf,weather:weatherPayload.weather,initialAttackEnd:initialEndFor({...f,id:fresh.rootId})});
 Object.assign(pin.payload,{historySHA256:digest(canonical(fresh.history)),journalRevision:revision,journalHead:head});pin.sha256=digest(pin.payload);
 const saved=await rpc(db,actor,'v2_pin_official_input_v1',{p_fixture:fixtureId,p_revision:revision,p_head:head,p_payload:JSON.stringify(pin.payload),p_sha:pin.sha256});
 const p=JSON.parse(saved.payload);const input=verifyPin({payload:p,sha256:saved.sha256},f,b);
 if(competitionJSON(input)!==competitionJSON(saved.input))throw new RequestError('Pinned v2 input differs from evidence');
 return {input,sha256:saved.inputSHA256};
}
