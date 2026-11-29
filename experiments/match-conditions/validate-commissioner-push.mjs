import assert from 'node:assert/strict';
import {createPushHandler,validEndpoint} from '../../supabase/functions/dispatch-commissioner-push/handler.ts';
const token='a'.repeat(64),endpoint='https://fcm.googleapis.com/wp/fictional-test',job={subscriptionId:'s',noticeId:'emergency:1',leaseId:'l',subscription:{endpoint,keys:{p256dh:'x',auth:'y'}}};
let jobs=[job],status=201,recorded=[],requests=[],dbCalls=0;
const db={async rpc(name,args){dbCalls++;if(name==='claim_commissioner_push_v1')return args.p_token===token?{data:{jobs,publicKey:'pub',privateKey:'private'},error:null}:{data:null,error:{code:'28000'}};recorded.push(args);return{data:{recorded:true},error:null};}};
const generate=(subscription,payload,options)=>{const p=JSON.parse(payload);assert.equal(p.title,'Century League — commissioner attention');assert.match(p.tag,/^century-[a-f0-9]{32}$/);assert.equal(p.body,'Open the Registry to review an urgent operational notice.');assert.equal(options.urgency,'high');assert.equal(options.topic.length,32);return {endpoint:subscription.endpoint,headers:{TTL:3600},body:new Uint8Array([1,2,3])}};
const send=async(url,options)=>{requests.push({url,options});return new Response(null,{status});};
const handler=createPushHandler(()=>db,generate,send),req=t=>new Request('https://dispatcher.test',{method:'POST',headers:t?{Authorization:'Bearer '+t}:{}});
assert.equal((await handler(req())).status,401);assert.equal(dbCalls,0);
assert.equal((await handler(req('b'.repeat(64)))).status,401);assert.equal(requests.length,0);
for(const [code,outcome] of [[201,'sent'],[410,'gone'],[429,'retry'],[503,'retry'],[400,'failed']]){status=code;const r=await handler(req(token));assert.equal(r.status,200);assert.equal(recorded.at(-1).p_outcome,outcome);assert.equal(requests.at(-1).options.redirect,'error');}
jobs=[{...job,subscription:{...job.subscription,endpoint:'https://example.com/anything'}}];const count=requests.length;await handler(req(token));assert.equal(requests.length,count);assert.equal(recorded.at(-1).p_outcome,'failed');
assert.equal(validEndpoint(endpoint),true);assert.equal(validEndpoint('https://fcm.googleapis.com.evil.example/wp/test'),false);
console.log(JSON.stringify({status:'passed',cases:8,externalSends:0}));
