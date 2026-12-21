import {movementDue} from './movement-calendar.ts';
import {transitionSteps,type Input,type RecruitmentPolicy} from './season-transition.ts';

type Receipt={day:string;digest:string};
type Event=Extract<Awaited<ReturnType<ReturnType<typeof transitionSteps>['next']>>,{done?:false}>['value'];
// Implement with a locked transition, unique (plan, day) and atomic journal + roster updates.
export interface MovementStore {
 history(plan:string):Promise<Receipt[]>;
 appendOnce(plan:string,expectedLength:number,event:Event,digest:string):Promise<boolean>;
}
export async function runMovementRound(store:MovementStore,plan:string,now:Date,
 input:Input,checkpointComplete:boolean,policy?:RecruitmentPolicy){
 if(!input.firstMatchday||input.founding||!plan) throw Error('An approved ordinary fixture plan is required');
 const opening=new Date(Date.parse(input.lastMatch+'T00:00:00Z')+86400000).toISOString().slice(0,10);
 const history=await store.history(plan);
 const due=movementDue(now,opening,input.firstMatchday,new Set(history.map(r=>r.day)));
 if(!due) return false;
 if(due>=input.nextStart&&!checkpointComplete) throw Error('Population checkpoint pending');
 let index=0;
 for await(const event of transitionSteps(input,policy)){
  const bytes=new TextEncoder().encode(JSON.stringify(event));
  const digest=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',bytes)),b=>b.toString(16).padStart(2,'0')).join('');
  if(event.day===due){
   if(index!==history.length) throw Error('Unexpected movement history');
   return store.appendOnce(plan,index,event,digest);
  }
  const prior=history[index++];
  if(!prior||prior.day!==event.day||prior.digest!==digest) throw Error('Prior movement differs from replay');
 }
 throw Error('No matching round');
}
