import {usePageState} from './lib/use-registry-history';
import {useEffect,useMemo,useState} from 'react';
import type {IncidentCase,IncidentFixture} from './lib/discipline-evidence';
import type {SportingMatch} from './lib/competition-reference';
import {supabase} from './lib/supabase';

export type Competition={id:string;name:string};
type Tariff={
  caseId:string; playerId:string; name?:string; kind:string; matchDate:string|null;
  sourceResultId:string; decisionEventId?:string|null; matches?:number|null;
  reason:string; priorWarnings:number; priorSuspensions:number; reviewRange?:[number,number];
  disposition?:{id:string;matches:number;reason:string}|null;
};
type Ban={
  id:string; playerId:string; name?:string; sourceResultId:string; remaining:number;
  matches:number; servedBy:string[];
};
export type DisciplineDetail=Competition & {
  status:string;revision:number;fixtures:IncidentFixture[];
  disciplinePolicy?:string|null;disciplineTariffs?:Tariff[];
  incidents:(IncidentCase & {competitionId?:string;name:string;tariff?:Tariff|null})[];
  suspensions:Ban[];
  audit:{id:string;operation:{type:string;competitionId?:string;reason?:string;matchDate?:string}}[];
};

type Props={
  detail:DisciplineDetail;list:Competition[];busy:boolean;
  onOrigin:(id:string)=>void;onMatch:(competition:string,fixture:string)=>void;
};
function outcome(row:Tariff){
  if(row.kind==='warning')return 'Warning';
  if(row.kind==='automatic-suspension')return 'Automatic suspension';
  if(!row.disposition)return 'Pending';
  return row.disposition.matches===0?'Dismissed':'Commissioner suspension';
}

// Club at the time of the incident comes from the accepted match, never a current roster.
// Only read active sources until the Commissioner requests historical club filtering.
function useClubs(detail:DisciplineDetail,history:boolean,retry:number){
  const [clubs,setClubs]=useState<Record<string,Record<string,string>>>({});
  const [loading,setLoading]=useState(false);
  const [missing,setMissing]=useState(false);
  useEffect(()=>{
    let live=true;
    const sources=new Set(detail.suspensions.map(b=>b.sourceResultId));
    if(history)for(const row of detail.disciplineTariffs??[])sources.add(row.sourceResultId);
    const fixtures=detail.fixtures.filter(f=>f.status==='accepted'&&f.acceptedId&&sources.has(f.acceptedId));
    async function read(){
      setLoading(true);setMissing(false);
      const results:Record<string,Record<string,string>>={};
      let incomplete=false;
      for(const fixture of fixtures){
        if(!live)return;
        const result=fixture.acceptedId!;
        if(clubs[result]){results[result]=clubs[result];continue;}
        try{
          if(!supabase)throw Error();
          const {data,error}=await supabase.rpc('registry_competition_match_v1',{p_competition:detail.id,p_fixture:fixture.id});
          const match=data as unknown as SportingMatch;
          if(error||!match||match.competitionId!==detail.id||match.fixtureId!==fixture.id||
             match.teams.length!==2||match.teams.some((t,i)=>t.id!==fixture.teams[i]?.id))throw Error();
          const labels:Record<string,string>={};
          for(const p of match.players)if(p.id&&match.teams[p.side])labels[p.id]=match.teams[p.side].name;
          results[result]=labels;
        }catch{incomplete=true;}
      }
      if(live){setClubs(results);setMissing(incomplete);setLoading(false);}
    }
    void read();
    return ()=>{live=false;};
  },[detail,history,retry]);
  return {clubs,loading,missing};
}

