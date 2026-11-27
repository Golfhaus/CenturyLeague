// Convert the verified local historical archive to a transaction-ready CSV, not a live database write.
import fs from 'node:fs/promises';
import {once} from 'node:events';
import {createWriteStream} from 'node:fs';
import {extractBundle} from '../experiments/match-conditions/archive.mjs';
const [directory,output]=process.argv.slice(2);
if(!directory||!output)throw Error('Usage: node scripts/prepare-v2-weather-import.mjs <verified-bundle-dir> <new-output.csv>');
const catalog=JSON.parse(await fs.readFile('docs/venues/founding-venues-v1.json','utf8'));
const out=createWriteStream(output,{flags:'wx'});await once(out,'open');
const csv=x=>'"'+String(x).replaceAll('"','""')+'"';
let total=0;
try{
 await new Promise((resolve,reject)=>out.write('venue_id,venue_version,valid_at,record\n',e=>e?reject(e):resolve()));
 for(const venue of catalog.venues){const rows=await extractBundle(directory,venue);for(const r of rows){if(!out.write([r.venueId,r.venueVersion,r.validAt,JSON.stringify(r)].map(csv).join(',')+'\n'))await once(out,'drain');total++;}}
 out.end();await once(out,'finish');
 console.log(JSON.stringify({venues:catalog.venues.length,rows:total,output,liveWrites:0}));
}catch(e){out.destroy();throw e;}
