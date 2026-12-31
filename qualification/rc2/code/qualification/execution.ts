// Backend-only, versioned compute boundary. No DB credentials or caller-selected RPCs cross it.
import type {MatchDB} from '../shared.ts';
import {competitionJSON} from '../simulation/competition/index.ts';
import {simulateVersioned,RC_SOURCE,engineVersionFor} from './dispatch.ts';
import {V2_SOURCE} from '../v2/dispatch.ts';
import {executeOperation} from './operations.ts';
import type {OperationsState,OperationCommand,OperationEvent} from './operations.ts';
import type {CompetitiveMatchInput} from '../simulation/competitive/index.ts';
import type {MatchResult} from '../simulation/match/types.ts';
export type AcceptJob={state:OperationsState;command:OperationCommand;actor:{id:string;role:string};result:MatchResult};
export type V2Execution={simulate(input:CompetitiveMatchInput):Promise<MatchResult>;accept(job:AcceptJob):Promise<OperationEvent>};
export class V2TransportError extends Error { constructor(){super('Qualified v2 compute unavailable; retained work may be retried.');} }
export const isolatedV2Execution:V2Execution={simulate:async input=>simulateVersioned(input),accept:async j=>executeOperation(j.state,j.command,j.actor,{result:j.result}).event};
const sha=async (s:string)=>Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(s))),x=>x.toString(16).padStart(2,'0')).join('');
const qualified=(r:any)=>Array.isArray(r?.flags)&&r.flags.length===2&&r.flags[0]==='--no-maglev'&&r.flags[1]==='--experimental-transform-types'&&((r.node==='v24.24.0'&&r.v8==='13.6.233.17-node.66'&&r.arch==='arm64')||(r.node==='v24.22.1'&&r.v8==='13.6.233.17-node.58'&&r.arch==='arm64')||(r.node==='v24.22.3'&&r.v8==='13.6.233.17-node.63'&&r.arch==='x64'));
export type ComputeMetric={event:'v2_compute',kind:'simulate'|'accept',requestBytes:number,responseBytes:number,elapsedMs:number,ok:boolean};
export function remoteV2Execution(endpoint:string|undefined,token:string|undefined,fetcher:typeof fetch=fetch,observe?:(metric:ComputeMetric)=>void):V2Execution{
 async function call(kind:'simulate'|'accept',payload:unknown){
  if(!endpoint||!token||!/^https:\/\/[a-z0-9-]+\.compute\.[a-z0-9.-]+\.aws\.neon\.tech\/?$/.test(endpoint)||!/^[a-f0-9]{64}$/.test(token))throw new V2TransportError();
  const p=payload as any;
  const source=(kind==='simulate'?p:p?.result?.input)?.provenance?.engineSourceSHA256;
  if(source!==V2_SOURCE&&source!==RC_SOURCE)throw new V2TransportError();
  // Database result identifiers use PostgreSQL jsonb text. A separate canonical digest protects transport.
  const extra=kind==='accept'?{contentSHA256:await sha(competitionJSON(p.result))}:{};
  const request=competitionJSON({version:1,source,kind,payload,...extra}),requestSHA256=await sha(request),start=performance.now();let responseBytes=0,ok=false;
  try{const reply=await fetcher(endpoint,{method:'POST',headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},body:request,signal:AbortSignal.timeout(90000),redirect:'error'});if(!reply.ok)throw Error('Worker error');
   const body=await reply.text();responseBytes=new TextEncoder().encode(body).length;const r=JSON.parse(body);if(r.version!==1||r.source!==source||r.requestSHA256!==requestSHA256||!qualified(r.runtime)||r.responseSHA256!==await sha(competitionJSON(r.value)))throw Error('Compute receipt mismatch');ok=true;return r.value;
  }catch{throw new V2TransportError();}finally{try{observe?.({event:'v2_compute',kind,requestBytes:new TextEncoder().encode(request).length,responseBytes,elapsedMs:Math.round(performance.now()-start),ok});}catch{/* Metrics do not change sporting results. */}}
 }
 return {simulate:async input=>{const r=await call('simulate',input) as MatchResult;if(!r||r.id!==input.id||r.engineVersion!==engineVersionFor(input)||competitionJSON(r.input)!==competitionJSON(input))throw new V2TransportError();return r;},accept:async j=>{const e=await call('accept',j) as OperationEvent;if(!e||e.id!==j.command.id||e.revision!==j.command.expectedRevision+1||e.actor!==j.actor.id||competitionJSON(e.operation)!==competitionJSON(j.command.operation)||e.accepted?.resultSHA256!==(j.command.operation as any).resultSHA256||e.accepted?.fixtureId!==j.result.id||competitionJSON(e.accepted?.scores)!==competitionJSON(j.result.scores))throw new V2TransportError();return e;}};
}

// Lazy lookup, once per backend action; no browser receives the credential.
export function vaultV2Execution(db:MatchDB,observe?:(metric:ComputeMetric)=>void):V2Execution{
 let pending:Promise<V2Execution>|undefined;
 const load=()=>pending??=(async()=>{try{const r=await db.rpc('read_v2_compute_backend_v1',{});if(r.error||!r.data)throw Error('Unavailable');return remoteV2Execution(r.data.endpoint,r.data.token,fetch,observe);}catch{throw new V2TransportError();}})();
 return {simulate:async input=>(await load()).simulate(input),accept:async job=>(await load()).accept(job)};
}
