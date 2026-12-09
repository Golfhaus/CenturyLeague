// Isolated round-trip qualification; refuses hosted endpoints.
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createHash} from 'node:crypto';
import pg from 'pg';
import {createClient} from '@supabase/supabase-js';
assert.equal(process.env.CENTURY_LOCAL_SUPABASE_DISPOSABLE,'1');
const cfg=Object.fromEntries((await readFile(process.env.CENTURY_LOCAL_SUPABASE_ENV,'utf8')).split('\n').filter(s=>/^[A-Z_]+=/.test(s)).map(s=>{const i=s.indexOf('=');return [s.slice(0,i),s.slice(i+1).replace(/^"|"$/g,'')];}));
function loopback(value,port,protocols){const u=new URL(value);assert(['127.0.0.1','localhost','[::1]'].includes(u.hostname));assert.equal(u.port,port);assert(protocols.includes(u.protocol));return value;}
const db=new pg.Client({connectionString:loopback(cfg.DB_URL,'54322',['postgres:','postgresql:'])});
const endpoint=loopback(cfg.API_URL,'54321',['http:']);
const opts={auth:{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false}};
const admin=createClient(endpoint,cfg.SECRET_KEY??cfg.SERVICE_ROLE_KEY,opts);
const viewer=createClient(endpoint,cfg.PUBLISHABLE_KEY??cfg.ANON_KEY,opts);
const unregistered=createClient(endpoint,cfg.PUBLISHABLE_KEY??cfg.ANON_KEY,opts);
const quote=s=>'"'+s.replaceAll('"','""')+'"';
const hash=v=>createHash('sha256').update(JSON.stringify(v)).digest('hex');
const rows=async(q,p)=> (await db.query(q,p)).rows;
async function snapshot(){
 const functions=await rows(`select n.nspname,p.proname,oidvectortypes(p.proargtypes) args,pg_get_functiondef(p.oid) definition,pg_get_userbyid(p.proowner) owner,array(select a::text from unnest(coalesce(p.proacl,acldefault('f',p.proowner))) a order by a::text) acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname in ('public','private') and p.prokind in ('f','p','w') order by 1,2,3`);
 const relations=await rows(`select n.nspname,c.relname,c.relkind,c.relrowsecurity,c.relforcerowsecurity,pg_get_userbyid(c.relowner) owner,array(select a::text from unnest(coalesce(c.relacl,acldefault(case when c.relkind='S' then 's'::"char" else 'r'::"char" end,c.relowner))) a order by a::text) acl from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and c.relkind in ('r','p','v','m','S','f') order by 1,2`);
 const columns=await rows(`select n.nspname,c.relname,a.attname,array(select x::text from unnest(a.attacl) x order by x::text) acl from pg_attribute a join pg_class c on c.oid=a.attrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('public','private') and a.attnum>0 and not a.attisdropped order by 1,2,3`);
 const policies=await rows("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname");
 const schemas=await rows(`select nspname,pg_get_userbyid(nspowner) owner,array(select a::text from unnest(coalesce(nspacl,acldefault('n',nspowner))) a order by a::text) acl from pg_namespace where nspname in ('public','private') order by 1`);
 const role=await rows("select rolname from pg_roles where rolname='registry_projection_reader_v1'");
 const data={};for(const r of relations.filter(r=>r.relkind==='r'||r.relkind==='p')){const name=quote(r.nspname)+'.'+quote(r.relname);data[name]=hash(await rows('select to_jsonb(t)::text as row from '+name+' t order by 1'));}
 return {functions,relations,columns,policies,schemas,role,data};
}
async function account(client,registered){
 const email='rollback-'+crypto.randomUUID()+'@example.invalid',password='Fixture-'+crypto.randomUUID();
 const created=await admin.auth.admin.createUser({email,password,email_confirm:true});assert(!created.error);const id=created.data.user.id;
 if(registered){await db.query("insert into public.app_users(user_id,role) values($1,'viewer')",[id]);await db.query("insert into public.registry_account_roles_v1(user_id,role) values($1,'viewer') on conflict do nothing",[id]);}
 const signed=await client.auth.signInWithPassword({email,password});assert(!signed.error&&signed.data.session);
}
async function probe(paged){
 const missing=crypto.randomUUID();
 const calls=[['registry_competition_catalog_v1',{},[]],['registry_upcoming_fixtures_v1',{},[]],['registry_recent_competitive_results_v1',{},[]],['registry_player_profile_v1',{p_pool:'century-men',p_player:missing},null],['registry_club_profile_v1',{p_club:missing},null],['registry_coach_profile_v1',{p_coach:missing},null],['registry_club_movement_page_v1',{p_club:missing},null],['registry_competition_profile_v1',{p_competition:missing},null],['registry_competition_match_v1',{p_competition:missing,p_fixture:missing},null]];
 for(const [name,args,expected] of calls){const res=await viewer.rpc(name,args);assert(!res.error,name+': '+res.error?.message);assert.deepEqual(res.data,expected);if(paged&&['registry_player_profile_v1','registry_club_profile_v1','registry_coach_profile_v1'].includes(name)){const p=await viewer.rpc(name,{...args,p_history_offset:100});assert(!p.error,name+': '+p.error?.message);assert.equal(p.data,null);}}
 assert((await unregistered.rpc('registry_competition_catalog_v1')).error);
 for(const action of ['official-commissioner-inbox','registry-technical-history']){const denied=await viewer.functions.invoke('manage-matches',{body:{action}});assert.equal(denied.error?.context?.status,403);}
}
async function reloadAndProbe(paged){await db.query("notify pgrst, 'reload schema'");for(let i=0;i<15;i++){try{await probe(paged);return;}catch(e){if(i===14)throw e;await new Promise(r=>setTimeout(r,1000));}}}
await db.connect();
try{
 assert.equal((await rows('select count(*)::int n from public.app_users'))[0].n,0);
 await account(viewer,true);await account(unregistered,false);
 await reloadAndProbe(false);
 const before=await snapshot();assert.deepEqual(before.role,[]);
 console.log('Phase 6B baseline: '+hash(before));
 const forward=await readFile('supabase/migrations/20261208112220_registry_projection_security_v1.sql','utf8');
 await db.query('BEGIN');await db.query(forward);await db.query('COMMIT');
 await reloadAndProbe(true);
 const adopted=await snapshot();assert.equal(adopted.role.length,1);assert.equal(adopted.functions.filter(f=>f.owner==='registry_projection_reader_v1').length,9);assert.deepEqual(adopted.data,before.data);
 console.log('Phase 6C forward: '+hash(adopted));
 await db.query(await readFile('scripts/rollback/phase6c-reversal.draft.sql','utf8'));
 await reloadAndProbe(false);
 const restored=await snapshot();
 for(const key of Object.keys(before)){assert.equal(hash(restored[key]),hash(before[key]),'Restoration mismatch: '+key);}
 console.log(JSON.stringify({status:'passed',baseline:hash(before),restored:hash(restored),sections:Object.keys(before),realAuth:true,productionWrites:0}));
}finally{await db.end();}
