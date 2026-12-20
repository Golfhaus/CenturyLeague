import {useEffect, useRef, useState, type FormEvent} from 'react';
import type {Database} from '@century-league/database';
import {supabase} from './lib/supabase';

type Review = Database['public']['Tables']['emergency_reviews']['Row'];
type Alert = Database['public']['Views']['pending_emergency_alerts']['Row'];
const when = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York', dateStyle:'medium', timeStyle:'short'
});

export default function EmergencyReviews() {
  const [rows,setRows] = useState<Review[]|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [more,setMore] = useState(false);

  const [open,setOpen] = useState(false);
  const [alerts,setAlerts] = useState<Alert[]|null>(null);
  const [failed,setFailed] = useState(false);
  const request = useRef(0);

  async function refreshAlerts() {
    const ticket = ++request.current;
    try {
      if (!supabase) throw Error();
      const {data,error} = await supabase.from('pending_emergency_alerts').select('*')
        .order('received_at',{ascending:false}).order('id');
      if (error) throw error;
      if (ticket===request.current) {
        setAlerts(data);
        setFailed(false);
      }
    } catch {
      if (ticket===request.current) setFailed(true);
    }
  }

  useEffect(()=>{
    if (!open || busy) return;
    const refresh = ()=>{if (!document.hidden) void refreshAlerts();};
    refresh();
    const timer=window.setInterval(refresh,60000);
    document.addEventListener('visibilitychange',refresh);
    return ()=>{
      ++request.current;
      window.clearInterval(timer);
      document.removeEventListener('visibilitychange',refresh);
    };
  },[open,busy]);

  async function dismiss(alert:Alert, event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase || busy || failed) return;
    const note=String(new FormData(event.currentTarget).get('note')??'').trim();
    const {id,declaration,source_url,scope,fixtures}=alert;
    setBusy(true);
    setMessage('');
    try {
      const {error}=await supabase.from('emergency_reviews').insert({
        alert_id:id,declaration,source_url,scope,fixtures,
        reason:note || 'Commissioner reviewed the declaration and determined no league action is required.'
      });
      if (error) {
        if (error.code==='23505' || error.code==='23514') {
          await load([], 'Review already recorded or declaration changed. Check the updated list and history.');
          return;
        }
        throw error;
      }
      setAlerts(current=>current?.filter(a=>a.id!==id)??null);
      await load([], 'Reviewed — No Action Required. No fixture or hold changed.');
    } catch {
      setMessage('Save unconfirmed. Refresh history before retrying.');
    } finally { setBusy(false); }
  }

  async function load(previous:Review[]=[], receipt='') {
    setBusy(true);
    setMessage(receipt);
    try {
      if (!supabase) throw Error();
      const {data,error} = await supabase.from('emergency_reviews').select('*')
        .order('reviewed_at',{ascending:false}).order('id')
        .range(previous.length,previous.length+20);
      if (error) throw error;
      setRows([...previous,...data.slice(0,20)]);
      setMore(data.length>20);
    } catch {
      setMessage(receipt+' Could not refresh history. Try again.');
    } finally { setBusy(false); }
  }

  async function save(event:FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || !supabase) return;
    const form=event.currentTarget;
    const fields=new FormData(form);
    const get=(name:string)=>String(fields.get(name)??'').trim();
    const entry={declaration:get('declaration'),source_url:get('source_url'),
      scope:get('scope'),fixtures:get('fixtures'),reason:get('reason')};
    if (Object.values(entry).some(value=>!value) ||
        !/^https:\/\/[A-Za-z0-9.-]+(\/\S*)?$/.test(entry.source_url)) {
      setMessage('Complete every field and use an official HTTPS link.');
      return;
    }
    setBusy(true);
    setMessage('');
    try {
      const {error}=await supabase.from('emergency_reviews').insert(entry);
      if (error?.code==='23505') {
        await load([], 'This review is already recorded.');
        return;
      }
      if (error) throw error;
      form.reset();
      await load([], 'Review recorded. No fixture changed.');
    } catch {
      setMessage('Save unconfirmed. Refresh history before retrying.');
    } finally { setBusy(false); }
  }

  return <details className="emergency-log" onToggle={e=>{
    if (e.target!==e.currentTarget) return;
    setOpen(e.currentTarget.open);
    if (e.currentTarget.open && !busy) { setAlerts(null); void load(); }
  }}>
    <summary>Emergency review log</summary>
    <p>Review the official order and kickoffs before deciding. No Action Required records a permanent decision for this version only. It leaves fixtures and holds unchanged. If an order covers a venue at kickoff, use the emergency hold process.</p>
    <h4>Pending declarations</h4>
    <p role="status">{busy?'Working…':message}</p>
    {failed ? <p role="alert">Pending list unavailable. Refresh before deciding.</p>
      : alerts===null ? <p>Checking for declarations…</p>
      : alerts.length===0 ? <p>No declarations awaiting review in the Registry.</p>
      : alerts.map(alert=><article key={alert.id}>
        <h4><a href={alert.source_url} target="_blank" rel="noopener noreferrer">{alert.declaration} ↗</a></h4>
        <small>Received {when.format(new Date(alert.received_at))} ET</small>
        <p style={{whiteSpace:'pre-line'}}>{alert.scope}</p>
        <strong>Fixtures checked (ET)</strong>
        <p style={{whiteSpace:'pre-line'}}>{alert.fixtures}</p>
        <form onSubmit={event=>void dismiss(alert,event)}>
          <label>Optional review note<textarea name="note" maxLength={1200} disabled={busy}/></label>
          <button className="primary-button" type="submit" disabled={busy}>No Action Required</button>
        </form>
      </article>)}
    <button type="button" disabled={busy} onClick={()=>void load()}>Refresh declarations and history</button>
    <details>
    <summary>Record a declaration manually</summary>
    <form onSubmit={save}>
      <fieldset disabled={busy || rows===null}>
        <legend>Reviewed — No Action Required</legend>
        <div style={{display:'grid',gap:'0.75rem'}}>
          <label>Authority, order number or title, and date
            <input required name="declaration" maxLength={240}/></label>
          <label>Official source link
            <input required name="source_url" type="url" placeholder="https://" maxLength={2048}/></label>
          <label>Geographic scope and effective dates
            <textarea required name="scope" maxLength={600}/></label>
          <label>Fixtures checked, venues and kickoffs (ET), or why none apply
            <textarea required name="fixtures" maxLength={600}/></label>
          <label>Why no league action is required
            <textarea required name="reason" maxLength={1200}/></label>
          <button type="submit" className="primary-button">Record no-action review</button>
        </div>
      </fieldset>
    </form>
    </details>
    <h4>Review history</h4>
    {rows?.length===0 && <p>No reviews recorded.</p>}
    {rows?.map(r=><article key={r.id}>
      <h4><a href={r.source_url} target="_blank" rel="noopener noreferrer">{r.declaration}</a></h4>
      <strong>Reviewed — No Action Required</strong>
      <p>{r.scope}</p><p>{r.fixtures}</p><p>{r.reason}</p>
      <small>{when.format(new Date(r.reviewed_at))} ET · Commissioner {r.reviewer}</small>
    </article>)}
    {more && rows && <button type="button" disabled={busy} onClick={()=>void load(rows)}>Older reviews</button>}
  </details>;
}
