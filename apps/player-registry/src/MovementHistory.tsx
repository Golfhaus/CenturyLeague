import {useEffect,useRef,useState} from 'react';
import type {DirectoryTarget} from './lib/club-profile';
import {usePageState} from './lib/use-registry-history';
import {request} from './lib/match-api';
import {supabase} from './lib/supabase';

type History={through?:string;roundCount?:number;seasonId:string;nextStart:string;entryClass:string|null;summary:{developed:number;retired:number;exited:number;signings:number;exchanges:number;rostered:number};transactions:{day:string;kind:string;playerId:string;playerName:string;from:string|null;to:string|null;conditional?:boolean;contested?:boolean}[]};
type Props={seasons:string[];onSeasons:(seasons:string[])=>void;visible:boolean;onOpen:(target:DirectoryTarget)=>void};

// History has player IDs but no pool. New entrants can precede registration.
async function playerPools(history:History){
 if(!supabase)throw Error('Registry not configured');
 const ids=[...new Set(history.transactions.map(t=>t.playerId).filter(Boolean))];
 const pools=new Map<string,string>();
 for(let i=0;i<ids.length;i+=50){
  const {data,error}=await supabase.from('player_registry_scoped').select('id,player_database_key').in('id',ids.slice(i,i+50));
  if(error)throw error;
  for(const p of data??[])if(p.id&&p.player_database_key)pools.set(p.id,p.player_database_key);
 }
 return pools;
}

// The movement feed supplies current club names only. Never guess between namesakes.
async function clubIds(){
 if(!supabase)throw Error('Registry not configured');
 const ids=new Map<string,string|null>();
 for(let i=0;;i+=500){
  const {data,error}=await supabase.from('teams').select('id,name').order('id').range(i,i+499);
  if(error)throw error;
  for(const c of data??[])ids.set(c.name,ids.has(c.name)?null:c.id);
  if(!data||data.length<500)return ids;
 }
}

const movementDate=new Intl.DateTimeFormat('en-US',{month:'short',day:'numeric',year:'numeric',timeZone:'UTC'});

function MovementDay({seasonId,day,count,children}:{seasonId:string;day:string;count:number;children:React.ReactNode}){
 const [open,setOpen]=usePageState(`movement:${seasonId}:${day}`,false);
 const label=/^\d{4}-\d{2}-\d{2}$/.test(day)?movementDate.format(new Date(day)):day;
 return <details className="movement-day" open={open} onToggle={e=>setOpen(e.currentTarget.open)}>
  <summary>{label} · {count} {count===1?'transaction':'transactions'}</summary>
  {open&&children}
 </details>;
}

function Season({history:h,clubs,open,onExpand,onOpen}:{history:History;open:boolean;clubs:Map<string,string|null>|null;onExpand:(value:boolean)=>void;onOpen:Props['onOpen']}){
 const [expanded,setExpanded]=useState(open&&h.transactions.length>0);
 const [pools,setPools]=useState<Map<string,string>|null>(null);
 const [failed,setFailed]=useState(false);
 useEffect(()=>{
  if(!expanded)return;
  let live=true;
  playerPools(h).then(data=>{if(live)setPools(data);}).catch(()=>{if(live)setFailed(true);});
  return ()=>{live=false;};
 },[expanded,h]);

 function club(name:string|null,empty:string){
  if(!name)return empty;
  const id=clubs?.get(name);
  return id?<button type="button" className="profile-inline-link" onClick={()=>onOpen({kind:'club',id})}>{name}</button>:name;
 }
 const days=new Map<string,History['transactions']>();
 for(const t of h.transactions){
  const group=days.get(t.day);
  if(group)group.push(t);
  else days.set(t.day,[t]);
 }
 return <details open={open} onToggle={e=>{
  if(e.target!==e.currentTarget)return;
  const next=e.currentTarget.open;
  if(next&&h.transactions.length)setExpanded(true);
  if(next!==open)onExpand(next);
 }}>
  <summary>{h.nextStart.slice(0,7)} · {h.through ? 'Through '+h.through+' · '+h.roundCount+' rounds' : h.summary.developed+' developed'} · {h.summary.signings} signings · {h.summary.exchanges} exchanges</summary>
  {!h.through&&<p>{h.summary.rostered} rostered · {h.summary.retired} retirements · {h.summary.exited} pool exits</p>}
  {h.entryClass&&<p>{h.entryClass}</p>}
  {failed&&<p role="status">Player links are temporarily unavailable.</p>}
  {[...days].sort(([a],[b])=>a.localeCompare(b)).map(([day,transactions])=>
   <MovementDay key={day} seasonId={h.seasonId} day={day} count={transactions.length}>
    <div className="match-table-wrap"><table>
     <thead><tr><th>Player</th><th>Type</th><th>From</th><th>To</th></tr></thead>
     <tbody>{transactions.map((t,i)=>{
      const pool=pools?.get(t.playerId);
      return <tr key={i}>
       <td>{pool?<button type="button" className="profile-inline-link" onClick={()=>onOpen({kind:'player',id:t.playerId,pool})}>{t.playerName}</button>
        :<>{t.playerName}{pools&&h.through&&<small> · Profile pending</small>}</>}</td>
       <td>{t.kind}{t.contested?' · contested':''}{t.conditional?' · conditional':''}</td>
       <td className="table-club">{club(t.from,'Free agent')}</td>
       <td className="table-club">{club(t.to,t.kind==='retirement'||t.kind==='pool-exit'?'Inactive':'Free agent')}</td>
      </tr>;
     })}</tbody>
    </table></div>
   </MovementDay>
  )}
 </details>;
}

export default function MovementHistory({visible,onOpen,seasons,onSeasons}:Props){
 const [history,setHistory]=useState<History[]|null>(null),[error,setError]=useState('');
 const [started,setStarted]=useState(seasons.length>0);
 const [clubs,setClubs]=useState<Map<string,string|null>|null>(null);
 const [clubError,setClubError]=useState(false);
 const lastLink=useRef<HTMLButtonElement|null>(null);
 useEffect(()=>{request<History[]>({action:'season-transition-history'}).then(setHistory).catch(e=>setError(e.message));},[]);
 useEffect(()=>{
  if(!started)return;
  let live=true;
  clubIds().then(data=>{if(live)setClubs(data);}).catch(()=>{if(live)setClubError(true);});
  return ()=>{live=false;};
 },[started]);
 useEffect(()=>{if(visible)lastLink.current?.focus({preventScroll:true});},[visible]);
 return <div hidden={!visible}>
  <section className="generator-panel generate-stack movement-history" onClick={e=>{if(e.target instanceof HTMLButtonElement)lastLink.current=e.target;}}>
   <h3>Season Development and Player Movement</h3>
   <p>Daily movement rounds run at 10 a.m. Eastern. The current window shows completed rounds through the date listed.</p>
   {error&&<p role="alert">{error}</p>}
   {!error&&!history&&<p>Loading career history…</p>}
   {history?.length===0&&<p>No registered transitions yet.</p>}
   {clubError&&<p role="status">Club links are temporarily unavailable.</p>}
   {history?.map(h=><Season key={h.seasonId} history={h} clubs={clubs} open={seasons.includes(h.seasonId)} onExpand={open=>{
    if(open&&h.transactions.length)setStarted(true);
    onSeasons(open?[...seasons,h.seasonId]:seasons.filter(id=>id!==h.seasonId));
   }} onOpen={onOpen}/>)}
  </section>
 </div>;
}
