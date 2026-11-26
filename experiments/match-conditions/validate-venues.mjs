import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {PGlite} from '@electric-sql/pglite';
import {validateVenueCatalog,venueSnapshot,applyHomeVenue} from './venues.mjs';
import {collectYear,rowsForYear,validatePayload,archiveURL} from './archive.mjs';
import {sampleHistory,resolveWeatherVector} from './conditions.mjs';
const read=p=>fs.readFile(new URL(p,import.meta.url),'utf8');
const catalog=JSON.parse(await read('../../docs/venues/founding-venues-v1.json')),founding=JSON.parse(await read('../../docs/inaugural-tournament-v1.json')).seeds.map(x=>x.name);const proof=validateVenueCatalog(catalog,founding);
const db=new PGlite();
try{
 await db.exec(await read('../../supabase/tests/competition-bootstrap.sql'));
 const [commissioner,viewer,outsider]=Array.from({length:3},()=>randomUUID());
 await db.query('insert into public.app_users values ($1,\'commissioner\'),($2,\'viewer\')',[commissioner,viewer]);
 const ids={};for(const n of founding){ids[n]=randomUUID();await db.query('insert into public.teams values($1,$2,\'men\')',[ids[n],n]);}
 await db.query('insert into public.teams values($1,$2,\'women\')',[randomUUID(),founding[0]]);
 await db.exec(await read('../../supabase/migrations/20261126160000_founding_venues_v1.sql'));
 assert.equal((await db.query('select count(*)::int n from public.venue_versions')).rows[0].n,18);
 assert.equal((await db.query('select count(*)::int n from public.club_venue_assignments')).rows[0].n,18);
 const data=(await db.query('select v.*,a.team_id,a.effective_from::text from public.venue_versions v join public.club_venue_assignments a on (v.venue_id,v.version)=(a.venue_id,a.venue_version)')).rows;
 for(const v of catalog.venues){const d=data.find(x=>x.venue_id===v.id);assert.equal(d.team_id,ids[v.club]);assert.equal(d.name,v.name);assert.equal(d.latitude,v.latitude);assert.equal(d.longitude,v.longitude);assert.equal(d.pitch_bearing_degrees,v.pitchBearingDegrees);assert.equal(d.effective_from,'2026-12-08');assert.deepEqual(d.metadata.sources,v.sources);}
 await db.exec('set role service_role');assert.equal((await db.query('select public.link_founding_venues_v1() n')).rows[0].n,0);
 await assert.rejects(db.exec('update public.venue_versions set pitch_bearing_degrees=7'));
 await assert.rejects(db.exec('delete from public.club_venue_assignments'));
 await db.exec('reset role; set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);assert.equal((await db.query('select count(*)::int n from public.venue_versions')).rows[0].n,18);assert.equal((await db.query('select count(*)::int n from public.club_venue_assignments')).rows[0].n,18);
 await assert.rejects(db.exec('select public.link_founding_venues_v1()'));await assert.rejects(db.exec('update public.venue_versions set pitch_bearing_degrees=7'));
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);assert.equal((await db.query('select count(*)::int n from public.venue_versions')).rows[0].n,0);assert.equal((await db.query('select count(*)::int n from public.club_venue_assignments')).rows[0].n,0);
 await db.exec('reset role; set role anon');await assert.rejects(db.exec('select * from public.venue_versions'));await db.exec('reset role');
 // Changed bearing is represented by a new immutable version, never an edit of version 1.
 const v=catalog.venues[0];await db.exec('set role service_role');await db.query(`insert into public.venue_versions select venue_id,2,name,founding_club_name,founding_category,city,district,latitude,longitude,time_zone,46,pitch_length_m,pitch_width_m,metadata,now() from public.venue_versions where venue_id=$1 and version=1`,[v.id]);
 await db.query("insert into public.club_venue_assignments(team_id,effective_from,venue_id,venue_version) values($1,'2027-01-01',$2,2)",[ids[v.club],v.id]);
 assert.deepEqual((await db.query('select pitch_bearing_degrees from public.venue_versions where venue_id=$1 order by version',[v.id])).rows.map(x=>x.pitch_bearing_degrees),[v.pitchBearingDegrees,46]);
 // Empty/fresh installations can link after roster import; conflicts must not overwrite history.
 await db.exec('reset role');await db.exec('delete from public.club_venue_assignments');await db.exec('set role service_role');assert.equal((await db.query('select public.link_founding_venues_v1() n')).rows[0].n,18);await db.exec('reset role');await db.query("update public.club_venue_assignments set venue_id=$1 where team_id=$2 and effective_from='2026-12-08'",[catalog.venues[1].id,ids[v.club]]);await db.exec('set role service_role');await assert.rejects(db.exec('select public.link_founding_venues_v1()'),/Conflicting/);
}finally{await db.close();}
const venue=catalog.venues[0],snapshot=venueSnapshot(venue),host={id:'home',name:venue.club,category:'men'},fixture=applyHomeVenue({homeTeamId:'home',teamIds:['away','home'],id:'new-fixture',competitionId:'december',kickoffAt:'2026-12-09T00:00:00Z'},host,catalog);assert.deepEqual(snapshot,fixture.venue);assert.throws(()=>applyHomeVenue(fixture,host,catalog));assert.throws(()=>applyHomeVenue({homeTeamId:'away',teamIds:['away','home']},host,catalog));
const yr=2024,count=8784;const time=Array.from({length:count},(_,i)=>new Date(Date.UTC(yr,0,1)+i*3600000).toISOString().slice(0,16)),fill=x=>Array(count).fill(x);const payload={latitude:38.9,longitude:-77,elevation:10,utc_offset_seconds:0,hourly_units:{temperature_2m:'°C',relative_humidity_2m:'%',rain:'mm',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',wind_direction_10m:'°'},hourly:{time,temperature_2m:fill(8),relative_humidity_2m:fill(70),rain:fill(0),wind_speed_10m:fill(13),wind_gusts_10m:fill(20),wind_direction_10m:fill(270)}};
assert.equal(validatePayload(payload,yr),8784);assert.throws(()=>validatePayload({...payload,hourly:{...payload.hourly,time:time.slice(1)}},yr));assert.equal(archiveURL(venue,yr).searchParams.get('models'),'era5');
const dir=await fs.mkdtemp(path.join(os.tmpdir(),'century-venue-'));
try{let calls=0;const e=await collectYear(dir,venue,yr,{fetcher:async()=>{calls++;return {ok:true,json:async()=>payload}}});assert.deepEqual(await collectYear(dir,venue,yr,{fetcher:async()=>{throw new Error('unexpected fetch')}}),e);assert.equal(calls,1);const rows=rowsForYear(e,venue,yr);assert.equal(rows.length,8784);const picked=sampleHistory(fixture,rows,Date.parse(fixture.kickoffAt));assert.equal(picked.raw.windKmh,13);assert.throws(()=>sampleHistory({...fixture,venue:{...snapshot,version:2}},rows,Date.parse(fixture.kickoffAt)),/No compatible/);assert.deepEqual(resolveWeatherVector(picked.raw,45).conditions,{temperatureC:8,relativeHumidity:70,rainMmPerHour:0,windKmh:13,gustKmh:20,windDirectionDegrees:45});}finally{await fs.rm(dir,{recursive:true,force:true});}
console.log(JSON.stringify({status:'passed',catalog:proof,linkedClubs:18,roleAndImmutabilityTests:'passed',venueVersionAndHistoricalSelection:'passed',syntheticLeapYearHours:8784,liveDatabaseWrites:0}));
