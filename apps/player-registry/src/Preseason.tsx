import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';
import {ClubBadge} from './Brand';
import {formatKickoff} from './lib/competition-reference';
import type {DirectoryTarget} from './lib/club-profile';

type Placement={id:string;name:string;division:string;previous:string|null};
type Slot={division:string;round:number;startsAt:string;home:string;away:string;conditional:boolean;venue:string|null};
export type Preseason={month:string;previousMonth:string;divisions:string[];clubs:Placement[];fixtures:Slot[]};

export const seasonLabel=(month:string)=>new Date(month+'-01T00:00:00Z').toLocaleDateString('en-US',{month:'long',year:'numeric',timeZone:'UTC'});

export async function readPreseason(){
  if(!supabase)return null;
  const {data,error}=await supabase.rpc('registry_preseason_v1');
  if(error)throw Error('Preseason unavailable');
  return data as unknown as Preseason|null;
}

export function usePreseason(refresh:number){
  const [state,setState]=useState<{plan:Preseason|null;failed:boolean}>();
  useEffect(()=>{
    let live=true;
    setState(undefined);
    void readPreseason().then(plan=>{if(live)setState({plan,failed:false});},
      ()=>{if(live)setState({plan:null,failed:true});});
    return ()=>{live=false;};
  },[refresh]);
  return state;
}

function movement(plan:Preseason,club:Placement){
  if(!club.previous)return 'New entry';
  if(club.previous===club.division)return 'Retained';
  const from=plan.divisions.indexOf(club.previous),to=plan.divisions.indexOf(club.division);
  return from<0||to<0?'Division changed':to<from?'Promoted ↑':'Relegated ↓';
}

export function PlacementSummary({plan,id,compact=false}:{plan?:Preseason|null;id:string;compact?:boolean}){
  const club=plan?.clubs.find(c=>c.id===id);
  if(!plan||!club)return null;
  return <div className="preseason-placement">
    <small>Preseason · {seasonLabel(plan.month)}</small>
    <div>{!compact&&'Current division · '}<strong>{club.division}</strong> · {movement(plan,club)}</div>
    {!compact&&club.previous&&<small>Previous division · {club.previous} · {seasonLabel(plan.previousMonth)}</small>}
  </div>;
}

type Props={plan:Preseason;division:string;setDivision:(value:string)=>void;onOpen:(target:DirectoryTarget)=>void};
export function PreseasonView({plan,division,setDivision,onOpen}:Props){
  const selected=plan.divisions.includes(division)?division:'';
  const fixtures=plan.fixtures.filter(f=>!selected||f.division===selected);
  const link=(id:string)=>{
    const club=plan.clubs.find(c=>c.id===id);
    return club?<button className="profile-inline-link" onClick={()=>onOpen({kind:'club',id})}>
      <ClubBadge name={club.name} branded/>
    </button>:'Club unavailable';
  };
  return <section className="profile-stack preseason-view">
    <div><p className="eyebrow">Century League Men's · Preseason</p>
      <h3>{seasonLabel(plan.month)}</h3>
      <p>Approved placements and fixtures. Results and standings will appear in the registered competition.</p>
    </div>
    <label className="competition-selector">Division
      <select aria-label="Preseason division" value={selected} onChange={e=>setDivision(e.target.value)}>
        <option value="">All divisions</option>
        {plan.divisions.map(d=><option key={d}>{d}</option>)}
      </select>
    </label>
    <div className="directory-grid">{plan.divisions.filter(d=>!selected||d===selected).map(d=>
      <article key={d} className="sporting-panel"><h4>{d}</h4>
        {plan.clubs.filter(c=>c.division===d).map(c=><div key={c.id}>{link(c.id)} <small>{movement(plan,c)}</small></div>)}
      </article>)}</div>
    <h4>Fixtures · {fixtures.length}</h4>
    <div className="competition-fixtures">{fixtures.map(f=>
      <article key={[f.startsAt,f.home,f.away].join('/')} className="sporting-panel competition-fixture">
        <div className="competition-fixture-heading"><small>{f.division} · Round {f.round} · {formatKickoff(f.startsAt)}</small>
          {f.conditional&&<span className="workflow-tag waiting">If needed</span>}</div>
        <div className="competition-fixture-teams"><div>{link(f.home)} <small>Home</small></div><div>{link(f.away)} <small>Away</small></div></div>
        {f.venue&&<small>{f.venue}</small>}
      </article>)}</div>
  </section>;
}
