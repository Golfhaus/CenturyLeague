import {useEffect,useState} from 'react';
import {request} from './lib/match-api';
import RehearsalCenter from './RehearsalCenter';
import RegularSeasonRunner from './RegularSeasonRunner';
import SeasonCenter from './SeasonCenter';
import type {FormatStatus,NoticeTarget} from './lib/commissioner-workflow';
type Gate={category:string;policyApproved:boolean;formatApproved:boolean;activationEnabled:boolean;hasJournal:boolean};
export default function OfficialCenter({competition,onCompetitionChange,attentionTarget,onReviewClosure,onDiscipline}:{competition?:string;onCompetitionChange?:(id:string)=>void;attentionTarget?:NoticeTarget;onReviewClosure?:(id:string)=>void;onDiscipline?:(id:string)=>void}={}){
 const [refreshRevision,setRefreshRevision]=useState(0);
 const [formatStatus,setFormatStatus]=useState<FormatStatus|undefined>();
 const [gates,setGates]=useState<Gate[]>([]),[error,setError]=useState('');
 useEffect(()=>{let ignore=false;request<Gate[]>({action:'official-readiness'}).then(data=>{if(!ignore)setGates(data);}).catch(e=>{if(!ignore)setError(e.message);});return()=>{ignore=true;};},[]);
 return <section className="generate-stack" aria-label="Official competition readiness">
  <p>Review official competition results and season operations. Execution and release decisions are recorded separately.</p>
  {error?<p role="alert">{error}</p>:!gates.length?<p>Loading official readiness…</p>:<div className="match-table-wrap"><table><caption>Existing category-level release decisions (not the v2 release gate)</caption><thead><tr><th>League</th><th>Recovery policy</th><th>Format</th><th>Activation</th></tr></thead><tbody>{gates.map(g=><tr key={g.category}><th>{g.category==='men'?"Men's league":"Women's league"}</th><td>{g.policyApproved?'Approved':'Pending'}</td><td>{g.formatApproved?'Approved':'Deferred'}</td><td>{g.activationEnabled?'Enabled':'Off'}</td></tr>)}</tbody></table></div>}
  <RehearsalCenter mode="official" competition={competition} onCompetitionChange={onCompetitionChange} attentionTarget={attentionTarget} formatStatus={formatStatus} onOfficialChange={()=>setRefreshRevision(n=>n+1)} onDiscipline={onDiscipline}/>
  <SeasonCenter competition={competition} onCompetitionChange={onCompetitionChange} onFormatStatus={setFormatStatus} onReviewClosure={onReviewClosure} refreshRevision={refreshRevision}/>
  <RegularSeasonRunner attentionTarget={attentionTarget}/>
 </section>;
}




