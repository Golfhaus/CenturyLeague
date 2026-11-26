import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import path from 'node:path';
import {extractBundle,YEARS} from './archive.mjs';
import {sampleHistory,resolveWeatherVector,digest} from './conditions.mjs';
import {venueSnapshot} from './venues.mjs';
const [catalogPath,directory]=process.argv.slice(2);if(!catalogPath||!directory)throw new Error('Usage: verify-archive-bundle.mjs catalog.json archive-directory');
const catalog=JSON.parse(await fs.readFile(catalogPath,'utf8')),manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.json'),'utf8'));
assert.equal(manifest.catalogSHA256,digest(catalog.venues));assert.equal(manifest.venueCount,18);assert.equal(manifest.files.length,90);assert.deepEqual(manifest.years,YEARS);assert.equal(new Set(manifest.files.map(f=>f.file)).size,90);
const results=[];
for(const venue of catalog.venues){const snapshot=venueSnapshot(venue),rows=await extractBundle(directory,snapshot);assert.equal(rows.length,43824);assert.equal(new Set(rows.map(r=>r.validAt)).size,43824);assert.equal(new Set(rows.map(r=>r.id)).size,43824);
 const samples=[];for(const date of ['2026-12-09T00:00:00Z','2026-12-28T00:00:00Z','2027-07-16T00:00:00Z']){const f={id:`archive-verify-${venue.id}-${date}`,competitionId:'isolated-archive-validation',kickoffAt:date,venue:snapshot};const cutoff=Date.parse(date),picked=sampleHistory(f,rows,cutoff);assert.deepEqual(sampleHistory(f,rows.toReversed(),cutoff),picked);assert.ok(picked.archiveSelection.eligibleCount>100);const vector=resolveWeatherVector(picked.raw,snapshot.pitchBearingDegrees);samples.push({kickoff:date,eligibleCount:picked.archiveSelection.eligibleCount,selectedAt:picked.validAt,recordId:picked.recordId,raw:picked.raw,engineConditions:vector.conditions});}
 results.push({venueId:venue.id,hours:rows.length,samples});console.error(`Verified ${results.length}/18: ${venue.id}`);
}
assert.equal(results.reduce((n,x)=>n+x.hours,0),manifest.hours);console.log(JSON.stringify({status:'passed',venueCount:18,files:90,hours:manifest.hours,actualWeather:'Open-Meteo ERA5 2021–2025',deterministicSelections:54,reverseOrderChecks:54,manifestSHA256:digest(manifest),results},null,2));