export function DisciplineRecords({detail,list,onMatch,onOrigin,busy}:Props){
  const [query,setQuery]=usePageState(detail.id+'-query',''),[date,setDate]=usePageState(detail.id+'-date',''),[kind,setKind]=usePageState(detail.id+'-kind',''),[club,setClub]=usePageState(detail.id+'-club','');
  const [history,setHistory]=usePageState(detail.id+'-history',false),[retry,setRetry]=useState(0);
  const {clubs,loading,missing}=useClubs(detail,history,retry);
  const [focus,setFocus]=usePageState(detail.id+'-focus','');
  const sources=useMemo(()=>new Map(detail.fixtures.filter(f=>f.acceptedId&&f.status==='accepted').map(f=>[f.acceptedId!,f])),[detail]);
  const audit=useMemo(()=>new Map(detail.audit.map(e=>[e.id,e.operation])),[detail]);
  const bans=detail.suspensions;
  const receipts=detail.disciplineTariffs??[];
  const rows=receipts.filter(t=>outcome(t)!=='Pending').map(t=>{
    const label=outcome(t);
    const decision=t.disposition?.id??t.decisionEventId;
    const active=decision?bans.some(b=>b.id===decision):bans.some(b=>b.sourceResultId===t.sourceResultId&&b.playerId===t.playerId);
    const completed=!!decision&&!active&&sources.has(t.sourceResultId)&&
      (t.disposition?.matches??t.matches??0)>0;
    return {t,label,completed,team:clubs[t.sourceResultId]?.[t.playerId]};
  }).sort((a,b)=>(b.t.matchDate??'').localeCompare(a.t.matchDate??''));
  const options=[...new Set(rows.flatMap(r=>r.team?[r.team]:[]))].sort();
  const visible=rows.filter(({t,label,completed,team})=>
    (!query||(t.name??'').toLowerCase().includes(query.toLowerCase().trim()))&&(!date||date===t.matchDate)&&
    (!club||club===team)&&(!focus||focus===t.caseId)&&(!kind||kind===label||(kind==='Completed suspension'&&completed)));
  function clear(){setQuery('');setDate('');setKind('');setClub('');setFocus('');}
  function showDecision(id:string){
    clear();setFocus(id);
    document.getElementById('discipline-history')?.scrollIntoView({block:'start'});
  }
  return <>
    <section className="workflow-panel">
      <h3>Active suspensions · {bans.length}</h3>
      <p className="match-note">Across competitions in this category. Clubs refer to the match where the incident occurred.</p>
      {!bans.length?<p>No active suspensions.</p>:<div className="match-table-wrap"><table>
        <caption>Suspension service</caption>
        <thead><tr><th>Player</th><th>Club</th><th>Original ban</th><th>Served</th><th>Remaining</th><th>Source</th></tr></thead>
        <tbody>{bans.map(b=>{
          const fixture=sources.get(b.sourceResultId);
          const original=audit.get(b.sourceResultId);
          const origin=original?.type==='accept'&&list.find(c=>c.id===original.competitionId);
          const row=receipts.find(t=>t.disposition?.id===b.id||t.decisionEventId===b.id);
          const reason=row?.disposition?.reason||row?.reason||audit.get(b.id)?.reason;
          return <tr key={b.id}>
            <th scope="row">{b.name||'Player unavailable'}</th><td className="table-club">{clubs[b.sourceResultId]?.[b.playerId]||'—'}</td>
            <td>{b.matches??'—'}</td><td>{b.servedBy?.length??'—'}</td><td>{b.remaining}</td>
            <td className="table-prose">{fixture?fixture.matchDate+' · '+fixture.teams.map(t=>t.name).join(' v '):original?.matchDate}
              {origin&&origin.id!==detail.id&&<button className="link-button" disabled={busy} onClick={()=>onOrigin(origin.id)}>{origin.name} →</button>}
              {reason&&<p>{reason}</p>}
              {row&&outcome(row)!=='Pending'&&<button className="link-button" onClick={()=>showDecision(row.caseId)}>View decision →</button>}
            </td>
          </tr>;
        })}</tbody>
      </table></div>}
    </section>
    <section className="workflow-panel" id="discipline-history">
      <h3>Disciplinary history · {visible.length}</h3>
      <p className="match-note">Recorded tariff decisions for {detail.name}. Pending incidents appear above.</p>
      {rows.length>0&&<div className="match-controls">
        <label>Player<input type="search" value={query} onChange={e=>setQuery(e.target.value)}/></label>
        <label>Match date<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label>
        <label>Disposition<select value={kind} onChange={e=>setKind(e.target.value)}>
          <option value="">All decisions</option>
          {['Warning','Automatic suspension','Commissioner suspension','Dismissed','Completed suspension'].map(k=><option key={k}>{k}</option>)}
        </select></label>
        {!history?<button className="link-button" onClick={()=>setHistory(true)}>Load clubs for history</button>:
          <label>Club<select aria-label="Club" value={club} disabled={loading} onChange={e=>setClub(e.target.value)}>
            <option value="">All clubs</option>{options.map(t=><option key={t}>{t}</option>)}
          </select></label>}
        <button className="link-button" onClick={clear}>{focus?'Show all decisions':'Clear filters'}</button>
      </div>}
      {loading&&<p role="status">Checking recorded clubs…</p>}
      {missing&&<p role="alert">Some clubs could not be loaded. <button className="link-button" onClick={()=>setRetry(x=>x+1)}>Retry club lookup</button></p>}
      {!visible.length?<p>{rows.length?'No matching decisions.':'No recorded decisions for this competition.'}</p>:
        <div className="match-table-wrap"><table>
          <caption>Recorded decisions</caption>
          <thead><tr><th>Date / player</th><th>Disposition</th><th>Reason</th></tr></thead>
          <tbody>{visible.map(({t,label,team,completed})=>{
            const f=sources.get(t.sourceResultId);
            const count=t.disposition?.matches??t.matches;
            return <tr key={t.caseId}>
              <td><span className="table-value">{t.matchDate||'Date unavailable'}</span><br/>{t.name||'Player unavailable'}
                {team&&<div className="table-club">{team}</div>}
                {f&&<div><button className="link-button" disabled={busy} onClick={()=>onMatch(detail.id,f.id)}>Match summary →</button></div>}
              </td>
              <td>{label}{count!=null&&count>0&&<> · {count} {count===1?'match':'matches'}</>}{completed&&' · Served'}</td>
              <td className="table-prose">{t.reason}{t.disposition?.reason&&t.disposition.reason!==t.reason&&<p>{t.disposition.reason}</p>}</td>
            </tr>;
          })}</tbody>
        </table></div>}
    </section>
  </>;
}
