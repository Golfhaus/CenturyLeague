import { useEffect, useMemo, useState } from 'react';
import type { Database } from '@century-league/database';
import { supabase } from './lib/supabase';
import {ClubBadge} from './Brand';

type Venue=Database['public']['Tables']['venue_versions']['Row'];
type Assignment=Database['public']['Tables']['club_venue_assignments']['Row'];
export default function Venues(){
 const [venues,setVenues]=useState<Venue[]>([]),[assignments,setAssignments]=useState<Assignment[]>([]);
 const [query,setQuery]=useState(''),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 useEffect(()=>{let active=true;async function load(){if(!supabase){setLoading(false);setError('Registry not configured.');return;}
  const [v,a]=await Promise.all([supabase.from('venue_versions').select('*').order('name').order('version',{ascending:false}),supabase.from('club_venue_assignments').select('*').order('effective_from',{ascending:false})]);
  if(!active)return;setLoading(false);if(v.error||a.error){setError(v.error?.message??a.error?.message??'Unable to load venues');return;}setVenues(v.data??[]);setAssignments(a.data??[]);
 }void load();return()=>{active=false;};},[]);
 const filtered=useMemo(()=>{const seen=new Set<string>();return venues.filter(v=>{if(seen.has(v.venue_id))return false;seen.add(v.venue_id);return [v.name,v.city,v.district,v.founding_club_name??''].join(' ').toLowerCase().includes(query.toLowerCase());});},[venues,query]);
 return <section>
  <div className="section-heading"><div><h3>Club home grounds</h3><p>Approved fictional venue references. Coordinates are weather anchors; bearings are provisional design values. Assignments are dated and do not activate a competition.</p></div></div>
  <label>Search venues <input value={query} onChange={e=>setQuery(e.target.value)} placeholder="Club, city or stadium" /></label>
  {loading?<p>Loading venues…</p>:error?<p role="alert">{error}</p>:filtered.length===0?<p>No matching venue records.</p>:<div className="match-table-wrap"><table><caption>{filtered.length} venue records</caption><thead><tr><th>Stadium / club</th><th>Location</th><th>Pitch</th><th>Travel</th><th>Assignment / provenance</th></tr></thead><tbody>{filtered.map(v=>{
   const meta=(v.metadata??{}) as Record<string,unknown>,txt=(key:string)=>typeof meta[key]==='string'?meta[key] as string:'';
   const assigned=assignments.filter(a=>a.venue_id===v.venue_id&&a.venue_version===v.version);
   return <tr key={v.venue_id}><th>{v.name}<small>{v.founding_club_name?<ClubBadge name={v.founding_club_name}/>: 'Other venue'}</small></th><td>{v.city}<small>{v.district}</small><small>{v.latitude.toFixed(4)}, {v.longitude.toFixed(4)}</small><small>{v.time_zone}</small></td><td>{v.pitch_length_m} × {v.pitch_width_m} m<small>{v.pitch_bearing_degrees}° axial bearing · v{v.version}</small><small>{txt('orientationBasis')}</small></td><td>{txt('highwayApproaches')}<small>{txt('airportOptions')}</small><small>Downtown: {typeof meta.downtownMilesApprox==='number'?`${meta.downtownMilesApprox} mi (straight-line estimate)`:'—'}</small></td><td>{assigned.length?`Assignment dated ${assigned.at(0)?.effective_from}`:'Not assigned'}<small>{txt('referenceArea')}</small><small>{txt('siteConstraint')}</small><a href={`https://www.google.com/maps/search/?api=1&query=${v.latitude},${v.longitude}`} target="_blank" rel="noreferrer">Map reference</a></td></tr>;
  })}</tbody></table></div>}
 </section>;
}

