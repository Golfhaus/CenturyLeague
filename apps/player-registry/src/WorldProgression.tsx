import {useEffect,useState} from 'react';
import {request} from './lib/match-api';
type Population={pool:string;month:string;status:string;clear:boolean|null;completedAt:string|null;lastOutcome:string|null;updatedAt:string|null};
type Plan={id:string;pool:string;month:string;status:string;lastOutcome:string|null;updatedAt:string|null};
type CompetitionStage={scope_id:string;stage:string;outcome:string;updated_at:string};
type Status={populations:Population[];plans:Plan[];dispatcherEnabled:boolean};
const describe=(status:string)=>(({'completed':'Completed','not-due':'Not yet due','due':'Awaiting automatic assessment','disabled':'Disabled','registered':'Official competition registered','ready':'Ready for automatic registration','waiting-checkpoint':'Awaiting population checkpoint','waiting-release':'Release prerequisites outstanding','technical-attention':'Technical attention required','decision-required':'Sporting decision required','review-required':'Canonical evidence changed · review required','deferred-match-activity':'Unresolved match activity','already-completed':'Already completed'} as Record<string,string>)[status]??status);
export default function WorldProgression(){
 const [stages,setStages]=useState<CompetitionStage[]>([]);
 const [data,setData]=useState<Status|null>(null),[error,setError]=useState(''),[busy,setBusy]=useState(false);
 async function refresh(){setBusy(true);setError('');try{const [world,competitionStages]=await Promise.all([request<Status>({action:'registry-world-progression-status'}),request<CompetitionStage[]>({action:'registry-autonomous-status'})]);setData(world);setStages(competitionStages);}catch(e){setError(e instanceof Error?e.message:'Status unavailable');}finally{setBusy(false);}}
 useEffect(()=>{void refresh();},[]);
 return <section className="workflow-panel generate-stack"><h3>Automatic world progression</h3><p>Calendar assessments are population-owned. A deferred population or competition does not prevent independent work. The scheduler and release gates must be qualified before activation.</p>
 <button disabled={busy} onClick={()=>void refresh()}>{busy?'Refreshing…':'Refresh status'}</button>{error&&<p role="alert">{error}</p>}
 {data&&<><p><strong>Dispatcher:</strong> {data.dispatcherEnabled?'Enabled':'Not released'}</p><h4>Monthly population checkpoints</h4><p>01:00 Eastern on the first day of each month. Maintenance interval: midnight–03:00 Eastern.</p>
 {data.populations.length?<ul className="workflow-checklist">{data.populations.map(p=><li key={p.pool}><span>{p.pool} · {p.month.slice(0,7)}</span><strong>{describe(p.status)}{p.clear===false?' · match activity unresolved':''}{p.completedAt?' · '+new Date(p.completedAt).toLocaleString():''}{p.status==='due'&&p.lastOutcome?' · last attempt: '+describe(p.lastOutcome):''}</strong></li>)}</ul>:<p>No configured population due records.</p>}
 <h4>Approved season transitions</h4>{data.plans.length?<ul className="workflow-checklist">{data.plans.map(p=><li key={p.id}><span>{p.pool} · {p.month.slice(0,7)}<br/><small>{p.id}</small></span><strong>{describe(p.status)}{p.lastOutcome&&p.lastOutcome!==p.status?' · last attempt: '+describe(p.lastOutcome):''}</strong></li>)}</ul>:<p>No released current-month automatic plans.</p>}<p>Activation requires an approved opening date and released runner configuration. Existing match and sporting receipts remain authoritative.</p><h4>Autonomous competition stages</h4>{stages.length?<ul className="workflow-checklist">{stages.map(s=><li key={s.scope_id+':'+s.stage}><span>{s.stage} · {s.scope_id}<br/><small>{new Date(s.updated_at).toLocaleString()}</small></span><strong>{describe(s.outcome)}</strong></li>)}</ul>:<p>No recorded automatic competition stages.</p>}</>}
 </section>;
}
