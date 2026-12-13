// Isolated PostgreSQL only. Run with node scripts/test-emergency-reviews.mjs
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
    ${migration}
    set test.uid='${uid}'; set role authenticated;`);
  const write="insert into emergency_reviews(declaration,source_url,scope,fixtures,reason) values ('Order 1','https://example.gov/order','County, Dec 1','Dec 2','Expired')";
  const read='select * from emergency_reviews';
  await db.exec(write);
  const [row]=(await db.query(read)).rows;
  assert.equal(row.reviewer,uid);
  assert.ok(row.reviewed_at);
  assert.equal(row.disposition,'no_action_required');
  const denied=(q,code='42501')=>assert.rejects(db.exec(q),{code});
  await denied(write,'23505');
  await denied(write.replace('https:', 'javascript:'),'23514');
  await denied(write.replace('Expired',' '),'23514');
  await denied('insert into emergency_reviews(reviewer,reviewed_at) values(null,now())');
  await denied("update emergency_reviews set reason='changed'");
  await denied('delete from emergency_reviews');
  await db.exec(write.replace('Order 1','Order 1 amended'));
  await db.exec("set test.uid='00000000-0000-4000-8000-000000000002'");
  assert.equal((await db.query(read)).rows.length,0);
  await denied(write.replace('Order 1','Unauthorized'));
  await db.exec('reset role; set role anon');
  await denied(read);
  await denied(write);
  console.log('Emergency review checks passed');
} finally { await db.close(); }