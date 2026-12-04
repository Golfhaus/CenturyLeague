// Local proof. One contiguous UTC block per venue/version/source, exact fixed-point values.
// Range and scale failures are hard errors: future provider precision needs a new codec.
import {gzipSync,gunzipSync} from 'node:zlib';
import {sha} from './evidence.mjs';
export const columns=['temperatureC','relativeHumidity','rainMmPerHour','windKmh','gustKmh','windFromDegrees'];
const scales=[10,1,10,10,10,1];
const time=(start,i)=>new Date(Date.parse(start)+i*3600000).toISOString();
export const recordId=(m,t)=>sha(JSON.stringify(['century-era5-hourly-v1',m.venueId,m.venueVersion,t,m.responseSHA256]));
function checkMeta(m){
  if(m.codec!=='century-fixed-hour-block-v1'||!(/^[a-z0-9-]+$/).test(m.venueId)||!Number.isSafeInteger(m.venueVersion)||m.venueVersion<1||
    !(/^[a-f0-9]{64}$/).test(m.responseSHA256)||typeof m.source!=='string'||!m.source||
    !Number.isSafeInteger(m.count)||m.count<1||m.count>8784||!Number.isFinite(Date.parse(m.start))||time(m.start,0)!==m.start||
    Date.parse(m.start)%3600000!==0)throw Error('Invalid block metadata');
}
function fixed(v,s){
  if(typeof v!=='number'||!Number.isFinite(v))throw Error('Invalid weather value');
  const n=Math.round(v*s);
  if(n/s!==v||n< -32768||n>32767)throw Error('Weather precision/range exceeds codec');
  return n;
}
const checksum=(m,b)=>sha(Buffer.concat([Buffer.from(JSON.stringify(m)),Buffer.from([0]),b]));
export function pack(records){
  const r=records[0];if(!r)throw Error('Empty block');
  const m={codec:'century-fixed-hour-block-v1',venueId:r.venueId,venueVersion:r.venueVersion,source:r.source,responseSHA256:r.responseSHA256,start:r.validAt,count:records.length};
  checkMeta(m);
  const raw=Buffer.alloc(m.count*12);
  records.forEach((r,i)=>{
    const validAt=time(m.start,i);
    if(r.validAt!==validAt||r.venueId!==m.venueId||r.venueVersion!==m.venueVersion||r.source!==m.source||r.responseSHA256!==m.responseSHA256||r.id!==recordId(m,validAt))
      throw Error('Noncontiguous block or archive identity mismatch');
    if(Object.keys(r.raw).sort().join('|')!==[...columns].sort().join('|'))throw Error('Unexpected raw weather fields');
    columns.forEach((k,j)=>raw.writeInt16LE(fixed(r.raw[k],scales[j]),i*12+j*2));
  });
  const data=gzipSync(raw,{level:9});
  return {metadata:m,sha256:checksum(m,raw),data};
}
export function unpack(block){
  const m=block.metadata;checkMeta(m);
  const raw=gunzipSync(block.data,{maxOutputLength:m.count*12});
  if(raw.length!==m.count*12||checksum(m,raw)!==block.sha256)throw Error('Weather block integrity failure');
  return Array.from({length:m.count},(_,i)=>{
    const validAt=time(m.start,i);
    return {id:recordId(m,validAt),venueId:m.venueId,venueVersion:m.venueVersion,source:m.source,responseSHA256:m.responseSHA256,validAt,
      raw:Object.fromEntries(columns.map((k,j)=>[k,raw.readInt16LE(i*12+j*2)/scales[j]]))};
  });
}
export function blockBytes(block){return block.data.length+Buffer.byteLength(JSON.stringify(block.metadata))+64;}
// Match the production adapter's projection from JSONB (PostgreSQL key length,
// then byte ordering for nested raw keys). Do not hash arbitrary JS key order.
export function officialWeatherRow(r){
  const keys=Object.keys(r.raw).sort((a,b)=>Buffer.byteLength(a)-Buffer.byteLength(b)||Buffer.compare(Buffer.from(a),Buffer.from(b)));
  return {id:r.id,venueId:r.venueId,venueVersion:r.venueVersion,source:r.source,responseSHA256:r.responseSHA256,validAt:r.validAt,raw:Object.fromEntries(keys.map(k=>[k,r.raw[k]]))};
}
