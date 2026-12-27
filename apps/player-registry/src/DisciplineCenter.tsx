import {useEffect, useRef, useState} from 'react';
import DisciplineEvidence from './DisciplineEvidence';
import {request} from './lib/match-api';
import type {EvidenceCache, IncidentCase, IncidentFixture} from './lib/discipline-evidence';
import type {NoticeTarget} from './lib/commissioner-workflow';
import {DisciplineRecords} from './DisciplineRecords';
import type {DisciplineDetail, Competition} from './DisciplineRecords';

type Props = {
  competition: string;
  onCompetitionChange: (id:string)=>void;
  onMatch: (competition:string,fixture:string)=>void;
  attentionTarget?: NoticeTarget;
};
type Decision = {type:'discipline'; caseId:string; matches:number; reason:string};

function DecisionCard({incident,fixture,competition,cache,busy,closed,submit,onMatch}:{
  incident:IncidentCase & {name:string;tariff?:{reason:string;reviewRange?:[number,number];priorWarnings:number;priorSuspensions:number}|null};
  fixture?:IncidentFixture; competition:string; cache:EvidenceCache; busy:boolean; closed:boolean;
  submit:(decision:Decision)=>void; onMatch:Props['onMatch'];
}) {
  const {tariff,name}=incident;
  const [reason,setReason]=useState('');
  const [length,setLength]=useState(String(Math.max(1,tariff?.reviewRange?.[0]??1)));
  const matches=Number(length);
  const validLength=Number.isInteger(matches)&&matches>=1&&matches<=20;
  const disabled=busy||closed||reason.trim().length<10;
  return <section className="preview-panel discipline-case" id={'discipline-'+incident.id}>
    <h4>{name||'Player unavailable'} · incident review</h4>
    <p>{incident.reason.replaceAll('_',' ')} · Events {incident.eventIds.join(', ')}</p>
    <DisciplineEvidence incident={incident} fixture={fixture} competition={competition} official cache={cache}/>
    {fixture?.status==='accepted'&&<button className="link-button" disabled={busy} onClick={()=>onMatch(competition,fixture.id)}>Match summary →</button>}
    {tariff&&<p>{tariff.reason} {tariff.reviewRange&&<>Suggested suspension: {tariff.reviewRange[0]}–{tariff.reviewRange[1]} matches. </>}
      Recent warnings: {tariff.priorWarnings}; prior suspensions: {tariff.priorSuspensions}.</p>}
    {closed?<p>Reopen the competition in Commissioner operations before deciding this case.</p>:<>
      <label>Decision reason for {name}
        <textarea disabled={busy} value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)} placeholder="Explain this decision in at least 10 characters"/>
      </label>
      <div className="match-controls">
        <label>Ban length for {name}<input type="number" min={1} max={20} step={1} disabled={busy} value={length} onChange={e=>setLength(e.target.value)}/></label>
        <button className="primary-button" disabled={disabled||!validLength}
          onClick={()=>submit({type:'discipline',caseId:incident.id,matches,reason:reason.trim()})}>Record suspension</button>
        <button className="link-button" disabled={disabled}
          onClick={()=>submit({type:'discipline',caseId:incident.id,matches:0,reason:reason.trim()})}>Dismiss incident</button>
      </div>
    </>}
  </section>;
}

