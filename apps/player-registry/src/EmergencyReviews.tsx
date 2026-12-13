import {useState, type FormEvent} from 'react';
import type {Database} from '@century-league/database';
import {supabase} from './lib/supabase';

type Review = Database['public']['Tables']['emergency_reviews']['Row'];
const when = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York', dateStyle:'medium', timeStyle:'short'
});

export default function EmergencyReviews() {
  const [rows,setRows] = useState<Review[]|null>(null);
  const [busy,setBusy] = useState(false);
  const [message,setMessage] = useState('');
  const [more,setMore] = useState(false);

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

  return <details onToggle={e=>{
    if (e.currentTarget.open && !busy && rows===null) void load();
  }}>
    <summary>Emergency review log</summary>
    <p>Record a declaration you reviewed outside the Registry. This permanent entry does not clear a hold or change a fixture. If an order covers a venue at kickoff, use the emergency hold process.</p>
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
    <p role="status">{busy?'Working…':message}</p>
    <button type="button" disabled={busy} onClick={()=>void load()}>Refresh history</button>
    {rows?.length===0 && <p>No reviews recorded.</p>}
    {rows?.map(r=><article key={r.id} style={{overflowWrap:'anywhere'}}>
      <h4><a href={r.source_url} target="_blank" rel="noopener noreferrer">{r.declaration}</a></h4>
      <strong>Reviewed — No Action Required</strong>
      <p>{r.scope}</p><p>{r.fixtures}</p><p>{r.reason}</p>
      <small>{when.format(new Date(r.reviewed_at))} ET · Commissioner {r.reviewer}</small>
    </article>)}
    {more && rows && <button type="button" disabled={busy} onClick={()=>void load(rows)}>Older reviews</button>}
  </details>;
}