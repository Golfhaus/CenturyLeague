import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {createHash} from 'node:crypto';
import {remoteV2Execution} from '../../supabase/functions/manage-matches/v2/execution.ts';
import {pathToFileURL} from 'node:url';
import path from 'node:path';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
import {PGlite} from '@electric-sql/pglite';
import {pgcrypto} from '@electric-sql/pglite/contrib/pgcrypto';
import {handleOfficialAction} from '../../supabase/functions/manage-matches/official-service.ts';
import {prepareOfficialWeather} from '../../supabase/functions/manage-matches/v2/official.ts';
import {simulateVersioned,V2_SOURCE} from '../../supabase/functions/manage-matches/v2/dispatch.ts';
import {COMPETITIVE_SOURCE_SHA256,APPROVED_RECOVERY_POLICY} from '../../supabase/functions/manage-matches/simulation/competitive/index.ts';
import {generatePlayerBatch} from '../../supabase/functions/generate-players/simulation/batch.ts';
import {buildPlan} from '../../supabase/functions/manage-matches/season-format.ts';
import {identity,load} from '../halftime-boundary/tools.mjs';
import {qualifyStudyRuntime} from '../v2/runtime.mjs';
assert.equal(identity().sourceSHA256,V2_SOURCE);const runtime=qualifyStudyRuntime();const engine=await load();
let seq=0;const db=new PGlite({extensions:{pgcrypto}}),id=()=>('00000000-0000-4000-8000-'+String(++seq).padStart(12,'0')),actor={id:id(),role:'commissioner'},viewer={id:id(),role:'viewer'},planId=id(),old=id(),stream=id(),season=id(),hash='a'.repeat(64);let checks=0;
const eq=(a,b)=>{assert.deepEqual(a,b);checks++;},fail=async(fn,re)=>{await assert.rejects(fn,re);checks++;};
try{
 await db.exec("create role anon;create role authenticated;create role service_role bypassrls;create schema auth;create schema extensions;create table auth.users(id uuid primary key);create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;grant usage on schema public,auth,extensions to service_role;grant usage on schema auth to authenticated;");
 const migrations=(await fs.readdir('supabase/migrations')).filter(x=>x.startsWith('000')||x.startsWith('001')||x.startsWith('20261101')||x.startsWith('20261102')||x.startsWith('20261103111414')||x.startsWith('20261103131011')||x.startsWith('20261126')||x.startsWith('20261127010000')||x.startsWith('20261128100000')||x.startsWith('20261128120000')||x.startsWith('20261128230000')).sort();
 for(const name of migrations)await db.exec(await fs.readFile('supabase/migrations/'+name,'utf8'));
 await db.exec('grant select,insert,update,delete on all tables in schema public to service_role');
 await db.query("insert into auth.users values($1),($2)",[actor.id,viewer.id]);await db.query("insert into app_users(user_id,role) values($1,'commissioner'),($2,'viewer')",[actor.id,viewer.id]);
 // Past-dated synthetic December to exercise the actual kickoff clock. Predecessor evidence is controlled, not real tournament data.
 await db.query("insert into seasons(id,season_number,season_year,season_month,starts_on,ends_on,label,status,competition_category) values($1,99,2025,12,'2025-12-01','2025-12-31','Isolated December','setup','men')",[season]);
 const catalog=JSON.parse(await fs.readFile('docs/venues/founding-venues-v1.json','utf8')),policy=JSON.parse(await fs.readFile('docs/season-management/century-league-v1.json','utf8'));
 const batch=generatePlayerBatch({seed:'official-v2-qualification',count:630,competitionCategory:'men',seasonStart:'2025-12-01',entryType:'founding_pool',entryClassLabel:'Synthetic rehearsal'});
 const teams=[],tactics=Object.fromEntries(['tempo','physicality','defensive_posture','pressure','transition_emphasis','width','aerial_emphasis','ball_risk','running_movement_emphasis','defensive_aggression'].map(k=>[k,3]));
 for(let i=0;i<18;i++){const teamId=id(),coachId=id(),name=catalog.venues[i].club,coachName='Coach '+i;
 await db.query("insert into teams(id,name,competition_category) values($1,$2,'men')",[teamId,name]);await db.query('insert into coaches(id,team_id,source_coach_id,name,tactical_sliders,profile) values($1,$2,$3,$4,$5,$6)',[coachId,teamId,coachId,coachName,JSON.stringify(tactics),JSON.stringify({name:coachName,coach_id:coachId,tactical_sliders:tactics})]);
 teams.push({id:teamId,name,coachId,coach:{name:coachName,tactics},players:batch.players.slice(i*35,(i+1)*35).map(p=>({id:id(),name:p.firstName+' '+p.lastName,ratings:p.ratings}))});}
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
 let compute,remoteCalls=0,transportFault=false,metrics=[];
 if(process.env.CENTURY_NODE_WORKER_BUNDLE){const endpoint='https://qualification.compute.test.us-east-2.aws.neon.tech/',token='a'.repeat(64);process.env.CENTURY_COMPUTE_TOKEN_SHA256=createHash('sha256').update('Bearer '+token).digest('hex');const handler=(await import(pathToFileURL(path.resolve(process.env.CENTURY_NODE_WORKER_BUNDLE,'index.mjs')).href)).default;compute=remoteV2Execution(endpoint,token,async(url,options)=>{remoteCalls++;if(transportFault)throw Error('Injected transport loss');return handler.fetch(new Request(url,options));},m=>metrics.push(m));eq((await handler.fetch(new Request(endpoint,{method:'POST'}))).status,401);}
 if(process.env.CENTURY_HOSTED_COMPUTE_URL){const endpoint=process.env.CENTURY_HOSTED_COMPUTE_URL,secret=(await fs.readFile(process.env.CENTURY_HOSTED_COMPUTE_TOKEN_FILE,'utf8')).trim();compute=remoteV2Execution(endpoint,secret,async(url,options)=>{remoteCalls++;if(transportFault)throw Error('Injected transport loss');const start=performance.now(),response=await fetch(url,options);console.log(JSON.stringify({computeInvocation:remoteCalls,status:response.status,requestBytes:Buffer.byteLength(options.body),responseBytes:Buffer.byteLength(await response.clone().text()),elapsedMs:Math.round(performance.now()-start)}));return response;});}
 const act=(action,more={})=>handleOfficialAction(adapter,actor,{action,competitionId:planId,...more},compute);
 await db.exec('set role service_role');await fail(()=>act('official-v2-register',{planId}),/not enabled/);await db.exec("reset role;update private.official_v2_release set enabled=true where pool_key='century-men';set role service_role");
 eq((await act('official-v2-register',{planId})).added,true);eq((await act('official-v2-register',{planId})).added,false);
 let detail=await act('official-detail');eq(detail.disciplinePolicy,null);eq(detail.disciplineTariffs,[]);eq(detail.fixtures.length,50);eq(detail.status,'draft');eq((await act('official-v2-advance')).status,'pending');eq((await act('official-activate',{expectedRevision:0})).added,true);
 const slot=plan.slots.find(s=>s.stageId==='Championship'&&s.round===1),fixtureId=slot.id;
 const kickoff=slot.startsAt,archiveRecord={id:'controlled-test-weather',venueId:slot.venue.id,venueVersion:slot.venue.version,source:'Synthetic test only',validAt:new Date(Date.parse(kickoff)-365*86400000).toISOString(),raw:{temperatureC:4,relativeHumidity:76,rainMmPerHour:1.5,windKmh:17,gustKmh:29,windFromDegrees:210}};
 // Prove compact SQL reconstruction and actual historical pin lookup with a rollback-only row.
 await db.exec('reset role;begin');const compact={...archiveRecord,id:'b'.repeat(64),responseSHA256:'c'.repeat(64)};
 await db.query('insert into private.v2_weather_sources_v1 values(1,$1,$2)',[compact.source,compact.responseSHA256]);
 await db.query("insert into private.v2_weather_hours_v1 values($1,1,$2,decode($3,'hex'),1,4,76,1.5,17,29,210)",[compact.venueId,compact.validAt,compact.id]);
 await db.exec('set role service_role');eq((await db.query('select record from private.official_v2_weather_archive_read_v1')).rows[0].record,compact);
 const compactWeather=await prepareOfficialWeather(adapter,actor,fixtureId,{fetcher:()=>{throw Error('Late dispatch must not fetch forecast');}});eq(compactWeather.recordId,compact.id);eq(compactWeather.raw,compact.raw);
 await fail(()=>db.query('update private.v2_weather_hours_v1 set temperature=7'),/permission denied|immutable/);
 await db.exec('rollback;reset role');
 await db.exec('reset role');await db.query('insert into private.official_v2_weather_archive values($1,$2,$3,$4)',[archiveRecord.venueId,1,archiveRecord.validAt,JSON.stringify(archiveRecord)]);await db.exec('set role service_role');
 await fail(()=>handleOfficialAction(adapter,viewer,{action:'official-v2-weather',fixtureId}),/Commissioner/);
 const weather=await prepareOfficialWeather(adapter,actor,fixtureId,{fetcher:()=>{throw Error('Late dispatch must not fetch forecast');}});eq(weather.method,'historical');eq(weather.recordId,archiveRecord.id);
 eq(await prepareOfficialWeather(adapter,actor,fixtureId),weather);
 // Isolated, rollback-only as-of history projection includes inaugural and excludes later acceptance/voids.
 await db.exec('reset role;begin;set session_replication_role=replica');
 const historical=id(),historicalFixture=(await db.query("select private.inaugural_fixture_id_v1($1,'M01') id",[historical])).rows[0].id;
 const hp=id(),he=id(),voidEvent=id();
 await db.query("insert into competitions(id,season_id,competition_category,classification,name,definition,definition_sha256,status,revision,created_by) values($1,$2,'men','competitive','Controlled historical evidence',$3,$4,'complete',1,$5)",[historical,season,JSON.stringify({formatDecision:{id:'inaugural-18-double-elimination-v1'}}),hash,actor.id]);
 await db.query("insert into private.official_fixture_metadata(fixture_id,competition_id,stream_id,match_date) values($1,$2,$3,'2026-11-03')",[historicalFixture,historical,stream]);
 // Inaugural calendar is 2026; query at a later cutoff specifically to verify carryover and as-of void.
 const hresult={input:{teams:[{id:slot.homeTeamId},{id:slot.awayTeamId}]},winner:0};
 await db.query("insert into match_proposals(id,fixture_id,result,result_sha256,generated_by) values($1,$2,$3,$4,$5)",[hp,historicalFixture,JSON.stringify(hresult),hash,actor.id]);
 await db.query("insert into match_results(fixture_id,proposal_id,accepted_by,accepted_at) values($1,$2,$3,'2026-11-04T00:00:00Z')",[historicalFixture,hp,actor.id]);
 await db.query("insert into private.competition_operation_events_candidate(stream_id,id,revision,actor_id,payload,previous_sha256,event_sha256) values($1,$2,1,$3,$4,$5,$5),($1,$6,2,$3,$7,$5,$5)",[stream,he,actor.id,JSON.stringify({at:'2026-11-04T00:00:00Z'}),hash,voidEvent,JSON.stringify({at:'2026-11-06T00:00:00Z'})]);
 await db.query("insert into official_result_dispositions values($1,$2,$3,$4)",[historicalFixture,stream,he,voidEvent]);
 const beforeVoid=(await db.query("select private.v2_history_v1($1,'2026-11-05T00:00:00Z') data",[fixtureId])).rows[0].data;
 eq(beforeVoid.length,1);eq(beforeVoid[0].winnerTeamId,slot.homeTeamId);
 eq((await db.query("select private.v2_history_v1($1,'2026-11-07T00:00:00Z') data",[fixtureId])).rows[0].data,[]);
 eq((await db.query("select private.v2_history_v1($1,'2026-11-03T23:00:00Z') data",[fixtureId])).rows[0].data,[]);
 await db.exec('rollback;set role service_role');
 if(compute){transportFault=true;await fail(()=>act('official-simulate',{fixtureId}),/compute unavailable/);eq((await db.query('select count(*)::int n from match_results')).rows[0].n,0);transportFault=false;}
 const proposed=await act('official-simulate',{fixtureId});assert(proposed.id);const reread=await act('official-simulate',{fixtureId});eq(reread.id,proposed.id);
 const proposal=await act('official-proposal',{proposalId:proposed.id});
 if(compute){const input=proposal.result.input;await fail(()=>remoteV2Execution(undefined,undefined,async()=>{throw Error('Unexpected network request')}).simulate(input),/compute unavailable/);await fail(()=>remoteV2Execution('https://qualification.compute.test.us-east-2.aws.neon.tech/','a'.repeat(64),async()=>Response.json({version:1,source:V2_SOURCE,requestSHA256:'wrong',value:proposal.result})).simulate(input),/compute unavailable/);}
eq(proposal.result.engineVersion,'2.0.0-lab');eq(proposal.result.input.provenance.engineSourceSHA256,V2_SOURCE);
 eq(proposal.result.input.halftime.sides,['policy','policy']);eq(Object.keys(proposal.result.input.weather.traits).length,70);eq(proposal.result.input.lab.psychology.homeSide,0);eq(proposal.result.input.lab.streaks,[0,0]);
 // Replay the same persisted input through the independent qualified laboratory source.
 const replay=await act('official-verify',{proposalId:proposed.id});eq(replay.replay.equivalent,true);
 const original=engine.simulate(proposal.result.input);eq(original,proposal.result);
 detail=await act('official-detail');const acceptance={proposalId:proposed.id,commandId:id(),expectedRevision:detail.revision};eq((await act('official-accept',acceptance)).added,true);eq((await act('official-accept',acceptance)).added,false);
 const conditions=await act('official-v2-conditions',{fixtureId});eq(conditions.pinned,true);eq(conditions.weather.method,'historical');eq(conditions.fixture.homeTeamId,slot.homeTeamId);
 eq((await db.query('select count(*)::int n from match_results')).rows[0].n,1);
 await fail(()=>db.exec("delete from private.official_v2_condition_pins"),/permission denied|immutable/);
 await fail(()=>db.query('select public.stage_operations_proposal_candidate_v1($1,$2,$3,$4)',[actor.id,stream,id(),JSON.stringify({...proposal.result,id:id(),engineVersion:'bogus'})]),/candidate result/);
 // A correction retains the original result and seed/weather; new identity gets its own pin.
 detail=await act('official-detail');const accepted=detail.fixtures.find(f=>f.id===fixtureId);
 await act('official-command',{commandId:id(),expectedRevision:detail.revision,operation:{type:'correct',resultId:accepted.acceptedId,kind:'technical',reason:'Controlled correction qualification'}});
 detail=await act('official-detail');const replacementId=id();
 await fail(()=>act('official-replace',{fixtureId,newFixtureId:replacementId,expectedRevision:detail.revision,reason:'Controlled changed club rejection',teamIds:[slot.awayTeamId,slot.homeTeamId]}),/preserve scheduled/);
 eq((await act('official-replace',{fixtureId,newFixtureId:replacementId,expectedRevision:detail.revision,reason:'Controlled same-fixture correction'})).added,true);
 eq((await prepareOfficialWeather(adapter,actor,replacementId)).raw,weather.raw);
 const replacement=await act('official-simulate',{fixtureId:replacementId});
 const corrected=await act('official-proposal',{proposalId:replacement.id});eq(corrected.result.input.seed,proposal.result.input.seed);eq(corrected.result.input.weather,proposal.result.input.weather);
 eq((await act('official-verify',{proposalId:replacement.id})).replay.equivalent,true);
 detail=await act('official-detail');eq((await act('official-accept',{proposalId:replacement.id,commandId:id(),expectedRevision:detail.revision})).added,true);
 eq((await db.query('select count(*)::int n from match_results')).rows[0].n,2);
 // Resolve review cases as an explicitly isolated test decision before the second championship match.
 detail=await act('official-detail');
 for(const incident of detail.incidents){const fresh=await act('official-detail');await act('official-command',{commandId:id(),expectedRevision:fresh.revision,operation:{type:'discipline',caseId:incident.id,matches:0,reason:'Isolated engineering qualification only'}});}
 const secondSlot=plan.slots.find(s=>s.stageId==='Championship'&&s.round===2),secondRecord={...archiveRecord,id:'controlled-test-weather-2',venueId:secondSlot.venue.id,validAt:new Date(Date.parse(secondSlot.startsAt)-365*86400000).toISOString()};
 await db.exec('reset role');await db.query('insert into private.official_v2_weather_archive values($1,$2,$3,$4)',[secondRecord.venueId,1,secondRecord.validAt,JSON.stringify(secondRecord)]);await db.exec('set role service_role');
 const secondProposal=await act('official-simulate',{fixtureId:secondSlot.id}),secondResult=(await act('official-proposal',{proposalId:secondProposal.id})).result;
 detail=await act('official-detail');await act('official-accept',{proposalId:secondProposal.id,commandId:id(),expectedRevision:detail.revision});
 const winner1=corrected.result.input.teams[corrected.result.winner].id,winner2=secondResult.input.teams[secondResult.winner].id;
 const series=await act('official-v2-advance');eq(series.status,winner1===winner2?'sweep':'split');eq(series.added,winner1!==winner2);
 eq((await act('official-v2-advance')).added,false);detail=await act('official-detail');eq(detail.fixtures.length,winner1===winner2?51:52); // 50 roots, one replacement, optional third root
 // Check the opposite conditional branch using rollback-only controlled result metadata.
 await db.exec('reset role;begin;set session_replication_role=replica');
 await db.query("update match_proposals set result=jsonb_set(result,'{winner}',to_jsonb(1-(result->>'winner')::int)) where id=$1",[secondProposal.id]);
 const opposite=await act('official-v2-advance');eq(opposite.status,series.status==='sweep'?'split':'sweep');
 if(series.status==='sweep'){eq(opposite.added,true);const third=plan.slots.find(s=>s.conditional);eq(opposite.fixtureId,third.id);eq((await act('official-detail')).fixtures.find(f=>f.id===third.id).teams[0].id,third.homeTeamId);}
 await db.exec('rollback;set role service_role');
 // Existing v1 dispatcher still produces exactly the protected baseline result for legacy inputs.
 const base={...proposal.result.input,provenance:{...proposal.result.input.provenance,engineSourceSHA256:COMPETITIVE_SOURCE_SHA256}};delete base.lab;delete base.weather;delete base.halftime;
 eq(simulateVersioned(base),engine.simulateV1(base)); // independent protected baseline
 // Exercise legacy official proposal and acceptance with the new migration installed and v2 gate disabled.
 await db.exec("reset role;update private.official_v2_release set enabled=false where pool_key='century-men';set role service_role");
 const legacyId=id(),legacyFixture=id(),legacy=(action,more={})=>handleOfficialAction(adapter,actor,{action,competitionId:legacyId,...more});
 await legacy('official-create',{seasonId:season,name:'Legacy regression',fixtures:[{id:legacyFixture,roundId:'Regression',matchDate:'2025-12-09',teamIds:[teams[16].id,teams[17].id]}],formatDecision:{reference:'Isolated legacy qualification'}});
 await legacy('official-activate',{expectedRevision:0});
 const lp=await legacy('official-simulate',{fixtureId:legacyFixture}),lr=await legacy('official-proposal',{proposalId:lp.id});
 eq(lr.result.engineVersion,'0.2.0-availability-candidate');eq(lr.result.input.provenance.engineSourceSHA256,COMPETITIVE_SOURCE_SHA256);eq('weather' in lr.result.input,false);
 const ld=await legacy('official-detail');eq((await legacy('official-accept',{proposalId:lp.id,commandId:id(),expectedRevision:ld.revision})).added,true);
 await db.exec('reset role;set role authenticated');await fail(()=>db.query('select public.v2_fixture_context_v1($1,$2)',[actor.id,fixtureId]),/permission denied/);
 // Optional portable, entirely synthetic hosted-runtime qualification fixtures.
 // Save only after all local integration assertions have passed; never overwrite evidence.
 if(process.env.CENTURY_HOSTED_FIXTURE_EXPORT){
  const cases=[['v2-opening',proposal.result],['v2-second',secondResult],['v1-legacy',lr.result]].map(([name,result])=>({name,input:result.input,expectedSHA256:createHash('sha256').update(competitionJSON(result)).digest('hex'),scores:result.scores,eventCount:result.events.length}));
  await fs.writeFile(process.env.CENTURY_HOSTED_FIXTURE_EXPORT,JSON.stringify({source:V2_SOURCE,runtime,cases}),{flag:'wx'});
 }
 if(compute){assert(remoteCalls>=7);checks++;}if(process.env.CENTURY_NODE_WORKER_BUNDLE){assert.equal(metrics.length,remoteCalls);assert(metrics.some(m=>!m.ok));assert(metrics.some(m=>m.kind==='accept'&&m.ok&&m.requestBytes>0&&m.responseBytes>0));checks+=3;}
 console.log(JSON.stringify({remoteCalls,status:'passed',checks,source:V2_SOURCE,runtime:runtime.numericIsolationProbe,slots:50,conditional:series.status,v2Result:proposal.result.scores,replayExact:replay.replay.exact,liveWrites:0}));
}finally{await db.close();}
