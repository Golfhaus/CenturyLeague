// One-window sensitivity, not a sequential alternate path. Keep the same evidence and lifecycle seed.
import fs from 'node:fs';import assert from 'node:assert/strict';
import {calculateTransition} from '../../supabase/functions/manage-matches/season-transition.ts';
const [inputFile,openingFile,out]=process.argv.slice(2),input=JSON.parse(fs.readFileSync(inputFile)),opening=JSON.parse(fs.readFileSync(openingFile)).result,old=new Map(input.players.filter(p=>p.teamId).map(p=>[p.id,p.teamId]));
const variants=[{name:'higher-disruption-cost',changeFriction:.20},{name:'substantially-higher-disruption-cost',changeFriction:.35},{name:'slightly-higher-margins',freeAgentMargin:.45,exchangeMargin:.55},{name:'both',changeFriction:.20,freeAgentMargin:.45,exchangeMargin:.55}];
const rows=[];
for(const {name,...adjust} of variants){const r=await calculateTransition(input,{...opening.recruitmentPolicy,...adjust});
 assert.equal(JSON.stringify(r.development),JSON.stringify(opening.development));assert.equal(JSON.stringify(r.attrition),JSON.stringify(opening.attrition));assert.equal(r.summary.rostered,630);
 const ids=new Map(r.players.map(p=>[p.id,p])),changed=[...old].filter(([id,c])=>ids.get(id)?.teamId!==c).length;
 rows.push({name,parameters:adjust,changed,signings:r.summary.signings,exchanges:r.summary.exchanges,under23Arrivals:r.players.filter(p=>p.teamId&&old.get(p.id)!==p.teamId&&p.ageYears<23).length});console.log(JSON.stringify(rows.at(-1)));
}
fs.writeFileSync(out,JSON.stringify({scope:'opening-only frozen December-January sensitivity; not sequential alternate trajectories',rows},null,2)+'\n',{flag:'wx'});
