// Standalone diagnostic: no database client, environment credentials, user input or official data.
import {simulateVersioned,V2_SOURCE} from './manage-matches/v2/dispatch.ts';
import {competitionJSON} from './manage-matches/simulation/competition/index.ts';
import type {CompetitiveMatchInput} from './manage-matches/simulation/competitive/index.ts';
import fixtures from './fixtures.json' with {type:'json'};
import {TOKEN_SHA256} from './credential.ts';
const sha=async(s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const response=(value:unknown,status=200)=>new Response(JSON.stringify(value),{status,headers:{'Content-Type':'application/json','Cache-Control':'no-store'}});
// Portable warm-up check. Unlike the laboratory probe, it cannot force Maglev optimization.
function numericRetention(){const boxes:{x:number}[]=[];function foo(depth:number,take:boolean){const o={x:1.5};if(depth>0)foo(depth-1,take);if(take)boxes.push(o);}for(let i=0;i<12000;i++)foo(3,false);foo(3,true);boxes.forEach((b,i)=>b.x=i);return boxes.length===4&&boxes.every((b,i)=>b.x===i);}
export default {fetch:async(req:Request)=>{
 if(req.method!=='POST'||await sha(req.headers.get('Authorization')??'')!==TOKEN_SHA256)return response({error:'Unauthorized'},401);
 const index=new URL(req.url).searchParams.get('case');
 if(index===null||!/^([0-2]|retention|pair)$/.test(index))return response({error:'Unknown fixed case'},400);
 try{
  const runtime=Deno.version,retention=numericRetention();
  if(index==='retention')return response({runtime,retention,source:V2_SOURCE,passed:retention});
  if(index==='pair'){
   const c=fixtures.cases[0],d=fixtures.cases[1],start=performance.now();
   const first=simulateVersioned(structuredClone(c.input) as unknown as CompetitiveMatchInput),before=competitionJSON(first),beforeHash=await sha(before);
   const second=simulateVersioned(structuredClone(d.input) as unknown as CompetitiveMatchInput),after=competitionJSON(first),secondHash=await sha(competitionJSON(second));
   const replay=simulateVersioned(structuredClone(c.input) as unknown as CompetitiveMatchInput),replayHash=await sha(competitionJSON(replay));
   return response({runtime,retention,source:V2_SOURCE,firstHash:beforeHash,firstRetained:before===after,secondHash,replayHash,exactHostedReplay:beforeHash===replayHash,elapsedMs:performance.now()-start,heapUsed:Deno.memoryUsage().heapUsed});
  }
  const c=fixtures.cases[Number(index)];const started=performance.now();
  const result=simulateVersioned(structuredClone(c.input) as unknown as CompetitiveMatchInput);
  const simulationMs=performance.now()-started;const hash=await sha(competitionJSON(result));
  const end=result.events.at(-1),clockConsistent=end?.type==='match_end'&&end.playingSeconds===result.playingSeconds&&end.elapsedSeconds===result.elapsedSeconds;
  const copy=structuredClone(result);const reference=new Map(c.coords.map((x:any)=>[`${x[0]}:${x[1]}`,x[2] as number]));
  const bits=new DataView(new ArrayBuffer(8));const binary=(n:number)=>{bits.setFloat64(0,n);return bits.getBigUint64(0);};
  let coordinateDifferences=0,maxCoordinateDelta=0,maxCoordinateULPs=0,coordinateMismatch=false;
  for(let i=0;i<copy.events.length;i++){const e=copy.events[i];for(const [obj,key] of [[e,'y'],[e.data,'targetY']] as [any,string][]){if(!obj||typeof obj[key]!=='number')continue;const id=`${i}:${key}`,a=reference.get(id),b=obj[key];reference.delete(id);delete obj[key];if(a===undefined){coordinateMismatch=true;continue;}if(a!==b){coordinateDifferences++;const delta=Math.abs(a-b),u=binary(a),v=binary(b),ulps=Number(u>v?u-v:v-u);maxCoordinateDelta=Math.max(maxCoordinateDelta,delta);maxCoordinateULPs=Math.max(maxCoordinateULPs,ulps);if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<0||a>c.width||b>c.width||delta>1e-12||ulps>8)coordinateMismatch=true;}}}
  const nonCoordinateSHA256=await sha(competitionJSON(copy));const equivalent=nonCoordinateSHA256===c.nonCoordinateSHA256&&!coordinateMismatch&&reference.size===0;
  const memory=Deno.memoryUsage();return response({name:c.name,runtime,source:V2_SOURCE,hash,expected:c.expectedSHA256,scores:result.scores,eventCount:result.events.length,simulationMs,totalMs:performance.now()-started,heapUsed:memory.heapUsed,rss:memory.rss,retention,clockConsistent,equivalent,nonCoordinateSHA256,expectedNonCoordinateSHA256:c.nonCoordinateSHA256,coordinateDifferences,maxCoordinateDelta,maxCoordinateULPs,passed:equivalent&&clockConsistent&&retention});
 }catch(e){return response({error:e instanceof Error?e.message:'Diagnostic failed'},500);}
}};
