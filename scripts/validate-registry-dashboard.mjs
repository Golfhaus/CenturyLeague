import assert from 'node:assert/strict';
import {acceptedResult,upcomingFixtures} from '../apps/player-registry/src/lib/dashboard-projection.ts';
import {clubBrand,leagueEmblem} from '../apps/player-registry/src/lib/club-branding.ts';
const accepted={id:'f',competition_id:'c',accepted_at:'2026-12-08T01:00:00Z',teams:[{name:'A'},{name:'B'}],scores:[100,72],competitions:{name:'League',classification:'competitive',competition_category:'men'}};
assert.deepEqual(acceptedResult(accepted)?.scores,[100,72]);
assert.equal(acceptedResult({...accepted,accepted_at:null}),null);
assert.equal(acceptedResult({...accepted,competitions:{...accepted.competitions,classification:'exhibition'}}),null);
assert.equal(acceptedResult({...accepted,scores:[100,null]}),null);
assert.equal(acceptedResult({...accepted,teams:[{name:'A'}]}),null);
const now=Date.parse('2026-12-08T00:00Z');
const job=(id,status,kickoffAt='2026-12-09T00:00Z',extra={})=>({fixtureId:id,phase:'match',home:'A',away:'B',stage:'I',kickoffAt,status,...extra});
const controls=[{planId:'a',month:'2026-12',enabled:true,paused:false,completedAt:null,jobs:[job('future','queued'),job('held','queued','2026-12-08T01:00Z',{emergencyHeld:true}),job('accepted','accepted'),job('obsolete','superseded'),job('past','queued','2026-12-07T00:00Z'),job('weather','queued','2026-12-10T00:00Z',{phase:'weather'})]},
{planId:'b',month:'2026-12',enabled:true,paused:true,completedAt:null,jobs:[job('paused','queued','2026-12-10T00:00Z')]},
{planId:'disabled',month:'2026-12',enabled:false,paused:false,completedAt:null,jobs:[job('disabled','queued')]},
{planId:'completed',month:'2026-12',enabled:true,paused:false,completedAt:'2026-12-09T00:00Z',jobs:[job('completed','queued')]}];
assert.deepEqual(upcomingFixtures(controls,now).map(r=>[r.fixtureId,r.displayStatus]),[['held','Emergency suspension'],['future','Scheduled'],['paused','Runner paused']]);
assert.equal(upcomingFixtures(controls,now,1).length,1);
assert.equal(clubBrand('Unknown'),undefined);
assert.equal(clubBrand('__proto__'),undefined);
assert.equal(clubBrand('Hampden Works CC')?.primary,'#A74727');
assert.ok(leagueEmblem.startsWith('data:image/webp;base64,'));
console.log('Registry dashboard and branding assertions passed');
