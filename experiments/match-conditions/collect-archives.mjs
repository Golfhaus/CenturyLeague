import fs from 'node:fs/promises';
import {collectYear,packageArchive,YEARS} from './archive.mjs';
const [catalogPath,rawDir,bundleDir]=process.argv.slice(2);
if(!catalogPath||!rawDir||!bundleDir)throw new Error('Usage: collect-archives.mjs catalog.json raw-directory bundle-directory');
const {venues}=JSON.parse(await fs.readFile(catalogPath,'utf8'));
if(venues.length!==18||new Set(venues.map(v=>v.id)).size!==18)throw new Error('Expected 18 founding venues');
const jobs=venues.flatMap(v=>YEARS.map(y=>[v,y]));let next=0,done=0,failed=[],rateLimited=false;
await Promise.all(Array.from({length:3},async()=>{while(next<jobs.length&&!rateLimited){const [venue,year]=jobs[next++];try{const r=await collectYear(rawDir,venue,year);console.log(JSON.stringify({done:++done,total:jobs.length,venue:venue.id,year,hours:r.payload.hours}));}catch(error){failed.push({venue:venue.id,year,error:error.message,retryAfter:error.retryAfter??null});if(error.status===429)rateLimited=true;console.error(JSON.stringify(failed.at(-1)));}}}));
if(failed.length){console.error(JSON.stringify({status:'partial',done,failed}));process.exitCode=1;}else{const m=await packageArchive(rawDir,bundleDir,venues);console.log(JSON.stringify({status:'complete',venueCount:m.venueCount,hours:m.hours,files:m.files.length}));}
