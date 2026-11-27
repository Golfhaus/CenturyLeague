// Rehearse the first ordinary transition using the immutable December close, never live writes.
import fs from 'node:fs';
import path from 'node:path';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
import {operationsView,availabilityFor} from '../../supabase/functions/manage-matches/v2/operations.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
import {buildPlan,projectSeason} from '../../supabase/functions/manage-matches/season-format.ts';
import {atomicJSON} from '../v2/tools.mjs';
const [mode,decDir,outDir]=process.argv.slice(2);assert(['prepare','run','verify'].includes(mode));
const dec=path.resolve(decDir),out=path.resolve(outDir);
const read=(dir,file)=>JSON.parse(fs.readFileSync(path.join(dir,file),'utf8'));
const hash=x=>createHash('sha256').update(typeof x==='string'||Buffer.isBuffer(x)?x:competitionJSON(x)).digest('hex');
const files=['manifest.json','opening.json','summary.json','final-journal.json','independent-verification.json'];
const sourceIdentity=()=>Object.fromEntries(files.map(f=>[f,hash(fs.readFileSync(path.join(dec,f)))]));
const engineFiles=['supabase/functions/manage-matches/season-transition.ts',...fs.readdirSync('supabase/functions/generate-players/simulation').filter(f=>f.endsWith('.ts')).sort().map(f=>'supabase/functions/generate-players/simulation/'+f)];
const sourceHash=()=>hash(engineFiles.map(f=>[f,hash(fs.readFileSync(f))]));
const dateAt=(s)=>new Intl.DateTimeFormat('en-CA',{timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date(s));
const uuid=s=>{const h=hash(s).slice(0,32).split('');h[12]='8';h[16]='8';const a=h.join('');return a.slice(0,8)+'-'+a.slice(8,12)+'-'+a.slice(12,16)+'-'+a.slice(16,20)+'-'+a.slice(20);};
const opening=read(dec,'opening.json'),summary=read(dec,'summary.json'),journal=read(dec,'final-journal.json');
assert.equal(summary.status,'completed');assert.equal(summary.matchedFixtures,50);
assert.equal(read(dec,'analysis-status.json').state,'completed');assert.equal(read(dec,'independent-verification.json').status,'passed');
assert(operationsView(journal).closedCompetitionIds.includes(opening.plan.id));
const projected=projectSeason(opening.plan,summary.rows.map(r=>r.accepted),summary.draws);assert.deepEqual(projected,summary.projection);assert(projected.finalizable);
const stage=name=>projected.stages.find(s=>s.stageId===name);
const placements=['Division Four','Division Three','Division Two','Division One'].flatMap(n=>[...stage(n).resolvedOrder].reverse());
const champion=stage('Championship').champion;placements.push([opening.plan.membership.Championship.find(id=>id!==champion)],[champion]);
const clubs=opening.founding.rosters.map(r=>({id:r.teamId,name:r.matchTeam.name,coachId:r.coachId,coachName:r.matchTeam.coach.name,tactics:r.matchTeam.coach.tactics}));
const players=opening.founding.players;
const lastMatch=summary.rows.map(r=>dateAt(r.slot.startsAt)).sort().at(-1);
if(mode==='prepare'){
 const input={poolKey:'century-men',leagueKey:'century-league-men',category:'men',outgoingMonth:'2026-12',nextStart:'2027-01-01',lastMatch,founding:false,seed:'century-transition-v1:'+opening.plan.id+':2027-01',clubs,players,placements,reservedNames:[],targetFreeAgents:270};
 assert.equal(input.players.length,900);assert.equal(placements.flat().length,18);assert.equal(lastMatch,'2026-12-27');
 fs.mkdirSync(out,{recursive:true});atomicJSON(path.join(out,'input.json'),input,true);
 const manifest={status:'frozen',type:'first-ordinary-transition-rehearsal',sourceSHA256:sourceHash(),decemberSourceSHA256:sourceIdentity(),inputSHA256:hash(input),seed:input.seed,scope:'isolated; no live records',recruitment:'existing 55/25/12/8 candidate; fixed .20 improvement margin; recent match performance not yet wired, no invented scores; assess observed performance after calculation',schedule:'December 28–31 inclusive; January 1 eligibility',passConditions:['all 900 outgoing active players receive one development advancement','quarterly entry and retirement/attrition receipts','deterministic rerun','18 unique coaches and 630 distinct rostered players; each club exactly 35','initial priority follows final outgoing placements; daily rotations only on contested awards','conditional releases and exchanges replay from recorded transactions','incoming season membership follows final December promotion/relegation','existing player IDs and availability evidence preserved']};
 atomicJSON(path.join(out,'manifest.json'),manifest,true);console.log(JSON.stringify({status:'prepared',source:manifest.sourceSHA256,lastMatch,players:900}));process.exit(0);
}
const manifest=read(out,'manifest.json'),input=read(out,'input.json');assert.equal(sourceHash(),manifest.sourceSHA256);assert.deepEqual(sourceIdentity(),manifest.decemberSourceSHA256);assert.equal(hash(input),manifest.inputSHA256);
const result=await calculateTransition(input);assert.equal(hash(input),manifest.inputSHA256);assert.equal(result.summary.developed,900);assert.equal(result.summary.rostered,630);assert.equal(result.summary.active,900);assert.equal(result.summary.freeAgents,270);assert(result.coachMoratorium);
assert.deepEqual(result.rounds.map(r=>r.day),['2026-12-28','2026-12-29','2026-12-30','2026-12-31']);
const plan=await buildPlan({id:uuid(opening.plan.id+':january-rehearsal'),leagueKey:input.leagueKey,playerPoolKey:input.poolKey,category:input.category,month:'2027-01',timeZone:'America/New_York',policy:opening.plan.policy,membership:projected.nextMembership,openingTuesday:'2027-01-05'});
assert.equal(plan.slots.length,51);
const rosters=new Map(result.rosters.map(r=>[r.teamId,r.matchTeam]));
// Project existing calendar availability onto next-season matchups without new results or reset.
const firstByClub=new Map();for(const s of [...plan.slots].sort((a,b)=>Date.parse(a.startsAt)-Date.parse(b.startsAt)||a.id.localeCompare(b.id)))for(const id of [s.homeTeamId,s.awayTeamId])if(!firstByClub.has(id))firstByClub.set(id,s);
const eligibility=[...firstByClub.entries()].map(([id,s])=>{const teams=[rosters.get(s.homeTeamId),rosters.get(s.awayTeamId)],a=availabilityFor(journal,{id:s.id,seed:s.seed,teams},dateAt(s.startsAt));return {teamId:id,firstMatch:dateAt(s.startsAt),registered:35,eligible:rosters.get(id).players.filter(p=>a.players.find(q=>q.playerId===p.id).eligible).length};});
const output={result,januaryPlan:plan,eligibility,priorJournalSHA256:hash(journal),priorProjectionSHA256:hash(projected)};
if(mode==='verify'){assert.equal(hash(output),hash(read(out,'transition.json')),'Persisted canonical JSON replay mismatch');console.log(JSON.stringify({status:'passed',replayExact:true,summary:result.summary}));}
else{atomicJSON(path.join(out,'transition.json'),output,true);const second=await calculateTransition(input);assert.deepEqual(result,second);console.log(JSON.stringify({status:'completed',summary:result.summary,entryCount:result.entryCount,rounds:result.rounds.map(r=>({day:r.day,claims:r.claims.length,decisions:r.decisions.length,trades:r.tradeCount})),replayExact:true}));}
