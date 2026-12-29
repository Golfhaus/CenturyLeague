import {useEffect,useState} from 'react';
import {ClubBadge} from './Brand';
import {shortDate} from './lib/player-profile';
import {supabase} from './lib/supabase';
import type {DirectoryTarget,RecentResult} from './lib/club-profile';
import type {useClubLeagues} from './ClubLeagues';

type ViewProps={branded:boolean;onOpen:(target:DirectoryTarget)=>void};
type Opponent={id:string;name:string};
type Page={count:number;matches:RecentResult[]};

export function ResultList({rows,branded,onOpen,includeClub=false}:ViewProps&{rows:RecentResult[];includeClub?:boolean}){
  return <div className="profile-results">{rows.map(r=>
    <article key={r.fixture_id+':'+r.club_id}><div><small>{r.competition_name} · {r.match_date?shortDate(r.match_date):'Accepted '+shortDate(r.accepted_at)}</small>{includeClub&&<strong>{r.club_name}</strong>}</div>
      <div className="club-result-opponent">{r.opponent_id&&r.opponent_name?<button className="profile-inline-link" onClick={()=>onOpen({kind:'club',id:r.opponent_id!})}><ClubBadge name={r.opponent_name} branded={branded}/></button>:r.opponent_name??'Opponent unavailable'}</div>
      <strong className="club-result-score">{r.points_for}–{r.points_against}</strong><span className={'workflow-tag '+(r.won?'complete':'waiting')}>{r.won?'W':'L'}</span>
    </article>)}
  </div>;
}

function Pairing({club,opponent,branded,onOpen}:ViewProps&{club:string;opponent:string}){
  const [offset,setOffset]=useState(0);
  const [page,setPage]=useState<Page|null>();
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let live=true;
    setPage(undefined);
    if(!supabase){setPage(null);return;}
    void supabase.rpc('registry_club_opponents_v1',{p_club:club,p_opponent:opponent,p_offset:offset})
      .then(({data,error})=>{if(live)setPage(error||!data?null:data as unknown as Page);},
        ()=>{if(live)setPage(null);});
    return ()=>{live=false;};
  },[club,opponent,offset,retry]);
  if(page===undefined)return <p role="status">Loading matches…</p>;
  if(page===null)return <p role="alert">Match history unavailable. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>;
  if(!page.count)return <p className="profile-empty">No previous matches</p>;
  const end=offset+page.matches.length;
  return <>
    <ResultList rows={page.matches} branded={branded} onOpen={onOpen}/>
    {(offset>0||end<page.count)&&<div className="directory-pagination">
      <button disabled={!offset} onClick={()=>setOffset(Math.max(0,offset-30))}>← Previous</button>
      <span>{offset+1}–{end} of {page.count}</span>
      <button disabled={end>=page.count} onClick={()=>setOffset(end)}>Next →</button>
    </div>}
  </>;
}

type Props=ViewProps&{club:string;memberships:ReturnType<typeof useClubLeagues>};
export function ClubMatchHistory({club,memberships,branded,onOpen}:Props){
  const {clubs,clubNames}=memberships;
  const [past,setPast]=useState<Opponent[]|null>();
  const [opponent,setOpponent]=useState('');
  const [retry,setRetry]=useState(0);
  useEffect(()=>{
    let live=true;
    setPast(undefined);
    if(!supabase){setPast(null);return;}
    void supabase.rpc('registry_club_opponents_v1',{p_club:club})
      .then(({data,error})=>{if(live)setPast(error||!Array.isArray(data)?null:data as unknown as Opponent[]);},
        ()=>{if(live)setPast(null);});
    return ()=>{live=false;};
  },[club,retry]);

  // Fold past opponents and peers from every shared league together by club ID.
  const choices=new Map((past??[]).map(c=>[c.id,c.name]));
  const own=clubs?.get(club);
  if(own&&clubs)for(const [id,keys] of clubs){
    const name=clubNames?.get(id);
    if(name&&[...keys].some(key=>own.has(key)))choices.set(id,name);
  }
  choices.delete(club);
  const options=[...choices].sort((a,b)=>a[1].localeCompare(b[1])||a[0].localeCompare(b[0]));
  return <section className="profile-stack opponent-history" aria-label="Match History Per Opponent">
    <h4>Match History Per Opponent</h4>
    {clubs===null&&<p role="alert">League memberships unavailable. Only previous opponents are listed.</p>}
    {past===null?<p role="alert">Opponents unavailable. <button onClick={()=>setRetry(n=>n+1)}>Retry</button></p>
      :past===undefined||clubs===undefined?<p role="status">Loading opponents…</p>
      :!options.length?<p className="profile-empty">No opponents available.</p>
      :<label className="competition-selector">Opponent
        <select value={opponent} onChange={e=>setOpponent(e.target.value)}>
          <option value="">Select an opponent</option>
          {options.map(([id,name])=><option key={id} value={id}>{name}</option>)}
        </select>
      </label>}
    {opponent&&<Pairing key={opponent} club={club} opponent={opponent} branded={branded} onOpen={onOpen}/>}
  </section>;
}
