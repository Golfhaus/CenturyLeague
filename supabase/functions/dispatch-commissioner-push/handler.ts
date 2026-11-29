type RPC={rpc(name:string,args:Record<string,unknown>):Promise<{data:any,error:any}>};
type Job={subscriptionId:string;noticeId:string;leaseId:string;subscription:{endpoint:string;keys:{p256dh:string;auth:string}}};
type RequestDetails={endpoint:string;headers:Record<string,string|number>;body:Uint8Array};
type Generate=(subscription:Job['subscription'],payload:string,options:Record<string,unknown>)=>RequestDetails;
export const validEndpoint=(endpoint:string)=>/^https:\/\/fcm\.googleapis\.com\/(fcm\/send\/|wp\/)[A-Za-z0-9_:/.-]+$/.test(endpoint)&&endpoint.length<=2048;
const response=(status:number,body:Record<string,unknown>)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
export function createPushHandler(dbFactory:()=>RPC,generate:Generate,send:typeof fetch=fetch){
 return async(req:Request)=>{
  const token=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];if(req.method!=='POST'||!token)return response(401,{error:'Authentication required'});
  try{
   const db=dbFactory(),claim=await db.rpc('claim_commissioner_push_v1',{p_token:token});if(claim.error)return response(claim.error.code==='28000'?401:503,{error:'Push unavailable'});
   const {jobs,publicKey,privateKey}=claim.data as {jobs:Job[];publicKey:string;privateKey:string};
   if(!Array.isArray(jobs)||jobs.length>12)throw Error('Invalid push claim');
   const receipts=await Promise.all(jobs.map(async job=>{
    let outcome='failed';
    try{
     if(!validEndpoint(job.subscription.endpoint))throw Error('Unsupported endpoint');
     const hash=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(job.noticeId))),x=>x.toString(16).padStart(2,'0')).join('');
     const payload=JSON.stringify({title:'Century League — commissioner attention',body:'Open the Registry to review an urgent operational notice.',tag:'century-'+hash.slice(0,32),test:job.noticeId.startsWith('push-test:')});
     const details=generate(job.subscription,payload,{vapidDetails:{subject:'https://golfhaus.github.io/CenturyLeague/',publicKey,privateKey},TTL:3600,urgency:'high',topic:hash.slice(0,32)});
     if(details.endpoint!==job.subscription.endpoint||!validEndpoint(details.endpoint))throw Error('Invalid push destination');
     const headers=Object.fromEntries(Object.entries(details.headers).map(([k,v])=>[k,String(v)]));
     try {
      const res=await send(details.endpoint,{method:'POST',headers,body:new Uint8Array(details.body),redirect:'error',signal:AbortSignal.timeout(12000)});
      outcome=res.ok?'sent':res.status===404||res.status===410?'gone':res.status===429||res.status>=500?'retry':'failed';
     }catch{outcome='retry';}
    }catch{/* Invalid subscription or encryption is terminal; no private values logged. */}
    const finished=await db.rpc('finish_commissioner_push_v1',{p_token:token,p_subscription:job.subscriptionId,p_notice:job.noticeId,p_lease:job.leaseId,p_outcome:outcome});
    return {recorded:!finished.error&&Boolean(finished.data?.recorded),outcome};
   }));
   return response(200,{claimed:jobs.length,recorded:receipts.filter(x=>x.recorded).length,sent:receipts.filter(x=>x.outcome==='sent'&&x.recorded).length});
  }catch{return response(503,{error:'Push unavailable'});}
 };
}
