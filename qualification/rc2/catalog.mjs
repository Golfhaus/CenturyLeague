// Test credentials come exclusively from a disposable localhost service.
import pg from 'pg';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {pathToFileURL} from 'node:url';
export const read=name=>readFileSync(new URL(name,import.meta.url),'utf8');
export const expected=JSON.parse(read('expected.json'));
export async function connect(mode){
  const env=process.env;
  assert(['native','local'].includes(mode));
  const local=mode==='local';
  assert.equal(local?env.CENTURY_LOCAL_SUPABASE_DISPOSABLE:env.CENTURY_QUALIFICATION_ALLOW_DISPOSABLE,'1');
  const url=new URL(local?readFileSync(env.CENTURY_LOCAL_SUPABASE_ENV,'utf8').match(/^DB_URL="?([^"\r\n]+)"?$/m)[1]:env.CENTURY_QUALIFICATION_DATABASE_URL);
  assert.equal(url.hostname,'127.0.0.1');
  assert(['postgres:','postgresql:'].includes(url.protocol));
  assert.equal(url.search+url.hash,'');
  assert.equal(url.port,local?'54322':'5432');
  assert.equal(url.pathname,local?'/postgres':'/century_qualification_ci');
  const db=new pg.Client({connectionString:url.href});
  await db.connect();
  const {rows:[row]}=await db.query("select current_database() as db,current_setting('server_version_num')::int as v,rolsuper,rolinherit,rolbypassrls from pg_roles where rolname=current_user");
  assert.equal('/'+row.db,url.pathname);
  console.log('Test database',mode,row);
  assert.equal(Math.floor(row.v/10000),17);
  return db;
}
export async function catalog(db){
  return (await db.query(`select p.proname as name, pg_get_userbyid(p.proowner) as owner,
    p.prosecdef, p.proacl::text as acl,encode(sha256(convert_to(pg_get_functiondef(p.oid),'UTF8')),'hex') as digest
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('private','public') and p.proname=any($1) order by 1`,[expected.map(r=>r.name)])).rows;
}
if(pathToFileURL(process.argv[1]).href===import.meta.url){
  const db=await connect(process.argv[2]);
  try{
    const rows=await catalog(db);
    for(const x of expected){
      const y=rows.find(z=>z.name===x.name);
      console.log(x.name,y?.digest===x.digest?'matches':y?.digest??'absent',y?.acl===x.acl?'grants match':y?.acl);
    }
    console.log((await db.query("select to_regclass('private.movement_rounds_v2') movement, count(*) players from public.players")).rows);
    assert.equal(rows.length,12);
  }finally{await db.end()}
}
