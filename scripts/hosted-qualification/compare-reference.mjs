import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {simulateVersioned} from '../../supabase/functions/manage-matches/v2/dispatch.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
const file=process.argv[2],out=process.argv[3];if(!file||!out)throw Error('Usage: compare-reference.mjs FIXTURES OUTPUT');
const f=JSON.parse(await fs.readFile(file,'utf8'));
const hash=x=>createHash('sha256').update(competitionJSON(x)).digest('hex');
for(const c of f.cases){const result=simulateVersioned(c.input);if(hash(result)!==c.expectedSHA256)throw Error('Reference replay mismatch '+c.name);const coords=[];const other=structuredClone(result);for(let i=0;i<other.events.length;i++){const e=other.events[i];for(const [o,k] of [[e,'y'],[e.data,'targetY']])if(o&&typeof o[k]==='number'){coords.push([i,k,o[k]]);delete o[k];}}c.nonCoordinateSHA256=hash(other);c.coords=coords;c.width=result.config.fieldWidth;}
await fs.writeFile(out,JSON.stringify(f),{flag:'wx'});
