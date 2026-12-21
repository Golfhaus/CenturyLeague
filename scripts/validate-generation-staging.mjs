// Exercise the deployed handler's source with an isolated transport and real generator.
import assert from 'node:assert/strict';
import {readFile,writeFile,unlink} from 'node:fs/promises';
const base=new URL('../supabase/functions/generate-players/',import.meta.url);
const source=await readFile(new URL('index.ts',base),'utf8');
const path=new URL('.test-'+crypto.randomUUID()+'.ts',base);
const writes=[];
let commissioner=true;
globalThis.fixture={
 auth:{getUser:()=>({data:{user:{id:'actor'}}})},
 from(table){return {
  select(){return this},eq(){return this},order(){return this},
  range(start){return {data:Array.from({length:start<1000?500:3},(_,i)=>({first_name:'Reserved',last_name:String(i+start)}))}},
  maybeSingle(){return {data:{role:commissioner?'commissioner':'viewer'}}},
  single(){return {data:{
   league_state:{league_status:'active',current_season_id:'s',active_development_model_version:development},
   seasons:{id:'s',competition_category:'men',starts_on:'2027-01-01',label:'January'},
   generator_versions:{id:'g',model_version:generator}
  }[table]}},
  insert(payload){writes.push([table,payload]);return {}}
 }},
 rpc(name,payload){writes.push([name,payload]);return {data:{}}}
};
const {DEVELOPMENT_MODEL_VERSION:development,GENERATOR_MODEL_VERSION:generator}=await import(new URL('simulation/config.ts',base));
try{
 await writeFile(path,'const createClient=()=>globalThis.fixture, corsHeaders={}, Deno={env:{get:k=>k.endsWith("KEYS")?undefined:"fixture"}};\n'+source.split('\n').slice(2).join('\n'));
 const handler=(await import(path)).default;
 const invoke=async body=>handler.fetch(new Request('https://test.invalid',{method:'POST',headers:{authorization:'Bearer test'},body:JSON.stringify(body)}));
 for(const protectedBatch of [true,false]){
  const body={action:'preview',entryType:'entry_window',competitionCategory:'men',count:35,protectedBatch,entryClassLabel:protectedBatch?'Expansion reserve':'Supplemental intake'};
  const preview=await (await invoke(body)).json();
  assert.equal(preview.previewPlayers.length,35);
  const commit={...body,action:'commit',seed:preview.seed,activeNameSnapshotHash:preview.activeNameSnapshotHash};
  assert.equal((await invoke({...commit,protectedBatch:!protectedBatch})).status,409);
  assert.equal((await invoke(commit)).status,201);
  const [name,payload]=writes.at(-1);
  assert.equal(name,protectedBatch?'expansion_batches_v1':'commit_generated_players');
  assert.deepEqual((payload.players??payload.p_players).map(p=>p.firstName),preview.previewPlayers.map(p=>p.firstName));
 }
 commissioner=false;
 assert.equal((await invoke({action:'preview'})).status,403);
 assert.equal(writes.length,2);
 console.log('Protected and open generation paths passed with simulated database.');
}finally{await unlink(path)}
