import assert from 'node:assert/strict';
import {authorizeRegistryAction as auth} from '../supabase/functions/manage-matches/registry-access.ts';
import {dispatchRegistryRequest as dispatch} from '../supabase/functions/manage-matches/registry-dispatch.ts';
const A='00000000-0000-4000-8000-000000000001', actor={id:A,role:'commissioner'}, reason='  Verify official result evidence.  ';
const can=(grants,action,r=reason,legacy='commissioner')=>auth(legacy,grants,{action,technicalReason:r});
for(const action of ['official-create','official-command','season-register','season-finalize','create-exhibition','official-regular-makeup-register']){
 assert.equal(can(['commissioner'],action).audit,false);assert.throws(()=>can(['technical'],action),{status:403});
}
for(const action of ['simulate','accept','verify','official-simulate','official-accept','official-verify','official-replace','official-advance','official-v2-advance','official-v2-weather','official-runner-control','official-runner-retry','official-regular-runner-control','official-regular-runner-retry','rehearsal-create','rehearsal-simulate','rehearsal-accept','rehearsal-verify','rehearsal-replace','rehearsal-command']){
 assert.equal(can(['technical'],action).reason,reason.trim());assert.throws(()=>can(['commissioner'],action),{status:403});assert.throws(()=>can(['technical'],action,''),{status:400});
}
assert.equal(can(['viewer'],'list',reason,'viewer').audit,false);
assert.throws(()=>can(['technical'],'simulate',reason,'viewer'),{status:403});
assert.throws(()=>can(['commissioner','technical'],'unknown'),{status:403});
assert.throws(()=>can([],'list'),{status:403});
assert.deepEqual(auth('commissioner',['technical'],{action:'official-verify',technicalReason:reason,fixtureId:A,planId:'bad',secret:'not logged'}).target,{fixtureId:A});
const body={action:'official-verify',technicalReason:reason,fixtureId:A};
let calls=[],invocations=0,failAt='',throwAt='';
const db={async rpc(name,args){calls.push([name,args]);if(name===throwAt)throw Error('offline');return {data:[],error:name===failAt?{}:null};}};
const handle=async()=>{invocations++;return {ok:true}};
const run=(h=handle)=>dispatch(db,actor,['technical'],body,h);
assert.deepEqual(await run(),{ok:true});assert.equal(invocations,1);assert.equal(calls[0][1].p_reason,reason.trim());assert.equal(calls[1][1].p_id,calls[0][1].p_id);assert.equal(calls[1][1].p_outcome,'succeeded');
calls=[];failAt='registry_technical_begin_v1';await assert.rejects(run(),{status:503});assert.equal(invocations,1);assert.equal(calls.length,1);
failAt='';throwAt='registry_technical_begin_v1';await assert.rejects(run(),{status:503});assert.equal(invocations,1);
throwAt='';calls=[];await assert.rejects(run(async()=>{throw Error('handler failed')}),/handler failed/);assert.equal(calls[1][1].p_outcome,'failed');
calls=[];throwAt='registry_technical_finish_v1';await assert.rejects(run(),{status:503});assert.equal(invocations,2);assert.equal(calls.length,2);
throwAt='';calls=[];await assert.rejects(dispatch(db,actor,['commissioner'],body,handle),{status:403});assert.equal(calls.length,0);assert.equal(invocations,2);
console.log('Registry authorization and receipt dispatch assertions passed.');
