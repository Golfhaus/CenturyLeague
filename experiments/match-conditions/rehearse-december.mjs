/** Read-only copied opening state, complete approved December calendar, immutable per-slot logs. */
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {gzipSync,gunzipSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {load,identity} from '../halftime-boundary/tools.mjs';
import {qualifyStudyRuntime} from '../v2/runtime.mjs';
import {auditPolicyResult} from '../holistic/audit-result.mjs';
import {auditResult,atomicJSON} from '../v2/tools.mjs';
import {extractBundle} from './archive.mjs';
import {sampleHistory,buildMatchConditions,verifyPin,resolveStreaks,CANDIDATE} from './conditions.mjs';
import {buildPlan,projectSeason} from '../../supabase/functions/manage-matches/season-format.ts';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
import {simulateVersioned} from '../../supabase/functions/manage-matches/v2/dispatch.ts';
import {executeOperation,operationsView,availabilityFor,prepareCompetitiveInput,operationsTeamRecords} from '../../supabase/functions/manage-matches/v2/operations.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
import {canonical} from '../../supabase/functions/manage-matches/v2/official.ts';
const [mode,dir,archiveDir]=process.argv.slice(2);assert(['prepare','run','verify'].includes(mode)&&dir&&archiveDir);
const read=p=>JSON.parse(fs.readFileSync(p,'utf8')),root=path.resolve(dir),source=path.join(root,'source'),manifestPath=path.join(root,'manifest.json'),openingPath=path.join(root,'opening.json');
const hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:competitionJSON(x)).digest('hex');
const sourceHash=()=>Object.fromEntries(fs.readdirSync(source).sort().map(f=>[f,hash(fs.readFileSync(path.join(source,f)))]));
const uuid=s=>{const h=hash(s).slice(0,32).split('');h[12]='8';h[16]='8';const a=h.join('');return a.slice(0,8)+'-'+a.slice(8,12)+'-'+a.slice(12,16)+'-'+a.slice(16,20)+'-'+a.slice(20);};
const planId=uuid('century-december-rehearsal-2026-11-27-provisional-v1'),seasonId=uuid(planId+':season');
const dateAt=(at,tz)=>new Intl.DateTimeFormat('en-CA',{timeZone:tz,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(at));
const capture=()=>{const meta=read(path.join(source,'meta.json'))[0],end=read(path.join(source,'journal-end.json'))[0],bracket=read(path.join(source,'bracket.json'));
 assert.equal(meta.revision,end.revision);assert.equal(meta.head_sha256,end.head_sha256);assert.equal(meta.engine_source,'c221b03cd89fb52ea13294a6686e47f9ded99a08f77b0c520fe5498657f58bc5');
 const journal=fs.readdirSync(source).filter(f=>/^journal-\d+/.test(f)).sort().flatMap(f=>read(path.join(source,f)));
 assert.equal(journal.length,meta.revision);let head='0'.repeat(64);for(const [i,e] of journal.entries()){assert.equal(e.revision,i+1);assert(e.valid);assert.equal(e.previous_sha256,head);head=e.event_sha256;}assert.equal(head,meta.head_sha256);
 const state={schemaVersion:'century-operations-v1-candidate',category:'men',policy:meta.policy,revision:meta.revision,events:journal.map(e=>e.payload)};
 const view=operationsView(state),actual=read(path.join(source,'accepted-dates.json')),bracketSlots=new Map(bracket.slots.map(s=>[s.fixtureId,s]));
 assert.equal(view.results.length,actual.length);assert.equal(view.active.length,bracket.slots.filter(s=>s.status==='accepted').length);
 const history=view.active.map(r=>{const a=actual.find(x=>x.accepted_event_id===r.id);assert(a&&!a.voided_by);let id=a.fixture_id;while(!bracketSlots.has(id)){const parent=actual.find(x=>x.fixture_id===id)?.source_fixture_id;assert(parent);id=parent;}const slot=bracketSlots.get(id);return {resultId:r.id,fixtureId:r.fixtureId,historyScopeId:'century-men',status:'accepted',countsForForm:true,kickoffAt:slot.startsAt,acceptedAt:new Date(a.accepted_at.replace(' ','T').replace(/([+-]\d{2})$/,'$1:00')).toISOString(),teamIds:r.teamIds,winnerTeamId:r.teamIds[r.winner]};});
 assert(history.every(h=>Date.parse(h.acceptedAt)>=Date.parse(h.kickoffAt)));
 const rosterRows=fs.readdirSync(source).filter(f=>f.startsWith('roster-')).sort().flatMap(f=>read(path.join(source,f)));
 const clubs=rosterRows.map(r=>({id:r.team_id,name:r.match_team.name,coachId:r.coach_id,coachName:r.match_team.coach.name,tactics:r.match_team.coach.tactics}));
 const toCamel=k=>k.replace(/_([a-z])/g,(_,c)=>c.toUpperCase());
 const players=fs.readdirSync(source).filter(f=>f.startsWith('players-')).sort().flatMap(f=>read(path.join(source,f))).map(p=>({id:p.id,firstName:p.first_name,lastName:p.last_name,dateOfBirth:p.date_of_birth,ratings:Object.fromEntries(Object.entries(p.ratings).map(([k,v])=>[toCamel(k),Number(v)])),profile:p.profile,teamId:p.current_team_id,status:p.status,peakOverall:Number(p.overall_rating),unsignedMonths:0,previouslyRostered:!!p.current_team_id,monthsSinceRelease:null,twelveMonthOverallTrend:0,entryClass:p.entry_class_label}));
 assert.equal(players.length,900);assert.equal(clubs.length,18);assert.equal(new Set(players.map(p=>p.id)).size,900);
 const byId=new Map(players.map(p=>[p.id,p]));for(const r of rosterRows){assert.equal(r.match_team.players.length,35);for(const p of r.match_team.players){const a=byId.get(p.id);assert(a&&a.teamId===r.team_id);assert.equal(competitionJSON(p.ratings),competitionJSON(a.ratings));}}
 return {meta,bracket,state,view,history,clubs,players};};
if(mode==='prepare'){
 assert(!fs.existsSync(manifestPath)&&!fs.existsSync(openingPath),'Frozen rehearsal already exists');
 const c=capture(),b=c.bracket,byName=new Map(c.clubs.map(x=>[x.name,x.id])),membership=structuredClone(b.divisions);
 assert.equal(membership.Championship[0],byName.get('Hampden Works CC'));assert(membership.Championship[1]===null&&membership['Division One'][0]===null);
 membership.Championship[1]=byName.get('Erie City Rovers');membership['Division One'][0]=byName.get('Frederick Forge');
 const policy=read('docs/season-management/century-league-v1.json'),catalog=read('docs/venues/founding-venues-v1.json');
 const plan=await buildPlan({id:planId,leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2026-12',timeZone:'America/New_York',policy,membership,openingTuesday:'2026-12-08'});
 for(const slot of plan.slots){const v=catalog.venues.find(v=>v.club===c.clubs.find(t=>t.id===slot.homeTeamId).name);assert(v);slot.venue={id:v.id,version:v.version,name:v.name,latitude:v.latitude,longitude:v.longitude,timeZone:v.timeZone,pitchBearingDegrees:v.pitchBearingDegrees};}
 const founding=await calculateTransition({poolKey:'century-men',leagueKey:'century-league-men',category:'men',outgoingMonth:'2026-11',nextStart:'2026-12-01',lastMatch:'2026-12-04',founding:true,seed:planId+':founding-development',clubs:c.clubs,placements:[],players:c.players,reservedNames:[],targetFreeAgents:270});
 assert.equal(founding.summary.rostered,630);assert.equal(founding.transactions.length,0);assert.equal(founding.summary.developed,900);
 const opening={meta:c.meta,state:c.state,history:c.history,founding,plan,seasonId,provisional:true};
 atomicJSON(openingPath,opening,true);
 const archiveManifest=read(path.join(archiveDir,'manifest.json'));
 const manifest={status:'frozen',completionMode:'conditional-season-slots-v1',sourceSHA256:identity().sourceSHA256,engineSource:CANDIDATE,arms:['v2'],fixtures:plan.slots.slice().sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.id.localeCompare(b.id)),openingSHA256:hash(opening),sourceFileSHA256:sourceHash(),archiveManifestSHA256:hash(archiveManifest),candidateInputPolicy:'historical rehearsal — same joint record selection and input policy as production fallback',provisionalMembership:'Hampden Works champion; Erie City challenger (higher original seed among remaining challengers); Frederick Forge top Division I. No fabricated M37–M39 history.',disciplinePolicy:'Retain actual outstanding bans. New rehearsal-only cases receive an explicitly recorded zero-match decision solely to continue the engineering test; no league tariff or official decisions.',drawPolicy:'If movement boundary unresolved, deterministic seeded rehearsal-only draw; no official decision.',checks:['51 slots accounted for, 50 or 51 accepted, full independent audit and exact replay','no prior future history in match input','exact prior roster retention across founding transition','every active result and availability effect reconciled','standings and eight simultaneous movements, unless draw resolved','no production writes']};
 assert.equal(manifest.sourceSHA256,CANDIDATE);assert.equal(manifest.fixtures.length,51);atomicJSON(manifestPath,manifest,true);
 console.log(JSON.stringify({status:'prepared',source:CANDIDATE,fixtures:51,actualHistory:c.history.length,rosterPlayers:630,poolPlayers:900,openingRevision:c.meta.revision,outstandingBans:c.view.suspensions.filter(s=>s.servedBy.length<s.matches).length}));process.exit(0);
}
const manifest=read(manifestPath),opening=read(openingPath),runtime=qualifyStudyRuntime(),engine=await load();
assert.equal(manifest.sourceSHA256,engine.identity.sourceSHA256);assert.equal(hash(opening),manifest.openingSHA256);assert.deepEqual(sourceHash(),manifest.sourceFileSHA256);assert.equal(hash(read(path.join(archiveDir,'manifest.json'))),manifest.archiveManifestSHA256);
let state=structuredClone(opening.state),history=structuredClone(opening.history);const plan=opening.plan,teams=new Map(opening.founding.rosters.map(r=>[r.teamId,r.matchTeam])),catalog=read('docs/venues/founding-venues-v1.json'),archive=new Map(),rows=[],skipped=[],checks={replayed:0,fullAudit:0,availability:0,history:0,duplicateAccept:0},prior=opening.state.revision;
const store=(file,payload)=>{const bytes=gzipSync(JSON.stringify({sha256:hash(payload),payload}),{level:5});const tmp=file+'.tmp';fs.writeFileSync(tmp,bytes,{flag:'wx'});try{fs.linkSync(tmp,file);}finally{fs.unlinkSync(tmp);}};
const get=file=>{const x=JSON.parse(gunzipSync(fs.readFileSync(file)));assert.equal(x.sha256,hash(x.payload));return x.payload;};
const actor={id:'isolated-rehearsal-commissioner',role:'commissioner'};
const apply=(op,at,tag,context={})=>{const result=executeOperation(state,{id:uuid(planId+':'+tag),expectedRevision:state.revision,at,operation:op},actor,context);state=result.state;return result.event;};
const resultFor=(r,s)=>({slotId:s.id,fixtureId:s.id,resultId:r.id,teamIds:r.teamIds,scores:r.scores,winner:r.winner});
for(const [ix,s] of manifest.fixtures.entries()){
 const file=path.join(root,s.id+'.json.gz'),before=hash(state),projection=projectSeason(plan,rows.map(r=>r.accepted));
 const series=projection.stages.find(s=>s.stageId==='Championship');
 const skip=s.conditional&&!!series.champion;
 if(skip){const payload={slotId:s.id,status:'not-needed',stateBefore:before,reason:'Championship already clinched in two accepted matches'};if(fs.existsSync(file))assert.deepEqual(get(file),payload);else{assert.equal(mode,'run');store(file,payload);}skipped.push(s.id);console.log(JSON.stringify({slot:ix+1,status:'not-needed'}));continue;}
 const matchDate=dateAt(s.startsAt,s.venue.timeZone),fixture=canonical({id:s.id,competitionId:plan.id,seasonId:opening.seasonId,historyScopeId:'century-men',purpose:'rehearsal',weatherMethod:'historical',teamIds:[s.homeTeamId,s.awayTeamId],homeTeamId:s.homeTeamId,kickoffAt:s.startsAt,engineSourceSHA256:CANDIDATE,venue:s.venue});
 const base=canonical(prepareCompetitiveInput(state,{id:s.id,seed:s.seed,teams:[teams.get(s.homeTeamId),teams.get(s.awayTeamId)],provenance:{competitionId:plan.id,seasonKey:'2026-12',competitionCategory:'men',classification:'competitive',purpose:'official',engineSourceSHA256:CANDIDATE}},matchDate));
 const view=operationsView(state);const pids=new Set(base.teams.flatMap(t=>t.players.map(p=>p.id)));
 assert(!view.reviews.some(r=>!r.resolvedBy&&view.active.find(x=>x.id===r.resultId)?.playerIds.some(p=>pids.has(p))));
 assert(!view.active.flatMap(r=>r.discipline).some(c=>pids.has(c.playerId)&&!view.decisions.some(d=>d.caseId===c.id)));
 const av=base.availability.players;assert.equal(av.length,70);assert.deepEqual(base.availability,canonical(availabilityFor(state,base,matchDate)));checks.availability++;
 let saved=fs.existsSync(file)?get(file):null;
 assert(mode!=='verify'||saved,'Missing retained slot');
 const v=catalog.venues.find(v=>v.id===s.venue.id);if(!archive.has(v.id))archive.set(v.id,await extractBundle(archiveDir,v));
 const weather=sampleHistory(fixture,archive.get(v.id),Date.parse(s.startsAt));
 const pin=buildMatchConditions({fixture,base,history,historyAsOf:s.startsAt,weather});
 assert.deepEqual(pin.payload.form,resolveStreaks(fixture,history,Date.parse(s.startsAt)));checks.history++;
 const input=verifyPin(pin,fixture,base);
 let result;if(saved){assert.equal(saved.stateBefore,before);assert.deepEqual(saved.pin,pin);result=saved.result;}else result=simulateVersioned(input);
 assert.deepEqual(result.input,input);auditResult(result,engine);auditPolicyResult(result,engine);checks.fullAudit++;
 const independent=engine.simulate(input);assert.deepEqual(independent,result);checks.replayed++;
 const at=new Date(Date.parse(s.startsAt)+Math.ceil(result.elapsedSeconds)*1000).toISOString();
 const operation={type:'accept',proposalId:uuid(s.id+':proposal'),resultSHA256:hash(result),competitionId:plan.id,matchDate};
 const event=apply(operation,at,s.id+':accept',{result});
 const retry=executeOperation(state,{id:event.id,expectedRevision:event.revision-1,at,operation},actor,{result});assert.equal(retry.added,false);assert.equal(retry.state.revision,state.revision);checks.duplicateAccept++;
 const decisions=[];for(const incident of event.accepted.discipline){decisions.push(apply({type:'discipline',caseId:incident.id,matches:0,reason:'Rehearsal-only no additional suspension; official tariff not adopted'},new Date(Date.parse(at)+1000).toISOString(),incident.id));}
 const accepted=resultFor(event.accepted,s),historyRow={resultId:event.id,fixtureId:s.id,historyScopeId:'century-men',status:'accepted',countsForForm:true,kickoffAt:s.startsAt,acceptedAt:at,teamIds:event.accepted.teamIds,winnerTeamId:event.accepted.teamIds[result.winner]};
 const payload={slotId:s.id,status:'accepted',stateBefore:before,pin,result,acceptedEvent:event,decisions,stateAfter:hash(state)};
 if(saved)assert.deepEqual(saved,payload);else store(file,payload);
 rows.push({accepted,slot:s,score:result.scores,weather:pin.payload.weather,streaks:pin.payload.form.map(x=>x.streak),eligibleCounts:base.teams.map(t=>t.players.filter(p=>av.find(a=>a.playerId===p.id).eligible).length),injuries:event.accepted.injuries.length,discipline:event.accepted.discipline.length,served:event.accepted.suspensionService.length,playingSeconds:result.playingSeconds,elapsedSeconds:result.elapsedSeconds,halftime:result.halftimeTelemetry.decisions.map(d=>({side:d.side,choice:d.choice,rootDistance:d.rootDistance})),resultSHA256:hash(result)});
 history.push(historyRow);
 console.log(JSON.stringify({slot:ix+1,match:teams.get(s.homeTeamId).name+' v '+teams.get(s.awayTeamId).name,score:result.scores,played:rows.length,injuries:event.accepted.injuries.length,discipline:event.accepted.discipline.length}));
}
let projection=projectSeason(plan,rows.map(r=>r.accepted)),draws=[];
for(const tie of projection.pendingDraws){const order=[...tie.teamIds].sort((a,b)=>hash([plan.id,tie.stageId,a]).localeCompare(hash([plan.id,tie.stageId,b])));draws.push({stageId:tie.stageId,teamIds:tie.teamIds,order,evidence:'Isolated deterministic rehearsal draw; not an official draw'});}
projection=projectSeason(plan,rows.map(r=>r.accepted),draws);assert(projection.finalizable);assert.equal(projection.moves.length,8);assert.equal(rows.length+skipped.length,51);assert([50,51].includes(rows.length));
const view=operationsView(state),officialRehearsal=view.active.filter(r=>r.competitionId===plan.id);
assert.equal(officialRehearsal.length,rows.length);
const records=operationsTeamRecords(state,plan.id);for(const stage of projection.stages.filter(s=>s.rows)){for(const r of stage.rows){const x=records.find(x=>x.teamId===r.teamId);assert.equal(x.played,6);assert.equal(x.wins,r.wins);assert.equal(x.pointsFor,r.pointsFor);assert.equal(x.pointsAgainst,r.pointsAgainst);}}
const close=apply({type:'close',competitionId:plan.id,reason:'Isolated season rehearsal complete; no official records'},'2026-12-28T06:00:00.000Z','close',{competitionComplete:true});
assert(operationsView(state).closedCompetitionIds.includes(plan.id));
const summary={status:'completed',sourceSHA256:CANDIDATE,matchedFixtures:rows.length,engineResults:rows.length,skippedSlotIds:skipped,plannedSlots:51,openingRevision:prior,openingAccepted:opening.history.length,finalRevision:state.revision,founding:opening.founding.summary,checks,champion:projection.stages.find(s=>s.stageId==='Championship').champion,projection,draws,rows,totals:{homeWins:rows.filter(r=>r.score[0]===100).length,injuries:rows.reduce((n,r)=>n+r.injuries,0),discipline:rows.reduce((n,r)=>n+r.discipline,0),suspensionServices:rows.reduce((n,r)=>n+r.served,0),unavailablePlayerMatches:rows.reduce((n,r)=>n+70-r.eligibleCounts.reduce((a,b)=>a+b,0),0),halftimeChanges:rows.flatMap(r=>r.halftime).filter(d=>d.rootDistance>0).length,temperatureRange:[Math.min(...rows.map(r=>r.weather.raw.temperatureC)),Math.max(...rows.map(r=>r.weather.raw.temperatureC))],wetMatches:rows.filter(r=>r.weather.raw.rainMmPerHour>0).length,clampedWeatherMatches:rows.filter(r=>r.weather.approximations.length).length},runtime:{node:runtime.node,numericIsolationProbe:runtime.numericIsolationProbe},liveWrites:0};
if(mode==='verify'){assert.deepEqual(summary,read(path.join(root,'summary.json')));assert.deepEqual(state,read(path.join(root,'final-journal.json')));}else{atomicJSON(path.join(root,'final-journal.json'),state,true);atomicJSON(path.join(root,'summary.json'),summary,true);}
console.log(JSON.stringify({status:'completed',played:rows.length,skipped:skipped.length,checks,totals:summary.totals,mode}));
