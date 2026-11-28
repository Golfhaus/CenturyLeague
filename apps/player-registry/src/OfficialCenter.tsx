import {useEffect,useState} from 'react';
import {request} from './lib/match-api';
import RehearsalCenter from './RehearsalCenter';
import ScheduledRunner from './ScheduledRunner';
import RegularSeasonRunner from './RegularSeasonRunner';
import SeasonCenter from './SeasonCenter';
type Gate={category:string;policyApproved:boolean;formatApproved:boolean;activationEnabled:boolean;hasJournal:boolean};
export default function OfficialCenter(){
 const [gates,setGates]=useState<Gate[]>([]),[error,setError]=useState('');
 useEffect(()=>{let ignore=false;request<Gate[]>({action:'official-readiness'}).then(data=>{if(!ignore)setGates(data);}).catch(e=>{if(!ignore)setError(e.message);});return()=>{ignore=true;};},[]);
 return <section className="generate-stack" aria-label="Official competition readiness">
  <p>The 18-club inaugural is dated November 3–December 4, 2026, with starts at 7 p.m. Eastern. December divisional play is reserved for December 8–27. Scheduled execution is configured separately from release readiness.</p>
  {error?<p role="alert">{error}</p>:!gates.length?<p>Loading official readiness…</p>:<div className="match-table-wrap"><table><caption>Existing category-level release decisions (not the v2 release gate)</caption><thead><tr><th>League</th><th>Recovery policy</th><th>Format</th><th>Activation</th></tr></thead><tbody>{gates.map(g=><tr key={g.category}><th>{g.category==='men'?"Men's league":"Women's league"}</th><td>{g.policyApproved?'Approved':'Pending'}</td><td>{g.formatApproved?'Approved':'Deferred'}</td><td>{g.activationEnabled?'Enabled':'Off'}</td></tr>)}</tbody></table></div>}
  <ScheduledRunner/>
  <RegularSeasonRunner/>
  <RehearsalCenter mode="official"/>
  <SeasonCenter/>
 </section>;
}
