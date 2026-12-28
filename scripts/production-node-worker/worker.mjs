// Fixed entry point. Accepts only the two domain operations; no database access.
import {createHash} from 'node:crypto';
import {competitionJSON} from './manage-matches/simulation/competition/index.ts';
import {simulateVersioned,V2_SOURCE} from './manage-matches/v2/dispatch.ts';
import {executeOperation} from './manage-matches/v2/operations.ts';
const hash=s=>createHash('sha256').update(s).digest('hex');
const runtime={node:process.version,v8:process.versions.v8,arch:process.arch,flags:process.execArgv};
if(!runtime.flags.includes('--no-maglev')||!((runtime.node==='v24.24.0'&&runtime.v8==='13.6.233.17-node.66'&&runtime.arch==='arm64')||(runtime.node==='v24.22.1'&&runtime.v8==='13.6.233.17-node.58'&&runtime.arch==='arm64')||(runtime.node==='v24.22.3'&&runtime.v8==='13.6.233.17-node.63'&&runtime.arch==='x64')))throw Error('Unqualified Node runtime');
let request='';for await(const chunk of process.stdin){request+=chunk.toString();if(Buffer.byteLength(request)>32*1024*1024)throw Error('Compute request too large');}
const q=JSON.parse(request);if(q.version!==1||q.source!==V2_SOURCE)throw Error('Unknown compute contract');
let value;
if(q.kind==='simulate'&&q.payload?.provenance?.engineSourceSHA256===V2_SOURCE)value=simulateVersioned(q.payload);
else if(q.kind==='accept'&&q.payload?.result?.input?.provenance?.engineSourceSHA256===V2_SOURCE&&q.payload.command?.operation?.type==='accept'){
 const j=q.payload;value=executeOperation(j.state,j.command,j.actor,{result:j.result}).event;
}else throw Error('Unsupported v2 operation');
console.log(JSON.stringify({version:1,source:V2_SOURCE,requestSHA256:hash(request),responseSHA256:hash(competitionJSON(value)),runtime,value}));
