// Real Auth-issued sessions against a fresh, disposable loopback Supabase stack.
// Never accepts a hosted URL. No production keys, data, schedules or writes.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createClient} from '@supabase/supabase-js';
import pg from 'pg';
import {spawn,execFileSync} from 'node:child_process';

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
 return {client,id:data.user.id,email};
}
async function ok(res,what){assert(!res.error,what+': '+res.error?.message);return res.data;}
async function edge(client,action){const result=await client.functions.invoke('manage-matches',{body:{action}});return result;}
async function rejected(res,what){assert(res.error,what+' unexpectedly succeeded');}
async function edgeDenied(client,action){const result=await edge(client,action);assert(result.error,'Expected assigned-role restriction on '+action);assert.equal(result.error.context?.status,403);}
// UI uses a server-generated, one-use local Auth magic link, not a fabricated token.
async function qualifyBrowser(accounts){
 const {chromium}=await import(process.env.CENTURY_PLAYWRIGHT_MODULE??'playwright');
 const host='http://127.0.0.1:4173',app=host+'/CenturyLeague/';
 execFileSync('npm',['run','build:registry'],{stdio:'inherit',env:{...process.env,VITE_SUPABASE_URL:endpoint,VITE_SUPABASE_PUBLISHABLE_KEY:publicKey}});
 const preview=spawn(process.execPath,['../../node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{cwd:'apps/player-registry',stdio:'inherit'});
 let browser;
 const browserSessions=[];
 try{
  for(let i=0;i<60;i++){try{if((await fetch(app)).ok)break;}catch{}if(i===59)throw Error('Local Registry preview unavailable');await new Promise(r=>setTimeout(r,500));}
  browser=await chromium.launch({headless:true});
  for(const [mode,account,width,theme] of accounts){
   const context=await browser.newContext({viewport:{width,height:900},colorScheme:theme,serviceWorkers:'block'});
   const requests=[],blocked=[],errors=[];
   await context.route('**/*',async route=>{
    const u=new URL(route.request().url());
    if(u.origin!==host&&u.origin!==endpoint){blocked.push(u.origin);return route.abort();}
    if(u.origin===endpoint)requests.push(u.pathname);
    return route.continue();
   });
   const page=await context.newPage();page.setDefaultTimeout(15000);page.on('pageerror',e=>errors.push(e.message));
   try{
    const {data,error}=await admin.auth.admin.generateLink({type:'magiclink',email:account.email,options:{redirectTo:app}});
    assert(!error&&data.properties?.action_link,'Local Auth magic link generation failed');
    const link=new URL(data.properties.action_link);assert.equal(link.origin,endpoint,'Auth link must target local stack');
    // Avoid printing the one-time link in failure logs.
    try{await page.goto(link.href);}catch{throw Error('Local Auth link navigation failed');}
    if(mode==='unregistered'){
     await page.getByRole('heading',{name:'Access not yet authorized',exact:true}).waitFor();
    }else{
     await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
     await page.getByText('No accepted official competitive results returned.',{exact:true}).waitFor();
     const nav=width<=900?page.getByRole('navigation',{name:'Primary mobile navigation'}):page.getByRole('navigation',{name:'Registry navigation'});
     await nav.getByRole('button',{name:'Competitions',exact:true}).click();
     await page.getByText('No registered official competitions.',{exact:true}).waitFor();
     assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),mode==='commissioner'||mode==='multi'?1:0);
     await nav.getByRole('button',{name:'Players',exact:true}).click();
     await page.getByText('No players match the current filters.',{exact:true}).waitFor();
     assert.equal(await page.getByRole('combobox',{name:'Player database',exact:true}).inputValue(),'century-men');
     assert.equal(await page.locator('.competition-selector').count(),0);
     if(mode==='technical'||mode==='multi'){
      await page.getByRole('combobox',{name:'Workspace',exact:true}).selectOption('technical');
      await page.getByRole('button',{name:'Intervention audit',exact:true}).click();
      await page.getByRole('heading',{name:'Technical intervention receipts',exact:true}).waitFor();
      assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),0);
      if(mode==='multi'){
       await page.getByRole('combobox',{name:'Workspace',exact:true}).selectOption('commissioner');
       await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
      }
     }else if(mode==='viewer'){
      assert.equal(await page.getByRole('combobox',{name:'Workspace',exact:true}).count(),0);
     }
     assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'Page overflow');
    }
    if(width<=900&&mode!=='unregistered'){
     await page.getByRole('button',{name:'More',exact:true}).click();
     await page.getByRole('region',{name:'More navigation'}).getByRole('button',{name:'Sign out',exact:true}).click();
    }else await page.getByRole('button',{name:'Sign out',exact:true}).click();
    await page.getByRole('button',{name:'Email me a sign-in link',exact:true}).waitFor();
    assert.deepEqual(blocked,[]);
    assert.deepEqual(errors,[]);
    browserSessions.push({mode,width,theme,localApiRequests:requests.length,authMagicLink:true,signedOut:true});
   }catch(e){console.error(JSON.stringify({mode,width,theme,errors,blocked,requests,visibleText:(await page.locator('body').innerText().catch(()=>'' )).slice(0,4000)}));throw e;}
   finally{await context.close();}
  }
  console.log(JSON.stringify({status:'passed',browserSessions,authTransport:'real local Auth, PostgREST and Edge Functions',liveWrites:0}));
 }finally{await browser?.close();preview.kill();}
}
try{
 const gate=await sql.query("select count(*)::int n from public.app_users");
 assert.equal(gate.rows[0].n,0,'Test requires a fresh database without accounts');
 const views=await sql.query("select count(*)::int n from public.players");
 assert.equal(views.rows[0].n,0,'Test requires no imported player population');
 const projections=[
   'registry_club_movement_page_v1','registry_club_opponents_v1','registry_club_profile_v1',
   'registry_coach_profile_v1','registry_competition_catalog_v1','registry_competition_match_v1',
   'registry_competition_profile_v1','registry_player_profile_v1','registry_preseason_v1',
   'registry_recent_competitive_results_v1','registry_upcoming_fixtures_v1'
 ];
 const qualification=process.env.CENTURY_RC2_QUALIFICATION==='1';
 if(qualification)projections.push('registry_player_competitive_stats_v1');
 await check('Named projections have authenticated-only execute grants',async()=>{
  const rows=(await sql.query(`select p.proname as name,p.oid::regprocedure::text signature,
   has_function_privilege('authenticated',p.oid,'execute') authenticated,
   has_function_privilege('anon',p.oid,'execute') anon,
   has_function_privilege('service_role',p.oid,'execute') service,
   exists(select 1 from aclexplode(coalesce(p.proacl,acldefault('f',p.proowner))) a where a.grantee=0 and a.privilege_type='EXECUTE') public_execute
   from pg_proc p join pg_namespace n on n.oid=p.pronamespace
   where n.nspname='public' and pg_get_userbyid(p.proowner)='registry_projection_reader_v1'`)).rows;
  assert.deepEqual(rows.map(r=>r.name).sort(),projections.sort());
  for(const r of rows)assert(r.authenticated&&!r.anon&&!r.service&&!r.public_execute,r.signature);
 });
 await check('Phase 6C private membership gate and restricted projection owner',async()=>{
  const gate=(await sql.query(`select p.prosecdef,p.provolatile,p.proconfig,pg_get_userbyid(p.proowner) owner,has_function_privilege('registry_projection_reader_v1',p.oid,'execute') projection,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p where p.oid='private.registry_directory_reader_v1()'::regprocedure`)).rows[0];
  assert(gate.prosecdef&&gate.projection&&!gate.anon&&!gate.authenticated&&!gate.service);assert.equal(gate.provolatile,'s');assert.deepEqual(gate.proconfig,['search_path=""']);assert.notEqual(gate.owner,'registry_projection_reader_v1');
  const access=(await sql.query(`select has_schema_privilege('registry_projection_reader_v1','auth','USAGE') auth_schema,has_table_privilege('registry_projection_reader_v1','public.app_users','SELECT') accounts,has_table_privilege('registry_projection_reader_v1','public.registry_account_roles_v1','SELECT') roles,pg_has_role('authenticated','registry_projection_reader_v1','MEMBER') authenticated_member,pg_has_role('anon','registry_projection_reader_v1','MEMBER') anon_member,pg_has_role('service_role','registry_projection_reader_v1','MEMBER') service_member`)).rows[0];assert(Object.values(access).every(v=>v===false));
 });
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
 await check('Phase 6C ordinary projection reads through actual REST with default and paged parameters',async()=>{
  const missing=crypto.randomUUID();
  for(const [fn,args] of [['registry_player_profile_v1',{p_pool:'century-men',p_player:missing}],['registry_player_profile_v1',{p_pool:'century-men',p_player:missing,p_history_offset:100}],['registry_coach_profile_v1',{p_coach:missing,p_history_offset:100}],['registry_club_profile_v1',{p_club:missing,p_history_offset:100}],['registry_club_movement_page_v1',{p_club:missing}],['registry_competition_profile_v1',{p_competition:missing}],['registry_competition_match_v1',{p_competition:missing,p_fixture:missing}]])assert.equal(await ok(await viewer.client.rpc(fn,args),fn),null);
  assert.deepEqual(await ok(await viewer.client.rpc('registry_recent_competitive_results_v1'),'recent results'),[]);
  assert.deepEqual(await ok(await viewer.client.rpc('registry_upcoming_fixtures_v1'),'upcoming fixtures'),[]);
  assert.equal((await sql.query("select count(*)::int n from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prosecdef and pg_get_userbyid(p.proowner)='registry_projection_reader_v1'")).rows[0].n,projections.length);
 });
 await check('Unregistered account receives no registered role or directory data',async()=>{
  assert.deepEqual(await ok(await unregistered.client.from('app_users').select('user_id'),'account registry'),[]);
  await rejected(await unregistered.client.rpc('registry_competition_catalog_v1'),'unregistered catalog');
 });
 await check('Commissioner authenticated Edge read',async()=>{assert(Array.isArray(await ok(await edge(commissioner.client,'official-commissioner-inbox'),'inbox')));});
 // A service-role POST to this RPC must permit the commissioner authorization
 // lock even when no inaugural tournament exists. This exercises real
 // PostgREST transaction selection without creating a competition or result.
 await check('Commissioner tournament enrichment RPC uses authorized PostgREST transaction',async()=>{
  const args={p_actor:commissioner.id,p_competition:crypto.randomUUID()};
  assert.equal(await ok(await admin.rpc('read_official_tournament_v1',args),'tournament detail RPC'),null);
  await rejected(await viewer.client.rpc('read_official_tournament_v1',args),'direct viewer tournament RPC');
  await rejected(await admin.rpc('read_official_tournament_v1',{...args,p_actor:viewer.id}),'service call for unauthorized viewer');
 });
 if(qualification)await check('Separate scheduled Edge adapter rejects user sessions and invalid runner credentials',async()=>{
   const url=endpoint+'/functions/v1/run-regular-season';
   const session=(await commissioner.client.auth.getSession()).data.session;
   for(const value of [session.access_token,'d'.repeat(64)]){
     const r=await fetch(url,{method:'POST',headers:{Authorization:'Bearer '+value},redirect:'error'});
     assert.equal(r.status,401);
     assert.equal((await r.json()).error,'Runner authentication required');
   }
 });
 if(qualification)await check('RC2 registration inaccessible outside authorized service calls',async()=>{
  const args={p_plan:crypto.randomUUID(),p_actor:commissioner.id};
  for(const client of [createClient(endpoint,publicKey,options),viewer.client,technical.client,commissioner.client]){
   const {error}=await client.rpc('register_official_v2_season_v1',args);
   assert(['42501','PGRST202'].includes(error?.code),'Registration RPC exposed to a client');
  }
  const denied=await admin.rpc('register_official_v2_season_v1',args);
  assert.match(denied.error?.message??'',/Official v2 release is not enabled/);
  assert.equal((await sql.query("select count(*)::int n from public.competitions")).rows[0].n,0);
 });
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
 if(process.env.CENTURY_PLAYWRIGHT_MODULE)await qualifyBrowser([['viewer',viewer,320,'dark'],['commissioner',commissioner,390,'light'],['technical',technical,1440,'dark'],['multi',multi,1440,'light'],['unregistered',unregistered,390,'light']]);
}finally{await sql.end();}
