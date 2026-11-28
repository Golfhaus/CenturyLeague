import {spawn,execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {fileURLToPath} from 'node:url';
import {createHash,timingSafeEqual} from 'node:crypto';
const worker=fileURLToPath(new URL('./worker.mjs',import.meta.url)),probe=fileURLToPath(new URL('./number-retention-probe.cjs',import.meta.url));
const max=32*1024*1024,env={PATH:process.env.PATH??''};
const json=(value,status=200)=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json','cache-control':'no-store'}});
let qualification;
function qualify(){return qualification??=promisify(execFile)(process.execPath,['--no-maglev','--allow-natives-syntax',probe],{timeout:10000,maxBuffer:65536,env}).then(r=>{if(!r.stdout.includes('Numeric isolation probe passed'))throw Error('Unqualified numeric runtime');});}
function compute(raw){return new Promise((resolve,reject)=>{const p=spawn(process.execPath,['--no-maglev','--experimental-transform-types',worker],{env,stdio:['pipe','pipe','ignore']});const chunks=[];let size=0;const timer=setTimeout(()=>{p.kill();reject(Error('Compute timed out'));},60000);p.on('error',e=>{clearTimeout(timer);reject(e)});p.stdout.on('data',b=>{size+=b.length;if(size>max){p.kill();reject(Error('Compute response too large'));}else chunks.push(b)});p.stdin.on('error',()=>{});p.on('close',code=>{clearTimeout(timer);if(code!==0)return reject(Error('Compute failed'));try{resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))}catch(e){reject(e)}});p.stdin.end(raw);});}
export default {async fetch(req){const token=process.env.CENTURY_COMPUTE_TOKEN_SHA256,actual=createHash('sha256').update(req.headers.get('Authorization')??'').digest('hex');if(req.method!=='POST'||!token||!/^[a-f0-9]{64}$/.test(token)||!timingSafeEqual(Buffer.from(token),Buffer.from(actual)))return json({error:'Unauthorized'},401);
 if(process.env.CENTURY_COMPUTE_DISABLED==='true')return json({error:'Compute disabled'},410);
 try{if(Number(req.headers.get('content-length')??0)>max)return json({error:'Request too large'},413);const stream=req.body?.getReader();if(!stream)return json({error:'Request required'},400);const chunks=[];let size=0;while(true){const {done,value}=await stream.read();if(done)break;size+=value.length;if(size>max){await stream.cancel();return json({error:'Request too large'},413)}chunks.push(value)}const raw=Buffer.concat(chunks).toString('utf8');await qualify();return json(await compute(raw));}catch{return json({error:'Qualified compute could not complete'},503);}}};
