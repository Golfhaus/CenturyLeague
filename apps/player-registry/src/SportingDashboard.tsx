import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';
import {acceptedResult} from './lib/dashboard-projection';
import type {ResultRow} from './lib/dashboard-projection';
import type {UpcomingFixture} from './lib/competition-reference';
import {ClubBadge} from './Brand';

type Result=NonNullable<ReturnType<typeof acceptedResult>>;
function eastern(date:string,withTime=false){return new Date(date).toLocaleString('en-US',{timeZone:'America/New_York',month:'short',day:'numeric',year:'numeric',...(withTime?{hour:'numeric',minute:'2-digit',timeZoneName:'short'}:{})});}

export default function SportingDashboard({commissioner,onCompetition,onMatch,history=false}:{commissioner:boolean;onCompetition:(id:string)=>void;onMatch?:(competitionId:string,fixtureId:string)=>void;history?:boolean}){
 const [results,setResults]=useState<Result[]>([]),[upcoming,setUpcoming]=useState<UpcomingFixture[]>([]);
 const [loading,setLoading]=useState(true),[error,setError]=useState(''),[scheduleLoading,setScheduleLoading]=useState(!history),[scheduleError,setScheduleError]=useState(''),[refresh,setRefresh]=useState(0);
 useEffect(()=>{
   let live=true;setLoading(true);setError('');
   async function load(){
    if(!supabase)throw Error('Registry not configured');
    const {data,error}=await supabase.rpc('registry_recent_competitive_results_v1',{p_limit:history?50:8});
    if(error)throw error;
    if(live)setResults(((data??[]) as unknown as ResultRow[]).map(acceptedResult).filter((r):r is Result=>r!==null));
   }
   load().catch(e=>{if(live){setResults([]);setError(e.message??'Unable to read official results.');}}).finally(()=>{if(live)setLoading(false);});
   return()=>{live=false;};
 },[refresh,history]);
 useEffect(()=>{
   if(history)return;
   let live=true;setScheduleLoading(true);setScheduleError('');
   async function load(){if(!supabase)throw Error('Registry connection unavailable');const {data,error}=await supabase.rpc('registry_upcoming_fixtures_v1',{p_limit:8});if(error)throw error;if(live)setUpcoming((data??[]) as unknown as UpcomingFixture[]);}
   load().catch(e=>{if(live){setUpcoming([]);setScheduleError(e.message??'Unable to read registered kickoffs.');}}).finally(()=>{if(live)setScheduleLoading(false);});
   return()=>{live=false;};
 },[refresh,history]);
 return <section className="sporting-dashboard">
   <div className="sporting-heading"><div><h3>{history?'Official result history':'Around the league'}</h3><p>{history?'Latest 50 accepted competitive results.':'Accepted official results and registered upcoming fixtures.'} No exhibitions or research matches.</p></div><button className="primary-button" disabled={loading||scheduleLoading} onClick={()=>setRefresh(n=>n+1)}>Refresh</button></div>
   <div className={history?'sporting-columns history':'sporting-columns'}>
     {!history&&<article className="sporting-panel"><h4>Upcoming matches</h4>
       {scheduleLoading?<p>Loading registered fixtures…</p>:scheduleError?<p role="alert">Upcoming matches unavailable: {scheduleError}</p>:!upcoming.length?<p>No future registered official match jobs.</p>:<ul className="sporting-list">{upcoming.map(f=><li key={f.fixture_id} className="sporting-match">
         <small>{eastern(f.kickoff_at,true)} · {f.round_id}</small>
         {f.teams.map((t,i)=><ClubBadge key={i} name={t.name} branded={f.category==='men'}/>)}
         <div className="sporting-meta"><span className="status-tag">{f.sport_status}</span><button className="link-button" onClick={()=>onCompetition(f.competition_id)}>Competition →</button></div>
       </li>)}</ul>}
       <small className="sporting-muted">Registered official match jobs only; unmaterialized reservations are excluded.</small>
     </article>}
     <article className="sporting-panel"><h4>{history?'Recent historical results':'Recent results'}</h4>
       {loading?<p>Loading accepted results…</p>:error?<p role="alert">Results unavailable: {error}</p>:!results.length?<p>No accepted official competitive results returned.</p>:<ul className="sporting-list">{results.map(r=><li key={r.id} className="sporting-match">
         <small>{r.competitionName} · accepted {eastern(r.acceptedAt)}</small>
         {r.teams.map((name,i)=><div className="score-row" key={i}><ClubBadge name={name} branded={r.category==='men'}/><strong className="sporting-score">{r.scores[i]}</strong></div>)}
         {onMatch?<button className="link-button" onClick={()=>onMatch(r.competitionId,r.id)}>Match summary →</button>:<button className="link-button" onClick={()=>onCompetition(r.competitionId)}>Competition →</button>}
       </li>)}</ul>}
     </article>
   </div>
 </section>;
}

