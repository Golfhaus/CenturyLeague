import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {remoteV2Execution} from '../../supabase/functions/manage-matches/v2/execution.ts';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {calculateDisciplineTariff,WARNING_REASON} from '../../supabase/functions/manage-matches/discipline-tariff.ts';
import {runRegularSeason} from '../../supabase/functions/manage-matches/regular-v2-worker.ts';
import {createRunnerHandler} from '../../supabase/functions/run-regular-season/handler.ts';
import {handleOfficialAction} from '../../supabase/functions/manage-matches/official-service.ts';
import {prepareOfficialWeather} from '../../supabase/functions/manage-matches/v2/official.ts';
import {simulateVersioned,V2_SOURCE} from '../../supabase/functions/manage-matches/v2/dispatch.ts';
import {COMPETITIVE_SOURCE_SHA256,APPROVED_RECOVERY_POLICY} from '../../supabase/functions/manage-matches/simulation/competitive/index.ts';
import {generatePlayerBatch} from '../../supabase/functions/generate-players/simulation/batch.ts';
import {makeupPreview} from '../../apps/player-registry/src/lib/makeup-preview.ts';
import {buildPlan} from '../../supabase/functions/manage-matches/season-format.ts';
import {identity,load} from '../halftime-boundary/tools.mjs';
import {qualifyStudyRuntime} from '../v2/runtime.mjs';
assert.equal(identity().sourceSHA256,V2_SOURCE);const runtime=qualifyStudyRuntime();const engine=await load();
const disciplineStress=process.argv.includes('--discipline-stress');
let seq=0;const db=new PGlite({extensions:{pgcrypto}}),id=()=>('00000000-0000-4000-8000-'+String(++seq).padStart(12,'0')),actor={id:id(),role:'commissioner'},viewer={id:id(),role:'viewer'},planId=id(),old=id(),stream=id(),season=id(),hash='a'.repeat(64);let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},fail=async(fn,re)=>{await assert.rejects(fn,re);checks++;};
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema public,auth,extensions to service_role;grant usage on schema auth to authenticated;");
 const migrations=(await fs.readdir('supabase/migrations')).filter(x=>x.startsWith('000')||x.startsWith('001')||x.startsWith('20261101')||x.startsWith('20261102')||x.startsWith('20261103111414')||x.startsWith('20261103131011')||x.startsWith('20261103134708')||x.startsWith('20261126')||x.startsWith('20261127010000')||x.startsWith('20261127180000')||x.startsWith('20261128100000')||x.startsWith('20261128120000')||x.startsWith('20261128230000')||x.startsWith('20261128234500')||x.startsWith('20261128235000')||x.startsWith('20261129010000')||x.startsWith('20261129020000')||x.startsWith('20261129030000')||x.startsWith('20261129040000')||x.startsWith('20261129041000')||x.startsWith('20261129190000')).sort();
 for(const name of migrations)await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));
 const dedup=process.argv.includes('--official-references');
 if(dedup){
  for(const name of (await fs.readdir('supabase/migrations')).filter(x=>x.startsWith('2026120')||x.startsWith('20261210')||x.startsWith('20261212')).sort())
   // Retain this fixture's historical Inbox assertions. The lifecycle suite
   // exercises the December notice upgrade with the same migration.
   if(!name.startsWith('20261207100000'))await db.exec('begin;'+await fs.readFile('supabase/migrations/'+name,'utf8')+'commit;');
 }
 // Seed compact hours before the new migration so the actual backfill is exercised.
 await db.exec(`insert into private.v2_weather_sources_v1 values (1,'Controlled','`+hash+`');
  insert into private.v2_weather_hours_v1
  select v.venue_id,v.version,(date '2024-01-01'+(week-1)*7+make_time(hr,0,0)) at time zone v.time_zone,
   decode(repeat('ab',32),'hex'),1,5,78,1.2,20,31,
   case when week=1 then case hr when 12 then 350 else 10 end else case hr when 12 then 170 else 190 end end
  from public.venue_versions v cross join generate_series(1,53) week cross join generate_series(12,13) hr;`);
 await db.exec(await fs.readFile('supabase/migrations/20261214010000_weekly_venue_weather_fallback_v1.sql','utf8'));
 await db.exec(await fs.readFile('supabase/migrations/20261220013000_regular_v2_readiness.sql','utf8'));
 const fixtureScopeMigration='supabase/migrations/20261223022533_regular_v2_fixture_scope.sql';
 const originalRunnerRead=(await db.query("select pg_get_functiondef('public.regular_v2_rpc_v1(text,uuid,uuid,text,jsonb)'::regprocedure) def")).rows[0].def;
 const originalCompetitionRead=(await db.query("select pg_get_functiondef('public.read_official_competition_v1(uuid,uuid)'::regprocedure) def")).rows[0].def;
 await db.exec(await fs.readFile(fixtureScopeMigration,'utf8'));
 for(const role of ['anon','authenticated'])eq((await db.query("select has_function_privilege($1,'private.read_regular_v2_fixture_v1(uuid,uuid,uuid)','execute') allowed",[role])).rows[0].allowed,false);
 eq((await db.query("select has_function_privilege('service_role','private.read_regular_v2_fixture_v1(uuid,uuid,uuid)','execute') allowed")).rows[0].allowed,true);
 eq((await db.query("select pg_get_functiondef('public.read_official_competition_v1(uuid,uuid)'::regprocedure) def")).rows[0].def,originalCompetitionRead);
 await db.exec('begin');
 await db.exec(await fs.readFile('scripts/rollback/regular-v2-fixture-scope.sql','utf8'));
 eq((await db.query("select pg_get_functiondef('public.regular_v2_rpc_v1(text,uuid,uuid,text,jsonb)'::regprocedure) def")).rows[0].def,originalRunnerRead);
 eq((await db.query("select to_regprocedure('private.read_regular_v2_fixture_v1(uuid,uuid,uuid)') name")).rows[0].name,null);
 await db.exec('rollback');

 eq((await db.query('select count(*)::int n from private.v2_weather_weekly_profiles_v1')).rows[0].n,954);
 eq((await db.query("select distinct (raw->>'windFromDegrees')::float8 direction from private.v2_weather_weekly_profiles_v1 where venue_week=1")).rows,[{direction:0}]);
 eq((await db.query("select private.v2_weather_week_v1('2026-12-31') w")).rows[0].w,53);
 eq((await db.query("select private.v2_weather_week_v1('2024-03-01')=private.v2_weather_week_v1('2025-03-01') same")).rows[0].same,true);
 eq((await db.query('select enabled from private.v2_weather_weekly_release_v1')).rows[0].enabled,false);

 await db.exec('grant select,insert,update,delete on all tables in schema public to service_role');
 await db.query("insert into auth.users values($1),($2)",[actor.id,viewer.id]);await db.query("insert into app_users(user_id,role) values($1,'commissioner'),($2,'viewer')",[actor.id,viewer.id]);
 // Past-dated synthetic December to exercise the actual kickoff clock. Predecessor evidence is controlled, not real tournament data.
 await db.query("insert into seasons(id,season_number,season_year,season_month,starts_on,ends_on,label,status,competition_category) values($1,99,2025,12,'2025-12-01','2025-12-31','Isolated December','setup','men')",[season]);
 const catalog=JSON.parse(await fs.readFile('docs/venues/founding-venues-v1.json','utf8')),policy=JSON.parse(await fs.readFile('docs/season-management/century-league-v1.json','utf8'));
 const batch=generatePlayerBatch({seed:'official-v2-qualification',count:630,competitionCategory:'men',seasonStart:'2025-12-01',entryType:'founding_pool',entryClassLabel:'Synthetic rehearsal'});
 const teams=[],tactics=Object.fromEntries(['tempo','physicality','defensive_posture','pressure','transition_emphasis','width','aerial_emphasis','ball_risk','running_movement_emphasis','defensive_aggression'].map(k=>[k,disciplineStress&&k==='defensive_aggression'?5:3]));
 for(let i=0;i<18;i++){const teamId=id(),coachId=id(),name=catalog.venues[i].club,coachName='Coach '+i;
 await db.query("insert into teams(id,name,competition_category) values($1,$2,'men')",[teamId,name]);await db.query('insert into coaches(id,team_id,source_coach_id,name,tactical_sliders,profile) values($1,$2,$3,$4,$5,$6)',[coachId,teamId,coachId,coachName,JSON.stringify(tactics),JSON.stringify({name:coachName,coach_id:coachId,tactical_sliders:tactics})]);
 teams.push({id:teamId,name,coachId,coach:{name:coachName,tactics},players:batch.players.slice(i*35,(i+1)*35).map(p=>({id:id(),name:p.firstName+' '+p.lastName,ratings:disciplineStress?{...p.ratings,discipline:5}:p.ratings}))});}
 let offset=0;const membership=Object.fromEntries(policy.stages.map(s=>[s.id,teams.slice(offset,offset+=s.size).map(t=>t.id)]));
 const partial=await buildPlan({id:planId,leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2025-12',timeZone:'America/New_York',policy,membership,openingTuesday:'2025-12-09'});
 const plan={...partial,engineTarget:{sourceSHA256:V2_SOURCE},slots:partial.slots.map(s=>{const v=catalog.venues[teams.findIndex(t=>t.id===s.homeTeamId)];return {...s,venue:{id:v.id,version:v.version,name:v.name,latitude:v.latitude,longitude:v.longitude,timeZone:v.timeZone,pitchBearingDegrees:v.pitchBearingDegrees}};})};
 const source={kind:'inaugural',id:old,category:'men',complete:true};
 await db.exec("create or replace function public.season_opening_source_v1(p_actor uuid,p_kind text,p_source uuid) returns jsonb language sql as $$ select jsonb_build_object('kind','inaugural','id',p_source,'category','men','complete',true) $$");
 await db.query("insert into private.season_management_plans(id,league_key,player_pool_key,category,season_month,policy_id,policy_version,plan,opening_source,created_by) values($1,'century-league-men','century-men','men','2025-12','century-league-divisional',1,$2,$3,$4)",[planId,JSON.stringify(plan),JSON.stringify(source),actor.id]);
 await db.query("insert into private.season_transition_rehearsals values($1,'{}','{}',$2,now())",[planId,actor.id]);await db.query("insert into private.season_transition_registrations values($1,$2,'{}',$3,now())",[planId,season,actor.id]);
 for(const t of teams)await db.query('insert into team_season_rosters(season_id,team_id,coach_id,transition_plan_id,match_team) values($1,$2,$3,$4,$5)',[season,t.id,t.coachId,planId,JSON.stringify({id:t.id,name:t.name,coach:t.coach,players:t.players})]);
 await db.query("insert into private.competition_operation_streams_candidate(id,purpose,category,policy,created_by) values($1,'official','men',$2,$3)",[stream,JSON.stringify(APPROVED_RECOVERY_POLICY),actor.id]);
 await db.query("update private.official_release_gates set policy_approved=true,format_approved=true,activation_enabled=true,policy=$1,stream_id=$2 where category='men'",[JSON.stringify(APPROVED_RECOVERY_POLICY),stream]);
 const adapter={rpc:async(name,args)=>{try{const keys=Object.keys(args),v=keys.map(k=>typeof args[k]==='object'?JSON.stringify(args[k]):args[k]);return {data:(await db.query('select public.'+name+'('+keys.map((k,i)=>k+'=> $'+(i+1)).join(',')+') data',v)).rows[0].data,error:null};}catch(e){return {data:null,error:{message:e.message,code:e.code}};}}};
 let compute,remoteCalls=0;
 if(process.env.CENTURY_NODE_WORKER_BUNDLE){const endpoint='https://qualification.compute.test.us-east-2.aws.neon.tech/',secret='b'.repeat(64);process.env.CENTURY_COMPUTE_TOKEN_SHA256=createHash('sha256').update('Bearer '+secret).digest('hex');const handler=(await import(pathToFileURL(path.resolve(process.env.CENTURY_NODE_WORKER_BUNDLE,'index.mjs')).href)).default;compute=remoteV2Execution(endpoint,secret,async(url,options)=>{remoteCalls++;return handler.fetch(new Request(url,options));});}
 const runScheduled=(db,token,opts={})=>runRegularSeason(db,token,{...opts,compute});
 if(process.env.CENTURY_HOSTED_COMPUTE_URL){const endpoint=process.env.CENTURY_HOSTED_COMPUTE_URL,secret=(await fs.readFile(process.env.CENTURY_HOSTED_COMPUTE_TOKEN_FILE,'utf8')).trim();compute=remoteV2Execution(endpoint,secret,async(url,options)=>{remoteCalls++;const start=performance.now(),response=await fetch(url,options);console.log(JSON.stringify({computeInvocation:remoteCalls,status:response.status,requestBytes:Buffer.byteLength(options.body),responseBytes:Buffer.byteLength(await response.clone().text()),elapsedMs:Math.round(performance.now()-start)}));return response;});}
 const act=(action,more={})=>handleOfficialAction(adapter,actor,{action,competitionId:planId,...more},compute);
 // Independent TS/SQL tariff parity on controlled cases (not fabricated official results).
 const f=(i,flags=[],eligible=true,voided=false)=>{const id='synthetic-'+i,events=flags.map((serious,j)=>({id:j+1,type:'foul',playerId:'p1',data:{serious,shortHanded:serious||j===1}}));return {source:{id,sequence:i*10,matchDate:'2025-12-'+String(i).padStart(2,'0'),voidedBy:voided?'void':null,availability:{players:[{playerId:'p1',eligible}]},discipline:flags.some(Boolean)||flags.length>=3?[{id:id+':case',playerId:'p1',eventIds:events.map(x=>x.id),reason:flags.some(Boolean)?'serious_foul_review':'repeated_fouls_review'}]:[]},events};};
 const hist=(x,matches,reason)=>({caseId:x.source.discipline[0].id,sourceResultId:x.source.id,playerId:'p1',matches,sequence:x.source.sequence+1,reason});
 const warning=f(1,[false,false,false]),oldserious=f(1,[true]),serious=f(2,[true]),repeat=f(2,[false,false,false]);
 const parity=async(current,previous=[],decisions=[])=>{const active=[...previous.map(x=>x.source),current.source],actual=(await db.query('select private.calculate_v2_discipline_tariff_v1($1,$2,$3,$4) data',[current.source,current.events,active,decisions].map(JSON.stringify))).rows[0].data;eq(actual,calculateDisciplineTariff(current.source,current.events,active,decisions));};
 for(const flag of [[false],[false,false,false],[true],[true,true],[true,false,false],[false,false,false,false,false]])await parity(f(2,flag));
 await parity(repeat,[warning],[hist(warning,0,WARNING_REASON)]);await parity(serious,[warning],[hist(warning,0,WARNING_REASON)]);await parity(serious,[oldserious],[hist(oldserious,1,'prior ban')]);await parity(serious,[oldserious],[]);await parity(serious,[oldserious],[hist(oldserious,0,'dismissed')]);
 await parity(f(8,[true]),[oldserious,...Array.from({length:6},(_,j)=>f(j+2))],[hist(oldserious,1,'prior ban')]);await parity(f(8,[true]),[oldserious,...Array.from({length:6},(_,j)=>f(j+2,[],false))],[hist(oldserious,1,'prior ban')]);await parity(serious,[f(1,[true],true,true)],[hist(oldserious,1,'prior ban')]);
 await parity({...serious,source:{...serious.source,replaces:'previous-result'}});await parity(serious,[],[hist(serious,1,'already settled')]);
 await fail(()=>db.query('select private.calculate_v2_discipline_tariff_v1($1,$2,$3,$4)',[serious.source,[],[serious.source],[]].map(JSON.stringify)),/incident evidence/);

 await db.exec('set role service_role');await fail(()=>act('official-v2-register',{planId}),/not enabled/);await db.exec("reset role;update private.official_v2_release set enabled=true,discipline_enabled=true where pool_key='century-men';set role service_role");
 eq((await act('official-v2-register',{planId})).added,true);eq((await act('official-v2-register',{planId})).added,false);
 let detail=await act('official-detail');eq(detail.fixtures.length,50);eq(detail.disciplinePolicy,'century-discipline-v2-interim-v1');eq(detail.status,'draft');eq((await act('official-v2-advance')).status,'pending');eq((await act('official-activate',{expectedRevision:0})).added,true);
 const token='a'.repeat(64),vaultId=id(),firstTime=plan.slots.map(s=>s.startsAt).sort()[0],first=plan.slots.filter(s=>s.startsAt===firstTime).sort((a,b)=>a.id.localeCompare(b.id));
 const at=(offset)=>new Date(Date.parse(firstTime)+offset*60000).toISOString();
 const rpc=async(name,args)=>{const r=await adapter.rpc(name,args);if(r.error)throw Error(r.error.message);return r.data;};
 const clock=async time=>{await db.exec('reset role');await db.exec("create or replace function private.regular_v2_now_v1() returns timestamptz language sql stable security invoker set search_path='' as $$ select '"+time+"'::timestamptz $$");await db.exec('set role service_role');};
 const claim=()=>rpc('claim_regular_v2_v1',{p_token:token});
 const fenced=(c,name,args)=>rpc('regular_v2_rpc_v1',{p_token:token,p_job:c.jobId,p_lease:c.leaseId,p_rpc:name,p_args:{p_actor:actor.id,...args}});
 const finish=(c,outcome,code='test')=>rpc('finish_regular_v2_v1',{p_token:token,p_job:c.jobId,p_lease:c.leaseId,p_outcome:outcome,p_code:code});
 const status=()=>act('official-regular-runner-status');
 eq(await status(),[]);await fail(()=>claim(),/Runner authentication/);
 await db.exec('reset role');
 await db.query("insert into private.regular_v2_control(plan_id,pool_key,actor_id,stream_id,token_sha256,vault_secret_id,endpoint_url) values($1,'century-men',$2,$3,encode(sha256(convert_to($4,'UTF8')),'hex'),$5,'https://test.supabase.co/functions/v1/run-regular-season')",[planId,actor.id,stream,token,vaultId]);
 // Fixed real fixtures and controlled historical vectors; no live network calls.
 const raw={temperatureC:5,relativeHumidity:78,rainMmPerHour:1.2,windKmh:20,gustKmh:31,windFromDegrees:180};
 const archiveSeen=new Set();
 for(const slot of plan.slots){const validAt=new Date(Date.parse(slot.startsAt)-365*86400000).toISOString(),key=slot.venue.id+validAt;if(archiveSeen.has(key))continue;archiveSeen.add(key);
 const record={id:'test:'+key,venueId:slot.venue.id,venueVersion:slot.venue.version,source:'Controlled historical weather',validAt,raw};await db.query('insert into private.official_v2_weather_archive values($1,$2,$3,$4)',[record.venueId,record.venueVersion,validAt,JSON.stringify(record)]);}
 await db.exec('set role service_role');eq((await claim()).status,'paused');
 await db.exec('reset role;update private.regular_v2_control set enabled=true where plan_id=(select plan_id from private.regular_v2_control);set role service_role');
 await clock(at(-31));eq((await claim()).status,'idle');eq((await status())[0].jobs.length,100);eq((await status())[0].jobs.filter(j=>j.phase==='weather').length,50);
 // Deterministic readiness fault injection, in one rollback-only isolated transaction.
 // Synthetic event rows test the journal projection without changing engine seeds or playing a fixture.
 await db.exec('reset role;begin;alter table private.competition_operation_events_candidate disable trigger user;set role service_role');
 const readinessFixture=first[0].id,unrelatedFixture=first[1].id;
 const ready=async(f=readinessFixture)=>(await db.query('select private.regular_v2_preflight_v1($1) result',[f])).rows[0].result;
 const journal=async(f=readinessFixture)=>(await db.query('select private.regular_v2_journal_readiness_v1($1) result',[f])).rows[0].result;
 const preflightNotices=async()=> (await act('official-commissioner-inbox')).filter(n=>n.id.startsWith('preflight:'));
 const roster=teams.find(t=>t.id===first[0].homeTeamId).players, otherRoster=teams.find(t=>t.id===first[1].homeTeamId).players;
 const [p1,p2]=roster, sourceId=id(), case1=sourceId+':discipline:'+p1.id, case2=sourceId+':discipline:'+p2.id;
 let rr=1000;
 const inject=async(operation,accepted=null)=>{
  const eid=accepted?.id??id(),revision=++rr;
  await db.query('insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256) values($1,$2,$3,$4,$5,$6,$6)',
   [stream,eid,revision,actor.id,JSON.stringify({id:eid,revision,actor:actor.id,operation,...(accepted?{accepted:{...accepted,sequence:revision}}:{})}),hash]);
  return eid;
 };
 const makeAccepted=(id,playerIds,discipline=[],injuries=[])=>({id,fixtureId:id,competitionId:old,matchDate:'2025-12-01',playerIds,discipline,injuries,suspensionService:[],voidedBy:null,replaces:null});
 await inject({type:'accept'},makeAccepted(sourceId,[p1.id,p2.id],[{id:case1,playerId:p1.id,reason:'serious_foul_review'},{id:case2,playerId:p2.id,reason:'serious_foul_review'}]));
 eq((await journal()).cases.map(x=>x.id).sort(),[case1,case2].sort());eq((await journal(unrelatedFixture)).cases,[]);
 eq((await preflightNotices()).length,0);
 await clock(at(-30));
 const readinessWarning=(await preflightNotices()).find(n=>n.detail.fixtureId===readinessFixture);
 assert(readinessWarning);eq(readinessWarning.urgency,'urgent');eq(readinessWarning.detail.cases.length,2);
 eq((await preflightNotices()).some(n=>n.detail.fixtureId===unrelatedFixture),false);
 await db.exec('savepoint missing_job;reset role');
 await db.query("delete from private.regular_v2_jobs where fixture_id=$1 and phase='weather'",[unrelatedFixture]);
 await db.exec('set role service_role');
 assert((await preflightNotices()).some(n=>n.detail.fixtureId===unrelatedFixture&&n.detail.status.includes('Scheduled runner job missing')));
 await db.exec('rollback to missing_job');
 eq((await preflightNotices()).find(n=>n.detail.fixtureId===readinessFixture).id,readinessWarning.id);
 // Pin normal archived weather; preflight must neither block this phase nor stage a match.
 await prepareOfficialWeather(adapter,actor,readinessFixture,{clock:()=>at(-30),fetcher:async()=>{throw Error('Controlled forecast unavailable');}});
 const weatherHash=(await db.query('select sha256 from private.official_v2_weather_pins where fixture_id=$1',[readinessFixture])).rows[0].sha256;
 const retained=(await db.query("select id,command_id,attempts from private.regular_v2_jobs where fixture_id=$1 and phase='match'",[readinessFixture])).rows[0];
 await clock(at(0));
 await db.query("update private.regular_v2_jobs set status='running',attempts=1 where id=$1",[retained.id]);
 await db.query("update private.regular_v2_jobs set status='blocked',last_code='commissioner_review' where id=$1",[retained.id]);
 eq((await db.query("select detail->'cases' cases from private.regular_v2_audit where job_id=$1 and action='discipline-blocked'",[retained.id])).rows[0].cases.length,2);
 const recover=()=>db.query('select private.regular_v2_requeue_discipline_v1($1)',[planId]);
 const savedStatus=async()=>(await db.query('select status,last_code,command_id,attempts from private.regular_v2_jobs where id=$1',[retained.id])).rows[0];
 await recover();eq((await savedStatus()).status,'blocked');
 // Unrelated adjudication and partial clearance do not requeue.
 await inject({type:'discipline',caseId:'other-case',matches:1});
 await inject({type:'discipline',caseId:case1,matches:1});
 await recover();eq((await savedStatus()).status,'blocked');eq((await journal()).cases.map(x=>x.id),[case2]);
 await inject({type:'discipline',caseId:case2,matches:0});
 eq((await journal()).cases,[]);eq((await journal()).eligibleCounts,[34,35]);
 // A separate pause/emergency wins even after all recorded discipline decisions exist.
 await db.query('update private.regular_v2_control set paused=true where plan_id=$1',[planId]);
 assert((await ready()).blockers.includes('Match runner disabled or paused'));await recover();eq((await savedStatus()).status,'blocked');
 await db.query('update private.regular_v2_control set paused=false where plan_id=$1',[planId]);
 await db.exec('savepoint separate_emergency');
 await db.query('insert into private.regular_emergency_events_v1(plan_id,root_fixture_id,actor_id,held,evidence) values($1,$2,$3,true,$4)',[planId,readinessFixture,actor.id,'Controlled test emergency declaration']);
 assert((await ready()).blockers.includes('Declared emergency hold'));await recover();eq((await savedStatus()).status,'blocked');
 await db.exec('rollback to separate_emergency');
 // A correction review independent of discipline also prevents recovery.
 await db.exec('savepoint separate_review');
 const corrected=id(), affected=id();
 await inject({type:'accept'},makeAccepted(corrected,[p1.id]));
 await inject({type:'accept'},makeAccepted(affected,[p1.id]));
 await inject({type:'correct',resultId:corrected,kind:'technical'});
 assert((await ready()).blockers.includes('Affected match correction review required'));await recover();eq((await savedStatus()).status,'blocked');
 await db.exec('rollback to separate_review');
 // Too few eligible players and unknown/failed weather are separately visible.
 await db.exec('savepoint separate_injury');
 await inject({type:'accept'},makeAccepted(id(),roster.map(p=>p.id),[],roster.slice(0,23).map(p=>({id:'injury:'+p.id,playerId:p.id,startsOn:'2025-12-01',recoveredOn:'2025-12-31'}))));
 assert((await ready()).blockers.includes('Fewer than 15 eligible players on a participating team'));await recover();eq((await savedStatus()).status,'blocked');
 await db.exec('rollback to separate_injury');
 eq((await ready()).blockers,[]);
 await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);
 eq(await savedStatus(),{status:'queued',last_code:'discipline_cleared',command_id:retained.command_id,attempts:1});
 eq((await db.query('select sha256 from private.official_v2_weather_pins where fixture_id=$1',[readinessFixture])).rows[0].sha256,weatherHash);
 eq((await preflightNotices()).some(n=>n.detail.fixtureId===readinessFixture),false);
 await recover();eq((await db.query("select count(*)::int n from private.regular_v2_audit where job_id=$1 and action='discipline-auto-requeue'",[retained.id])).rows[0].n,1);
 // Generic non-discipline and unrelated fatal failure never receive automatic retries.
 const otherJob=(await db.query("select id from private.regular_v2_jobs where fixture_id=$1 and phase='match'",[unrelatedFixture])).rows[0].id;
 await db.query("update private.regular_v2_jobs set status='blocked',last_code='commissioner_review' where id=$1",[otherJob]);
 await recover();eq((await db.query('select status from private.regular_v2_jobs where id=$1',[otherJob])).rows[0].status,'blocked');
 await db.query("update private.regular_v2_jobs set status='failed',last_code='insufficient_eligible' where id=$1",[otherJob]);
 await recover();eq((await db.query('select status from private.regular_v2_jobs where id=$1',[otherJob])).rows[0].status,'failed');
 assert((await preflightNotices()).some(n=>n.detail.fixtureId===unrelatedFixture&&n.detail.status.includes('Weather preparation incomplete')));
 // No browser role receives private helper execution permission.
 for(const role of ['anon','authenticated'])eq((await db.query("select has_function_privilege($1,'private.regular_v2_preflight_v1(uuid)','execute') allowed",[role])).rows[0].allowed,false);
 await db.exec('reset role;rollback;set role service_role');await clock(at(-31));
 // Immediate reversal restores the exact original refresh and Inbox wrapper without removing jobs.
 await db.exec('reset role;begin');
 const originalJobs=(await db.query('select count(*)::int n from private.regular_v2_jobs')).rows[0].n;
 await db.exec(await fs.readFile('scripts/rollback/regular-v2-readiness.sql','utf8'));
 eq((await db.query("select to_regprocedure('private.regular_v2_preflight_v1(uuid)') name")).rows[0].name,null);
 eq((await db.query("select count(*)::int n from private.regular_v2_jobs")).rows[0].n,originalJobs);
 await db.exec('set role service_role');
 eq((await preflightNotices()).length,0);
 await db.exec('reset role;rollback;set role service_role');
 console.log(JSON.stringify({readinessFaultInjection:true,partialClearanceHeld:true,automaticRequeueOnce:true,preflightWindow:true,unrelatedAndIndependentBlockersHeld:true}));
 const holdFixture=first[1].id, holdJob=(await status())[0].jobs.find(j=>j.fixtureId===holdFixture&&j.phase==='match');const hold=held=>act('official-regular-emergency-hold',{planId,fixtureId:holdFixture,held,evidence:'Fictional test authority declaration or explicit clearance, source example.'});eq((await hold(true)).held,true);eq((await hold(true)).added,false);const inbox=()=>act('official-commissioner-inbox');eq((await db.query("select provolatile from pg_proc where oid='public.commissioner_inbox_v1(uuid)'::regprocedure")).rows[0].provolatile,'v');const heldNotice=(await inbox()).find(n=>n.kind==='emergency');eq(heldNotice.urgency,'urgent');eq((await inbox()).filter(n=>n.kind==='emergency').length,1);eq((await act('official-commissioner-ack',{noticeId:heldNotice.id})).added,true);eq((await act('official-commissioner-ack',{noticeId:heldNotice.id})).added,false);eq((await inbox()).some(n=>n.id===heldNotice.id),false);eq((await status())[0].jobs.filter(j=>j.fixtureId===holdFixture).map(j=>j.status),['blocked','blocked']);await fail(()=>act('official-regular-runner-retry',{planId,jobId:holdJob.id,reason:'Should not override emergency'}),/Declared emergency/);eq((await hold(false)).held,false);eq((await status())[0].jobs.filter(j=>j.fixtureId===holdFixture).map(j=>j.status),['queued','queued']);await db.exec('begin');await db.query("update private.regular_v2_jobs set status='failed',last_code='insufficient_eligible' where id=$1",[holdJob.id]);const failedNotice=(await inbox()).find(n=>n.kind==='eligibility');eq(failedNotice.urgency,'urgent');eq((await inbox()).find(n=>n.kind==='eligibility').id,failedNotice.id);eq((await act('official-commissioner-ack',{noticeId:failedNotice.id})).added,true);await db.query("update private.regular_v2_jobs set max_attempts=max_attempts+3 where id=$1",[holdJob.id]);assert.notEqual((await inbox()).find(n=>n.kind==='eligibility').id,failedNotice.id);checks++;await db.exec('rollback');
 // Rollback-only hold fault injection: already-claimed job fencing and post-kickoff release denial.
 await db.exec('begin');await clock(at(-30));const heldLease=await claim();const holdActive=held=>act('official-regular-emergency-hold',{planId,fixtureId:heldLease.fixtureId,held,evidence:'Test declaration from fictional authority, location and source.'});eq((await holdActive(true)).held,true);await db.exec('savepoint held_fence');await fail(()=>fenced(heldLease,'v2_fixture_context_v1',{p_fixture:heldLease.fixtureId}),/lease expired/);await db.exec('rollback to held_fence');await db.exec('savepoint held_pin');await fail(()=>db.query("insert into private.official_v2_condition_pins(fixture_id,payload,sha256) values($1,'{}',encode(sha256(convert_to('{}','UTF8')),'hex'))",[heldLease.fixtureId]),/Declared emergency/);await db.exec('rollback to held_pin');await clock(at(0));await db.exec('savepoint held_clear');await fail(()=>holdActive(false),/Original kickoff passed/);await db.exec('rollback to held_clear');eq((await status())[0].jobs.find(j=>j.fixtureId===heldLease.fixtureId).emergencyHeld,true);await db.exec('rollback');await clock(at(-31));
 await clock(at(-30));const abandoned=await claim();eq(abandoned.phase,'weather');eq(abandoned.fixtureId,first[0].id);eq((await claim()).status,'busy');
 await fail(()=>fenced(abandoned,'v2_fixture_context_v1',{p_fixture:first[1].id}),/fixture scope/);
 await fail(()=>fenced(abandoned,'read_official_competition_v1',{p_id:planId}),/Weather job cannot/);
 await fail(()=>fenced(abandoned,'append_operation_candidate_v1',{p_stream_id:stream,p_event:{operation:{type:'discipline'}}}),/Weather job cannot/);
 await fail(()=>finish(abandoned,'prepared'),/No retained source/);
 // Stale worker is fenced after expiry; the same weather job is recovered without new identities.
 await clock(at(-26));const recovered=await claim();eq(recovered.jobId,abandoned.jobId);assert.notEqual(recovered.leaseId,abandoned.leaseId);checks++;
 await fail(()=>fenced(abandoned,'v2_fixture_context_v1',{p_fixture:abandoned.fixtureId}),/lease expired/);
 await finish(recovered,'retry');await clock(at(-24));
 // Forecast mock includes the exact UTC kickoff hour; simulated request remains in acquisition window.
 let calls=0;
 const weatherFetch=async()=>{calls++;return new Response(JSON.stringify({utc_offset_seconds:0,hourly_units:{temperature_2m:'°C',relative_humidity_2m:'%',rain:'mm',wind_speed_10m:'km/h',wind_gusts_10m:'km/h',wind_direction_10m:'°'},hourly:{time:[firstTime.slice(0,13)+':00'],temperature_2m:[5],relative_humidity_2m:[78],rain:[1.2],wind_speed_10m:[20],wind_gusts_10m:[31],wind_direction_10m:[180]}}));};
 const getCandidates=fixtureId=>rpc('v2_weather_candidates_v1',{p_actor:actor.id,p_fixture:fixtureId});
 assert.ok(Array.isArray(await getCandidates(first[0].id)));checks++;
 await db.exec('reset role;update private.v2_weather_weekly_release_v1 set enabled=true;set role service_role');
 const weekly=(await getCandidates(first.at(-1).id)).profile;
 eq(weekly.raw,raw);eq(weekly.sampleHours,2);
 const forecastOnly={rpc:async(name,args)=>{
  if(name==='regular_v2_rpc_v1'&&args.p_rpc==='v2_weather_candidates_v1')throw Error('Forecast must not load weather archives');
  return adapter.rpc(name,args);
 }};
 let lostWeather=false;
 const weatherLostAdapter={rpc:async(name,args)=>{const r=await forecastOnly.rpc(name,args);if(!lostWeather&&name==='regular_v2_rpc_v1'&&args.p_rpc==='v2_save_weather_v1'&&!r.error){lostWeather=true;throw Error('Controlled lost weather acknowledgement');}return r;}};
 for(let i=0;i<first.length;i++){const r=await runScheduled(i===0?weatherLostAdapter:i===first.length-1?adapter:forecastOnly,token,{clock:()=>at(-24),fetcher:i===first.length-1?async()=>{throw Error('Controlled provider outage');}:weatherFetch});eq(r.status,'prepared');eq(r.phase,'weather');}
 eq(lostWeather,true);eq(calls,first.length-1);eq((await claim()).status,'idle');
 eq((await db.query('select count(*)::int n from private.official_v2_weather_pins')).rows[0].n,first.length);
 eq((await db.query('select count(*)::int n from public.match_results')).rows[0].n,0);
 const condition=await act('official-v2-conditions',{fixtureId:first[0].id});eq(condition.weather.method,'forecast');
 const failedForecast=first.at(-1).id,fallback=await act('official-v2-conditions',{fixtureId:failedForecast});
 eq(fallback.weather.method,'weekly-average');eq(fallback.weather.fallbackCode,'forecast-unavailable');eq(fallback.weather.raw,raw);
 eq(await prepareOfficialWeather(forecastOnly,actor,failedForecast,{fetcher:()=>{throw Error('Must reuse retained fallback');}}),fallback.weather);
 const noticeId='weather-fallback:'+failedForecast;
 const notices=(await inbox()).filter(n=>n.kind==='weather-fallback');eq(notices.length,1);
 eq(notices[0].id,noticeId);eq(notices[0].urgency,'summary');eq(notices[0].detail.weatherReason,'forecast-unavailable');
 eq((await act('official-commissioner-ack',{noticeId})).added,true);
 eq((await inbox()).some(n=>n.id===noticeId),false);
 // Disable the switch inside an isolated transaction: the next unpinned fixture
 // must use the original archive; an already pinned weekly fixture stays intact.
 const nextSlot=plan.slots.filter(s=>s.startsAt>firstTime).sort((a,b)=>a.startsAt.localeCompare(b.startsAt))[0];
 await db.exec('begin;reset role;update private.v2_weather_weekly_release_v1 set enabled=false;set role service_role');
 eq(await prepareOfficialWeather(adapter,actor,failedForecast),fallback.weather);
 const restored=await prepareOfficialWeather(adapter,actor,nextSlot.id,{clock:()=>nextSlot.startsAt,fetcher:async()=>{throw Error('Controlled rollback outage');}});
 eq(restored.method,'historical');eq(restored.raw,raw);
 eq((await inbox()).some(n=>n.detail.fixtureId===nextSlot.id&&n.kind==='weather-fallback'),false);
 await db.exec('rollback');
 eq((await getCandidates(nextSlot.id)).policy,'venue-weekly-era5-v1');


 { // A real unplayed held fixture is superseded, with independently pinned new weather; rollback leaves baseline intact.
 await db.exec('begin');
 await clock(at(0));
 const makeupJobs=(await status())[0].jobs;
 const absolute='2025-12-09T19:00:00-05:00';
 eq((await db.query("select private.fixture_rest_ok_v2($1,$2) ok",[absolute,'2025-12-12T07:00:00-05:00'])).rows[0].ok,true);
 eq((await db.query("select private.fixture_rest_ok_v2($1,$2) ok",[absolute,'2025-12-12T06:59:59-05:00'])).rows[0].ok,false);
 eq((await db.query("select private.fixture_rest_ok_v2($1,$2) ok",['2027-03-12T19:00:00-05:00','2027-03-15T07:00:00-04:00'])).rows[0].ok,false);
 const testSlot={homeTeamId:plan.slots[0].homeTeamId,awayTeamId:plan.slots[0].awayTeamId,startsAt:plan.slots[0].startsAt};
 await db.exec('savepoint conflict_cross_comp');await fail(()=>db.query('select private.assert_external_fixture_rest_v2($1,$2)',[id(),JSON.stringify([testSlot])]),/another registered competition/);await db.exec('rollback to conflict_cross_comp');
 const invalidSlots=[testSlot,{...testSlot,startsAt:new Date(Date.parse(testSlot.startsAt)+59*3600000).toISOString()}];
 await db.exec('savepoint conflict_plan');await fail(()=>db.query('select private.assert_plan_fixture_rest_v2($1,$2)',[planId,JSON.stringify(invalidSlots)]),/60-hour/);await db.exec('rollback to conflict_plan');

 const makeupTarget=makeupJobs.filter(j=>j.phase==='match'&&first.some(f=>f.id===j.fixtureId)).map(j=>({job:j,options:makeupPreview(j,makeupJobs,'2025-12','2025-12-10').filter(x=>Date.parse(x)>Date.parse(firstTime)&&new Date(x).getUTCMinutes()===0)})).find(x=>x.options.length);
 assert.ok(makeupTarget,'a compatible December makeup date must exist');
 const original=makeupTarget.job.fixtureId,approved=makeupTarget.options[0],evidence='Fictional declaration ended; venue availability confirmed for the approved date.';
 const approve=(kickoffAt=approved)=>act('official-regular-makeup-register',{planId,fixtureId:original,kickoffAt,evidence});
 await db.exec('savepoint no_hold');await fail(()=>approve(),/hold required/);await db.exec('rollback to no_hold');
 eq((await act('official-regular-emergency-hold',{planId,fixtureId:original,held:true,evidence})).held,true);
 await db.exec('savepoint bad_date');await fail(()=>approve(firstTime),/later than/);await db.exec('rollback to bad_date');await db.exec('savepoint bad_month');await fail(()=>approve('2026-01-01T05:00:00.000Z'),/same season/);await db.exec('rollback to bad_month');
 const nextRelated=makeupJobs.find(j=>j.phase==='match'&&Date.parse(j.kickoffAt)>Date.parse(firstTime)&&[j.home,j.away].some(t=>[makeupTarget.job.home,makeupTarget.job.away].includes(t)));await db.exec('savepoint bad_sequence');await fail(()=>approve(nextRelated.kickoffAt),/match sequence|turnaround/);await db.exec('rollback to bad_sequence');
 const tooClose=new Date(Date.parse(nextRelated.kickoffAt)-59.99*3600000).toISOString();await db.exec('savepoint short_gap');await fail(()=>approve(tooClose),/60-hour|match sequence/);await db.exec('rollback to short_gap');
 const replacement=await approve();eq(replacement.added,true);eq((await approve()).added,false);const replacementId=replacement.fixtureId;
 const originalScoped=(await db.query('select private.read_regular_v2_fixture_v1($1,$2,$3) data',[actor.id,planId,original])).rows[0].data;
 eq(new Set(originalScoped.fixtures.map(f=>f.id)),new Set([original,replacementId]));

 eq((await status())[0].jobs.filter(j=>j.fixtureId===original).map(j=>j.status),['superseded','superseded']);
 eq((await status())[0].jobs.filter(j=>j.fixtureId===replacementId).map(j=>j.status),['queued','queued']);
 const before=await rpc('v2_fixture_context_v1',{p_actor:actor.id,p_fixture:replacementId});
 eq(before.rootId,original);eq(before.fixture.kickoffAt,approved);eq(before.inheritedWeather,null);eq(before.weather,null);
 eq((await db.query("select match_input->>'seed' seed from public.competition_fixtures where id in ($1,$2)",[original,replacementId])).rows.map(x=>x.seed),Array(2).fill(plan.slots.find(f=>f.id===original).seed));
 eq((await db.query("select count(*)::int n from private.official_v2_weather_pins where fixture_id=$1",[original])).rows[0].n,1);
 await db.exec('savepoint stale_hold');await fail(()=>act('official-regular-emergency-hold',{planId,fixtureId:original,held:true,evidence}),/Current official/);await db.exec('rollback to stale_hold');
 await clock(new Date(Date.parse(approved)-20*60000).toISOString());
 await prepareOfficialWeather(adapter,actor,replacementId,{clock:()=>new Date(Date.parse(approved)-20*60000).toISOString(),fetcher:async()=>{throw Error('Controlled makeup outage');}});
 const fresh=await act('official-v2-conditions',{fixtureId:replacementId});eq(fresh.weather.method,'weekly-average');eq(fresh.weather.raw,raw);
 eq(fresh.weather.fallbackFixtureId,replacementId);

 await clock(approved);
 const proposal=await act('official-simulate',{fixtureId:replacementId});const refreshed=await act('official-detail');
 await act('official-accept',{proposalId:proposal.id,commandId:id(),expectedRevision:refreshed.revision});
 const acceptedMakeup=(await db.query("select d.fixture_id, m.match_date::text date from public.official_result_dispositions d join private.official_fixture_metadata m on m.fixture_id=d.fixture_id where d.fixture_id=$1",[replacementId])).rows[0];eq(acceptedMakeup.fixture_id,replacementId);eq(acceptedMakeup.date,new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(approved)));
 // A future fixture sees the changed sporting kickoff rather than the obsolete original date.
 const afterHistory=(await db.query("select private.v2_history_v1($1,'2030-01-01'::timestamptz) history",[replacementId])).rows[0].history;
 eq(Date.parse(afterHistory.find(h=>h.fixtureId===replacementId).kickoffAt),Date.parse(approved));
 const acceptedDetail=await act('official-detail');const acceptedFixture=acceptedDetail.fixtures.find(f=>f.id===replacementId);
 await act('official-command',{commandId:id(),expectedRevision:acceptedDetail.revision,operation:{type:'correct',resultId:acceptedFixture.acceptedId,kind:'technical',reason:'Isolated makeup correction qualification'}});
 const correctedDetail=await act('official-detail'),correctedId=id();await act('official-replace',{fixtureId:replacementId,newFixtureId:correctedId,expectedRevision:correctedDetail.revision,reason:'Isolated makeup correction qualification'});
 const corrected=await rpc('v2_fixture_context_v1',{p_actor:actor.id,p_fixture:correctedId});eq(corrected.rootId,original);eq(corrected.fixture.kickoffAt,approved);eq(JSON.parse(corrected.inheritedWeather.payload).weather.raw,raw);
 await db.exec('reset role;update private.v2_weather_weekly_release_v1 set enabled=false;set role service_role');
 eq(await prepareOfficialWeather(adapter,actor,correctedId,{fetcher:()=>{throw Error('A correction must inherit weather');}}),fresh.weather);
 const makeupNotices=(await inbox()).filter(n=>n.kind==='weather-fallback'&&[replacementId,correctedId].includes(n.detail.fixtureId));
 eq(makeupNotices.map(n=>n.detail.fixtureId),[replacementId]);

 await db.exec('rollback');await clock(at(-24));
 }

 await clock(at(0));const kickoffClaim=await claim();eq(kickoffClaim.phase,'match');eq(kickoffClaim.fixtureId,first[0].id);
 await fail(()=>fenced(kickoffClaim,'append_operation_candidate_v1',{p_stream_id:stream,p_event:{operation:{type:'discipline'}}}),/cannot make commissioner decisions/);
 await fail(()=>fenced(kickoffClaim,'read_official_competition_v1',{p_id:old}),/competition scope/);
 const fullRead=await rpc('read_official_competition_v1',{p_actor:actor.id,p_id:planId});
 const scopedRead=await fenced(kickoffClaim,'read_official_competition_v1',{p_id:planId,p_fixture:first[1].id});
 eq(scopedRead,{...fullRead,fixtures:fullRead.fixtures.filter(f=>f.id===kickoffClaim.fixtureId||f.source_fixture_id===kickoffClaim.fixtureId)});
 eq(scopedRead.fixtures.length,1);
 assert(fullRead.fixtures.length>scopedRead.fixtures.length);checks++;
 // The scheduled lease, not an optional request field, controls the fixture scope.
 const fullDetail=await act('official-detail');
 const scopedAdapter={rpc:(name,args)=>adapter.rpc('regular_v2_rpc_v1',{p_token:token,p_job:kickoffClaim.jobId,p_lease:kickoffClaim.leaseId,p_rpc:name,p_args:args})};
 const scopedDetail=await handleOfficialAction(scopedAdapter,actor,{action:'official-detail',competitionId:planId});
 for(const key of ['status','eligibleCounts','blocked','proposalId','acceptedId','eligibilityChanged'])eq(scopedDetail.fixtures[0][key],fullDetail.fixtures.find(f=>f.id===kickoffClaim.fixtureId)[key]);
 eq(scopedDetail.revision,fullDetail.revision);
 console.log(JSON.stringify({fixtureScope:{fixtureCountBefore:fullRead.fixtures.length,fixtureCountAfter:scopedRead.fixtures.length,bytesBefore:Buffer.byteLength(JSON.stringify(fullRead)),bytesAfter:Buffer.byteLength(JSON.stringify(scopedRead))}}));

 await finish(kickoffClaim,'retry');await clock(at(2));
 // Simulate loss of the successful acceptance reply. The completed journal is authoritative.
 let lost=false;
 const lostAdapter={rpc:async(name,args)=>{const r=await adapter.rpc(name,args);if((!lost||disciplineStress)&&name==='regular_v2_rpc_v1'&&args.p_rpc==='append_operation_candidate_v1'&&args.p_args.p_event.operation.type==='accept'&&!r.error){lost=true;throw Error('Controlled transport failure after acceptance');}return r;}};
 const accepted=await runScheduled(lostAdapter,token);eq(accepted.status,'accepted');eq(lost,true);
 eq((await db.query('select count(*)::int n from public.match_results')).rows[0].n,1);
 if(dedup){
  await db.exec('reset role');
  await (await import('../../scripts/qualify-official-references.mjs')).roundTrip(db,planId);
  await db.exec('set role service_role');
 }
 let lostProposal=false;
 const proposalLostAdapter={rpc:async(name,args)=>{const r=await adapter.rpc(name,args);if(!lostProposal&&name==='regular_v2_rpc_v1'&&args.p_rpc==='stage_operations_proposal_candidate_v1'&&!r.error){lostProposal=true;throw Error('Controlled lost proposal acknowledgement');}return r;}};
 eq((await runScheduled(proposalLostAdapter,token)).status,'retry');eq(lostProposal,true);
 eq((await db.query('select count(*)::int n from public.match_proposals')).rows[0].n,2);
 eq((await db.query('select count(*)::int n from public.match_results')).rows[0].n,1);
 for(let i=2;i<first.length;i++)eq((await runScheduled(disciplineStress?lostAdapter:adapter,token)).status,'accepted');
 await clock(at(4));eq((await runScheduled(disciplineStress?lostAdapter:adapter,token)).status,'accepted');
 eq((await db.query('select count(*)::int n from public.match_proposals')).rows[0].n,first.length);
 eq((await claim()).status,'idle');eq((await db.query('select count(*)::int n from public.match_results')).rows[0].n,first.length);
 if(dedup){
  eq((await db.query("select count(*)::int n from public.match_proposals where result->>'storage'='official-reference-v1' and not result ? 'players'")).rows[0].n,first.length);
  const prior=(await db.query('select * from private.competition_operation_proposals_candidate limit 1')).rows[0];
  const saved=await act('official-proposal',{proposalId:prior.id});
  assert.equal(saved.sha256,prior.result_sha256);
  assert.deepEqual(saved.result,prior.result);
  await fail(()=>rpc('stage_operations_proposal_candidate_v1',{p_actor:actor.id,p_stream_id:stream,p_proposal_id:prior.id,p_result:{...prior.result,winner:1-prior.result.winner}}),/Conflicting saved proposal/);
 }
 const afterTariff=await act('official-detail');const tariffs=afterTariff.disciplineTariffs;
 const matchSummary=(await inbox()).find(n=>n.kind==='matchday');eq(matchSummary.detail.matches.length,first.length);eq(matchSummary.urgency,'summary');eq((await inbox()).find(n=>n.kind==='matchday').id,matchSummary.id);eq((await act('official-commissioner-ack',{noticeId:matchSummary.id})).added,true);eq((await inbox()).some(n=>n.id===matchSummary.id),false);
 console.log(JSON.stringify({tariffActualMatches:first.length,tariffs:tariffs.map(t=>({kind:t.kind,matches:t.matches}))}));
 eq(tariffs.filter(t=>t.kind!=='commissioner-review').every(t=>t.disposition?.matches===t.matches),true);
 eq(tariffs.filter(t=>t.kind==='commissioner-review').every(t=>afterTariff.incidents.some(c=>c.id===t.caseId)),true);
 eq((await db.query('select count(*)::int n from private.v2_discipline_tariff_receipts')).rows[0].n,tariffs.length);

 // Test next matchday with late preparation: fallback must not call the provider.
 const nextTime=plan.slots.map(s=>s.startsAt).filter(s=>s>firstTime).sort()[0],next=new Date(Date.parse(nextTime)+60000).toISOString();
 await clock(next);let lateFetches=0;const late=await runScheduled(adapter,token,{clock:()=>next,fetcher:()=>{lateFetches++;throw Error('Late forecast must not be called');}});eq(late.status,'prepared');eq(lateFetches,0);
 const lateJob=(await status())[0].jobs.find(j=>j.id===late.jobId);
 const lateWeather=(await act('official-v2-conditions',{fixtureId:lateJob.fixtureId})).weather;
 eq(lateWeather.method,'weekly-average');eq(lateWeather.fallbackCode,'preparation-missed');
 eq((await inbox()).find(n=>n.id==='weather-fallback:'+lateJob.fixtureId).detail.weatherReason,'preparation-missed');
 // Pause blocks lease operations, and explicit retry is required for blocked/failed work.
 const pausedClaim=await claim();eq(pausedClaim.status,'claimed');
 await act('official-regular-runner-control',{planId,paused:true,reason:'Isolated pause test'});
 await fail(()=>fenced(pausedClaim,'v2_fixture_context_v1',{p_fixture:pausedClaim.fixtureId}),/paused/);eq((await claim()).status,'paused');
 await act('official-regular-runner-control',{planId,paused:false,reason:'Isolated resume test'});
 await finish(pausedClaim,'blocked','commissioner_review');
 await act('official-regular-runner-retry',{planId,jobId:pausedClaim.jobId,reason:'Isolated retry test'});
 eq((await status())[0].jobs.find(j=>j.id===pausedClaim.jobId).status,'queued');
 // Real fixed-schedule branch coverage: look for a naturally arising serious foul in at most six later kickoff groups.
 // This is an isolated rollback-only workflow test, not a statistical study or changed seed.
 if(disciplineStress){
 await db.exec('reset role;begin;set role service_role');
 const laterTimes=[...new Set(plan.slots.map(s=>s.startsAt).filter(t=>t>firstTime))].sort().slice(0,6);
 let autoCase=afterTariff.disciplineTariffs.find(t=>t.kind==='automatic-suspension'&&t.disposition)??null,autoFixture=autoCase?afterTariff.fixtures.find(f=>f.acceptedId===autoCase.sourceResultId):null,losses=autoCase?1:0;
 const autoLost={rpc:async(name,args)=>{const r=await adapter.rpc(name,args);if(name==='regular_v2_rpc_v1'&&args.p_rpc==='append_operation_candidate_v1'&&args.p_args.p_event.operation.type==='accept'&&!r.error){losses++;throw Error('Controlled transport loss after atomic acceptance and tariff');}return r;}};
 for(const kickoff of laterTimes){
  if(autoCase)break;
  await clock(new Date(Date.parse(kickoff)+60000).toISOString());
  for(let attempts=0;attempts<30;attempts++){
   const result=await runScheduled(autoLost,token,{clock:()=>new Date(Date.parse(kickoff)+60000).toISOString(),fetcher:async()=>{throw Error('Use the weekly fallback');}});
   if(result.status==='idle'||result.status==='complete')break;
   console.log(JSON.stringify({testKickoff:kickoff,status:result.status,phase:result.phase,code:(await status())[0].jobs.find(j=>j.id===result.jobId)?.code}));
   if(result.status==='accepted'){
    const d=await act('official-detail'),j=(await status())[0].jobs.find(j=>j.id===result.jobId);
    const candidate=d.disciplineTariffs.find(t=>t.kind==='automatic-suspension'&&t.disposition&&t.sourceResultId===d.fixtures.find(f=>f.id===j.fixtureId)?.acceptedId);
    if(candidate){autoCase=candidate;autoFixture=d.fixtures.find(f=>f.id===j.fixtureId);break;}
   }
  }
  if(autoCase)break;
 }
 console.log(JSON.stringify({testCases:(await act('official-detail')).disciplineTariffs.map(t=>({kind:t.kind,matches:t.matches})),lostAcceptances:losses}));
 assert(autoCase&&autoFixture,'Fixed schedule did not produce automatic suspension coverage');assert(losses>0);checks++;
 eq(autoCase.disposition.matches,1);eq((await db.query('select count(*)::int n from private.v2_discipline_tariff_receipts where case_id=$1',[autoCase.caseId])).rows[0].n,1);
 let td=await act('official-detail');const future=td.fixtures.find(f=>!f.acceptedId&&f.matchDate>=autoFixture.matchDate&&f.availability.some(p=>p.playerId===autoCase.playerId));
 assert(future,'Expected another affected fixture');const av=future.availability.find(p=>p.playerId===autoCase.playerId);eq(av.eligible,false);assert(av.suspensionIds.includes(autoCase.decisionEventId));checks++;
 const receipt=await act('official-accept',{proposalId:autoFixture.proposalId,commandId:id(),expectedRevision:td.revision});eq(receipt.added,false);
 eq((await db.query('select count(*)::int n from private.v2_discipline_tariff_receipts where case_id=$1',[autoCase.caseId])).rows[0].n,1);
 // A genuine same-seed replacement is manual, and its unresolved referral blocks the player's next fixture.
 td=await act('official-detail');await act('official-command',{commandId:id(),expectedRevision:td.revision,operation:{type:'correct',resultId:autoFixture.acceptedId,kind:'technical',reason:'Isolated tariff correction qualification'}});
 td=await act('official-detail');eq(td.disciplineTariffs.some(t=>t.caseId===autoCase.caseId),false);eq(td.suspensions.some(s=>s.id===autoCase.decisionEventId),false);
 const replaceId=id();await act('official-replace',{fixtureId:autoFixture.id,newFixtureId:replaceId,expectedRevision:td.revision,reason:'Isolated same-seed tariff replacement'});
 await prepareOfficialWeather(adapter,actor,replaceId);
 const rp=await act('official-simulate',{fixtureId:replaceId});td=await act('official-detail');
 const retryArgs={proposalId:rp.id,commandId:id(),expectedRevision:td.revision};
 // Fault-injection: make receipt storage fail after result insert; acceptance must roll back altogether.
 await db.exec("reset role;create function private.test_tariff_receipt_failure() returns trigger language plpgsql as $$ begin raise exception 'Controlled receipt storage failure';end $$;create trigger test_tariff_failure before insert on private.v2_discipline_tariff_receipts for each row execute function private.test_tariff_receipt_failure();set role service_role;savepoint tariff_fault");
 await fail(()=>act('official-accept',retryArgs),/Controlled receipt storage failure/);
 await db.exec('rollback to savepoint tariff_fault;reset role;drop trigger test_tariff_failure on private.v2_discipline_tariff_receipts;drop function private.test_tariff_receipt_failure();set role service_role');
 eq((await db.query('select count(*)::int n from public.match_results where fixture_id=$1',[replaceId])).rows[0].n,0);
 eq((await act('official-detail')).revision,td.revision);
 eq((await act('official-accept',retryArgs)).added,true);
 td=await act('official-detail');const replacement=td.fixtures.find(f=>f.id===replaceId),manual=td.disciplineTariffs.find(t=>t.sourceResultId===replacement.acceptedId&&t.playerId===autoCase.playerId);
 assert(manual,'Expected unchanged replacement incident');eq(manual.kind,'commissioner-review');eq(manual.decisionEventId,null);assert(td.incidents.some(c=>c.id===manual.caseId));checks++;
 const blocked=td.fixtures.find(f=>f.id===future.id);eq(blocked.blocked,true);
 await fail(()=>act('official-simulate',{fixtureId:future.id}),/Resolve the affected incident|review required/);
 for(const incident of td.incidents.filter(c=>td.disciplineTariffs.some(t=>t.caseId===c.id&&t.sourceResultId===replacement.acceptedId))){const current=await act('official-detail');await act('official-command',{commandId:id(),expectedRevision:current.revision,operation:{type:'discipline',caseId:incident.id,matches:0,reason:'Isolated commissioner adjudication only'}});}
 td=await act('official-detail');eq(td.incidents.some(c=>c.id===manual.caseId),false);eq(td.fixtures.find(f=>f.id===future.id).blocked,false);
 console.log(JSON.stringify({realAutomaticSuspension:true,atomicLostAckRecovered:losses,voidedSanctionRemoved:true,replacementManualAndBlocked:true,commissionerResolutionUnblocked:true,receiptFailureAtomicRollback:true}));
 await db.exec('reset role;rollback;set role service_role');
 }

 // Dispatcher uses only fixed endpoint and stored credential, under its owner.
 await db.exec('reset role;create schema vault;create schema net;create table vault.decrypted_secrets(id uuid primary key,decrypted_secret text);create table net.test_dispatch(url text,body jsonb,headers jsonb);create function net.http_post(url text,headers jsonb,body jsonb,timeout_milliseconds int) returns bigint language plpgsql as $$ begin insert into net.test_dispatch values(url,body,headers);return 1;end $$;');
 await db.query('insert into vault.decrypted_secrets values($1,$2)',[vaultId,token]);
 await db.exec('select private.dispatch_regular_v2_v1()');eq((await db.query('select count(*)::int n from net.test_dispatch')).rows[0].n,1);
 await db.exec('select private.dispatch_regular_v2_v1()');eq((await db.query('select count(*)::int n from net.test_dispatch')).rows[0].n,1);
 // Regression for the November M37 failure mode: the only due job is running
 // with an expired lease. The clock, not a direct claim or another due job,
 // must initiate recovery. No actual outbound request or sporting write.
 await db.exec('begin;set role service_role');
 const sole=await claim();eq(sole.status,'claimed');
 await db.exec('reset role');
 const expiry=(await db.query('select lease_until::text as expiry from private.regular_v2_control where plan_id=$1',[planId])).rows[0].expiry;
 const expiredAt=new Date(Date.parse(expiry)+60000).toISOString();
 await db.query("update private.regular_v2_jobs set next_attempt_at=$1::timestamptz+interval '1 day' where plan_id=$2 and id<>$3 and status in ('queued','retry')",[expiredAt,planId,sole.jobId]);
 await clock(expiredAt);await db.exec('reset role');
 eq((await db.query("select count(*)::int n from private.regular_v2_jobs where plan_id=$1 and status in ('queued','retry') and due_at<=private.regular_v2_now_v1() and next_attempt_at<=private.regular_v2_now_v1()",[planId])).rows[0].n,0);
 await db.exec('select private.dispatch_regular_v2_v1()');eq((await db.query('select count(*)::int n from net.test_dispatch')).rows[0].n,2);
 await db.exec('set role service_role');const soleRecovered=await claim();eq(soleRecovered.status,'claimed');eq(soleRecovered.jobId,sole.jobId);eq(soleRecovered.commandId,sole.commandId);assert.notEqual(soleRecovered.leaseId,sole.leaseId);checks++;
 await db.exec('reset role;rollback;set role service_role');

 { // Background alerts: no real endpoints or external sends, actual SQL claims and wakeup sink.
 await db.exec('reset role;begin;grant usage on schema vault to service_role;grant select on vault.decrypted_secrets to service_role');
 const pushKey=id(),publicKey='A'.repeat(87),privateKey='B'.repeat(43);
 await db.query('insert into vault.decrypted_secrets values($1,$2)',[pushKey,privateKey]);
 await db.query("insert into private.commissioner_push_config_v1 values(true,true,$1,$2,'https://test.supabase.co/functions/v1/dispatch-commissioner-push')",[publicKey,pushKey]);
 await db.exec('set role service_role');
 const pushFixture=(await status())[0].jobs.find(j=>j.phase==='match'&&j.status==='queued').fixtureId, subscription={endpoint:'https://fcm.googleapis.com/fcm/send/fictional-test-only',keys:{p256dh:'D'.repeat(87),auth:'E'.repeat(22)}};
 await db.exec('savepoint bad_role');await fail(()=>rpc('commissioner_push_subscribe_v1',{p_actor:viewer.id,p_subscription:subscription}),/Commissioner access/);await db.exec('rollback to bad_role');
 eq((await act('official-commissioner-push-config')).publicKey,publicKey);
 await db.exec('savepoint bad_endpoint');await fail(()=>act('official-commissioner-push-subscribe',{subscription:{...subscription,endpoint:'https://example.com/test'}}),/Unsupported/);await db.exec('rollback to bad_endpoint');
 eq((await act('official-commissioner-push-subscribe',{subscription})).registered,true);eq((await act('official-commissioner-push-status',{endpoint:subscription.endpoint})).registered,true);
 await act('official-regular-emergency-hold',{planId,fixtureId:pushFixture,held:true,evidence:'Isolated test declaration for notification qualification'});
 await db.exec('reset role');assert.ok((await db.query("select count(*)::int n from net.test_dispatch where url like '%dispatch-commissioner-push'")).rows[0].n>0);checks++;await db.exec('set role service_role');
 const newTicket=async()=>{await db.exec('reset role');await db.exec('select private.wake_commissioner_push_v1()');const token=(await db.query("select headers->>'Authorization' bearer from net.test_dispatch where url like '%dispatch-commissioner-push' order by ctid desc limit 1")).rows[0].bearer.slice(7);await db.exec('set role service_role');return token;};
 const pushToken=await newTicket();const claimPush=(t)=>rpc('claim_commissioner_push_v1',{p_token:t});const jobs=(await claimPush(pushToken)).jobs,job=jobs.find(j=>j.noticeId.startsWith('emergency:'));assert.ok(job);checks++;await db.exec('savepoint ticket_repeat');await fail(()=>claimPush(pushToken),/authentication required/);await db.exec('rollback to ticket_repeat');
 const completePush=(outcome,leaseId=job.leaseId,t=pushToken)=>rpc('finish_commissioner_push_v1',{p_token:t,p_subscription:job.subscriptionId,p_notice:job.noticeId,p_lease:leaseId,p_outcome:outcome});
 eq((await completePush('sent',id())).recorded,false);eq((await completePush('retry')).recorded,true);
 await db.query("update private.commissioner_push_deliveries_v1 set next_attempt_at=now()-interval '1 minute' where subscription_id=$1 and notice_id=$2",[job.subscriptionId,job.noticeId]);
 const retryToken=await newTicket();assert.notEqual(pushToken,retryToken);checks++;const retry=(await claimPush(retryToken)).jobs.find(j=>j.noticeId===job.noticeId);assert.ok(retry);checks++;eq((await completePush('sent',retry.leaseId,retryToken)).recorded,true);eq((await completePush('sent',retry.leaseId,retryToken)).recorded,false);
 eq((await act('official-commissioner-push-test',{endpoint:subscription.endpoint})).queued,true);eq((await act('official-commissioner-push-test',{endpoint:subscription.endpoint})).queued,false);const testTicket=await newTicket(),testJobs=(await claimPush(testTicket)).jobs;eq(testJobs.filter(j=>j.noticeId.startsWith('push-test:')).length,1);eq((await act('official-commissioner-push-unsubscribe',{endpoint:subscription.endpoint})).registered,false);eq((await act('official-commissioner-push-status',{endpoint:subscription.endpoint})).registered,false);
 await db.exec('reset role;rollback;set role service_role');
 }
 // Both championship branches verified with rollback-only controlled acceptance metadata.
 await db.exec('reset role;begin;set session_replication_role=replica');
 const champ=plan.slots.filter(s=>s.stageId==='Championship').sort((a,b)=>a.round-b.round),fakeResultIds=[];
 for(let i=0;i<2;i++){const s=champ[i],pid=id(),eventId=id();fakeResultIds.push(pid);
 const result={input:{teams:[{id:s.homeTeamId},{id:s.awayTeamId}]},winner:i===0?0:1};
 await db.query('insert into match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5)',[pid,s.id,JSON.stringify(result),hash,actor.id]);
 await db.query('insert into match_results(fixture_id,proposal_id,accepted_by) values($1,$2,$3)',[s.id,pid,actor.id]);
 await db.query('insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id) values($1,$2,$3)',[s.id,stream,eventId]);}
 await db.exec('set session_replication_role=origin');
 await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);eq((await db.query('select count(*)::int n from private.regular_v2_jobs')).rows[0].n,100);
 // Controlled remaining result metadata qualifies completion without simulating another season or changing real outcomes.
 await db.exec('set session_replication_role=replica');
 const done=new Set((await db.query('select fixture_id from public.official_result_dispositions where voided_by is null')).rows.map(x=>x.fixture_id));
 for(const s of plan.slots.filter(s=>!s.conditional&&!done.has(s.id))){const pid=id(),eid=id(),result={input:{teams:[{id:s.homeTeamId},{id:s.awayTeamId}]},winner:0};
 await db.query('insert into match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5)',[pid,s.id,JSON.stringify(result),hash,actor.id]);await db.query('insert into match_results(fixture_id,proposal_id,accepted_by) values($1,$2,$3)',[s.id,pid,actor.id]);await db.query('insert into official_result_dispositions(fixture_id,stream_id,accepted_event_id) values($1,$2,$3)',[s.id,stream,eid]);}
 await db.exec('set session_replication_role=origin');await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);
 assert((await db.query('select completed_at from private.regular_v2_control where plan_id=$1',[planId])).rows[0].completed_at);checks++;
 eq((await claim()).status,'complete');eq((await inbox()).filter(n=>n.kind==='season-complete').length,1);
 await db.exec('set session_replication_role=replica');await db.query("update match_proposals set result=jsonb_set(result,'{winner}','0') where id=$1",[fakeResultIds[1]]);await db.exec('set session_replication_role=origin');
 await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);eq((await db.query('select count(*)::int n from private.regular_v2_jobs')).rows[0].n,102);eq((await db.query('select completed_at from private.regular_v2_control where plan_id=$1',[planId])).rows[0].completed_at,null);
 eq((await db.query('select count(*)::int n from private.regular_v2_jobs where fixture_id=$1',[champ[2].id])).rows[0].n,2);
 await db.exec('set session_replication_role=replica');await db.query("update match_proposals set result=jsonb_set(result,'{winner}','1') where id=$1",[fakeResultIds[1]]);await db.exec('set session_replication_role=origin');
 await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);
 eq((await db.query("select count(*)::int n from private.regular_v2_jobs where fixture_id=$1 and status='blocked' and last_code='series_review'",[champ[2].id])).rows[0].n,2);
 await db.exec('rollback;set role service_role');
 // Audited same-team correction preserves the old job identity but queues separate replacement jobs.
 const original=(await act('official-detail')).fixtures.find(f=>f.id===first[0].id);
 detail=await act('official-detail');await act('official-command',{commandId:id(),expectedRevision:detail.revision,operation:{type:'correct',resultId:original.acceptedId,kind:'technical',reason:'Isolated queue correction qualification'}});
 detail=await act('official-detail');const replacementId=id();
 await act('official-replace',{fixtureId:original.id,newFixtureId:replacementId,expectedRevision:detail.revision,reason:'Isolated replacement queue qualification'});
 await db.exec('reset role');await db.query('select private.refresh_regular_v2_jobs_v1($1)',[planId]);await db.exec('set role service_role');
 const repaired=(await status())[0].jobs;eq(repaired.filter(j=>j.fixtureId===original.id&&j.status==='superseded').length,2);eq(repaired.filter(j=>j.fixtureId===replacementId&&j.status==='queued').length,2);
 await db.exec("reset role;update private.official_v2_release set enabled=false where pool_key='century-men';set role service_role");
 await fail(()=>claim(),/not enabled/);
 await db.exec("reset role;update private.official_v2_release set enabled=true where pool_key='century-men';set role service_role");
 // New endpoint rejects anonymous requests, and cannot leak backend diagnostics.
 const handler=createRunnerHandler(()=>adapter,()=>{});eq((await handler(new Request('https://runner.test',{method:'POST'}))).status,401);
 eq((await handler(new Request('https://runner.test',{method:'POST',headers:{Authorization:'Bearer '+'b'.repeat(64)}}))).status,401);
 await db.exec('reset role;set role authenticated');await fail(()=>db.query('select public.claim_regular_v2_v1($1)',[token]),/permission denied/);await fail(()=>db.query('select public.commissioner_inbox_v1($1)',[actor.id]),/permission denied/);
 if(compute){assert(remoteCalls>=8);checks++;}
 console.log(JSON.stringify({remoteCalls,status:'passed',checks,source:V2_SOURCE,weatherPins:first.length,accepted:first.length,conditional:'sweep and split',lostAcceptanceRecovered:true,lostWeatherRecovered:true,lostProposalRecovered:true,leaseFence:true,dispatchThrottle:true,soleExpiredLeaseClockRecovery:true,liveWrites:0}));
}finally{await db.close();}
