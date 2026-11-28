// The live adapter and historical calibration must select identical opening membership.
import fs from 'node:fs';import path from 'node:path';import zlib from 'node:zlib';import assert from 'node:assert/strict';import {createHash} from 'node:crypto';
import {moderateRecruitment,recruitmentEvidence} from '../../supabase/functions/manage-matches/recruitment-evidence.ts';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
import {competitionJSON} from '../../supabase/functions/manage-matches/simulation/competition/index.ts';
import {operationsView} from '../../supabase/functions/manage-matches/v2/operations.ts';
const [dec,jan,cal]=process.argv.slice(2);const read=(d,f)=>JSON.parse(fs.readFileSync(path.join(d,f))),hash=x=>createHash('sha256').update(competitionJSON(x)).digest('hex');
const input=read(jan,'input.json'),baseline=read(cal,'moderate.json'),summary=read(dec,'summary.json'),active=new Map(operationsView(read(dec,'final-journal.json')).active.map(a=>[a.fixtureId,a]));
const matches=summary.rows.map(row=>{const r=JSON.parse(zlib.gunzipSync(fs.readFileSync(path.join(dec,row.accepted.slotId+'.json.gz')))).payload.result,a=active.get(row.accepted.fixtureId);assert.equal(hash(r),a.resultSHA256);return {fixtureId:a.fixtureId,resultId:a.id,resultSHA256:a.resultSHA256,teamIds:a.teamIds,playingSeconds:r.playingSeconds,players:r.players,availability:a.availability.players};});
const policy=moderateRecruitment(input.players,matches);assert.equal(Object.keys(policy.evidence).length,630);
assert.deepEqual(recruitmentEvidence(input.players,[...matches].reverse()),policy.evidence);
const actual=await calculateTransition(input,policy);assert.deepEqual(actual.transactions,baseline.transactions);assert.deepEqual(actual.rosters,baseline.rosters);assert.deepEqual(actual.development,baseline.development);
assert.throws(()=>recruitmentEvidence(input.players,[...matches,matches[0]]),/Invalid accepted recruitment match/);
const wrong=structuredClone(matches[0]);wrong.players[0].secondsPlayed=wrong.playingSeconds+100;assert.throws(()=>recruitmentEvidence(input.players,[wrong]),/Invalid accepted player evidence/);
const missing=structuredClone(matches[0]);missing.players.pop();assert.throws(()=>recruitmentEvidence(input.players,[missing]),/Incomplete accepted recruitment stats/);
assert.deepEqual(recruitmentEvidence(input.players,[]),{});
console.log(JSON.stringify({status:'passed',matches:matches.length,evidencePlayers:Object.keys(policy.evidence).length,identicalTransactions:true,identicalRosters:true,orderIndependent:true,invalidEvidenceRejected:true}));
