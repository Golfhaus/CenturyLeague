// Fixed synthetic Century fixtures. No database, network, arbitrary input or live data.
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {simulateVersioned,V2_SOURCE} from './manage-matches/v2/dispatch.ts';
import {competitionJSON} from './manage-matches/simulation/competition/index.ts';
const fixture=JSON.parse(await fs.readFile(new URL('./fixtures.json',import.meta.url),'utf8'));
if(!process.execArgv.includes('--no-maglev'))throw Error('Required controlled runtime flag missing');
const hash=x=>createHash('sha256').update(competitionJSON(x)).digest('hex');
const started=performance.now(),rows=[],retained=[];
for(const c of [...fixture.cases,fixture.cases[0]]){
 const before=performance.now(),result=simulateVersioned(structuredClone(c.input)),fullHash=hash(result),end=result.events.at(-1);
 const copy=structuredClone(result),reference=new Map(c.coords.map(([i,k,v])=>[`${i}:${k}`,v]));const bits=new DataView(new ArrayBuffer(8));const binary=n=>{bits.setFloat64(0,n);return bits.getBigUint64(0)};
 let differences=0,maxULP=0,maxDelta=0,coordinateMismatch=false;
 for(let i=0;i<copy.events.length;i++){const e=copy.events[i];for(const [obj,key] of [[e,'y'],[e.data,'targetY']]){if(!obj||typeof obj[key]!=='number')continue;const id=`${i}:${key}`,a=reference.get(id),b=obj[key];reference.delete(id);delete obj[key];if(a===undefined){coordinateMismatch=true;continue;}if(a!==b){differences++;const delta=Math.abs(a-b),u=binary(a),v=binary(b),ulps=Number(u>v?u-v:v-u);maxDelta=Math.max(maxDelta,delta);maxULP=Math.max(maxULP,ulps);if(!Number.isFinite(a)||!Number.isFinite(b)||a<0||b<0||a>c.width||b>c.width||delta>1e-12||ulps>8)coordinateMismatch=true;}}}
 const equivalent=hash(copy)===c.nonCoordinateSHA256&&!coordinateMismatch&&reference.size===0;
 const clockConsistent=end?.type==='match_end'&&end.playingSeconds===result.playingSeconds&&end.elapsedSeconds===result.elapsedSeconds;
 rows.push({name:c.name,scores:result.scores,events:result.events.length,fullHash,exact:fullHash===c.expectedSHA256,equivalent,clockConsistent,differences,maxULP,maxDelta,elapsedMs:performance.now()-before});retained.push({result,fullHash});
}
const firstRetained=retained.every(({result,fullHash})=>hash(result)===fullHash),repeatExact=rows[0].fullHash===rows.at(-1).fullHash;
console.log(JSON.stringify({node:process.version,v8:process.versions.v8,arch:process.arch,platform:process.platform,execArgv:process.execArgv,source:V2_SOURCE,rows,firstRetained,repeatExact,elapsedMs:performance.now()-started,peakRSS:process.resourceUsage().maxRSS,passed:rows.every(r=>r.equivalent&&r.clockConsistent)&&firstRetained&&repeatExact}));
