import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
const sql=name=>readFile('supabase/maintenance/official-results/'+name+'.sql','utf8');
export async function roundTrip(db,plan){
 assert(db instanceof PGlite,'Disposable in-memory qualification only');
 const apply=await sql('apply'), rollback=await sql('rollback');
 const query=async(q,p)=>(await db.query(q,p)).rows;
 const manifest=()=>query(`select fixture_id,id,generated_by,created_at,result_sha256,
  encode(sha256(convert_to(result::text,'UTF8')),'hex') actual from public.match_proposals order by id`);
 const snapshot=async()=>({
  fixtures:await query('select * from public.competition_fixture_status order by id'),
  records:await query('select * from public.competition_team_records order by competition_id,team_id'),
  form:await query("select id,private.v2_history_v1(id,'2030-01-01') h from public.competition_fixtures where competition_id=$1 order by id",[plan]),
  series:await query('select private.v2_series_state_v1($1) s, private.registry_season_snapshot_v1($1) snap',[plan]),
  journal:await query('select stream_id,id,result_sha256,encode(sha256(convert_to(result::text,\'UTF8\')),\'hex\') actual from private.competition_operation_proposals_candidate order by 1,2'),
  events:await query('select stream_id,id,event_sha256,previous_sha256 from private.competition_operation_events_candidate order by 1,2'),
  acceptance:await query('select * from public.match_results order by fixture_id')
 });
 const audit=async()=> (await query(await sql('audit')))[0];
 const original=await manifest(), before=await snapshot(), baseline=await audit();
 assert.equal(baseline.failures,0);
 assert.equal(baseline.full_rows,original.length);
 assert(original.length>0 && original.every(x=>x.result_sha256===x.actual));
 const attempt=async (script,fault,re)=>{
  await assert.rejects(db.exec(script.replace('begin;', 'begin;\n'+fault)),re);
  await db.exec('rollback');
 };
 const damage="set local session_replication_role=replica; update public.match_proposals set result='{}' where id is not null; set local session_replication_role=origin;";
 const missing="set local session_replication_role=replica; delete from public.match_proposals where id is not null; set local session_replication_role=origin;";
 const privateDamage="set local session_replication_role=replica; update private.competition_operation_proposals_candidate set result=jsonb_set(result,'{events}','[]') where id is not null; set local session_replication_role=origin;";
 await attempt(apply,missing,/reconciliation failed/);
 await attempt(apply,privateDamage,/reconciliation failed/);
 await attempt(apply,damage,/reconciliation failed/);
 await attempt(apply.replace('alter table public.match_proposals enable trigger','select 1/0; alter table public.match_proposals enable trigger'),'',/division by zero/);
 assert.deepEqual(await manifest(),original);
 await db.exec(apply);
 const converted=await audit();
 assert.equal(converted.reference_rows,original.length);
 assert.equal(converted.failures,0);
 assert.equal(converted.official_manifest,baseline.official_manifest);
 assert(converted.live_public_bytes<baseline.live_public_bytes);
 const after=await snapshot();
 assert.deepEqual(after,before);
 assert(after.form.some(x=>x.h.length>0),'Must exercise a nonempty streak history');
 const compact=await manifest();
 const check=await query(`select p.id,pg_column_size(p.result) bytes,pg_column_size(j.result) full_bytes,
  private.accepted_ledger_v1(p.fixture_id,p.id)::text=j.result::text exact
  from public.match_proposals p join private.official_fixture_metadata m on m.fixture_id=p.fixture_id
  join private.competition_operation_proposals_candidate j on j.id=p.id and j.stream_id=m.stream_id`);
 assert(check.length && check.every(c=>c.exact&&c.bytes<1024));
 for(const role of ['anon','authenticated','service_role','registry_projection_reader_v1']){
  const [rights]=await query(`select has_function_privilege($1,'private.accepted_ledger_v1(uuid,uuid)','execute') can_resolve,
   has_table_privilege($1,'private.competition_operation_proposals_candidate','select') journal`,[role]);
  assert.deepEqual(rights,{can_resolve:role==='registry_projection_reader_v1',journal:role==='service_role'});
 }
 await assert.rejects(db.exec("update public.match_proposals set result='{}' where id is not null"),/immutable/);
 await assert.rejects(db.exec("update private.competition_operation_proposals_candidate set result='{}' where id is not null"),/immutable/);
 await assert.rejects(db.exec("select private.accepted_ledger_v1(gen_random_uuid(),id) from public.match_proposals"),/no rows/);
 await db.exec('begin;'+privateDamage);
 await assert.rejects(db.exec("select private.accepted_ledger_v1(fixture_id,id) from public.match_proposals"),/integrity failure/);
 await db.exec('rollback');
 await db.exec("begin;set local session_replication_role=replica;update public.official_result_dispositions set voided_by=gen_random_uuid() where fixture_id is not null;set local session_replication_role=origin;");
 await assert.rejects(db.exec("select private.accepted_ledger_v1(fixture_id,id) from public.match_proposals"),/no rows/);
 await db.exec('rollback');
 await attempt(rollback.replace('notify pgrst','select 1/0; notify pgrst'),'',/division by zero/);
 await attempt(rollback,privateDamage,/reconciliation failed/);
 await attempt(rollback,damage,/reconciliation failed/);
 assert.deepEqual(await manifest(),compact);
 await db.exec(rollback);
 const restored=await audit();
 assert.equal(restored.official_manifest,baseline.official_manifest);
 assert.equal(restored.full_rows,original.length);
 assert.deepEqual(await manifest(),original);
 assert.deepEqual(await snapshot(),before);
 assert.equal((await query("select to_regprocedure('private.accepted_ledger_v1(uuid,uuid)') r"))[0].r,null);
 await db.exec(apply);
 assert.deepEqual(await manifest(),compact);
 console.log(JSON.stringify({roundTrip:'passed',results:check.length,example:check[0]}));
}
