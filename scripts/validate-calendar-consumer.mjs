import {runAutonomousCompetitions} from '../supabase/functions/manage-matches/autonomous-competition-worker.ts';
import {assessPopulation} from '../supabase/functions/manage-matches/population-calendar.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import {generatePlayerBatch} from '../supabase/functions/generate-players/simulation/batch.ts';
import {handleTransitionAction} from '../supabase/functions/manage-matches/season-transition-service.ts';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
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
 const source2={kind:'previous-season',id:plan,category:'men',membership};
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
 const resultHash=(await db.query("select encode(sha256(convert_to($1::jsonb::text,'UTF8')),'hex') data",[JSON.stringify(result2)])).rows[0].data;
 await db.query('insert into match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5)',[proposal2,fixture2,JSON.stringify(result2),resultHash,actor]);
 await db.query('insert into match_results(fixture_id,proposal_id,accepted_by) values($1,$2,$3)',[fixture2,proposal2,actor]);
 await db.query('insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256,source_proposal_id) values($1,$2,2,$3,$4,$5,$5,$6)',[stream,event2,actor,JSON.stringify({accepted:{competitionId:plan,fixtureId:fixture2,resultSHA256:resultHash,teamIds:teams.slice(0,2),availability:{players:acceptedAvailability}}}),hash,proposal2]);
 // A voided result and unrelated proposed result are not recruitment evidence.
 const voidFixture=crypto.randomUUID(),voidEvent=crypto.randomUUID();
 await db.query("insert into private.official_fixture_metadata(fixture_id,competition_id,stream_id,match_date) values($1,$2,$3,'2026-12-26')",[voidFixture,plan,stream]);
 await db.query('insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id,voided_by) values($1,$2,$3,$4)',[voidFixture,stream,voidEvent,crypto.randomUUID()]);

 await db.exec('set session_replication_role=origin');
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2027-01','century-league-divisional',1,$2,$3,$4)",[jan,JSON.stringify({membership}),JSON.stringify(source2),actor]);
 // Make a retirement highly likely without altering any original stored snapshot.
 await db.query("update players set date_of_birth='1950-01-01' where id=$1",[ids[0]]);
 const oldSnapshots=(await db.query('select jsonb_agg(to_jsonb(p) order by player_id) data from player_season_snapshots p where season_id=$1',[first.seasonId])).rows[0].data;
 await db.exec('set role service_role');
 const canonicalSource=(await db.query('select public.season_transition_source_v1($1,$2) data',[actor,jan])).rows[0].data;
 assert.equal(canonicalSource.recruitmentMatches.length,1);assert.equal(canonicalSource.recruitmentMatches[0].fixtureId,fixture2);assert.equal(canonicalSource.recruitmentMatches[0].players.length,70);
 const quarter=await handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-save',id:jan});
 assert.equal(quarter.version,'century-season-transition-v1-recruitment-candidate');
 assert(!('recruitmentPolicy' in quarter));assert(!('recruitmentMatches' in quarter));
 // Source snapshot integrity is rechecked on registration, including accepted statistics.
 const savedPrivate=(await db.query('select input_snapshot,calculated from private.season_transition_rehearsals where plan_id=$1',[jan])).rows[0];
 assert.equal(savedPrivate.calculated.recruitmentPolicy.evidence[ids[0]].clubId,teams[0]);
 assert.deepEqual(savedPrivate.input_snapshot,canonicalSource);
 assert.equal((await db.query('select public.season_transition_registration_status_v1($1,$2) data',[actor,jan])).rows[0].data.enabled,false);
 await assert.rejects(db.query('select public.season_transition_register_v1($1,$2)',[actor,jan]),/not released/);
 await db.exec("reset role;update private.season_transition_release_gate set ordinary_enabled=true where pool_key='century-men';set role service_role");
 assert.equal((await db.query('select public.season_transition_registration_status_v1($1,$2) data',[actor,jan])).rows[0].data.enabled,true);
 await db.exec('reset role;set session_replication_role=replica');
 await db.query('update official_result_dispositions set voided_by=$2 where fixture_id=$1',[fixture2,crypto.randomUUID()]);
 await db.exec('set session_replication_role=origin;set role service_role');
 await assert.rejects(db.query('select public.season_transition_register_v1($1,$2)',[actor,jan]),/Missing accepted final match date|Canonical source changed|Incomplete canonical accepted/);
 await db.exec('reset role;set session_replication_role=replica');
 await db.query('update official_result_dispositions set voided_by=null where fixture_id=$1',[fixture2]);
 await db.exec('set session_replication_role=origin;set role service_role');
 assert.deepEqual((await db.query('select public.season_transition_source_v1($1,$2) data',[actor,jan])).rows[0].data,canonicalSource);

 assert(quarter.entryCount>0);assert.equal(quarter.summary.rostered,630);
 await assert.rejects(db.query('select public.season_transition_register_v1($1,$2)',[actor,jan]),/Calendar development checkpoint required/);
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
 assert.deepEqual((await db.query('select public.season_transition_source_v1($1,$2) data',[actor,jan])).rows[0].data,canonicalSource);
 const second=(await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data;
 assert.equal((await db.query('select calendar_assessment_month::text m from development_runs where id=$1',[second.developmentRunId])).rows[0].m,'2027-01-01');assert.equal(Object.keys(second.generatedPlayerIds).length,quarter.entryCount);assert.equal((await db.query('select count(*)::int n from team_season_rosters where season_id=$1',[second.seasonId])).rows[0].n,18);
 assert.equal((await db.query("select count(*)::int n from players where status='active'")).rows[0].n,900);
 assert((await db.query('select count(*)::int n from private.player_pool_exit_evaluations')).rows[0].n>0);
 const ratedAfter=(await db.query('select jsonb_agg(to_jsonb(r) order by player_id) data from player_ratings_current r where player_id=any($1::uuid[])',[ids])).rows[0].data;assert.deepEqual(ratedAfter,ratedBefore);
 const history=await handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-history'});assert.equal(history.length,2);assert(history[0].transactions.length>0);assert(!('players' in history[0]));assert(history[0].transactions.every(t=>t.playerId&&t.playerName));
 assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(p) order by player_id) data from player_season_snapshots p where season_id=$1',[first.seasonId])).rows[0].data,oldSnapshots);
 assert.deepEqual((await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data,second);
 await db.exec('reset role');
 // Integrate the calendar dispatcher/window guards with the Registry role and
 // notice migrations in actual migration order. The database is still isolated.
 for(const name of ['20261103134708_scheduled_official_runner_v1.sql','20261128120000_v2_discipline_tariff_integration.sql','20261128235000_regular_emergency_hold_v1.sql','20261129010000_commissioner_inbox_v1.sql','20261129020000_commissioner_inbox_authorization_lock.sql','20261129030000_regular_makeup_registration_v1.sql','20261207013000_calendar_window_and_dispatch.sql','20261207100000_registry_commissioner_action_notices_v1.sql','20261207110000_registry_roles_technical_audit_v1.sql','20261207120000_registry_world_progression_v1.sql','20261207130000_registry_autonomous_competitions_v1.sql','20261207140000_registry_world_qualification_reconciliation_v1.sql']){
  await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));
 }
 await db.exec('set role service_role');
 const world=(await db.query('select public.registry_world_progression_status_v1($1) data',[actor])).rows[0].data;
 assert.equal(world.dispatcherEnabled,false);assert.equal(world.plans.length,0);assert(Array.isArray(world.populations));
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 assert.deepEqual((await db.query('select public.registry_autonomous_status_v1($1) data',[actor])).rows[0].data,[]); 
 // A newly approved exhibition uses the actual canonical roster snapshots,
 // production-shaped v1 engine and the existing staging/acceptance RPCs.
 const exhibition=crypto.randomUUID(),fx=crypto.randomUUID();
 const snapshots=(await db.query('select match_team from team_season_rosters where season_id=$1 and team_id=any($2::uuid[]) order by team_id',[second.seasonId,teams.slice(0,2)])).rows.map(x=>x.match_team);
 const definition={id:exhibition,name:'Isolated approved exhibition',seasonKey:'2027-01',category:'men',classification:'exhibition',engineVersion:'0.1.0-exhibition',engineSourceSHA256:'9513ba17bef8814027cc3408731f7d26db9c8ce8cd5a25f52c42175286db3521',teams:snapshots,fixtures:[{id:fx,roundId:'Exhibition',teamIds:snapshots.map(t=>t.id),seed:exhibition+':'+fx}]};
 await db.query('select public.create_exhibition_competition_v1($1,$2,$3)',[actor,second.seasonId,JSON.stringify(definition)]);
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 await assert.rejects(db.query("select public.world_competition_step_v1($1,$2,'exhibition','load','{}')",[exhibition,actor]),/not eligible/);
 await db.query('select public.approve_world_exhibition_v1($1,$2,0)',[actor,exhibition]);
 const replay=(await db.query('select public.approve_world_exhibition_v1($1,$2,0) data',[actor,exhibition])).rows[0].data;
 assert.equal(replay.added,false);
 assert.equal((await db.query('select public.world_competition_work_v1() data')).rows[0].data[0].stage,'exhibition');
 await assert.rejects(db.query("select public.world_competition_step_v1($1,$2,'exhibition','load','{}')",[exhibition,crypto.randomUUID()]),/not eligible/);
 const done=await runAutonomousCompetitions(adapter);
 assert.equal(done[0].outcome,'completed');
 assert.equal((await db.query('select status from competitions where id=$1',[exhibition])).rows[0].status,'complete');
 assert.equal((await db.query('select count(*)::int n from match_results where fixture_id=$1',[fx])).rows[0].n,1);
 assert.deepEqual(await runAutonomousCompetitions(adapter),[]);
 assert.equal((await db.query('select public.registry_autonomous_status_v1($1) data',[actor])).rows[0].data[0].outcome,'completed');
 
 await db.exec('reset role');
 await db.exec('set role authenticated');await assert.rejects(db.query('select public.season_transition_read_v1($1,$2)',[actor,crypto.randomUUID()]),/permission denied/);
 await assert.rejects(db.query('select public.world_competition_work_v1()'),/permission denied/);
 console.log(JSON.stringify({status:'passed',actualMigrations:migrations.length,privateAccessDenied:true,canonicalWrites:'isolated gated founding and quarterly registration',approvedExhibition:'simulated, accepted, completed, duplicate-safe'}));
}finally{await db.close();}
