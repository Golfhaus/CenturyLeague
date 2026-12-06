import assert from 'node:assert/strict';
import fs from 'node:fs';
import {PGlite} from '@electric-sql/pglite';
const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;create role service_role;create schema private;
 create table public.player_databases(database_key text primary key);
 insert into public.player_databases values('century-men');
 create table public.development_runs(player_database_key text,assessment_month date,status text);
 insert into public.development_runs values('century-men','2026-12-01','completed');
 create function private.competition_immutable_v1() returns trigger language plpgsql as $$begin raise exception 'immutable';end$$;`);
 await db.exec(fs.readFileSync(new URL('../supabase/migrations/20261207010000_population_calendar_candidate.sql',import.meta.url),'utf8'));
 const decision=async at=>(await db.query('select decision from private.population_calendar_due_v1($1)',[at])).rows[0].decision;
 assert.equal(await decision('2026-12-06T12:00Z'),'completed');
 assert.equal(await decision('2027-01-01T06:00Z'),'disabled');
 await db.exec('update private.population_development_schedule set enabled=true');
 assert.equal(await decision('2027-01-01T05:59Z'),'not-due');
 assert.equal(await decision('2027-01-01T06:00Z'),'due');
 assert.equal(await decision('2027-07-01T05:00Z'),'due');
 const overlap=async(a,b)=>(await db.query('select private.population_maintenance_overlap_v1($1,$2) v',[a,b])).rows[0].v;
 assert.equal(await overlap('2027-01-01T04:30Z','2027-01-01T05:30Z'),true);
 assert.equal(await overlap('2027-07-01T07:00Z','2027-07-01T08:00Z'),false);
 console.log('PASS: December legacy receipt recognised, January ET checkpoint, summer ET, disabled release, interval overlap');
}finally{await db.close();}
