import fs from 'node:fs/promises';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const db=new PGlite({extensions:{pgcrypto}});
const rows=async(sql,args=[]) => (await db.query(sql,args)).rows;
const staged=await fs.readFile('supabase/maintenance/movement/stage-january.sql','utf8');
const verify=await fs.readFile('supabase/maintenance/movement/verify-staged-january.sql','utf8');
try {
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema public,auth,extensions to service_role; grant usage on schema auth to authenticated;");
 const names=(await fs.readdir('supabase/migrations')).filter(x=>x.startsWith('000')||x.startsWith('001')||x.startsWith('20261101')||x.startsWith('20261102')||x.startsWith('20261103111414')||x.startsWith('20261103131011')||x.startsWith('20261126')||x.startsWith('20261127010000')||x.startsWith('20261128100000')||x.startsWith('20261127180000')||x.startsWith('20261206090000')).sort();
 for(const n of names)await db.exec(await fs.readFile('supabase/migrations/'+n,'utf8'));
 const actor=crypto.randomUUID(),prior=crypto.randomUUID(),stream=crypto.randomUUID(),secret=crypto.randomUUID();
 await db.query('insert into auth.users values($1)',[actor]);
 await db.query("insert into public.app_users(user_id,role) values($1,'commissioner')",[actor]);
 const season=(await rows("select id from public.seasons where competition_category='men' and season_number=1"))[0].id;
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2026-12','century-league-divisional',1,'{}','{}',$2)",[prior,actor]);
 // Synthetic predecessor only. Bypass fixture/engine binding checks for this
 // non-sporting test fixture, then restore normal constraints for all staged writes.
 await db.exec('set session_replication_role=replica');
 await db.query("insert into public.competitions(id,season_id,competition_category,player_database_key,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','century-men','competitive','Synthetic active December','{}',$3,'active',1,$4)",[prior,season,'a'.repeat(64),actor]);
 await db.query("insert into private.regular_v2_control(plan_id,pool_key,actor_id,stream_id,enabled,token_sha256,vault_secret_id,endpoint_url) values($1,'century-men',$2,$3,true,$4,$5,'https://qualification.supabase.co/functions/v1/run-regular-season')",[prior,actor,stream,'b'.repeat(64),secret]);
 await db.exec('set session_replication_role=origin');
 for(const n of ['20261206091000_population_development_v1.sql','20261207010000_population_calendar_candidate.sql','20261207011000_population_calendar_execution.sql','20261207012000_calendar_transition_consumer.sql','20261103134708_scheduled_official_runner_v1.sql','20261128120000_v2_discipline_tariff_integration.sql','20261128235000_regular_emergency_hold_v1.sql','20261129010000_commissioner_inbox_v1.sql','20261129020000_commissioner_inbox_authorization_lock.sql','20261129030000_regular_makeup_registration_v1.sql','20261207013000_calendar_window_and_dispatch.sql','20261207100000_registry_commissioner_action_notices_v1.sql','20261207110000_registry_roles_technical_audit_v1.sql','20261207120000_registry_world_progression_v1.sql','20261207130000_registry_autonomous_competitions_v1.sql','20261207140000_registry_world_qualification_reconciliation_v1.sql']){
  await db.exec(await fs.readFile('supabase/migrations/'+n,'utf8'));
 }
 // Disposable Vault stub models transactional storage and credential matching;
 // production Vault remains unmodified by this test.
 await db.exec("create schema vault;create table vault.decrypted_secrets(id uuid primary key,decrypted_secret text);create function vault.create_secret(new_secret text,new_name text,new_description text,new_key_id uuid) returns uuid language sql as $$ insert into vault.decrypted_secrets values(gen_random_uuid(),new_secret) returning id $$;");
 await db.exec("update private.season_transition_release_gate set enabled=true,ordinary_enabled=false where pool_key='century-men'");
 const fingerprint=async()=> (await rows("select (select md5(coalesce(jsonb_agg(to_jsonb(c) order by c.id)::text,'')) from public.competitions c) competitions,(select md5(coalesce(jsonb_agg(to_jsonb(p) order by p.id)::text,'')) from private.season_management_plans p) plans,(select md5(coalesce(jsonb_agg(to_jsonb(r) order by r.plan_id)::text,'')) from private.regular_v2_control r) runner,(select md5(coalesce(jsonb_agg(to_jsonb(g) order by g.pool_key)::text,'')) from private.season_transition_release_gate g) release"))[0];
 const before=await fingerprint();
 const empty=async()=>assert.equal((await rows("select count(*)::int n from private.world_approved_calendar_v1"))[0].n,0);
 await db.exec('begin;'+staged+'rollback;');await empty();assert.deepEqual(await fingerprint(),before);
 // Failed staging rolls back too; ordinary gate stays exactly as it was.
 await db.exec("begin;update private.season_transition_release_gate set ordinary_enabled=true");
 await assert.rejects(db.exec(staged),/Ordinary release must remain held/);
 await db.exec('rollback');await empty();assert.deepEqual(await fingerprint(),before);
 await db.exec('begin;'+staged+'commit;');
 const proof=(await rows(verify))[0];assert.equal(proof.opening_tuesday.toISOString().slice(0,10),'2027-01-05');
 for(const k of ['policy_held','runner_held','staged_credential_valid','ordinary_held','no_january_plan','no_january_competition','no_live_january_runner'])assert.equal(proof[k],true,k);
 assert.deepEqual(await fingerprint(),before);
 assert.deepEqual(await rows("select * from private.world_competition_candidates_v1('2026-12-24 12:00-05')"),[]);
 assert.deepEqual(await rows("select * from private.world_progression_candidates_v1('2027-01-01 01:01-05')"),[]);
 await db.exec('begin;'+staged+'commit;');assert.deepEqual((await rows(verify))[0],proof);
 assert.equal((await rows('select count(*)::int n from vault.decrypted_secrets'))[0].n,1);
 await db.exec("begin;update private.world_runner_release_v1 set enabled=true");
 await assert.rejects(db.exec(staged),/credential differs/);await db.exec('rollback');
 assert.deepEqual((await rows(verify))[0],proof);assert.deepEqual(await fingerprint(),before);
 console.log('Inactive January staging passed: rollback, held gate, disabled configuration, credential, idempotency, no progression/competition work and exact December state preservation.');
} finally {await db.close();}
