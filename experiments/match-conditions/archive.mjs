/** Versioned actual historical data capture, outside frozen gameplay sources. */
import fs from 'node:fs/promises';
import path from 'node:path';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {digest,FORECAST_FIELDS,validateRawWeather} from './conditions.mjs';
import {retainOnce} from './persistence.mjs';
export const ARCHIVE_VERSION='century-era5-hourly-v1';
export const YEARS=[2021,2022,2023,2024,2025];
const hashBytes=b=>createHash('sha256').update(b).digest('hex');
const ensure=(x,m)=>{if(!x)throw new Error(m);};
const HOUR=3600000;
export function archiveURL(venue,year){
 ensure(YEARS.includes(year),'Year outside frozen archive plan');
 const u=new URL('https://archive-api.open-meteo.com/v1/archive');
 u.search=new URLSearchParams({latitude:String(venue.latitude),longitude:String(venue.longitude),start_date:`${year}-01-01`,end_date:`${year}-12-31`,hourly:FORECAST_FIELDS.join(','),timezone:'GMT',wind_speed_unit:'kmh',temperature_unit:'celsius',precipitation_unit:'mm',models:'era5'});return u;
}
export function validatePayload(payload,year){
 const h=payload?.hourly,u=payload?.hourly_units,start=Date.UTC(year,0,1),count=(Date.UTC(year+1,0,1)-start)/HOUR;
 ensure(payload?.utc_offset_seconds===0&&Number.isFinite(payload.latitude)&&Number.isFinite(payload.longitude)&&Number.isFinite(payload.elevation)&&h&&Array.isArray(h.time)&&h.time.length===count,'Incomplete UTC year or missing grid metadata');
 ensure(u?.temperature_2m==='°C'&&u.relative_humidity_2m==='%'&&u.rain==='mm'&&u.wind_speed_10m==='km/h'&&u.wind_gusts_10m==='km/h'&&u.wind_direction_10m==='°','Unexpected archive units');
 ensure(FORECAST_FIELDS.every(k=>Array.isArray(h[k])&&h[k].length===count),'Incomplete archive variables');
 for(let i=0;i<count;i++){
  ensure(h.time[i]===new Date(start+i*HOUR).toISOString().slice(0,16),'Nonconsecutive archive timestamps');
  validateRawWeather(rawAt(h,i));
 }
 return count;
}
function rawAt(h,i){return {temperatureC:h.temperature_2m[i],relativeHumidity:h.relative_humidity_2m[i],rainMmPerHour:h.rain[i],windKmh:h.wind_speed_10m[i],gustKmh:h.wind_gusts_10m[i],windFromDegrees:h.wind_direction_10m[i]};}
export function archiveKey(v,year){ensure(/^[a-z0-9-]+$/.test(v.id)&&Number.isSafeInteger(v.version)&&v.version>0,'Invalid venue ID/version');return `${v.id}-v${v.version}-${year}.json`;}
function verifyEnvelope(e,v,year){
 ensure(e?.payload&&e.sha256===digest(e.payload),'Archive envelope checksum mismatch');const p=e.payload;
 ensure(p.archiveVersion===ARCHIVE_VERSION&&p.venue.id===v.id&&p.venue.version===v.version&&p.venue.latitude===v.latitude&&p.venue.longitude===v.longitude&&p.year===year&&p.request===archiveURL(v,year).href&&p.responseSHA256===digest(p.response),'Archive identity mismatch');
 ensure(Number.isFinite(Date.parse(p.retrievedAt)),'Missing capture timestamp');const n=validatePayload(p.response,year);ensure(p.hours===n,'Archive row count mismatch');return e;
}
export async function collectYear(directory,v,year,{fetcher=fetch,clock=()=>new Date().toISOString()}={}){
 const file=path.join(directory,archiveKey(v,year)),verify=e=>verifyEnvelope(e,v,year);
 try{return verify(JSON.parse(await fs.readFile(file,'utf8')));}catch(err){if(err.code!=='ENOENT')throw err;}
 const request=archiveURL(v,year).href,res=await fetcher(request,{signal:AbortSignal.timeout(60000)});if(!res.ok){const detail=await res.text();const error=new Error(`Archive provider HTTP ${res.status}: ${detail.slice(0,300)}`);error.status=res.status;error.retryAfter=res.headers?.get('retry-after');throw error;}const response=await res.json();
 const payload={archiveVersion:ARCHIVE_VERSION,venue:{id:v.id,version:v.version,latitude:v.latitude,longitude:v.longitude},year,request,retrievedAt:clock(),responseSHA256:digest(response),hours:validatePayload(response,year),response};
 return retainOnce(file,{sha256:digest(payload),payload},verify);
}
export function rowsForYear(e,v,year){
 verifyEnvelope(e,v,year);const p=e.payload,h=p.response.hourly;
 return h.time.map((t,i)=>{const validAt=t+':00.000Z';return {id:digest([ARCHIVE_VERSION,v.id,v.version,validAt,p.responseSHA256]),venueId:v.id,venueVersion:v.version,source:`Open-Meteo ERA5 archive ${p.request}`,responseSHA256:p.responseSHA256,validAt,raw:rawAt(h,i)};});
}
export async function extractBundle(directory,venue,years=YEARS){
 const manifest=JSON.parse(await fs.readFile(path.join(directory,'manifest.json'),'utf8'));
 ensure(manifest.archiveVersion===ARCHIVE_VERSION&&manifest.status==='complete','Incomplete archive manifest');
 const rows=[];
 for(const year of years){const file=archiveKey(venue,year)+'.gz',m=manifest.files.find(x=>x.file===file);ensure(m,'Archive file absent from manifest');const bytes=await fs.readFile(path.join(directory,file));ensure(hashBytes(bytes)===m.compressedSHA256,'Archive compressed checksum mismatch');const e=JSON.parse(gunzipSync(bytes));ensure(e.sha256===m.envelopeSHA256,'Manifest envelope mismatch');rows.push(...rowsForYear(e,venue,year));}
 return rows;
}
export async function packageArchive(rawDir,bundleDir,venues){
 await fs.mkdir(bundleDir,{recursive:true});const files=[];
 for(const v of venues)for(const year of YEARS){const key=archiveKey(v,year),e=verifyEnvelope(JSON.parse(await fs.readFile(path.join(rawDir,key),'utf8')),v,year),compressed=gzipSync(JSON.stringify(e),{level:9}),file=key+'.gz';await fs.writeFile(path.join(bundleDir,file),compressed);files.push({file,venueId:v.id,venueVersion:v.version,year,hours:e.payload.hours,compressedSHA256:hashBytes(compressed),envelopeSHA256:e.sha256,responseSHA256:e.payload.responseSHA256,grid:{latitude:e.payload.response.latitude,longitude:e.payload.response.longitude,elevation:e.payload.response.elevation},retrievedAt:e.payload.retrievedAt});}
 const manifest={archiveVersion:ARCHIVE_VERSION,status:'complete',provider:'Open-Meteo',model:'ERA5',attribution:'Weather data by Open-Meteo; ERA5 reanalysis by ECMWF/Copernicus Climate Change Service. https://open-meteo.com/en/docs/historical-weather-api',years:YEARS,venueCount:venues.length,hours:files.reduce((n,f)=>n+f.hours,0),catalogSHA256:digest(venues),files};
 await fs.writeFile(path.join(bundleDir,'manifest.json'),JSON.stringify(manifest,null,2)+'\n');return manifest;
}
