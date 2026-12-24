import {runDailyRecruitment} from '../supabase/functions/manage-matches/daily-recruitment.ts';
import {handleMatchAction} from '../supabase/functions/manage-matches/service.ts';
import {handleOfficialAction} from '../supabase/functions/manage-matches/official-service.ts';
import {runRegularSeason} from '../supabase/functions/manage-matches/regular-v2-worker.ts';
import {runWorldProgression} from '../supabase/functions/manage-matches/world-progression-worker.ts';
import {buildPlan,projectSeason} from '../supabase/functions/manage-matches/season-format.ts';
import {runAutonomousCompetitions} from '../supabase/functions/manage-matches/autonomous-competition-worker.ts';
import {assessPopulation} from '../supabase/functions/manage-matches/population-calendar.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {generatePlayerBatch} from '../supabase/functions/generate-players/simulation/batch.ts';
import {handleTransitionAction} from '../supabase/functions/manage-matches/season-transition-service.ts';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const dedup=true;
const db=new PGlite({extensions:{pgcrypto}});
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema public,auth,extensions to service_role; grant usage on schema auth to authenticated;");
 const migrations=(await fs.readdir('supabase/migrations')).filter(x=>x.startsWith('000')||x.startsWith('001')||x.startsWith('20261101')||x.startsWith('20261102')||x.startsWith('20261103111414')||x.startsWith('20261103131011')||x.startsWith('20261126')||x.startsWith('20261127010000')||x.startsWith('20261128100000')||x.startsWith('20261127180000')||x.startsWith('20261206090000')).sort();
 for(const name of migrations){try{await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));}catch(e){throw Error(name+': '+e.message);}}
 await db.exec('grant select,insert,update,delete on all tables in schema public to service_role; grant select on private.player_generation_metadata to service_role;');
 assert.equal((await db.query("select private.transition_camel_v1('{\"vertical_leap\":12,\"career_persistence\":9}'::jsonb) data")).rows[0].data.verticalLeap,12);
 assert.equal((await db.query("select count(*)::int n from private.season_transition_rehearsals")).rows[0].n,0);
 const actor=crypto.randomUUID();await db.query("insert into auth.users values($1)",[actor]);await db.query("insert into app_users(user_id,role) values($1,'commissioner')",[actor]);
 await db.exec('set role service_role');await assert.rejects(db.query('select public.season_transition_source_v1($1,$2)',[actor,crypto.randomUUID()]),/Save a season plan/);
 await db.exec('reset role');
 // Controlled closed predecessor evidence; canonical player, metadata, roster and receipt tables use actual migrations.
 const prior=crypto.randomUUID(),plan=crypto.randomUUID(),fixture=crypto.randomUUID(),stream=crypto.randomUUID(),event=crypto.randomUUID();
 const season=(await db.query("select id from seasons where competition_category='men' and season_number=1")).rows[0].id;
 const gen=(await db.query("select active_generator_version_id id from league_state where competition_category='men'")).rows[0].id;
 const batch=generatePlayerBatch({seed:'database-fixture',count:900,competitionCategory:'men',seasonStart:'2026-11-01',entryType:'founding_pool',entryClassLabel:'Founding Player Pool'});
 await db.query('select public.commit_generated_players($1,$2,$3,$4,$5,$6)',[gen,season,'db-fixture',JSON.stringify(batch.players),actor,'{}']);
 const ids=(await db.query('select id from players order by id')).rows.map(p=>p.id);
 const teams=[],tactics=Object.fromEntries(['tempo','physicality','defensive_posture','pressure','transition_emphasis','width','aerial_emphasis','ball_risk','running_movement_emphasis','defensive_aggression'].map(k=>[k,3]));
 const ri=crypto.randomUUID(),hash='a'.repeat(64);
 await db.query("insert into roster_imports(id,season_id,competition_category,source_sha256,population_sha256,payload_sha256,summary) values($1,$2,'men',$3,$4,$4,'{}')",[ri,season,[hash,hash,hash],hash]);
 for(let i=0;i<18;i++){
  const id=crypto.randomUUID(),co=crypto.randomUUID(),name='Fixture club '+i,coach='Coach '+i;teams.push(id);
  await db.query("insert into teams(id,name,competition_category) values($1,$2,'men')",[id,name]);
  await db.query('insert into coaches(id,team_id,source_coach_id,name,tactical_sliders,profile) values($1,$2,$3,$4,$5,$6)',[co,id,co,coach,JSON.stringify(tactics),JSON.stringify({name:coach,coach_id:co,tactical_sliders:tactics})]);
  await db.query('update players set current_team_id=$1 where id=any($2::uuid[])',[id,ids.slice(i*35,(i+1)*35)]);
  await db.query('insert into team_season_rosters(season_id,team_id,coach_id,roster_import_id,match_team) values($1,$2,$3,$4,$5)',[season,id,co,ri,JSON.stringify({players:ids.slice(i*35,(i+1)*35).map(id=>({id}))})]);
 }
 const stages=['Championship','Division One','Division Two','Division Three','Division Four'];let offset=0;const membership=Object.fromEntries(stages.map((s,i)=>[s,teams.slice(offset,offset+=i===0?2:4)]));
 const source={kind:'inaugural',id:prior,category:'men',complete:true};
 const openingSourceDefinition=(await db.query("select pg_get_functiondef('public.season_opening_source_v1(uuid,text,uuid)'::regprocedure) data")).rows[0].data;
 // Only predecessor/scheduled match evidence is a controlled fixture, not actual tournament simulation.
 await db.exec("create or replace function public.season_opening_source_v1(p_actor uuid,p_kind text,p_source uuid) returns jsonb language sql as $$ select jsonb_build_object('kind','inaugural','id',p_source,'category','men','complete',true) $$");
 await db.exec("set session_replication_role=replica");
 await db.query("insert into competitions(id,season_id,competition_category,player_database_key,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','century-men','competitive','Closed test predecessor','{}',$3,'complete',1,$4)",[prior,season,hash,actor]);
 await db.exec("set session_replication_role=replica");
 await db.query("insert into private.official_fixture_metadata(fixture_id,competition_id,stream_id,match_date) values($1,$2,$3,'2026-12-04')",[fixture,prior,stream]);
 await db.query("insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id) values($1,$2,$3)",[fixture,stream,event]);
 await db.exec("set session_replication_role=origin");
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2026-12','century-league-divisional',1,$2,$3,$4)",[plan,JSON.stringify({membership}),JSON.stringify(source),actor]);
 const before=(await db.query('select jsonb_agg(to_jsonb(p) order by id) data from players p')).rows[0].data;
 await db.exec('set role service_role');
 const adapter={rpc:async(name,args)=>{try{const keys=Object.keys(args),v=keys.map(k=>args[k]!==null&&typeof args[k]==='object'?JSON.stringify(args[k]):args[k]);return {data:(await db.query('select public.'+name+'('+keys.map((k,i)=>k+'=> $'+(i+1)).join(',')+') data',v)).rows[0].data,error:null};}catch(e){return {data:null,error:{message:e.message,code:e.code}};}}};
 const request=action=>handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action,id:plan});
 const legacyInput=(await db.query('select public.season_transition_source_v1($1,$2) data',[actor,plan])).rows[0].data;
 const legacyPreview=await request('season-transition-preview');
 await db.exec('reset role');
 await db.exec(await fs.readFile('supabase/migrations/20261206091000_population_development_v1.sql','utf8'));
 await db.exec('set role service_role');
 assert.deepEqual((await db.query('select public.season_transition_source_v1($1,$2) data',[actor,plan])).rows[0].data,legacyInput);
 const preview=await request('season-transition-preview');assert.deepEqual(preview,legacyPreview);assert.equal(preview.summary.rostered,630);assert.equal(preview.summary.developed,900);assert.equal(preview.transactions.length,0);assert.equal(preview.saved,false);assert(!('players' in preview));assert.equal(await request('season-transition-read'),null);
 const saved=await request('season-transition-save');assert.equal(saved.saved,true);assert.deepEqual(await request('season-transition-save'),saved);assert.deepEqual(await request('season-transition-read'),saved);await assert.rejects(db.exec('delete from private.season_transition_rehearsals'),/permission denied|immutable/);
 await db.exec('reset role');assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(p) order by id) data from players p')).rows[0].data,before);
 await db.exec('set role service_role');await assert.rejects(db.query('select public.season_transition_register_v1($1,$2)',[actor,plan]),/not released/);
 await db.exec("reset role;update private.season_transition_release_gate set enabled=true where pool_key='century-men';set role service_role");
 const first=(await db.query('select public.season_transition_register_v1($1,$2) data',[actor,plan])).rows[0].data;
 assert.deepEqual((await db.query('select public.season_transition_register_v1($1,$2) data',[actor,plan])).rows[0].data,first);
 assert.equal((await db.query('select count(*)::int n from team_season_rosters where season_id=$1',[first.seasonId])).rows[0].n,18);
 assert.equal((await db.query('select count(*)::int n from player_season_snapshots where season_id=$1',[first.seasonId])).rows[0].n,900);
 assert.equal((await db.query('select count(*)::int n from retirements')).rows[0].n,0);
 assert.equal((await db.query("select current_season_id from league_state where competition_category='men'")).rows[0].current_season_id,first.seasonId);
 await db.exec('reset role');

 const run=(await db.query('select player_database_key,assessment_month::text from development_runs where id=$1',[first.developmentRunId])).rows[0];
 assert.equal(run.player_database_key,'century-men'); assert.equal(run.assessment_month,'2026-12-01');
 await assert.rejects(db.query("insert into development_runs(from_season_id,to_season_id,model_version,seed,competition_category,player_database_key) values($1,$2,'1.1.0','repeat','men','century-men')",[season,first.seasonId]),/unique/);
 assert.equal((await db.query('select count(*)::int n from development_runs')).rows[0].n,1);

 await db.exec(await fs.readFile('supabase/migrations/20261207010000_population_calendar_candidate.sql','utf8'));
 await db.exec(await fs.readFile('supabase/migrations/20261207011000_population_calendar_execution.sql','utf8'));
 await db.exec(await fs.readFile('supabase/migrations/20261207012000_calendar_transition_consumer.sql','utf8'));
 await db.exec("update private.population_development_schedule set enabled=true");
 // Controlled finalized December results, exercising persistent quarterly generation.
 const jan=crypto.randomUUID(),fixture2=crypto.randomUUID(),event2=crypto.randomUUID();
 const source2={kind:'previous-season',id:plan,category:'men',membership,leagueKey:'century-league-men',playerPoolKey:'century-men',policyId:'century-league-divisional'};
 await db.exec("create or replace function public.season_opening_source_v1(p_actor uuid,p_kind text,p_source uuid) returns jsonb language sql as $$ select opening_source from private.season_management_plans where opening_source->>'id'=p_source::text and opening_source->>'kind'=p_kind $$");
 const projection={stages:stages.map((stageId,i)=>i===0?{stageId,champion:membership.Championship[0]}:{stageId,resolvedOrder:membership[stageId].map(id=>[id])}),nextMembership:membership};
 await db.query("insert into private.season_movement_finalizations values($1,'{}','[]',$2,$3,now())",[plan,JSON.stringify(projection),actor]);
 await db.exec('set session_replication_role=replica');
 await db.query("insert into competitions(id,season_id,competition_category,player_database_key,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','century-men','competitive','Closed December test predecessor','{}',$3,'complete',1,$4)",[plan,first.seasonId,hash,actor]);
 await db.query("insert into private.official_fixture_metadata(fixture_id,competition_id,stream_id,match_date) values($1,$2,$3,'2026-12-27')",[fixture2,plan,stream]);
 await db.query("insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id) values($1,$2,$3)",[fixture2,stream,event2]);
 const proposal2=crypto.randomUUID(),fixturePlayers=ids.slice(0,70).map((id,i)=>({id,side:i<35?0:1,secondsPlayed:2400+i,stats:{completedPasses:i%10,interceptions:i%4,points:i%3}}));
 const acceptedAvailability=fixturePlayers.map(p=>({playerId:p.id,eligible:true}));
 const result2={id:fixture2,playingSeconds:5400,players:fixturePlayers};
 if(dedup)Object.assign(result2,{status:'complete',scores:[100,80],winner:0,input:{teams:teams.slice(0,2).map(id=>({id}))}});
 const resultHash=(await db.query("select encode(sha256(convert_to($1::jsonb::text,'UTF8')),'hex') data",[JSON.stringify(result2)])).rows[0].data;
 await db.query('insert into match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5)',[proposal2,fixture2,JSON.stringify(result2),resultHash,actor]);
 await db.query('insert into match_results(fixture_id,proposal_id,accepted_by) values($1,$2,$3)',[fixture2,proposal2,actor]);
 await db.query('insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256,source_proposal_id) values($1,$2,2,$3,$4,$5,$5,$6)',[stream,event2,actor,JSON.stringify({accepted:{...(dedup?{proposalId:proposal2}:{}),competitionId:plan,fixtureId:fixture2,resultSHA256:resultHash,teamIds:teams.slice(0,2),availability:{players:acceptedAvailability}}}),hash,proposal2]);
 if(dedup){
  // Complete the synthetic predecessor's journal links so it qualifies for conversion.
  await db.query("insert into private.competition_operation_streams_candidate(id,purpose,category,policy,created_by) values($1,'official','men','{}',$2)",[stream,actor]);
  await db.query('insert into private.official_competition_bindings values($1,$2)',[plan,stream]);
  await db.query("insert into public.competition_fixtures values($1,$2,1,'Test',$3)",[fixture2,plan,JSON.stringify(result2.input)]);
  await db.query("insert into private.official_fixture_inputs(fixture_id,match_input,input_sha256,pinned_by) values($1,$2,encode(sha256(convert_to($2::jsonb::text,'UTF8')),'hex'),$3)",[fixture2,JSON.stringify(result2.input),actor]);
  await db.query('insert into private.competition_operation_proposals_candidate(stream_id,id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5,$6)',[stream,proposal2,fixture2,JSON.stringify(result2),resultHash,actor]);
 }
 // A voided result and unrelated proposed result are not recruitment evidence.
 const voidFixture=crypto.randomUUID(),voidEvent=crypto.randomUUID();
 await db.query("insert into private.official_fixture_metadata(fixture_id,competition_id,stream_id,match_date) values($1,$2,$3,'2026-12-26')",[voidFixture,plan,stream]);
 await db.query('insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id,voided_by) values($1,$2,$3,$4)',[voidFixture,stream,voidEvent,crypto.randomUUID()]);

 await db.exec('set session_replication_role=origin');
 const seasonPolicy=(await db.query("select policy from private.season_format_versions where policy_id='century-league-divisional' and version=1")).rows[0].policy;
 const actualPlan=await buildPlan({id:jan,leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2027-01',timeZone:'America/New_York',policy:seasonPolicy,membership,openingTuesday:'2027-01-05'});
 const venue={id:'qualification-venue',version:1,name:'Disposable venue',latitude:38,longitude:-78,timeZone:'America/New_York',pitchBearingDegrees:0};
 await db.query("insert into venue_versions(venue_id,version,name,city,district,latitude,longitude,time_zone,pitch_bearing_degrees,pitch_length_m,pitch_width_m,metadata) values($1,1,$2,'Test','Test',38,-78,'America/New_York',0,150,95,'{}')",[venue.id,venue.name]);
 for(const t of teams)await db.query("insert into club_venue_assignments(team_id,effective_from,venue_id,venue_version) values($1,'2026-11-01',$2,1)",[t,venue.id]);
 actualPlan.slots=actualPlan.slots.map(s=>({...s,venue}));
 actualPlan.engineTarget={sourceSHA256:'951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'};
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2027-01','century-league-divisional',1,$2,$3,$4)",[jan,JSON.stringify(actualPlan),JSON.stringify(source2),actor]);
 // Make a retirement highly likely without altering any original stored snapshot.
 await db.query("update players set date_of_birth='1950-01-01' where id=$1",[ids[0]]);
 const oldSnapshots=(await db.query('select jsonb_agg(to_jsonb(p) order by player_id) data from player_season_snapshots p where season_id=$1',[first.seasonId])).rows[0].data;
 // Integrate the calendar dispatcher/window guards with the Registry role and
 // notice migrations in actual migration order. The database is still isolated.
 for(const name of ['20261103134708_scheduled_official_runner_v1.sql','20261128120000_v2_discipline_tariff_integration.sql','20261128235000_regular_emergency_hold_v1.sql','20261129010000_commissioner_inbox_v1.sql','20261129020000_commissioner_inbox_authorization_lock.sql','20261129030000_regular_makeup_registration_v1.sql','20261207013000_calendar_window_and_dispatch.sql','20261207100000_registry_commissioner_action_notices_v1.sql','20261207110000_registry_roles_technical_audit_v1.sql','20261207120000_registry_world_progression_v1.sql','20261207130000_registry_autonomous_competitions_v1.sql','20261207140000_registry_world_qualification_reconciliation_v1.sql','20261207150000_registry_player_profiles_v1.sql','20261207160000_registry_club_coach_profiles_v1.sql','20261207170000_registry_competition_reference_v1.sql','20261208112220_registry_projection_security_v1.sql','20261212003000_restore_commissioner_tournament_detail_transaction.sql']){
  await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));
 }

 if(dedup){
  await db.exec('begin;'+await fs.readFile('supabase/migrations/20261210110000_registry_projection_owner_acl_v1.sql','utf8')+'commit;');
  await db.exec(await fs.readFile('supabase/maintenance/official-results/apply.sql','utf8'));
 }
 const viewer=crypto.randomUUID();await db.query('insert into auth.users values($1)',[viewer]);await db.query("insert into public.app_users(user_id,role) values($1,'viewer')",[viewer]);await db.query("insert into public.registry_account_roles_v1(user_id,role) values($1,'viewer')",[viewer]);
 // Only the disposable SQL clock and Vault schema are substituted. No host
 // endpoints are invoked. All transition and activation RPCs remain real.
 await db.exec("create schema vault;create table vault.decrypted_secrets(id uuid primary key,decrypted_secret text);");
 const startClock='2027-01-01T06:01:00Z';
 await db.exec("create function private.qualification_now() returns timestamptz language sql stable as $$select current_setting('qualification.clock')::timestamptz$$");
 await db.query("select set_config('qualification.clock',$1,false)",[startClock]);
 for(const name of ['world_progression_work_v1','world_progression_step_v1','world_progression_record_v1','world_progression_record_v2','world_population_record_v2','world_competition_work_v1','world_competition_step_v1','world_competition_record_v1','world_competition_record_v2','registry_world_progression_status_v1','registry_autonomous_status_v1','registry_upcoming_fixtures_v1','v2_fixture_context_v1','v2_weather_candidates_v1','v2_save_weather_v1','v2_pin_official_input_v1']){
  const def=(await db.query("select pg_get_functiondef(p.oid) def from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=$1",[name])).rows[0].def;
  await db.exec(def.replace(/\bnow\(\)/g,'private.qualification_now()'));
 }
 await db.exec("create or replace function private.regular_v2_now_v1() returns timestamptz language sql stable security invoker set search_path='' as $$select private.qualification_now()$$");
 const runnerStream=crypto.randomUUID();
 await db.query("insert into private.competition_operation_streams_candidate(id,purpose,category,policy,created_by) select $1,'official','men',policy,$2 from private.official_release_gates where category='men'",[runnerStream,actor]);
 await db.query("update private.official_release_gates set policy_approved=true,format_approved=true,activation_enabled=true,stream_id=$1 where category='men'",[runnerStream]);
 await db.exec("update private.official_v2_release set enabled=true where pool_key='century-men'");
 await db.query("insert into private.world_progression_policies_v1 values('century-league-men','century-men','century-league-divisional',1,$1,true)",[actor]);
 await db.query("insert into private.world_approved_calendar_v1 values('century-league-men','century-men','century-league-divisional',1,'2027-01-01','2027-01-05',$1)",[jan]);

 await db.exec('update private.season_transition_release_gate set ordinary_enabled=true');
 const sql=await fs.readFile('supabase/migrations/20261222010000_daily_movement_v2.sql','utf8');
 const isolated=sql.replaceAll('now()', 'private.qualification_now()').replaceAll('clock_timestamp()', 'private.qualification_now()');
 await db.exec('begin;'+isolated+'rollback;');
 assert.equal((await db.query("select to_regclass('private.movement_plans_v2') t")).rows[0].t,null);
 await db.exec(isolated);
 await db.exec('set role authenticated');
 await assert.rejects(db.query("select public.movement_work_v2()"),/permission denied/);
 await assert.rejects(db.query("select * from private.movement_rounds_v2"),/permission denied/);
 await db.exec('reset role');
 const maintenance=async file=>db.exec(await fs.readFile('supabase/maintenance/movement/'+file+'-january.sql','utf8'));
 await db.exec("update private.season_transition_release_gate set ordinary_enabled=false");
 // An authorized calendar without a matching runner and credential cannot open movement.
 await assert.rejects(maintenance('enroll'),/runner authorization or credential unavailable/);
 assert.equal((await db.query("select count(*)::int n from private.movement_plans_v2")).rows[0].n,0);
 await db.exec('begin;update private.season_transition_release_gate set ordinary_enabled=true');
 assert.equal((await db.query("select ready from private.world_progression_candidates_v1(private.qualification_now()) where plan_id=$1",[jan])).rows[0].ready,'waiting-release');
 await assert.rejects(db.query('select public.season_transition_source_v1($1,$2)',[actor,jan]),/enrollment required/);
 await db.exec('rollback');
 const token='a'.repeat(64),secret=crypto.randomUUID();
 await db.query('insert into vault.decrypted_secrets values($1,$2)',[secret,'b'.repeat(64)]);
 await db.query("insert into private.world_runner_release_v1 values($1,$2,encode(sha256(convert_to($3,'UTF8')),'hex'),'https://qualification.supabase.co/functions/v1/run-regular-season',true)",[jan,secret,token]);
 await assert.rejects(maintenance('enroll'),/runner authorization or credential unavailable/);
 await db.query('update vault.decrypted_secrets set decrypted_secret=$2 where id=$1',[secret,token]);
 await maintenance('enroll');
 const verification=await maintenance('verify');
 assert.equal(verification[0].rows.length,1);
 assert.equal(verification[0].rows[0].runner_credential_ready,true);
 assert.equal(verification[0].rows[0].enrolled,true);
 await maintenance('pause');
 assert.equal((await db.query('select count(*)::int n from private.movement_scope_v2()')).rows[0].n,0);
 await maintenance('enroll');
 const clock=async t=>db.query("select set_config('qualification.clock',$1,false)",[t]);
 await clock('2027-01-05T23:59Z');
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 const kick=Math.min(...actualPlan.slots.map(x=>Date.parse(x.startsAt)));
 const near=(minutes)=>clock(new Date(kick-minutes*60000).toISOString());
 await db.exec('begin;update private.world_runner_release_v1 set enabled=false');
 await clock('2026-12-28T15:00Z');
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 await db.exec('rollback');
 await clock('2026-12-28T14:59Z');
 await db.exec('set role service_role');
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 const tick=async date=>{
  console.log(date);
  await clock(date+'T15:00Z');
  assert.equal((await runDailyRecruitment(adapter))[0]?.status,'recorded');
  assert.deepEqual(await runDailyRecruitment(adapter),[]);
 };
 await db.exec('begin');
 await tick('2026-12-28');
 await db.exec('rollback');
 await clock('2026-12-28T15:00Z');
 assert.equal((await runDailyRecruitment({rpc:async(name,args)=>{
   const response=await adapter.rpc(name,args);
   if(name==='movement_append_v2'&&!response.error) throw Error('simulated lost acknowledgment');
   return response;
 }}))[0].status,'technical-attention');
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 // Two full missed days. Drain one per poll in date order before today's 10 a.m. run.
 await clock('2026-12-31T13:00Z');
 for(const day of ['2026-12-29','2026-12-30']){
  assert.equal((await runDailyRecruitment(adapter))[0].status,'recorded');
  assert.equal((await db.query('select public.season_transition_history_v1($1) data',[actor])).rows[0].data[0].through,day);
 }
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 assert.equal((await db.query("select count(distinct id)::int n from private.movement_recoveries_v2()")).rows[0].n,2);
 await tick('2026-12-31');
 await assert.rejects(handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-preview',id:jan}),/Movement is in progress/);
 await db.exec('reset role;begin');
 await maintenance('pause');
 assert.equal((await db.query("select count(*)::int n from private.movement_rounds_v2")).rows[0].n,4);
 await db.exec('rollback;set role service_role');
 const live=(await db.query('select public.season_transition_history_v1($1) data',[actor])).rows[0].data[0];
 assert.equal(live.roundCount,4);
 assert(live.transactions.every(t=>t.playerName&&t.day<'2027-01-01'));
 assert(!JSON.stringify(live).includes('claims'));
 await clock('2027-01-01T15:00Z');
 assert.equal((await runDailyRecruitment(adapter))[0].status,'technical-attention');
 await assert.rejects(handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-save',id:jan}),/Incomplete or divergent/);
 await db.exec('reset role');
 const inp=(await db.query("select private.population_calendar_source_v1('century-men') data")).rows[0].data;
 const out=assessPopulation('century-men','2027-01-01',inp);
 await db.exec("create or replace function private.population_calendar_due_v1(p_now timestamptz) returns table(player_database_key text,assessment_month date,decision text) language sql as $$select 'century-men'::text,'2027-01-01'::date,'due'::text$$");
 const invalid=structuredClone(out);invalid[0].ratings.speed=99;
 await assert.rejects(db.query("select public.population_calendar_commit_v1('century-men','2027-01-01',$1,$2)",[JSON.stringify(inp),JSON.stringify(invalid)]),/check constraint/);
 assert.equal((await db.query('select count(*)::int n from private.population_calendar_receipts')).rows[0].n,0);
 assert.deepEqual((await db.query("select private.population_calendar_source_v1('century-men') data")).rows[0].data,inp);
 const receipt=(await db.query("select public.population_calendar_commit_v1('century-men','2027-01-01',$1,$2) data",[JSON.stringify(inp),JSON.stringify(out)])).rows[0].data;
 assert.equal(receipt.players,900);
 assert.equal((await db.query("select public.population_calendar_commit_v1('century-men','2027-01-01',$1,$2) data",[JSON.stringify(inp),JSON.stringify(out)])).rows[0].data.status,'already-completed');
 const ratedBefore=(await db.query('select jsonb_agg(to_jsonb(r) order by player_id) data from player_ratings_current r')).rows[0].data;
 await db.exec('set role service_role');

 assert.deepEqual((await db.query('select public.world_progression_work_v1() data')).rows[0].data,[]);
 for(const d of [1,2,3,4])await tick('2027-01-0'+d);
 assert.equal((await db.query('select public.world_progression_work_v1() data')).rows[0].data[0].status,'ready');
 for(const minutes of [30,29]){
  await near(minutes);
  assert.equal((await db.query('select public.world_progression_work_v1() data')).rows[0].data[0].status,'technical-attention');
  assert.equal((await runWorldProgression(adapter))[0].status,'technical-attention');
  await assert.rejects(db.query('select public.season_transition_register_v1($1,$2)',[actor,jan]),/kickoff buffer elapsed/);
 }
 await db.exec('reset role');
 assert.equal((await db.query('select count(*)::int n from private.season_transition_registrations where plan_id=$1',[jan])).rows[0].n,0);
 await db.exec('set role service_role');
 await near(31);
 assert.equal((await db.query('select public.world_progression_work_v1() data')).rows[0].data[0].status,'ready');
 // A new registration begun outside the buffer and interrupted before commit
 // must roll back when the wall clock crosses the cutoff.
 await db.exec('begin');
 const beforeLate=await runWorldProgression({rpc:(name,args)=>args.p_rpc==='register_official_v2_season_v1'?{error:{message:'simulated fixture setup held'},data:null}:adapter.rpc(name,args)});
 assert.equal(beforeLate[0].status,'technical-attention');
 await near(29);
 await assert.rejects(db.exec('set constraints all immediate'),/kickoff buffer elapsed/);
 await db.exec('rollback');
 await db.exec('reset role');
 assert.equal((await db.query('select count(*)::int n from private.season_transition_registrations where plan_id=$1',[jan])).rows[0].n,0);
 await db.exec('set role service_role');
 await clock('2027-01-04T15:05Z');
 const lostReply=(rpc,stage)=>({rpc:async(name,args)=>{const r=await adapter.rpc(name,args);if(name===rpc&&args.p_rpc===stage&&!r.error)throw Error('Injected lost successful reply');return r;}});
 const brokenActivation={rpc:(name,args)=>args.p_rpc==='register_official_v2_season_v1'?{data:null,error:{message:'simulated outage before fixture registration'}}:adapter.rpc(name,args)};
 assert.equal((await runWorldProgression(brokenActivation))[0].status,'technical-attention');
 assert.deepEqual(await runDailyRecruitment(adapter),[]);
 await near(29);
 await assert.rejects(db.query('select public.register_official_v2_season_v1($1,$2)',[actor,jan]),/kickoff buffer/);
 await db.exec('reset role');
 assert.equal((await db.query('select count(*)::int n from private.season_transition_registrations where plan_id=$1',[jan])).rows[0].n,1);
 assert.equal((await db.query('select count(*)::int n from public.competitions where id=$1',[jan])).rows[0].n,0);
 await db.exec('set role service_role');
 await clock('2027-01-04T15:06Z');
 const progress=await runWorldProgression(lostReply('world_progression_step_v1','register_official_v2_season_v1'));
 assert.equal(progress.find(x=>x.planId===jan)?.status,'registered',JSON.stringify(progress));
 const second=(await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data;
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'draft');
 assert.deepEqual(await runWorldProgression(adapter),[]);
 assert.equal((await db.query('select public.world_progression_record_v2($1,$2) data',[jan,'technical-attention'])).rows[0].data,'registered');
 assert.equal((await db.query("select public.world_population_record_v2('century-men','2027-01-01','technical-attention') data")).rows[0].data,'completed');

 const quarter=await handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-read',id:jan});
 assert.equal(quarter.rounds.length,8);
 assert.equal((await db.query('select calendar_assessment_month::text m from development_runs where id=$1',[second.developmentRunId])).rows[0].m,'2027-01-01');assert.equal(Object.keys(second.generatedPlayerIds).length,quarter.entryCount);assert.equal((await db.query('select count(*)::int n from team_season_rosters where season_id=$1',[second.seasonId])).rows[0].n,18);
 assert.equal((await db.query("select count(*)::int n from players where status='active'")).rows[0].n,930);
 assert((await db.query('select count(*)::int n from private.player_pool_exit_evaluations')).rows[0].n>0);
 const ratedAfter=(await db.query('select jsonb_agg(to_jsonb(r) order by player_id) data from player_ratings_current r where player_id=any($1::uuid[])',[ids])).rows[0].data;assert.deepEqual(ratedAfter,ratedBefore);
 const history=await handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-history'});assert.equal(history.length,2);assert(history[0].transactions.length>0);assert(!('players' in history[0]));assert(history[0].transactions.every(t=>t.playerId&&t.playerName));
 assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(p) order by player_id) data from player_season_snapshots p where season_id=$1',[first.seasonId])).rows[0].data,oldSnapshots);
 assert.deepEqual((await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data,second);
 await db.exec('reset role');
 await db.exec("update private.world_runner_release_v1 set enabled=false where plan_id='"+jan+"'");
 await db.exec('set role service_role');
 const world=(await db.query('select public.registry_world_progression_status_v1($1) data',[actor])).rows[0].data;
 assert.equal(world.dispatcherEnabled,false);assert.equal(world.plans.find(x=>x.id===jan)?.status,'registered');assert(Array.isArray(world.populations));
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 assert.equal((await db.query('select public.registry_autonomous_status_v1($1) data',[actor])).rows[0].data.find(x=>x.scope_id===jan&&x.stage==='activate')?.outcome,'waiting-release');
 await db.exec('reset role');
 await db.query('update private.world_runner_release_v1 set enabled=true where plan_id=$1',[jan]);
 await db.exec('set role service_role');
 await near(30);
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 await assert.rejects(db.query("select public.world_competition_step_v1($1,$2,'activate','activate','{}')",[jan,actor]),/not eligible/);
 await near(29);
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 await clock('2027-01-04T15:07Z');
 const activated=await runAutonomousCompetitions(lostReply('world_competition_step_v1','activate'));
 assert.equal(activated.find(x=>x.scopeId===jan&&x.stage==='activate')?.outcome,'completed',JSON.stringify(activated));
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'active');
 assert.equal((await db.query('select count(*)::int n from private.regular_v2_jobs where plan_id=$1',[jan])).rows[0].n,100);
 await db.exec('reset role');
 assert.equal((await db.query('select count(*)::int n from private.movement_rounds_v2 where plan_id=$1',[jan])).rows[0].n,8);
 assert.equal((await db.query("select count(*)::int n from players where status='active' and current_team_id is null")).rows[0].n,300);
 assert.equal((await db.query("select count(*)::int n from player_team_history where season_id=$1 and (effective_at at time zone 'America/New_York')::time<>case when transaction_type='retirement' then time '01:00' else time '10:00' end",[second.seasonId])).rows[0].n,0);
 console.log('Database movement and registration passed',quarter.summary);
} catch(e){console.error(e.position, e.message,e.stack?.slice(0,550),e.where);process.exitCode=1} finally{await db.close()}
