import {useEffect,useState} from 'react';
import RehearsalCenter from './RehearsalCenter';
import ScheduledRunner from './ScheduledRunner';
import RegularSeasonRunner from './RegularSeasonRunner';
import MatchCenter from './MatchCenter';
import TechnicalAudit from './TechnicalAudit';
import WorldProgression from './WorldProgression';
import type {NoticeTarget} from './lib/commissioner-workflow';

type Tab='runners'|'official'|'exhibitions'|'rehearsals'|'models'|'audit'|'world';
export default function TechnicalCenter({competition,onCompetitionChange,attentionTarget,activeGenerator}:{competition:string;onCompetitionChange:(id:string)=>void;attentionTarget?:NoticeTarget;activeGenerator:string}){
 const [tab,setTab]=useState<Tab>('runners');
 useEffect(()=>{if(attentionTarget?.section==='runner')setTab('runners');else if(attentionTarget?.section==='technical')setTab('world');},[attentionTarget]);
 const tabs:[Tab,string][]=[['runners','Execution & recovery'],['world','World progression'],['official','Official match tools'],['exhibitions','Exhibition execution'],['rehearsals','Isolated rehearsals'],['audit','Intervention audit'],['models','Model information']];
 return <div className="generate-stack">
 <section className="workflow-panel"><h3>Technical Administration</h3><p>Use these retained controls only for authorized execution, recovery and verification. Sporting corrections, exceptional discipline, emergency declarations and competition certification remain commissioner decisions.</p><p>Existing backend role and audit requirements still apply. Workspace selection does not grant permissions. Each direct technical intervention requires an operator reason and a durable receipt; existing sporting evidence remains authoritative.</p>
 <div className="notice-filters">{tabs.map(([value,label])=><button key={value} aria-pressed={tab===value} className={tab===value?'active':''} onClick={()=>setTab(value)}>{label}</button>)}</div></section>
 {tab==='runners'&&<><ScheduledRunner/><RegularSeasonRunner surface="technical" attentionTarget={attentionTarget}/></>}
 {tab==='official'&&<RehearsalCenter mode="official" surface="technical" competition={competition} onCompetitionChange={onCompetitionChange}/>}
 {tab==='exhibitions'&&<MatchCenter role="commissioner" technical/>}
 {tab==='rehearsals'&&<RehearsalCenter surface="technical"/>}
 {tab==='audit'&&<TechnicalAudit/>}
 {tab==='world'&&<WorldProgression/>}
 {tab==='models'&&<section className="generator-panel"><h3>Active player generator</h3><p>{activeGenerator}</p><p>Model releases and independent population checkpoint operations are not editable from this interface.</p></section>}
 </div>;
}

