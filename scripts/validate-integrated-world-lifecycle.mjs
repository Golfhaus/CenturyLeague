import {handleMatchAction} from '../supabase/functions/manage-matches/service.ts';
import {handleOfficialAction as originalOfficialAction} from '../supabase/functions/manage-matches/official-service.ts';
import {runRegularSeason as originalRegularSeason} from '../supabase/functions/manage-matches/regular-v2-worker.ts';
import {runWorldProgression} from '../supabase/functions/manage-matches/world-progression-worker.ts';
import {buildPlan,projectSeason} from '../supabase/functions/manage-matches/season-format.ts';
import {runAutonomousCompetitions} from '../supabase/functions/manage-matches/autonomous-competition-worker.ts';
import {assessPopulation} from '../supabase/functions/manage-matches/population-calendar.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {PGlite} from '@electric-sql/pglite';
import pg from 'pg';
import {generatePlayerBatch} from '../supabase/functions/generate-players/simulation/batch.ts';
import {handleTransitionAction as originalTransitionAction} from '../supabase/functions/manage-matches/season-transition-service.ts';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
const dedup=process.argv.includes('--official-references');
const localUrl=process.env.CENTURY_QUALIFICATION_DATABASE_URL;
if(dedup&&localUrl)throw Error('In-memory qualification only');
if(localUrl){
 const u=new URL(localUrl);
 if(!['localhost','127.0.0.1','[::1]'].includes(u.hostname)||!/^\/century_qualification_[a-z0-9_]+$/.test(u.pathname)||process.env.CENTURY_QUALIFICATION_ALLOW_DISPOSABLE!=='1')throw Error('Explicitly authorized empty disposable localhost qualification database required');
}
const isCandidate=process.env.CENTURY_RC2_LIFECYCLE==='1';
if(isCandidate&&(!localUrl||process.env.GITHUB_ACTIONS!=='true'||dedup))throw Error('Disposable GitHub Actions PostgreSQL only');
const candidate=isCandidate?await import('../qualification/rc2/lifecycle.mjs'):null;
const handleTransitionAction=candidate?.handleTransitionAction??originalTransitionAction;
const handleOfficialAction=candidate?.handleOfficialAction??originalOfficialAction;
const runRegularSeason=candidate?.runRegularSeason??originalRegularSeason;
const client=localUrl?new pg.Client({connectionString:localUrl}):null;
if(client){await client.connect();const check=await client.query("select to_regclass('public.players') is null and to_regnamespace('private') is null and to_regnamespace('auth') is null as empty");if(!check.rows[0].empty){await client.end();throw Error('Refusing nonempty qualification database');}}
const db=client?{query:(q,p)=>client.query(q,p),exec:q=>client.query(q),close:()=>client.end()}:new PGlite({extensions:{pgcrypto}});
lifecycle: try{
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
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2026-12','century-league-divisional',1,$2,$3,$4)",[plan,JSON.stringify({membership,...(candidate?{engineTarget:{sourceSHA256:candidate.v2}}:{})}),JSON.stringify(source),actor]);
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
 await db.query("insert into competitions(id,season_id,competition_category,player_database_key,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','century-men','competitive','Closed December test predecessor',$5,$3,'complete',1,$4)",[plan,first.seasonId,hash,actor,JSON.stringify(candidate?{engineVersion:'2.0.0-lab',engineSourceSHA256:candidate.v2,formatDecision:{id:'century-league-divisional',version:1,seasonPlanId:plan},conditionPolicy:'century-match-conditions-v1'}:{})]);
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
 await db.exec('set role service_role');
 if(candidate)await candidate.prepareSource(db);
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
 await db.exec('reset role');
 // Integrate the calendar dispatcher/window guards with the Registry role and
 // notice migrations in actual migration order. The database is still isolated.
 for(const name of ['20261103134708_scheduled_official_runner_v1.sql','20261128120000_v2_discipline_tariff_integration.sql','20261128235000_regular_emergency_hold_v1.sql','20261129010000_commissioner_inbox_v1.sql','20261129020000_commissioner_inbox_authorization_lock.sql','20261129030000_regular_makeup_registration_v1.sql','20261207013000_calendar_window_and_dispatch.sql','20261207100000_registry_commissioner_action_notices_v1.sql','20261207110000_registry_roles_technical_audit_v1.sql','20261207120000_registry_world_progression_v1.sql','20261207130000_registry_autonomous_competitions_v1.sql','20261207140000_registry_world_qualification_reconciliation_v1.sql','20261207150000_registry_player_profiles_v1.sql','20261207160000_registry_club_coach_profiles_v1.sql','20261207170000_registry_competition_reference_v1.sql','20261208112220_registry_projection_security_v1.sql','20261212003000_restore_commissioner_tournament_detail_transaction.sql']){
  await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));
 }

 if(dedup){
  await db.exec('begin;'+await fs.readFile('supabase/migrations/20261210110000_registry_projection_owner_acl_v1.sql','utf8')+'commit;');
  await db.exec(await fs.readFile('supabase/maintenance/official-results/apply.sql','utf8'));
  await db.exec('set role service_role');
  assert.deepEqual((await db.query('select public.season_transition_source_v1($1,$2) data',[actor,jan])).rows[0].data,canonicalSource);
  await db.exec('reset role');
 }
 const viewer=crypto.randomUUID();await db.query('insert into auth.users values($1)',[viewer]);await db.query("insert into public.app_users(user_id,role) values($1,'viewer')",[viewer]);await db.query("insert into public.registry_account_roles_v1(user_id,role) values($1,'viewer')",[viewer]);
 // Only the disposable SQL clock and Vault schema are substituted. No host
 // endpoints are invoked. All transition and activation RPCs remain real.
 await db.exec("create schema vault;create table vault.decrypted_secrets(id uuid primary key,decrypted_secret text);");
 const clock='2027-01-01T06:01:00Z';
 await db.exec("create function private.qualification_now() returns timestamptz language sql stable as $$select current_setting('qualification.clock')::timestamptz$$");
 await db.query("select set_config('qualification.clock',$1,false)",[clock]);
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
 const token='a'.repeat(64),secret=crypto.randomUUID();
 const configureRunner=async()=>{
 await db.query('insert into vault.decrypted_secrets values($1,$2)',[secret,token]);
 await db.query("insert into private.world_runner_release_v1 values($1,$2,encode(sha256(convert_to($3,'UTF8')),'hex'),'https://qualification.supabase.co/functions/v1/run-regular-season',true)",[jan,secret,token]);
 };
 if(candidate){await configureRunner();await candidate.prepare(db,jan,actor,actualPlan)}
 // The genuine transition worker consumes the recorded population checkpoint.
 await db.exec('set role service_role');
 const lostReply=(rpc,stage)=>({rpc:async(name,args)=>{
   const step=()=>adapter.rpc(name,args);
   const r=candidate&&name==='world_progression_step_v1'&&args.p_rpc==='register_official_v2_season_v1'
     ?await candidate.race(db,jan,actor,actualPlan,step).catch(e=>{console.error(e);throw e})
     :await step();
   if(name===rpc&&args.p_rpc===stage&&!r.error)throw Error('Injected lost successful reply');
   return r;
 }});
 const progress=await runWorldProgression(lostReply('world_progression_step_v1','register_official_v2_season_v1'));
 assert.equal(progress.find(x=>x.planId===jan)?.status,'registered',JSON.stringify(progress));
 const second=(await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data;
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'draft');
 assert.deepEqual(await runWorldProgression(adapter),[]);
 assert.equal((await db.query('select public.world_progression_record_v2($1,$2) data',[jan,'technical-attention'])).rows[0].data,'registered');
 assert.equal((await db.query("select public.world_population_record_v2('century-men','2027-01-01','technical-attention') data")).rows[0].data,'completed');

 assert.equal((await db.query('select calendar_assessment_month::text m from development_runs where id=$1',[second.developmentRunId])).rows[0].m,'2027-01-01');assert.equal(Object.keys(second.generatedPlayerIds).length,quarter.entryCount);assert.equal((await db.query('select count(*)::int n from team_season_rosters where season_id=$1',[second.seasonId])).rows[0].n,18);
 assert.equal((await db.query("select count(*)::int n from players where status='active'")).rows[0].n,900);
 assert((await db.query('select count(*)::int n from private.player_pool_exit_evaluations')).rows[0].n>0);
 const ratedAfter=(await db.query('select jsonb_agg(to_jsonb(r) order by player_id) data from player_ratings_current r where player_id=any($1::uuid[])',[ids])).rows[0].data;assert.deepEqual(ratedAfter,ratedBefore);
 const history=await handleTransitionAction(adapter,{id:actor,role:'commissioner'},{action:'season-transition-history'});assert.equal(history.length,2);assert(history[0].transactions.length>0);assert(!('players' in history[0]));assert(history[0].transactions.every(t=>t.playerId&&t.playerName));
 assert.deepEqual((await db.query('select jsonb_agg(to_jsonb(p) order by player_id) data from player_season_snapshots p where season_id=$1',[first.seasonId])).rows[0].data,oldSnapshots);
 assert.deepEqual((await db.query('select public.season_transition_register_v1($1,$2) data',[actor,jan])).rows[0].data,second);
 await db.exec('reset role');
 await db.exec('set role service_role');
 const world=(await db.query('select public.registry_world_progression_status_v1($1) data',[actor])).rows[0].data;
 assert.equal(world.dispatcherEnabled,false);assert.equal(world.plans.find(x=>x.id===jan)?.status,'registered');assert(Array.isArray(world.populations));
 if(candidate){
   const work=(await db.query('select public.world_competition_work_v1() data')).rows[0].data;
   assert(work.some(x=>x.planId===jan&&x.scopeId===jan&&x.stage==='activate'),JSON.stringify(work));
 }else{
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 assert.equal((await db.query('select public.registry_autonomous_status_v1($1) data',[actor])).rows[0].data.find(x=>x.scope_id===jan&&x.stage==='activate')?.outcome,'waiting-release');
 }
 await db.exec('reset role');
 if(!candidate)await configureRunner();
 await db.exec('set role service_role');
 const activated=await runAutonomousCompetitions(lostReply('world_competition_step_v1','activate'));
 assert.equal(activated.find(x=>x.scopeId===jan&&x.stage==='activate')?.outcome,'completed',JSON.stringify(activated));
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'active');
 assert.equal((await db.query('select count(*)::int n from private.regular_v2_jobs where plan_id=$1',[jan])).rows[0].n,100);
 await db.exec('reset role;set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);
 const upcoming=(await db.query('select public.registry_upcoming_fixtures_v1(12) data')).rows[0].data;
 assert.equal(upcoming.length,12);assert(upcoming.every(x=>x.competition_id===jan&&x.sport_status==='Scheduled'));assert(!JSON.stringify(upcoming).includes('token'));
 await db.exec('reset role');await db.query('update private.regular_v2_control set paused=true where plan_id=$1',[jan]);await db.exec('set role authenticated');
 assert((await db.query('select public.registry_upcoming_fixtures_v1(12) data')).rows[0].data.every(x=>x.sport_status==='Paused'));
 await db.exec('reset role');await db.query('update private.regular_v2_control set paused=false where plan_id=$1',[jan]);await db.exec('set role authenticated');
 
 const activeReference=(await db.query('select public.registry_competition_profile_v1($1) data',[jan])).rows[0].data;
 assert.equal(activeReference.competition.status,'active');assert.equal(activeReference.fixtures.length,50);assert.equal(activeReference.season.plan.slots.length,51);
 assert.equal(activeReference.season.results.length,0);assert(activeReference.season.plan.slots.every(x=>!('seed' in x)));
 assert.equal((await db.query('select public.registry_competition_match_v1($1,$2) data',[jan,upcoming[0].fixture_id])).rows[0].data,null);
 await db.exec('reset role;set role service_role');
 // Matchday Summary -> View details enriches regular competition detail with a
 // tournament RPC result (null when the format is not inaugural). Guard the
 // PostgREST transaction mode as well as the successful service-only read.
 const tournamentDetailRpc=(await db.query("select provolatile,prosecdef,has_function_privilege('service_role',oid,'execute') service_exec,has_function_privilege('authenticated',oid,'execute') authenticated_exec,has_function_privilege('anon',oid,'execute') anon_exec from pg_proc where oid='public.read_official_tournament_v1(uuid,uuid)'::regprocedure")).rows[0];
 assert.deepEqual(tournamentDetailRpc,{provolatile:'v',prosecdef:false,service_exec:true,authenticated_exec:false,anon_exec:false});
 await db.exec('begin read write');
 const matchdayDetail=await handleOfficialAction(adapter,{id:actor,role:'commissioner'},{action:'official-detail',competitionId:jan});
 assert.equal(matchdayDetail.id,jan);assert.equal(matchdayDetail.tournament,null);assert.equal(matchdayDetail.fixtures.length,50);
 await db.exec('commit');

 assert.deepEqual(await runAutonomousCompetitions(adapter),[]);
 const firstKickoff=(await db.query('select min(due_at)::text at from private.regular_v2_jobs where plan_id=$1',[jan])).rows[0].at;
 await db.query("select set_config('qualification.clock',$1,false)",[firstKickoff]);
 let claim;
 if(localUrl){
  const peers=[new pg.Client({connectionString:localUrl}),new pg.Client({connectionString:localUrl})];
  try{
   for(const peer of peers){await peer.connect();await peer.query('set role service_role');await peer.query("select set_config('qualification.clock',$1,false)",[firstKickoff]);}
   const simultaneous=await Promise.all(peers.map(async peer=>(await peer.query('select public.claim_regular_v2_v1($1) data',[token])).rows[0].data));
   assert.deepEqual(simultaneous.map(x=>x.status).sort(),['busy','claimed']);claim=simultaneous.find(x=>x.status==='claimed');
  }finally{await Promise.allSettled(peers.map(p=>p.end()));}
 }else claim=(await db.query('select public.claim_regular_v2_v1($1) data',[token])).rows[0].data;
 assert.equal(claim.status,'claimed');assert.equal(claim.phase,'weather');
 assert.equal((await db.query('select public.claim_regular_v2_v1($1) data',[token])).rows[0].data.status,'busy');
 await db.query("select set_config('qualification.clock',$1,false)",[new Date(new Date(firstKickoff).getTime()+181000).toISOString()]);
 const recovered=(await db.query('select public.claim_regular_v2_v1($1) data',[token])).rows[0].data;
 assert.equal(recovered.status,'claimed');assert.equal(recovered.jobId,claim.jobId);assert.notEqual(recovered.leaseId,claim.leaseId);
 await assert.rejects(db.query("select public.finish_regular_v2_v1($1,$2,$3,'retry','test')",[token,claim.jobId,claim.leaseId]),/lease/i);
 await db.query("select public.finish_regular_v2_v1($1,$2,$3,'retry','qualification_failure')",[token,recovered.jobId,recovered.leaseId]);
 // Controlled provider response (24 UTC hourly observations); no network.
 let nowAt=new Date(new Date(firstKickoff).getTime()+302000).toISOString();
 await db.query("select set_config('qualification.clock',$1,false)",[nowAt]);
 const fetcher=async url=>{
  const date=new URL(url).searchParams.get('start_date'),n=Array(24).fill(0),h=Array.from({length:24},(_,i)=>date+'T'+String(i).padStart(2,'0')+':00');
  return Response.json({utc_offset_seconds:0,hourly_units:{temperature_2m:'°C',relative_humidity_2m:'%',rain:'mm',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',wind_direction_10m:'°'},
   hourly:{time:h,temperature_2m:n.map(()=>10),relative_humidity_2m:n.map(()=>65),rain:n,wind_speed_10m:n.map(()=>8),wind_gusts_10m:n.map(()=>12),wind_direction_10m:n.map(()=>270)}});
 };
 const prepared=await runRegularSeason(adapter,token,{clock:()=>nowAt,fetcher});
 assert.equal(prepared.status,'prepared',JSON.stringify(prepared));
 assert.equal((await db.query('select count(*)::int n from private.official_v2_weather_pins where fixture_id=$1',[claim.fixtureId])).rows[0].n,1);
 // Claim any other weather due at the same time before the first match.
 for(let i=0;i<8;i++){const r=await runRegularSeason(adapter,token,{clock:()=>nowAt,fetcher});if(r.status==='idle')break;assert.equal(r.status,'prepared',JSON.stringify(r));}
 nowAt=new Date(claim.kickoffAt).toISOString();await db.query("select set_config('qualification.clock',$1,false)",[nowAt]);
 const manualDigest=candidate?await candidate.manual(db,adapter,actor,jan,claim.fixtureId):null;
 const match=await runRegularSeason(adapter,token,{clock:()=>nowAt,fetcher});
 assert.equal(match.status,'accepted',JSON.stringify(match));
 assert.equal((await db.query("select count(*)::int n from public.match_results r join public.competition_fixtures f on f.id=r.fixture_id where f.competition_id=$1",[jan])).rows[0].n,1);
  
 if(candidate){await candidate.accepted(db,jan,'scheduled',manualDigest);break lifecycle;}
 // A newly approved exhibition uses the actual canonical roster snapshots,
 // production-shaped v1 engine and the existing staging/acceptance RPCs.
 const exhibition=crypto.randomUUID(),fx=crypto.randomUUID();
 const snapshots=(await db.query('select match_team from team_season_rosters where season_id=$1 and team_id=any($2::uuid[]) order by team_id',[second.seasonId,teams.slice(0,2)])).rows.map(x=>x.match_team);
 const definition={id:exhibition,name:'Isolated approved exhibition',seasonKey:'2027-01',category:'men',classification:'exhibition',engineVersion:'0.1.0-exhibition',engineSourceSHA256:'9513ba17bef8814027cc3408731f7d26db9c8ce8cd5a25f52c42175286db3521',teams:snapshots,fixtures:[{id:fx,roundId:'Exhibition',teamIds:snapshots.map(t=>t.id),seed:exhibition+':'+fx}]};
 await db.query('select public.create_exhibition_competition_v1($1,$2,$3)',[actor,second.seasonId,JSON.stringify(definition)]);
 assert.deepEqual((await db.query('select public.world_competition_work_v1() data')).rows[0].data,[]);
 await assert.rejects(db.query("select public.world_competition_step_v1($1,$2,'exhibition','load','{}')",[exhibition,actor]),/not eligible/);
 const approvalActor={id:actor,role:'commissioner'};
 const approval=await handleMatchAction(adapter,approvalActor,{action:'activate',competitionId:exhibition,expectedRevision:0});
 assert.equal(approval.added,true);
 const replay=await handleMatchAction(adapter,approvalActor,{action:'activate',competitionId:exhibition,expectedRevision:0});
 assert.equal(replay.added,false);
 assert.equal((await db.query('select public.world_competition_work_v1() data')).rows[0].data[0].stage,'exhibition');
 await assert.rejects(db.query("select public.world_competition_step_v1($1,$2,'exhibition','load','{}')",[exhibition,crypto.randomUUID()]),/not eligible/);
 const done=await runAutonomousCompetitions(lostReply('world_competition_step_v1','accept'));
 assert.equal(done[0].outcome,'completed');
 assert.equal((await db.query('select status from competitions where id=$1',[exhibition])).rows[0].status,'complete');
 assert.equal((await db.query('select count(*)::int n from match_results where fixture_id=$1',[fx])).rows[0].n,1);
 assert.deepEqual(await runAutonomousCompetitions(adapter),[]);
 assert.equal((await db.query('select public.world_competition_record_v2($1,$2,$3,$4) data',[exhibition,'exhibition','technical-attention',fx])).rows[0].data,'completed');
 assert.equal((await db.query('select public.registry_autonomous_status_v1($1) data',[actor])).rows[0].data.find(x=>x.scope_id===exhibition&&x.stage==='exhibition')?.outcome,'completed');
 
 
 // Complete the remainder of January with explicitly synthetic, hash-chained
 // accepted-match evidence. The preceding first match was actually simulated.
 // This tests certification, decision holds and successor scheduling without
 // pretending that 50 complete engine simulations were performed.
 await db.exec('reset role');
 const real=(await db.query("select f.id,p.result from public.competition_fixtures f join public.match_results r on r.fixture_id=f.id join public.match_proposals p on p.id=r.proposal_id where f.competition_id=$1",[jan])).rows[0];
 if(dedup){
  assert.equal(real.result.storage,'official-reference-v1');
  real.result=(await db.query('select private.accepted_ledger_v1(fixture_id,id) r from public.match_proposals where fixture_id=$1',[real.id])).rows[0].r;
 }
 const ordering=structuredClone(membership),realTeams=real.result.input.teams.map(t=>t.id),realWinner=realTeams[real.result.winner],realLoser=realTeams[1-real.result.winner];
 const realStage=actualPlan.slots.find(s=>s.id===real.id).stageId;
 if(ordering[realStage].indexOf(realWinner)>ordering[realStage].indexOf(realLoser)){const g=ordering[realStage],i=g.indexOf(realWinner),j=g.indexOf(realLoser);[g[i],g[j]]=[g[j],g[i]];}
 const remaining=(await db.query("select f.id,f.match_input,m.match_date::text date from public.competition_fixtures f join private.official_fixture_metadata m on m.fixture_id=f.id where f.competition_id=$1 and not exists(select 1 from public.match_results a where a.fixture_id=f.id) order by f.ordinal",[jan])).rows;
 const state=(await db.query('select revision,head_sha256 from private.competition_operation_streams_candidate where id=$1',[runnerStream])).rows[0];
 let rev=state.revision,head=state.head_sha256;
 const caseId='qualification-exception:'+crypto.randomUUID();
 await db.exec('set session_replication_role=replica');
 for(let index=0;index<remaining.length;index++){
  const f=remaining[index],slot=actualPlan.slots.find(s=>s.id===f.id),teamIds=f.match_input.teams.map(t=>t.id),rank=ordering[slot.stageId],winner=Number(rank.indexOf(teamIds[1])<rank.indexOf(teamIds[0])),scores=winner?[50,100]:[100,50],pid=crypto.randomUUID(),eid=crypto.randomUUID();
  const result={id:f.id,input:f.match_input,scores,winner};
  if(dedup)result.status='complete';
  const resultSHA=(await db.query("select encode(sha256(convert_to($1::jsonb::text,'UTF8')),'hex') data",[JSON.stringify(result)])).rows[0].data;
  const playerIds=f.match_input.teams.flatMap(t=>t.players.map(p=>p.id)),discipline=index===remaining.length-1?[{id:caseId,playerId:playerIds[0],eventIds:[1],reason:'serious_foul_review'}]:[];
  const at=new Date(new Date(slot.startsAt).getTime()+3600000).toISOString();
  const payload={id:eid,revision:++rev,actor,at,request:'disposable synthetic qualification evidence',operation:{type:'accept',proposalId:pid,resultSHA256:resultSHA,competitionId:jan,matchDate:f.date},accepted:{id:eid,fixtureId:f.id,competitionId:jan,proposalId:pid,resultSHA256:resultSHA,matchDate:f.date,sequence:rev,teamIds,playerIds,scores,winner,availability:{},injuries:[],discipline,suspensionService:[],voidedBy:null,replaces:null,seed:f.match_input.seed}};
  const h=(await db.query("select encode(sha256(convert_to($1||$2::jsonb::text,'UTF8')),'hex') data",[head,JSON.stringify(payload)])).rows[0].data;
  await db.query('insert into private.competition_operation_proposals_candidate(stream_id,id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5,$6)',[runnerStream,pid,f.id,JSON.stringify(result),resultSHA,actor]);
  await db.query('insert into public.match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,'+(dedup?'private.official_reference_v1($3)':'$3')+',$4,$5)',[pid,f.id,JSON.stringify(result),resultSHA,actor]);
  await db.query('insert into public.match_results(fixture_id,proposal_id,accepted_by,accepted_at) values($1,$2,$3,$4)',[f.id,pid,actor,at]);
  await db.query('insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256,source_proposal_id) values($1,$2,$3,$4,$5,$6,$7,$8)',[runnerStream,eid,rev,actor,JSON.stringify(payload),head,h,pid]);
  await db.query('insert into public.official_result_dispositions(fixture_id,stream_id,accepted_event_id) values($1,$2,$3)',[f.id,runnerStream,eid]);
  head=h;
 }
 await db.query('update private.competition_operation_streams_candidate set revision=$2,head_sha256=$3 where id=$1',[runnerStream,rev,head]);
 await db.query('update public.competitions set revision=51 where id=$1',[jan]);
 await db.exec('set session_replication_role=origin');
 nowAt='2027-01-31T18:00:00Z';await db.query("select set_config('qualification.clock',$1,false)",[nowAt]);
 await db.query('select private.refresh_regular_v2_jobs_v1($1)',[jan]);
 assert((await db.query('select completed_at from private.regular_v2_control where plan_id=$1',[jan])).rows[0].completed_at);
 const feb=crypto.randomUUID();
 await db.query("insert into private.world_approved_calendar_v1 values('century-league-men','century-men','century-league-divisional',1,'2027-02-01','2027-02-02',$1)",[feb]);
 await db.exec('set role service_role');
 const hold=await runAutonomousCompetitions(adapter);
 assert.equal(hold.find(x=>x.scopeId===jan&&x.stage==='close')?.outcome,'decision-required',JSON.stringify(hold));
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'active');
 // While January is held, an independently approved exhibition still completes.
 const side=crypto.randomUUID(),sideFixture=crypto.randomUUID(),sideDef={...definition,id:side,name:'Independent qualification exhibition',fixtures:[{id:sideFixture,roundId:'Exhibition',teamIds:snapshots.map(t=>t.id),seed:side+':'+sideFixture}]};
 await db.query('select public.create_exhibition_competition_v1($1,$2,$3)',[actor,second.seasonId,JSON.stringify(sideDef)]);
 await db.query('select public.approve_world_exhibition_v1($1,$2,0)',[actor,side]);
 const independent=await runAutonomousCompetitions(adapter);
 assert.equal(independent.find(x=>x.scopeId===side)?.outcome,'completed',JSON.stringify(independent));
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'active');
 const actorObj={id:actor,role:'commissioner'};
 // Resolve all actual and synthetic incidents using the genuine commissioner command.
 const detail=await handleOfficialAction(adapter,actorObj,{action:'official-detail',competitionId:jan});
 for(const incident of detail.incidents.filter(c=>c.competitionId===jan)){
  const fresh=await handleOfficialAction(adapter,actorObj,{action:'official-detail',competitionId:jan});
  await handleOfficialAction(adapter,actorObj,{action:'official-command',competitionId:jan,commandId:crypto.randomUUID(),expectedRevision:fresh.revision,operation:{type:'discipline',caseId:incident.id,matches:0,reason:'Disposable qualification commissioner reviewed the reported incident'}});
 }
 nowAt='2027-01-31T18:31:00Z';await db.query("select set_config('qualification.clock',$1,false)",[nowAt]);
 const close=await runAutonomousCompetitions(lostReply('world_competition_step_v1','append_operation_candidate_v1'));
 assert.equal(close.find(x=>x.scopeId===jan&&x.stage==='close')?.outcome,'completed',JSON.stringify(close));
 assert.equal((await db.query('select status from competitions where id=$1',[jan])).rows[0].status,'complete');
 const finalized=await runAutonomousCompetitions(lostReply('world_competition_step_v1','finalize_season_movement_v1'));
 assert.equal(finalized.find(x=>x.scopeId===jan&&x.stage==='finalize')?.outcome,'completed',JSON.stringify(finalized));
 // Restore real canonical source RPC; the synthetic December predecessor stub
 // is no longer needed. Successor generation now uses actual January finalization.
 await db.exec('reset role');await db.exec(openingSourceDefinition);await db.exec('set role service_role');
 const preparedNext=await runAutonomousCompetitions(lostReply('world_competition_step_v1','save_season_plan_v1'));
 assert.equal(preparedNext.find(x=>x.scopeId===jan&&x.stage==='prepare')?.outcome,'completed',JSON.stringify(preparedNext));
 const successor=(await db.query('select plan,opening_source from private.season_management_plans where id=$1',[feb])).rows[0];
 assert.equal(successor.plan.calendarPolicy.openingTuesday,'2027-02-02');assert.equal(successor.plan.slots.length,51);assert.equal(successor.opening_source.id,jan);
 assert.deepEqual(await runAutonomousCompetitions(adapter),[]);
 {
 // Qualify the reader against the actual generated successor in a disposable transaction.
 await db.exec('reset role;begin;'+await fs.readFile('supabase/migrations/20261230010000_registry_preseason_v1.sql','utf8'));
 const readPreview=async()=> (await db.query('select public.registry_preseason_v1() preview')).rows[0].preview;
 await db.exec('set local role authenticated');
 await db.query("select set_config('request.jwt.claim.sub',$1,true)",[viewer]);
 const preview=await readPreview();
 assert.equal(preview?.month,'2027-02');assert.equal(preview.previousMonth,'2027-01');
 assert.deepEqual(preview.divisions,stages);assert.equal(preview.clubs.length,18);
 for(const c of preview.clubs){
  assert(successor.plan.membership[c.division].includes(c.id));
  assert(membership[c.previous].includes(c.id));
 }
 assert.equal(preview.fixtures.length,51);assert.equal(preview.fixtures.filter(f=>f.conditional).length,1);
 for(const f of preview.fixtures){
  assert.deepEqual(Object.keys(f).sort(),['away','conditional','division','home','round','startsAt','venue']);
  assert(successor.plan.membership[f.division].includes(f.home)&&successor.plan.membership[f.division].includes(f.away));
 }
 // Compare the opponent index and every meeting with the existing club record.
 const indexFor=async id=>(await db.query('select public.registry_club_opponents_v1($1) data',[id])).rows[0].data;
 const pairingFor=async (id,other,offset=0)=>(await db.query('select public.registry_club_opponents_v1($1,$2,$3) data',[id,other,offset])).rows[0].data;
 const selected=preview.clubs[0].id;
 const clubRecords=(await db.query('select public.registry_club_profile_v1($1) data',[selected])).rows[0].data.records;
 const index=await indexFor(selected);
 assert(index.length>0);
 assert.deepEqual(index.map(c=>c.id).sort(),[...new Set(clubRecords.recent.map(m=>m.opponent_id))].sort());
 for(const opponent of index){
   assert.notEqual(opponent.id,selected);
   const games=clubRecords.recent.filter(m=>m.opponent_id===opponent.id);
   assert.deepEqual(await pairingFor(selected,opponent.id),{count:games.length,matches:games});
   assert.deepEqual(await pairingFor(selected,opponent.id,1),{count:games.length,matches:games.slice(1)});
 }
 const unplayed=preview.clubs.find(c=>c.id!==selected&&!index.some(o=>o.id===c.id));
 assert.deepEqual(await pairingFor(selected,unplayed.id),{count:0,matches:[]});
 assert.deepEqual(await indexFor(crypto.randomUUID()),[]);
 await db.exec('savepoint unknown_user');
 await db.query("select set_config('request.jwt.claim.sub',$1,true)",[crypto.randomUUID()]);
 await assert.rejects(readPreview(),/Registered Registry access required/);
 await db.exec('rollback to unknown_user');
 await db.query("select set_config('request.jwt.claim.sub',$1,true)",[crypto.randomUUID()]);
 await assert.rejects(indexFor(selected),/Registered Registry access required/);
 await db.exec('rollback to unknown_user;reset role;set local session_replication_role=replica;savepoint stale');
 await db.query("update private.season_movement_finalizations set result_snapshot='[]' where plan_id=$1",[jan]);
 assert.equal(await readPreview(),null);
 await db.exec('rollback to stale');
 await db.query("update private.world_approved_calendar_v1 set plan_id=$1 where plan_id=$2",[crypto.randomUUID(),feb]);
 assert.equal(await readPreview(),null);
 await db.exec('rollback to stale');
 await db.query("insert into competitions(id,season_id,competition_category,player_database_key,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','century-men','competitive','Activation test','{}',$3,'active',1,$4)",[feb,crypto.randomUUID(),hash,actor]);
 assert.equal(await readPreview(),null);
 await db.exec('rollback to stale');
 await db.exec(await fs.readFile('supabase/maintenance/registry-preseason/rollback.sql','utf8'));
 assert.equal((await db.query("select to_regprocedure('public.registry_club_opponents_v1(uuid,text,integer)') fn")).rows[0].fn,null);
 console.log('Opponent index, pairing order, pagination, viewer guard and rollback passed');
 assert.deepEqual((await db.query("select to_regprocedure('public.registry_preseason_v1()') fn,has_any_column_privilege('registry_projection_reader_v1','private.world_approved_calendar_v1','select') calendar")).rows[0],{fn:null,calendar:false});
 await db.exec('rollback');
 console.log('Registry preseason successor, visibility, reader grants and rollback passed');
 }
 // Exercise the real dispatcher with a disposable pg_net transport stub.
 // Only invocation count, endpoint and authorization-presence are retained.
 await db.exec('reset role');
 await db.exec("create schema net;create table net.qualification_calls(id bigint generated always as identity,endpoint text,authorized boolean);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$declare i bigint;begin insert into net.qualification_calls(endpoint,authorized) values(url,headers ? 'Authorization') returning id into i;return i;end$$;");
 const dispatchSecret=crypto.randomUUID(),dispatchToken='b'.repeat(64);
 await db.query('insert into vault.decrypted_secrets values($1,$2)',[dispatchSecret,dispatchToken]);
 await db.query("insert into private.population_calendar_dispatch(singleton,enabled,vault_secret_id,token_sha256,endpoint_url) values(true,false,$1,encode(sha256(convert_to($2,'UTF8')),'hex'),'https://qualification.supabase.co/functions/v1/run-population-calendar')",[dispatchSecret,dispatchToken]);
 await db.query('select private.dispatch_population_calendar_v1()');assert.equal((await db.query('select count(*)::int n from net.qualification_calls')).rows[0].n,0);
 await db.exec('update private.population_calendar_dispatch set enabled=true');
 await db.query('select private.dispatch_population_calendar_v1()');await db.query('select private.dispatch_population_calendar_v1()');
 assert.equal((await db.query('select count(*)::int n from net.qualification_calls where authorized')).rows[0].n,1);
 await db.exec('set role service_role');
 assert.equal((await db.query('select public.population_calendar_authorize_v1($1) data',[dispatchToken])).rows[0].data,true);
 assert.equal((await db.query('select public.population_calendar_authorize_v1($1) data',['c'.repeat(64)])).rows[0].data,false);
 await assert.rejects(db.query('select private.dispatch_population_calendar_v1()'),/permission denied/);
 await db.exec('reset role');await db.exec('update private.population_calendar_dispatch set enabled=false');
 await db.query('select private.dispatch_population_calendar_v1()');assert.equal((await db.query('select count(*)::int n from net.qualification_calls')).rows[0].n,1);

 await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);
 const directory=(await db.query("select public.registry_player_directory_v1('century-men') data")).rows[0].data;
 assert.equal(directory.rows.length,50);assert.equal(directory.filteredCount,900);assert(directory.populationCount>=900);
 const page2=(await db.query("select public.registry_player_directory_v1('century-men',p_offset=>50) data")).rows[0].data;
 assert.equal(page2.rows.length,50);assert(!page2.rows.some(r=>directory.rows.some(q=>q.id===r.id)));
 const signed=(await db.query("select public.registry_player_directory_v1('century-men',p_status=>'signed') data")).rows[0].data;
 assert.equal(signed.filteredCount,630);
 const unsigned=(await db.query("select public.registry_player_directory_v1('century-men',p_status=>'unsigned') data")).rows[0].data;
 assert.equal(unsigned.filteredCount,270);
 const actualPlayer=real.result.players.find(x=>x.secondsPlayed>0);
 const profile=(await db.query("select public.registry_player_profile_v1('century-men',$1) data",[actualPlayer.id])).rows[0].data;
 assert.equal(profile.player.id,actualPlayer.id);assert(Number.isInteger(profile.player.overall_rating));assert(profile.snapshots.length>0);
 assert(!('profile' in profile.player));assert(!('baseline' in profile));assert(profile.checkpoints.every(x=>!('baseline' in x)&&!('profile' in x)));
 const stats=(await db.query("select public.registry_player_competitive_stats_v1('century-men',$1) data",[actualPlayer.id])).rows[0].data;
 if(dedup)await assert.rejects(db.query('select private.accepted_ledger_v1($1,$2)',[real.id,real.id]),/permission denied/);
 assert.equal(stats.career.appearances,1);assert.equal(stats.career.seconds,actualPlayer.secondsPlayed);assert.equal(stats.career.points,actualPlayer.stats.points??0);
 assert.equal(stats.seasons[0].competition_id,jan);
 const catalog=(await db.query('select public.registry_competition_catalog_v1() data')).rows[0].data;
 assert(catalog.some(x=>x.id===jan&&x.status==='complete'));assert(!catalog.some(x=>x.id===exhibition));
 const ref=(await db.query('select public.registry_competition_profile_v1($1) data',[jan])).rows[0].data;
 assert.equal(ref.season.results.length,50);
 const recent=(await db.query('select public.registry_recent_competitive_results_v1(50) data')).rows[0].data;assert.equal(recent.length,50);assert(recent.every(x=>x.competition_id===jan));assert.equal(ref.season.finalizationStatus,'finalized');assert.equal(projectSeason(ref.season.plan,ref.season.results,ref.season.draws).finalizable,true);assert.equal(ref.fixtures.filter(x=>x.status==='accepted').length,50);
 const detailMatch=(await db.query('select public.registry_competition_match_v1($1,$2) data',[jan,real.id])).rows[0].data;
 assert.deepEqual(detailMatch.scores,real.result.scores);assert.equal(detailMatch.players.length,70);assert.equal(detailMatch.quarters.length,4);assert(detailMatch.winningPlay?.playerName);
 assert(!('events' in detailMatch));assert(!('input' in detailMatch));assert(!('seed' in detailMatch));assert(detailMatch.players.every(p=>!('ratings' in p)));
 assert.equal((await db.query('select public.registry_competition_match_v1($1,$2) data',[exhibition,real.id])).rows[0].data,null);
 assert.equal((await db.query('select public.registry_competition_profile_v1($1) data',[exhibition])).rows[0].data,null);
 assert.deepEqual((await db.query('select public.registry_upcoming_fixtures_v1(12) data')).rows[0].data,[]);
  
 const actualClub=real.result.input.teams[0].id;
 const clubProfile=(await db.query('select public.registry_club_profile_v1($1) data',[actualClub])).rows[0].data;
 assert.equal(clubProfile.club.id,actualClub);assert.equal(clubProfile.rosterCount,35);assert.equal(clubProfile.roster.length,35);
 assert(clubProfile.roster.every(x=>x.player_database_key==='century-men'));assert.equal(clubProfile.venue.name,'Disposable venue');
 assert.equal(clubProfile.records.career.played,actualPlan.slots.filter(s=>!s.conditional&&[s.homeTeamId,s.awayTeamId].includes(actualClub)).length);
 assert(clubProfile.records.competitions.every(x=>x.competition_id===jan));
 const div=clubProfile.divisions.find(x=>x.planId===jan);assert.equal(div.finalizationStatus,'finalized');assert(Number.isInteger(div.finish));
 const coachProfile=(await db.query('select public.registry_coach_profile_v1($1) data',[clubProfile.coach.id])).rows[0].data;
 assert.equal(coachProfile.coach.clubId,actualClub);assert.equal(coachProfile.coach.tendencies.length,10);
 assert(coachProfile.coach.tendencies.every(x=>x.tendency==='Balanced'));assert.deepEqual(coachProfile.records.career,clubProfile.records.career);
 assert(coachProfile.appointments.some(x=>x.seasonId===second.seasonId));assert(!('tactical_sliders' in coachProfile.coach));assert(!('profile' in coachProfile.coach));
 assert(clubProfile.movements.every(x=>!('notes' in x)));
 assert.equal((await db.query('select public.registry_club_profile_v1($1) data',[crypto.randomUUID()])).rows[0].data,null);
 
 assert.equal((await db.query("select public.registry_player_profile_v1('century-women',$1) data",[actualPlayer.id])).rows[0].data,null);
 await db.exec('reset role');await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[crypto.randomUUID()]);
 await assert.rejects(db.query("select public.registry_player_directory_v1('century-men')"),/Registered Registry access required/);
 await assert.rejects(db.query('select public.registry_coach_profile_v1($1)',[clubProfile.coach.id]),/Registered Registry access required/);
 await assert.rejects(db.query('select public.registry_competition_catalog_v1()'),/Registered Registry access required/);
 await db.exec('reset role');
 if(dedup){
  await db.exec("set role authenticated");
  await assert.rejects(db.query("select public.registry_player_competitive_stats_v1('century-men',$1)",[actualPlayer.id]),/Registered Registry access required/);
  await db.exec('reset role');
  // Pin the remaining mock inputs only for the conversion audit. They lack
  // the live weather envelope and are not executable match inputs.
  await db.exec("set session_replication_role=replica");
  await db.query("insert into private.official_fixture_inputs(fixture_id,match_input,input_sha256,pinned_by) select id,match_input,encode(sha256(convert_to(match_input::text,'UTF8')),'hex'),$2 from public.competition_fixtures f where competition_id=$1 and not exists(select from private.official_fixture_inputs i where i.fixture_id=f.id)",[jan,actor]);
  await db.exec("set session_replication_role=origin");
  const exhibitions=async()=> (await db.query("select p.id, p.result_sha256, encode(sha256(convert_to(p.result::text,'UTF8')),'hex') actual from public.match_proposals p join public.competition_fixtures f on p.fixture_id=f.id join public.competitions c on c.id=f.competition_id where c.classification='exhibition' order by p.id")).rows;
  const original=await exhibitions();
  assert(original.length===2 && original.every(r=>r.actual===r.result_sha256));
  const compareTime=[];
  for(const step of ['rollback','apply']){
   await db.exec(await fs.readFile('supabase/maintenance/official-results/'+step+'.sql','utf8'));
   assert.deepEqual(await exhibitions(),original);
   await db.exec('set role authenticated');
   await db.query("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);
   const samples=[];
   for(let i=0;i<8;i++){
    const started=performance.now();
    assert.deepEqual((await db.query("select public.registry_player_competitive_stats_v1('century-men',$1) data",[actualPlayer.id])).rows[0].data,stats);
    assert.deepEqual((await db.query('select public.registry_competition_match_v1($1,$2) data',[jan,real.id])).rows[0].data,detailMatch);
    assert.deepEqual((await db.query('select public.registry_competition_profile_v1($1) data',[jan])).rows[0].data,ref);
    if(i>0)samples.push(Math.round(performance.now()-started));
   }
   samples.sort((a,b)=>a-b);
   compareTime.push({step,threeViewerReadsMedianMs:samples[3],samples});
   await db.exec('reset role');
  }
  console.log(JSON.stringify({compareTime,officialReferences:'passed',registryRoundTrip:true,exhibitions:original.length,successor:true}));
 }
 // Phase 6C: metadata-only assertions of the intended ownership and privilege
 // contract, followed by ordinary registered-viewer pagination on disposable data.
 const projectionNames=['registry_club_movement_page_v1','registry_club_profile_v1','registry_coach_profile_v1','registry_competition_catalog_v1','registry_competition_match_v1','registry_competition_profile_v1','registry_player_profile_v1','registry_recent_competitive_results_v1','registry_upcoming_fixtures_v1'];
 const projectionAcl=(await db.query(`select p.proname,pg_get_userbyid(p.proowner) owner,p.prosecdef,p.provolatile,p.proconfig,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any($1::text[])`,[projectionNames])).rows;
 assert.equal(projectionAcl.length,9);for(const f of projectionAcl){assert.equal(f.owner,'registry_projection_reader_v1');assert.equal(f.prosecdef,true);assert.equal(f.provolatile,'s');assert.deepEqual(f.proconfig,['search_path=""']);assert.equal(f.anon,false);assert.equal(f.authenticated,true);assert.equal(f.service,false);}
 const ownerRole=(await db.query("select rolcanlogin,rolsuper,rolbypassrls,rolcreatedb,rolcreaterole from pg_roles where rolname='registry_projection_reader_v1'")).rows[0];assert(Object.values(ownerRole).every(x=>x===false));
 const membershipGate=(await db.query(`select p.prosecdef,p.provolatile,p.proconfig,pg_get_userbyid(p.proowner) owner,has_function_privilege('registry_projection_reader_v1',p.oid,'execute') projection,has_function_privilege('anon',p.oid,'execute') anon,has_function_privilege('authenticated',p.oid,'execute') authenticated,has_function_privilege('service_role',p.oid,'execute') service from pg_proc p where p.oid='private.registry_directory_reader_v1()'::regprocedure`)).rows[0];assert.equal(membershipGate.prosecdef,true);assert.equal(membershipGate.provolatile,'s');assert.deepEqual(membershipGate.proconfig,['search_path=""']);assert.notEqual(membershipGate.owner,'registry_projection_reader_v1');assert.equal(membershipGate.projection,true);assert.equal(membershipGate.anon,false);assert.equal(membershipGate.authenticated,false);assert.equal(membershipGate.service,false);
 const privilegeContract=(await db.query(`select has_schema_privilege('registry_projection_reader_v1','auth','USAGE') auth_schema,has_table_privilege('registry_projection_reader_v1','public.app_users','SELECT') membership_accounts,has_table_privilege('registry_projection_reader_v1','public.registry_account_roles_v1','SELECT') membership_roles,pg_has_role('authenticated','registry_projection_reader_v1','MEMBER') auth_member,pg_has_role('anon','registry_projection_reader_v1','MEMBER') anon_member,pg_has_role('service_role','registry_projection_reader_v1','MEMBER') service_member,has_schema_privilege('registry_projection_reader_v1','public','CREATE') create_public,has_schema_privilege('registry_projection_reader_v1','private','CREATE') create_private,has_table_privilege('registry_projection_reader_v1','public.players','UPDATE') mutation,has_column_privilege('registry_projection_reader_v1','private.regular_v2_control','token_sha256','SELECT') token,has_column_privilege('registry_projection_reader_v1','private.scheduled_official_control','vault_secret_id','SELECT') vault,has_column_privilege('registry_projection_reader_v1','public.player_team_history','notes','SELECT') notes,has_column_privilege('registry_projection_reader_v1','public.team_season_rosters','match_team','SELECT') frozen_roster`)).rows[0];assert(Object.values(privilegeContract).every(x=>x===false));
 assert.equal((await db.query("select count(*)::int n from pg_class where oid in ('private.season_management_plans'::regclass,'private.season_movement_finalizations'::regclass) and relrowsecurity")).rows[0].n,2);
 const extendedPolicy=structuredClone(seasonPolicy);extendedPolicy.internalReference='not public';extendedPolicy.stages[0].internalReference='not public';extendedPolicy.standings.defensive.internalReference='not public';extendedPolicy.movement[0].internalReference='not public';
 const projectedPolicy=(await db.query('select private.registry_public_season_policy_v1($1::jsonb) data',[JSON.stringify(extendedPolicy)])).rows[0].data;assert.deepEqual(projectedPolicy,seasonPolicy);
 // Synthetic historical records, added after all sporting acceptance checks. No live data is used.
 await db.query("insert into public.player_team_history(player_id,team_id,season_id,transaction_type,effective_at,notes) select $1,$2,$3,'assignment',timestamp '2026-01-01'+n*interval '1 day','disposable private test note' from generate_series(1,105) n",[actualPlayer.id,actualClub,second.seasonId]);
 await db.exec('set role authenticated');await db.query("select set_config('request.jwt.claim.sub',$1,false)",[viewer]);
 const firstHistory=(await db.query("select public.registry_player_profile_v1('century-men',$1) data",[actualPlayer.id])).rows[0].data;
 const secondHistory=(await db.query("select public.registry_player_profile_v1('century-men',$1,100) data",[actualPlayer.id])).rows[0].data;
 assert.equal(firstHistory.historyOffset,0);assert.equal(secondHistory.historyOffset,100);assert.equal(firstHistory.transactions.length,100);assert.equal(secondHistory.transactions.length,firstHistory.historyCounts.transactions-100);assert(firstHistory.historyCounts.transactions>=105);assert.equal(new Set([...firstHistory.transactions,...secondHistory.transactions].map(r=>r.id)).size,firstHistory.historyCounts.transactions);assert([...firstHistory.transactions,...secondHistory.transactions].every(r=>!('notes' in r)));
 const movementPage=(await db.query('select public.registry_club_movement_page_v1($1,100,100) data',[actualClub])).rows[0].data;assert(movementPage.count>=105);assert(movementPage.rows.length>0);assert(movementPage.rows.every(r=>!('notes' in r)));
 const clubLater=(await db.query('select public.registry_club_profile_v1($1,100) data',[actualClub])).rows[0].data;assert.deepEqual(clubLater.records.career,clubProfile.records.career);assert.equal(clubLater.records.competitions.length,0);assert.equal(clubLater.divisions.length,0);assert.equal(clubLater.divisionCount,clubProfile.divisionCount);
 const coachLater=(await db.query('select public.registry_coach_profile_v1($1,100) data',[clubProfile.coach.id])).rows[0].data;assert.deepEqual(coachLater.records.career,coachProfile.records.career);assert.equal(coachLater.appointments.length,0);assert.equal(coachLater.appointmentCount,coachProfile.appointmentCount);
 assert.equal((await db.query('select public.registry_competition_profile_v1($1) data',[jan])).rows[0].data.season.results.length,50);
 console.log(JSON.stringify({phase6c:'passed',projectionOwners:projectionAcl.length,nonLoginReadOnlyOwner:true,privateMembershipGate:true,authSchemaIndependent:true,restrictedCredentialColumns:true,privateSeasonRls:true,policyFieldContract:true,historyPagination:true,clubCoachCareerTotalsPreserved:true,liveWrites:0}));
 await db.exec('reset role');
 await db.exec('set role authenticated');await assert.rejects(db.query('select public.season_transition_read_v1($1,$2)',[actor,crypto.randomUUID()]),/permission denied/);
 await assert.rejects(db.query('select public.world_competition_work_v1()'),/permission denied/);
 console.log(JSON.stringify({status:'passed',actualMigrations:migrations.length,privateAccessDenied:true,canonicalWrites:'isolated gated founding and quarterly registration',approvedExhibition:'simulated, accepted, completed, duplicate-safe',automaticRegistration:true,runnerActivation:true,regularMatchAccepted:true,interleavedLeaseRecovery:true,lostReplyRegistrationActivationExhibition:true,actualClosureFinalizationSuccessor:true,syntheticRemainingMatchEvidence:true,independentExhibitionDuringHold:true,dispatcherStubAndThrottle:true,viewerDirectoryProfileStats:true,viewerClubCoachProfiles:true,viewerCompetitionReference:true,actualConcurrentSessions:Boolean(localUrl),liveWrites:0}));
}finally{await db.close();}
