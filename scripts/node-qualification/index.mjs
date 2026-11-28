// Temporary token-restricted diagnostic on a separate test project. Fixed child process, no live database access.
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash,timingSafeEqual} from 'node:crypto';
const run=promisify(execFile),worker=fileURLToPath(new URL('./worker.mjs',import.meta.url)),numericProbe=fileURLToPath(new URL('./number-retention-probe.cjs',import.meta.url));
const json=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
export default {async fetch(req){
 const expected=process.env.QUALIFICATION_TOKEN_SHA256;
 const received=createHash('sha256').update(req.headers.get('Authorization')??'').digest('hex');
 if(req.method!=='POST'||!expected||expected.length!==64||!timingSafeEqual(Buffer.from(received),Buffer.from(expected)))return json({error:'Unauthorized'},401);
 if(process.env.QUALIFICATION_DISABLED==='true')return json({error:'Qualification concluded'},410);
 try{const isolation=await run(process.execPath,['--no-maglev','--allow-natives-syntax',numericProbe],{timeout:10000,maxBuffer:65536,env:{PATH:process.env.PATH??''}});const {stdout}=await run(process.execPath,['--no-maglev','--experimental-transform-types',worker],{timeout:45000,maxBuffer:1024*1024,env:{PATH:process.env.PATH??''}});return json({hostNode:process.version,numericIsolation:isolation.stdout.includes('Numeric isolation probe passed'),result:JSON.parse(stdout)});}catch(e){return json({hostNode:process.version,error:e.code??'qualification_failed',message:String(e.message).slice(0,500)},500);}
}};
