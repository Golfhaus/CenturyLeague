// Isolated PostgreSQL only. Run with node scripts/test-emergency-alerts.mjs
import {PGlite} from '@electric-sql/pglite';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
const db=new PGlite();
const uid='00000000-0000-4000-8000-000000000001';
const migration=readFileSync(new URL('../supabase/migrations/20261213000000_emergency_reviews.sql',import.meta.url),'utf8');
try {
  await db.exec(`create role anon; create role authenticated; create role service_role;
    create schema auth; grant usage on schema auth to authenticated;
    create function auth.uid() returns uuid language sql stable as $$select current_setting('test.uid')::uuid$$;
    create table public.app_users(user_id uuid primary key, role text);
    insert into public.app_users values ('${uid}','commissioner');
    grant select on public.app_users to authenticated;
    alter table public.app_users enable row level security;
    create policy self on public.app_users for select to authenticated using (user_id=auth.uid());
    create schema private;
    grant usage on schema private to authenticated, anon, service_role;
    ${migration}
    ${readFileSync(new URL('../supabase/migrations/20261220010000_emergency_alerts.sql',import.meta.url),'utf8')}
    set test.uid='${uid}';`);
  const payload={order_key:'example-2026-1',revision:'original',previous_id:null,
    declaration:"Mayor's Order 1",source_url:'https://example.gov/order',
    scope:'Example County, Dec 19',fixtures:'A at B, Example Park, Dec 19 14:00 ET'};
  const queue=async input=>(await db.query(
    'select private.queue_emergency_alert_v1($1::jsonb) as id',[JSON.stringify(input)])).rows[0].id;
  const pending=async ()=>(await db.query('select id from public.pending_emergency_alerts')).rows.map(r=>r.id);
  const approve=(id,scope='scope')=>db.query(`insert into public.emergency_reviews
    (alert_id,declaration,source_url,scope,fixtures,reason)
    select id,declaration,source_url,${scope},fixtures,'No league action required'
    from public.emergency_alerts where id=$1`,[id]);
  const first=await queue(payload);
  assert.equal(await queue(payload),first);
  await assert.rejects(queue({...payload,revision:'bad',source_url:'javascript:alert(1)'}),{code:'23514'});
  await assert.rejects(queue({...payload,revision:'fork'}),{code:'23505'});
  await assert.rejects(queue({...payload,order_key:'unrelated',previous_id:first}),{code:'23503'});
  assert.equal((await db.query('select * from emergency_reviews')).rows.length,0);
  for (const role of ['anon','service_role','authenticated']) {
    await db.exec('set role '+role);
    await assert.rejects(queue(payload),{code:'42501'});
    for (const action of ['insert into emergency_alerts default values','delete from emergency_alerts',
        "update emergency_alerts set scope='other'"]) await assert.rejects(db.exec(action),{code:'42501'});
    if(role!=='authenticated') await assert.rejects(pending(),{code:'42501'});
    await db.exec('reset role');
  }
  await db.exec("set role authenticated; set test.uid='00000000-0000-4000-8000-000000000002'");
  assert.deepEqual(await pending(),[]);
  assert.equal((await db.query('select * from emergency_alerts')).rows.length,0);
  await db.exec(`set test.uid='${uid}'`);
  assert.deepEqual(await pending(),[first]);
  await assert.rejects(approve(first,"'different'"),{code:'23514'});
  await approve(first);
  await assert.rejects(approve(first),{code:'23505'});
  assert.deepEqual(await pending(),[]);
  const [receipt]=(await db.query('select * from emergency_reviews')).rows;
  assert.equal(receipt.alert_id,first);
  assert.equal(receipt.reviewer,uid);
  assert.equal(receipt.disposition,'no_action_required');
  await db.exec('reset role');
  assert.equal(await queue(payload),first);
  assert.deepEqual(await pending(),[]);
  const second=await queue({...payload,previous_id:first,revision:'extended',scope:'Dec 19–21'});
  const third=await queue({...payload,previous_id:second,revision:'expanded',scope:'Dec 19–23'});
  await db.exec('set role authenticated');
  assert.deepEqual(await pending(),[third]);
  await assert.rejects(approve(second),{code:'23514'});
  await approve(third);
  assert.deepEqual(await pending(),[]);
  await db.exec("insert into emergency_reviews(declaration,source_url,scope,fixtures,reason) values ('Manual','https://example.gov/','City','none','Outside city')");
  assert.equal((await db.query('select * from emergency_reviews')).rows.length,3);
  console.log('Emergency intake, review and revision checks passed');
} finally {await db.close();}
