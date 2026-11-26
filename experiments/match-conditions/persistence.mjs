import fs from 'node:fs/promises';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {digest,chooseWeather,buildMatchConditions,verifyPin,validateFixture,POLICY} from './conditions.mjs';

/** Exclusive, atomic installation: a concurrent worker may recover a prior pin, never overwrite it. */
export async function retainOnce(file,record,verify){
 await fs.mkdir(path.dirname(file),{recursive:true});
 const temporary=path.join(path.dirname(file),`.${path.basename(file)}.${randomUUID()}.tmp`);
 let handle;
 try{
  handle=await fs.open(temporary,'wx',0o600);
  await handle.writeFile(JSON.stringify(record)+'\n');await handle.sync();await handle.close();handle=null;
  try{await fs.link(temporary,file);}catch(error){if(error.code!=='EEXIST')throw error;}
  const dir=await fs.open(path.dirname(file),'r');try{await dir.sync();}finally{await dir.close();}
  return verify(JSON.parse(await fs.readFile(file,'utf8')));
 }finally{await handle?.close();await fs.rm(temporary,{force:true});}
}
async function existing(file,verify){
 let data;try{data=await fs.readFile(file,'utf8');}catch(error){if(error.code==='ENOENT')return null;throw error;}
 return verify(JSON.parse(data));
}
export function pathsFor(directory,fixture){
 const filename=digest([POLICY,fixture.competitionId,fixture.id]);
 return {weather:path.join(directory,`${filename}.weather.json`),conditions:path.join(directory,`${filename}.conditions.json`)};
}
function verifyWeather(record,fixture){
 if(!record?.payload||record.sha256!==digest(record.payload)||record.payload.fixtureSHA256!==digest(fixture))throw new Error('Corrupt or mismatched pinned weather');
 return record;
}
/** Pre-kickoff stage can run independently of availability/history and gameplay. */
export async function prepareWeather(directory,fixture,options){
 const file=pathsFor(directory,fixture).weather,verify=r=>verifyWeather(r,fixture),old=await existing(file,verify);
 if(old)return old;
 const weather=await chooseWeather(fixture,options),payload={fixtureSHA256:digest(fixture),weather};
 return retainOnce(file,{sha256:digest(payload),payload},verify);
}
/** Execution stage uses the retained weather; retry performs no provider calls or input regeneration. */
export async function pinConditions(directory,{fixture,base,history,historyAsOf,initialAttackEnd}){
 validateFixture(fixture,base);
 const files=pathsFor(directory,fixture),verify=r=>{verifyPin(r,fixture,base);return r;},old=await existing(files.conditions,verify);
 if(old)return old;
 const saved=await existing(files.weather,r=>verifyWeather(r,fixture));
 if(!saved)throw new Error('No retained weather snapshot; prepare weather before pinning match conditions');
 const pin=buildMatchConditions({fixture,base,history,historyAsOf,weather:saved.payload.weather,initialAttackEnd});
 return retainOnce(files.conditions,pin,verify);
}
