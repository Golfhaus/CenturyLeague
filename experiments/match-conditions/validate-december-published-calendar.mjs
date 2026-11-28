import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import {buildPlan} from '../../supabase/functions/manage-matches/season-format.ts';
const read=async p=>JSON.parse(await fs.readFile(new URL(p,import.meta.url)));
const policy=await read('../../docs/season-management/century-league-v1.json');
const {expected}=await read('./fixtures/inaugural-ranking-2026-11-28.json');
// Letters refer to the published PDF division slot numbers, not its ordering of fixtures.
const labels={Championship:['A','B'],'Division One':['C','D','G','H'],'Division Two':['E','F','O','P'],'Division Three':['I','J','M','N'],'Division Four':['K','L','Q','R']};
const id=letter=>'00000000-0000-4000-8000-'+String(letter.charCodeAt(0)-64).padStart(12,'0');
const membership=Object.fromEntries(Object.entries(labels).map(([stage,l])=>[stage,l.map(id)]));
for(const [stage,names] of Object.entries(expected))assert.equal(names.length,labels[stage].length);
const plan=await buildPlan({id:id('Z'),leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2026-12',timeZone:'America/New_York',policy,membership,openingTuesday:'2026-12-08'});
const reverse=Object.fromEntries(Object.values(labels).flat().map(l=>[id(l),l]));
// Transcribed from the published Nov 28 calendar; visiting club first, host second.
const pdf={
 '08 19:00':'HC GD RK QL',
 '09 19:00':'PE OF NI MJ',
 '11 19:00':'CG',
 '12 14:00':'EO JN LR',
 '12 19:00':'FP IM KQ',
 '13 14:00':'DH',
 '13 18:00':'BA',
 '15 19:00':'EF OP IJ KL',
 '16 19:00':'CD GH MN QR',
 '18 19:00':'EP',
 '19 14:00':'DG JM LQ',
 '19 19:00':'FO IN KR',
 '20 14:00':'CH',
 '20 18:00':'AB',
 '22 19:00':'OE PF MI NJ',
 '23 19:00':'GC HD QK RL',
 '25 19:00':'FE',
 '26 14:00':'HG LK RQ',
 '26 19:00':'JI PO NM',
 '27 14:00':'DC',
 '27 18:00':'BA',
};
const actual={};const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'America/New_York',day:'2-digit',hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
for(const f of plan.slots){const parts=Object.fromEntries(fmt.formatToParts(new Date(f.startsAt)).map(p=>[p.type,p.value]));const k=parts.day+' '+parts.hour+':'+parts.minute;(actual[k]??=[]).push(reverse[f.awayTeamId]+reverse[f.homeTeamId]);}
const normalize=o=>Object.fromEntries(Object.entries(o).map(([k,v])=>[k,(typeof v==='string'?v.split(' '):v).sort()]));
assert.deepEqual(normalize(actual),normalize(pdf));assert.equal(plan.slots.filter(f=>f.conditional).length,1);assert.equal(plan.slots.find(f=>f.conditional).startsAt,'2026-12-27T23:00:00.000Z');
console.log(JSON.stringify({status:'passed',publishedCalendarSlots:51,guaranteed:50,conditional:1,holiday:'2026-12-25 19:00 ET',namedDivisionalSlots:16}));
