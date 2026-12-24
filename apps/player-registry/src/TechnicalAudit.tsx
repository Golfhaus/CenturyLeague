import {useEffect,useState} from 'react';
import {request} from './lib/match-api';
type Attempt={id:string;actor_id:string;action:string;reason:string;target:Record<string,string>;recorded_at:string;outcome:'succeeded'|'failed'|null;finished_at:string|null};
export default function TechnicalAudit(){
 const [rows,setRows]=useState<Attempt[]>([]),[error,setError]=useState(''),[busy,setBusy]=useState(true);
 const reload=async()=>{setBusy(true);setError('');try{setRows(await request<Attempt[]>({action:'registry-technical-history'}));}catch(e){setError(e instanceof Error?e.message:'Unable to load audit');}finally{setBusy(false);}};
 useEffect(()=>{void reload();},[]);
 return <section className="workflow-panel"><h3>Technical intervention receipts</h3><p>Latest 100 human technical requests. An incomplete receipt or failed request is not proof that sporting state was unchanged; inspect the authoritative record before retrying.</p><button className="primary-button" disabled={busy} onClick={()=>void reload()}>Refresh receipts</button>{error&&<p role="alert">{error}</p>}{busy?<p>Loading…</p>:!rows.length?<p>No recorded technical requests.</p>:<div className="match-table-wrap"><table><thead><tr><th>Recorded</th><th>Action / target</th><th>Operator / reason</th><th>Outcome</th></tr></thead><tbody>{rows.map(r=><tr key={r.id}><td>{new Date(r.recorded_at).toLocaleString()}</td><td className="table-prose">{r.action}<br/><small>{Object.entries(r.target).map(([k,v])=>k+': '+v).join(' · ')}</small><br/><small>Receipt {r.id}</small></td><td className="table-prose">{r.actor_id}<br/>{r.reason}</td><td>{r.outcome==='succeeded'?'Request succeeded':r.outcome==='failed'?'Request failed · inspect': 'Outcome not recorded · inspect'}</td></tr>)}</tbody></table></div>}</section>;
}