export default function DisciplineCenter({competition,onCompetitionChange,onMatch,attentionTarget}:Props) {
  const [list,setList]=useState<Competition[]>([]);
  const [reload,setReload]=useState(0);
  const [detail,setDetail]=useState<DisciplineDetail|null>(null);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const ticket=useRef(0);
  const lock=useRef(false);
  const cache=useRef<EvidenceCache>(new Map());
  const ids=useRef(new Map<string,string>());
  const selected=detail?.id===competition?detail:null;
  useEffect(()=>{
    let active=true;
    request<Competition[]>({action:'official-list'}).then(rows=>{if(active)setList(rows);})
      .catch(()=>{if(active)setError('Competition list unavailable. Refresh to retry.');});
    return ()=>{active=false;};
  },[reload]);
  useEffect(()=>{
    const id=++ticket.current;
    setDetail(null);setError('');setMessage('');setLoading(!!competition);
    cache.current=new Map();
    if(competition)request<DisciplineDetail>({action:'official-detail',competitionId:competition}).then(next=>{
      if(id!==ticket.current)return;
      if(next.id!==competition)throw Error('Competition changed. Refresh to retry.');
      setDetail(next);
    }).catch(e=>{if(id===ticket.current)setError(e.message);})
      .finally(()=>{if(id===ticket.current)setLoading(false);});
    return ()=>{ticket.current++;};
  },[competition,reload]);
  useEffect(()=>{
    if(!selected||attentionTarget?.competitionId!==competition||attentionTarget.section!=='discipline')return;
    const target=attentionTarget.caseId&&document.getElementById('discipline-'+attentionTarget.caseId);
    (target||document.getElementById('competition-discipline'))?.scrollIntoView({block:'start'});
  },[selected?.id,attentionTarget,competition]);

  async function submit(operation:Decision) {
    if(lock.current||loading||!selected||selected.status==='closed'||!selected.incidents.some(c=>c.id===operation.caseId&&c.competitionId===competition))return;
    const id=ticket.current;
    const key=JSON.stringify([competition,operation]);
    const commandId=ids.current.get(key)??crypto.randomUUID();
    ids.current.set(key,commandId);
    lock.current=true;setBusy(true);setMessage('');setError('');
    let saved=false;
    try {
      await request({action:'official-command',competitionId:competition,commandId,expectedRevision:selected.revision,operation});
      saved=true;
      if(id!==ticket.current)return;
      const next=await request<DisciplineDetail>({action:'official-detail',competitionId:competition});
      if(id!==ticket.current)return;
      if(next.id!==competition||next.incidents.some(c=>c.id===operation.caseId))throw Error('Refresh needed');
      setDetail(next);setMessage('Decision recorded.');
    } catch {
      if(id===ticket.current){
        setDetail(null);
        setError(saved?'Decision recorded. Refresh to update the list.':'Decision unconfirmed. Refresh and check the case before retrying.');
      }
    } finally {lock.current=false;setBusy(false);}
  }
  const cases=selected?.incidents.filter(c=>c.competitionId===competition)??[];
  return <section className="generate-stack discipline-center" aria-label="Discipline" aria-busy={busy||loading}>
    <div className="match-controls">
      <label>Competition<select value={competition} disabled={busy} onChange={e=>onCompetitionChange(e.target.value)}>
        <option value="">Choose competition</option>
        {list.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}
      </select></label>
      <button className="primary-button" disabled={busy||loading} onClick={()=>setReload(x=>x+1)}>Refresh</button>
    </div>
    {error&&<p role="alert" className="notice warning">{error}</p>}
    {(message||loading||busy)&&<p role="status">{busy?'Recording decision…':loading?'Loading discipline…':message}</p>}
    {selected&&<>
      <div id="competition-discipline">
        <p className="eyebrow">{selected.name} · {selected.status}</p>
        <h3>Pending decisions · {cases.length}</h3>
        {selected.incidents.some(c=>!c.competitionId)&&<p role="alert">Unscoped cases require an originating competition before review.</p>}
        {!cases.length&&<p>No disciplinary decisions pending for this competition.</p>}
      </div>
      {cases.map(c=><DecisionCard key={competition+':'+c.id} incident={c} fixture={selected.fixtures.find(f=>f.id===c.fixtureId)}
        competition={competition} cache={cache.current} busy={busy} closed={selected.status==='closed'} submit={submit} onMatch={onMatch}/>)}
      <DisciplineRecords key={competition} detail={selected} list={list} onOrigin={onCompetitionChange} onMatch={onMatch} busy={busy}/>
      <details className="workflow-panel"><summary>Disciplinary policy</summary>
        <p>{selected.disciplinePolicy?'Warnings and routine one-match suspensions are recorded at acceptance. Exceptional referrals require a Commissioner decision.':'No automatic tariff is recorded for this competition.'}</p>
        <p>Suspensions follow the player across eligible competitions and seasons in the same category. An injured player does not serve a suspension while unavailable. Multiple bans are served consecutively.</p>
      </details>
    </>}
  </section>;
}
