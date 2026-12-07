// Real Auth-issued sessions against a fresh, disposable loopback Supabase stack.
// Never accepts a hosted URL. No production keys, data, schedules or writes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createClient} from '@supabase/supabase-js';
import pg from 'pg';

assert.equal(process.env.CENTURY_LOCAL_SUPABASE_DISPOSABLE,'1','Disposable test stack opt-in required');
const config=Object.fromEntries((await readFile(process.env.CENTURY_LOCAL_SUPABASE_ENV,'utf8')).split('\n').filter(line=>/^[A-Z_]+=/.test(line)).map(line=>{const i=line.indexOf('=');return [line.slice(0,i),line.slice(i+1).replace(/^"|"$/g,'')];}));
const assertLocal=(value,port,protocols)=>{
 const u=new URL(value);assert(['127.0.0.1','localhost','[::1]'].includes(u.hostname),'Only a loopback stack is allowed');assert.equal(u.port,port);assert(protocols.includes(u.protocol));return value;
};
const endpoint=assertLocal(config.API_URL,'54321',['http:']);
const dbUrl=assertLocal(config.DB_URL,'54322',['postgres:','postgresql:']);
const publicKey=config.PUBLISHABLE_KEY??config.ANON_KEY;
const adminKey=config.SECRET_KEY??config.SERVICE_ROLE_KEY;
assert(publicKey&&adminKey,'Local stack keys are required');
const options={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(endpoint,adminKey,options);
const sql=new pg.Client({connectionString:dbUrl});
await sql.connect();
const timings=[];
const checks=[];
async function check(name,fn){const start=performance.now();await fn();timings.push({name,ms:Math.round(performance.now()-start)});checks.push(name);}
async function auth(mode,legacy,grants){
 const email='qualification-'+mode+'-'+crypto.randomUUID()+'@example.invalid',password='Fixture-'+crypto.randomUUID();
 const {data,error}=await admin.auth.admin.createUser({email,password,email_confirm:true});
 if(error||!data.user)throw Error('Local test account setup failed: '+(error?.message??'missing user'));
 if(legacy){
  await sql.query('insert into public.app_users(user_id,role) values($1,$2)',[data.user.id,legacy]);
  for(const grant of grants)await sql.query('insert into public.registry_account_roles_v1(user_id,role) values($1,$2)',[data.user.id,grant]);
 }
 const client=createClient(endpoint,publicKey,options);
 const signIn=await client.auth.signInWithPassword({email,password});
 assert(!signIn.error&&signIn.data.session,'Local Auth sign-in failed: '+signIn.error?.message);
 assert.equal(signIn.data.user.id,data.user.id);
 return {client,id:data.user.id};
}
async function ok(res,what){assert(!res.error,what+': '+res.error?.message);return res.data;}
async function edge(client,action){const result=await client.functions.invoke('manage-matches',{body:{action}});return result;}
async function rejected(res,what){assert(res.error,what+' unexpectedly succeeded');}
async function edgeDenied(client,action){const result=await edge(client,action);assert(result.error,'Expected assigned-role restriction on '+action);assert.equal(result.error.context?.status,403);}
try{
 const gate=await sql.query("select count(*)::int n from public.app_users");
 assert.equal(gate.rows[0].n,0,'Test requires a fresh database without accounts');
 const views=await sql.query("select count(*)::int n from public.players");
 assert.equal(views.rows[0].n,0,'Test requires no imported player population');
 const viewer=await auth('viewer','viewer',['viewer']);
 const commissioner=await auth('commissioner','commissioner',['viewer','commissioner']);
 const technical=await auth('technical','commissioner',['viewer','technical']);
 const multi=await auth('multi','commissioner',['viewer','commissioner','technical']);
 const unregistered=await auth('unregistered',null,[]);
 for(const [name,a,grants] of [['viewer',viewer,['viewer']],['commissioner',commissioner,['viewer','commissioner']],['technical',technical,['viewer','technical']],['multi',multi,['viewer','commissioner','technical']]]){
  await check(name+' real Auth and own role catalog',async()=>{
   const user=await ok(await a.client.auth.getUser(),'getUser');assert.equal(user.user.id,a.id);
   const roles=await ok(await a.client.from('registry_account_roles_v1').select('role'),'role catalog');
   assert.deepEqual(roles.map(r=>r.role).sort(),[...grants].sort());
   const registered=await ok(await a.client.from('app_users').select('user_id,role'),'account registry');
   assert.equal(registered.length,1);assert.equal(registered[0].user_id,a.id);
  });
  await check(name+' official sporting reference',async()=>{
   const catalog=await ok(await a.client.rpc('registry_competition_catalog_v1'),'competition catalog');assert(Array.isArray(catalog));
   const directory=await ok(await a.client.rpc('registry_player_directory_v1',{p_pool:'century-men'}),'player directory');assert.equal(directory.filteredCount,0);
   assert(Array.isArray(directory.rows));
  });
 }
 await check('Unregistered account receives no registered role or directory data',async()=>{
  assert.deepEqual(await ok(await unregistered.client.from('app_users').select('user_id'),'account registry'),[]);
  await rejected(await unregistered.client.rpc('registry_competition_catalog_v1'),'unregistered catalog');
 });
 await check('Commissioner authenticated Edge read',async()=>{assert(Array.isArray(await ok(await edge(commissioner.client,'official-commissioner-inbox'),'inbox')));});
 await check('Technical authenticated Edge read',async()=>{assert(Array.isArray(await ok(await edge(technical.client,'registry-technical-history'),'audit history')));});
 await check('Multi-role authenticated Edge reads',async()=>{assert(Array.isArray(await ok(await edge(multi.client,'official-commissioner-inbox'),'inbox')));assert(Array.isArray(await ok(await edge(multi.client,'registry-technical-history'),'audit history')));});
 await check('Role separation on the actual Edge HTTP transport',async()=>{
  await edgeDenied(viewer.client,'official-commissioner-inbox');
  await edgeDenied(viewer.client,'registry-technical-history');
  await edgeDenied(technical.client,'official-commissioner-inbox');
  await edgeDenied(commissioner.client,'registry-technical-history');
  await edgeDenied(unregistered.client,'official-commissioner-inbox');
 });
 await check('No match or population records created by reads',async()=>{assert.equal((await sql.query('select count(*)::int n from public.players')).rows[0].n,0);});
 console.log(JSON.stringify({status:'passed',checks,timings,environment:'disposable local Supabase container stack',productionWrites:0}));
}finally{await sql.end();}
