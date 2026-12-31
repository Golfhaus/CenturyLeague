import {readFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
import {catalog,connect,read,expected} from './catalog.mjs';
const older='5160206bdd1b6e8c59638fd48b3d20088e351b46851566ccc64e73969e79793f';
export const forward=read('sql/forward.sql'), rollback=read('sql/rollback.sql');
export const sha=s=>createHash('sha256').update(s).digest('hex');
export const one=async(db,q,p)=>(await db.query(q,p)).rows[0];
const exec=async(db,q)=>{await db.query(q)};
export async function align(db,mode){
  const before=await catalog(db);
  const world=before.find(x=>x.name==='world_progression_candidates_v1');
  // Both restored test snapshots predate the separate daily movement release.
  // Restrict overlays to the reviewed predecessor. Unknown drift must fail.
  if(world.digest===older){
    assert.equal((await one(db,"select to_regclass('private.movement_rounds_v2') as movement")).movement,null);
    await exec(db,read('fixtures/movement.sql'));
    await exec(db,read('fixtures/world.sql'));
    console.log('Installed movement tables, eligibility readers and approved progression definition in the test database');
  }
  if(mode==='native'&&!before.some(x=>x.name==='regular_v2_preflight_v1')){
    await exec(db,readFileSync('supabase/migrations/20261220013000_regular_v2_readiness.sql','utf8'));
  }
  if(!(await one(db,"select to_regprocedure('private.read_regular_v2_fixture_v1(uuid,uuid,uuid)') as f")).f){
    await exec(db,read('fixtures/runner-scope.sql'));
  }
  const current=await catalog(db);
  assert.equal(current.length,12);
  for(const {name,owner,prosecdef,acl,digest} of expected)
    assert.deepEqual(current.find(x=>x.name===name),{name,owner,prosecdef,acl,digest},name);
  console.log('PASS twelve deployed function fingerprints, security modes, owners and direct grants');
}
export async function fingerprint(db){
  const sql=`select n.nspname,p.proname,p.oid::regprocedure::text as signature, p.proacl::text acl,
   pg_get_userbyid(p.proowner) as owner, p.prosecdef,
   encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as digest
   from pg_proc p join pg_namespace n on p.pronamespace=n.oid
   where n.nspname in ('public','private') and p.prokind='f' order by p.oid`;
  const relations=await db.query(`select c.oid,c.relowner,c.relacl::text,c.relrowsecurity,c.relforcerowsecurity
   from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname in ('private','public') order by c.oid`);
  const policies=await db.query("select * from pg_policies where schemaname in ('public','private') order by schemaname,tablename,policyname");
  const members=await db.query('select * from pg_auth_members order by oid');
  const funcs=await db.query(sql);
  return {funcs:sha(JSON.stringify(funcs.rows)),access:sha(JSON.stringify([relations.rows,policies.rows,members.rows]))};
}
export async function recovery(db){
  const baseline=await fingerprint(db);
  const roles=rows=>rows.map(({digest,...row})=>row);
  const original=roles(await catalog(db));
  await assert.rejects(exec(db,forward.replace(/^COMMIT;/m,()=>"DO $$BEGIN RAISE EXCEPTION 'qualification fault'; END$$; COMMIT;")),/qualification fault/);
  await exec(db,'rollback');
  assert.deepEqual(await fingerprint(db),baseline);
  console.log('PASS interrupted migration left baseline untouched');
  await exec(db,forward);
  const changed=await fingerprint(db);
  assert.notEqual(changed.funcs,baseline.funcs);
  assert.equal(changed.access,baseline.access);
  assert.deepEqual(roles(await catalog(db)),original);
  const report=await one(db,read('sql/isolated-check.sql'));
  console.log(report);
  for(const [key,value] of Object.entries(report))if(key!=='version_number')assert.equal(value,true,key);
  await exec(db,rollback);
  assert.deepEqual(await fingerprint(db),baseline);
  console.log('PASS exact function, grant, role, RLS and policy recovery');
  await exec(db,forward);
  assert.deepEqual(await fingerprint(db),changed);
  console.log('PASS inert reinstall with identical fingerprint');
}
async function permissions(db){
  const expectedAccess=JSON.parse(read('access.json'));
  const actual=(await db.query(read('fixtures/access.sql'))).rows;
  assert.deepEqual(actual,expectedAccess);
  console.log('PASS role inheritance, effective reads, RLS flags and policy counts for five roles across seven relations');
}
export async function local(){
  const db=await connect('local');
  try{
    assert.equal((await one(db,"select count(*)::int n from public.players")).n,0);
    if((await one(db,"select pg_get_userbyid(proowner) owner from pg_proc where oid='public.registry_player_competitive_stats_v1(text,uuid)'::regprocedure")).owner!=='registry_projection_reader_v1')
      await exec(db,readFileSync('supabase/maintenance/official-results/apply.sql','utf8'));
    await align(db,'local');
    await permissions(db);
    await recovery(db);
    await permissions(db);
    await exec(db,"notify pgrst,'reload schema'");
  }finally{await db.end()}
}
