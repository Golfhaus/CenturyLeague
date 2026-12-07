import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';
import {request} from './lib/match-api';
import {acceptedResult,upcomingFixtures} from './lib/dashboard-projection';
import type {RunnerControl,Upcoming} from './lib/dashboard-projection';
import {ClubBadge} from './Brand';

type Result=NonNullable<ReturnType<typeof acceptedResult>>;
function eastern(date:string,withTime=false){return new Date(date).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',...(withTime?{hour:'numeric',minute:'2-digit',timeZoneName:'short'}:{})});}

export default function SportingDashboard({commissioner,onCompetition,history=false}:{commissioner:boolean;onCompetition:(id:string)=>void;history?:boolean}){
 const [results,setResults]=useState<Result[]>([]),[upcoming,setUpcoming]=useState<Upcoming[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[scheduleLoading,setScheduleLoading]=useState(commissioner&&!history),[scheduleError,setScheduleError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
   let live=true;setLoading(true);setError('');
   async function load(){
    if(!supabase)throw Error('Registry not configured');
    // The existing security-invoker view only exposes accepted_at for non-voided results.
    // Query a bounded summary rather than downloading match evidence or replay payloads.
    const {data,error}=await supabase.from('competition_fixture_status')
      .select('id,competition_id,accepted_at,teams,scores,competitions!inner(name,classification,competition_category)')
      .eq('competitions.classification','competitive').not('accepted_at','is',null)
      .order('accepted_at',{ascending:false}).order('id',{ascending:true}).limit(history?50:8);
    if(error)throw error;
    if(live)setResults((data??[]).map(acceptedResult).filter((r):r is Result=>r!==null));
   }
   load().catch(e=>{if(live){setResults([]);setError(e.message??'Unable to read official results.');}}).finally(()=>{if(live)setLoading(false);});
   return()=>{live=false;};
 },[refresh,history]);
 useEffect(()=>{
   if(!commissioner||history)return;
   let live=true;setScheduleLoading(true);setScheduleError('');
   // Reuse the existing commissioner-only regular-season status adapter.
   // No automatic polling: reload on opening the dashboard or explicit refresh.
   request<RunnerControl[]>({action:'official-regular-runner-status'}).then(data=>{if(live)setUpcoming(upcomingFixtures(data,Date.now()));})
     .catch(e=>{if(live){setUpcoming([]);setScheduleError(e.message??'Unable to read registered kickoffs.');}})
     .finally(()=>{if(live)setScheduleLoading(false);});
   return()=>{live=false;};
 },[refresh,commissioner,history]);
 return <section className="sporting-dashboard">
   <div className="sporting-heading"><div><h3>{history?'Official result history':'Around the league'}</h3><p>{history?'Latest 50 accepted competitive results.':'Accepted official results and registered upcoming fixtures.'} No exhibitions or research matches.</p></div><button className="primary-button" disabled={loading||scheduleLoading} onClick={()=>setRefresh(n=>n+1)}>Refresh</button></div>
   <div className={history?'sporting-columns history':'sporting-columns'}>
     {!history&&<article className="sporting-panel"><h4>Upcoming matches</h4>
       {!commissioner?<p className="sporting-muted">The registered kickoff feed is currently restricted to commissioner access. Viewer scheduling will be available when the public projection is qualified.</p>:scheduleLoading?<p>Loading registered fixtures…</p>:scheduleError?<p role="alert">Upcoming matches unavailable: {scheduleError}</p>:!upcoming.length?<p>No future match jobs in enabled regular-season runners.</p>:<ul className="sporting-list">{upcoming.map(f=><li key={f.fixtureId} className="sporting-match">
         <small>{eastern(f.kickoffAt,true)} · {f.stage}</small>
         <ClubBadge name={f.home}/><ClubBadge name={f.away}/>
         <div className="sporting-meta"><span className="status-tag">{f.displayStatus}</span><button className="link-button" onClick={()=>onCompetition(f.competitionId)}>Competition →</button></div>
       </li>)}</ul>}
       {commissioner&&<small className="sporting-muted">Registered regular-season runner only; unregistered plans and conditional unmaterialized matches are excluded.</small>}
     </article>}
     <article className="sporting-panel"><h4>{history?'Recent historical results':'Recent results'}</h4>
       {loading?<p>Loading accepted results…</p>:error?<p role="alert">Results unavailable: {error}</p>:!results.length?<p>No accepted official competitive results returned.</p>:<ul className="sporting-list">{results.map(r=><li key={r.id} className="sporting-match">
         <small>{r.competitionName} · accepted {eastern(r.acceptedAt)}</small>
         {r.teams.map((name,i)=><div className="score-row" key={i}><ClubBadge name={name} branded={r.category==='men'}/><strong className="sporting-score">{r.scores[i]}</strong></div>)}
         {commissioner&&<button className="link-button" onClick={()=>onCompetition(r.competitionId)}>Competition →</button>}
       </li>)}</ul>}
     </article>
   </div>
 </section>;
}
