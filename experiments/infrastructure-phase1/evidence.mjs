// Local proof only. The original PostgreSQL JSONB::text bytes, not a JS reserialization,
// are the content-addressed object. Scope and proposal identity remain independent.
import {createHash} from 'node:crypto';
import {gzipSync,gunzipSync} from 'node:zlib';
export const sha = b => createHash('sha256').update(b).digest('hex');
export class EvidenceStore {
  #objects = new Map();
  #refs = new Map();
  add({scope,table,id,payloadText,expectedSHA256}) {
    if (![scope,table,id,payloadText].every(s=>typeof s==='string'&&s.length)) throw Error('Missing evidence identity');
    JSON.parse(payloadText);
    const bytes=Buffer.from(payloadText,'utf8'), hash=sha(bytes);
    if (hash!==expectedSHA256) throw Error('Source digest mismatch');
    const key=JSON.stringify([scope,hash]), ref=JSON.stringify([scope,table,id]);
    const old=this.#refs.get(ref);
    if(old && old!==key) throw Error('Immutable reference conflict');
    const object=this.#objects.get(key);
    if(object&&!gunzipSync(object).equals(bytes)) throw Error('Object digest collision');
    if(!object)this.#objects.set(key,gzipSync(bytes,{level:9}));
    this.#refs.set(ref,key);
    return hash;
  }
  read({scope,table,id,expectedSHA256}) {
    const key=this.#refs.get(JSON.stringify([scope,table,id]));
    if(key!==JSON.stringify([scope,expectedSHA256]))throw Error('Missing or mismatched evidence reference');
    const object=this.#objects.get(key);
    if(!object)throw Error('Missing evidence object');
    const bytes=gunzipSync(object);
    if(sha(bytes)!==expectedSHA256)throw Error('Evidence integrity failure');
    return bytes.toString('utf8');
  }
  stats(){return {objects:this.#objects.size,references:this.#refs.size,compressedObjectBytes:[...this.#objects.values()].reduce((s,b)=>s+b.length,0)};}
}
// Measure redundancies without modifying any result, hash or replay input.
const bytes=x=>Buffer.byteLength(JSON.stringify(x??null));
export function measureResult(result) {
  const {input,events=[],labTelemetry,weatherTelemetry,halftimeTelemetry,...other}=result;
  const decisions=events.filter(e=>e.type==='halftime_decision');
  const duplicateHalftime=halftimeTelemetry?.decisions && JSON.stringify(decisions.map(e=>e.data))===JSON.stringify(halftimeTelemetry.decisions);
  return {totalBytes:bytes(result),eventCount:events.length,eventBytes:bytes(events),inputBytes:bytes(input),
    psychologyBytes:labTelemetry?bytes(labTelemetry):0,weatherTelemetryBytes:weatherTelemetry?bytes(weatherTelemetry):0,
    weatherInputBytes:input?.weather?bytes(input.weather):0,halftimeTelemetryBytes:halftimeTelemetry?bytes(halftimeTelemetry):0,
    halftimeEventBytes:decisions.length?bytes(decisions):0,exactHalftimeDuplication:!!duplicateHalftime,otherBytes:bytes(other)};
}
