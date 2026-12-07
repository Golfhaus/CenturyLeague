import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
// Disposable schema-contract test: only the columns consumed by the existing notice
// source and its replacement are needed; no production connections or writes.
const db=new PGlite();
const sql=async(q,p=[])=>db.query(q,p);
const uid=n=>'00000000-0000-4000-8000-'+String(n).padStart(12,'0');
const actor=uid(1),other=uid(2),plan=uid(3),inaugural=uid(4),independent=uid(5),stream=uid(6),fixture=uid(7),initial=uid(8),event=uid(9),pending=uid(10);
try{
 await db.exec(`
 create schema private;
 create role anon; create role authenticated; create role service_role bypassrls;
 create table public.app_users(user_id uuid primary key,role text);
 create table public.competitions(id uuid primary key,status text,created_at timestamptz);
 create table public.competition_fixtures(id uuid primary key,competition_id uuid,match_input jsonb);
 create table public.official_result_dispositions(fixture_id uuid,stream_id uuid,accepted_event_id uuid,voided_by uuid);
 create table private.official_fixture_metadata(fixture_id uuid,stream_id uuid,competition_id uuid,match_date date,source_fixture_id uuid);
 create table private.season_management_plans(id uuid primary key,season_month text);
 create table private.competition_operation_events_candidate(stream_id uuid,id uuid,created_at timestamptz,payload jsonb);
 create table private.v2_discipline_tariff_receipts(stream_id uuid,source_result_id uuid,case_id text,decision jsonb,decision_event_id uuid);
 create table private.regular_v2_jobs(id uuid,plan_id uuid,fixture_id uuid,max_attempts integer,attempts integer,phase text,last_code text,status text,kickoff_at timestamptz,updated_at timestamptz);
 create table private.regular_emergency_events_v1(sequence bigint,plan_id uuid,root_fixture_id uuid,recorded_at timestamptz,held boolean,evidence text);
 create table private.regular_v2_control(plan_id uuid,completed_at timestamptz);
 create table private.scheduled_official_control(competition_id uuid,completed_at timestamptz);
 create table private.season_movement_finalizations(plan_id uuid primary key);
 create table private.season_transition_registrations(plan_id uuid,registered_at timestamptz);
 create table private.season_transition_rehearsals(plan_id uuid,calculated jsonb);
 create function private.competition_immutable_v1() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;
 create function private.require_match_commissioner_v1(p_actor uuid) returns void language plpgsql volatile security invoker as $$begin
 if not exists(select 1 from public.app_users where user_id=p_actor and role='commissioner' for share) then raise exception 'commissioner required';end if;end$$;
 grant usage on schema private to service_role;grant select on all tables in schema public,private to service_role;grant update on public.app_users to service_role;
 `);
 const read=p=>readFileSync(new URL('../supabase/migrations/'+p,import.meta.url),'utf8');
 await db.exec(read('20261129010000_commissioner_inbox_v1.sql'));
 await db.exec(read('20261129020000_commissioner_inbox_authorization_lock.sql'));
 await db.exec(read('20261207100000_registry_commissioner_action_notices_v1.sql'));
 await sql("insert into app_users values ($1,'commissioner'),($2,'viewer')",[actor,other]);
 await sql("insert into competitions values ($1,'active',now()),($2,'active',now()),($3,'active',now())",[plan,inaugural,independent]);
 await sql("insert into private.season_management_plans values($1,'2026-12')",[plan]);
 await sql("insert into private.regular_v2_control values($1,'2026-12-28T00:00Z')",[plan]);
 await sql("insert into private.scheduled_official_control values($1,'2026-12-05T00:00Z')",[inaugural]);
 await sql("insert into competition_fixtures values($1,$2,$3),($4,$5,$3)",[fixture,plan,JSON.stringify({teams:[{name:'A'},{name:'B'}]}),initial,inaugural]);
 await sql("insert into private.official_fixture_metadata values($1,$2,$3,'2026-12-27',null),($4,$2,$5,'2026-12-04',null)",[fixture,stream,plan,initial,inaugural]);
 await sql("insert into public.official_result_dispositions values($1,$2,$3,null),($4,$2,$5,null)",[fixture,stream,event,initial,uid(11)]);
 await sql("insert into private.competition_operation_events_candidate values($1,$2,'2026-12-28T00:00Z',$3)",[stream,event,JSON.stringify({accepted:{scores:[100,77]}})]);
 const readInbox=async()=>{await db.exec('set role service_role');try{return (await sql('select public.commissioner_inbox_v1($1) r',[actor])).rows[0].r;}finally{await db.exec('reset role');}};
 const acknowledge=async id=>{await db.exec('set role service_role');try{return (await sql('select public.commissioner_notice_acknowledge_v1($1,$2) r',[actor,id])).rows[0].r;}finally{await db.exec('reset role');}};
 let notices=await readInbox();
 const season=notices.find(n=>n.kind==='season-complete'),tournament=notices.find(n=>n.kind==='competition-complete'),summary=notices.find(n=>n.kind==='matchday');
 assert.ok(season&&tournament&&summary);assert.equal(season.detail.competitionId,plan);assert.equal(tournament.detail.competitionId,inaugural);
 assert.equal(season.acknowledged,false);
 await acknowledge(season.id);await acknowledge(summary.id);
 notices=await readInbox();assert.equal(notices.find(n=>n.id===season.id).acknowledged,true);assert.ok(!notices.some(n=>n.id===summary.id));
 // An unaccepted replacement invalidates the old completion signal even if the runner's
 // historical completed_at value is retained. The independent competition is unaffected.
 await sql("insert into private.official_fixture_metadata values($1,$2,$3,'2026-12-27',$4)",[pending,stream,plan,fixture]);
 assert.ok(!(await readInbox()).some(n=>n.kind==='season-complete'));assert.ok((await readInbox()).some(n=>n.kind==='competition-complete'));
 await sql("insert into public.official_result_dispositions values($1,$2,$3,null)",[pending,stream,uid(12)]);
 assert.ok((await readInbox()).some(n=>n.kind==='season-complete'));
 await sql("update competitions set status='complete' where id=$1",[plan]);
 notices=await readInbox();assert.ok(!notices.some(n=>n.kind==='season-complete'));const final=notices.find(n=>n.kind==='season-finalization');assert.ok(final);
 await acknowledge(final.id);assert.equal((await readInbox()).find(n=>n.id===final.id).acknowledged,true);
 await sql("insert into private.season_movement_finalizations values($1)",[plan]);
 assert.ok(!(await readInbox()).some(n=>n.kind==='season-finalization'));
 await sql("update competitions set status='complete' where id=$1",[inaugural]);assert.ok(!(await readInbox()).some(n=>n.kind==='competition-complete'));
 await db.exec('set role service_role');await assert.rejects(()=>sql('select public.commissioner_inbox_v1($1)',[other]),/commissioner required/);
 await db.exec('reset role; set role authenticated');await assert.rejects(()=>sql('select public.commissioner_inbox_v1($1)',[actor]),/permission denied/);
 await db.exec('reset role');
 console.log('Commissioner notice migration passed: durable actions, acknowledgement, corrections, closure, finalization, scope and authorization.');
}finally{await db.close();}
