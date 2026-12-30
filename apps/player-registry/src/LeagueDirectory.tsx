import {PlacementSummary} from './Preseason';
import {ClubLeagues,useClubLeagues} from './ClubLeagues';
import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';
import type {DirectoryFilter} from './lib/registry-navigation';
import type {DirectoryTarget} from './lib/club-profile';
import {ClubBadge,PortraitPlaceholder} from './Brand';
type Club={id:string;name:string;short_name:string|null;competition_category:string;active:boolean};
type Coach={id:string;name:string;team_id:string};
export default function LeagueDirectory({mode,onOpen,filter,onFilter}:{mode:'clubs'|'coaches';onOpen:(t:DirectoryTarget)=>void;filter:DirectoryFilter;onFilter:(filter:DirectoryFilter)=>void}){
 const [clubs,setClubs]=useState<Club[]>([]),[coaches,setCoaches]=useState<Coach[]>([]),[error,setError]=useState(''),[loading,setLoading]=useState(true);
 const {clubs:leagues,preseason}=useClubLeagues(mode==='clubs');
 const {query,scope}=filter;
 const setQuery=(query:string)=>onFilter({...filter,query}),setScope=(scope:string)=>onFilter({...filter,scope});
 useEffect(()=>{let live=true;async function load(){
   if(!supabase)throw Error('Registry not configured.');
   const all:Club[]=[];const staff:Coach[]=[];
   // Page existing authorized read-only projections. Do not request tactical sliders or profiles.
   for(let n=0;;n+=500){const r=await supabase.from('teams').select('id,name,short_name,competition_category,active').order('name').order('id').range(n,n+499);if(r.error)throw r.error;all.push(...(r.data??[]));if((r.data??[]).length<500)break;}
   if(mode==='coaches')for(let n=0;;n+=500){const r=await supabase.from('coaches').select('id,name,team_id').order('name').order('id').range(n,n+499);if(r.error)throw r.error;staff.push(...(r.data??[]));if((r.data??[]).length<500)break;}
   if(live){setClubs(all);setCoaches(staff);}
 }load().catch(e=>{if(live)setError(e.message??'Unable to load directory');}).finally(()=>{if(live)setLoading(false);});return()=>{live=false;};},[mode]);
 const byId=new Map(clubs.map(c=>[c.id,c]));
 const category=(c:Club|undefined)=>c?.competition_category??'';
 const matches=(name:string,c:Club|undefined)=>[name,c?.name??'',c?.short_name??''].join(' ').toLowerCase().includes(query.toLowerCase())&&(scope==='all'||category(c)===scope);
 const filteredClubs=clubs.filter(c=>matches(c.name,c));const filteredCoaches=coaches.filter(c=>matches(c.name,byId.get(c.team_id)));
 return <section className="database-panel"><div className="section-heading"><h3>{mode==='clubs'?'Registered clubs':'Registered coaches'}</h3><p>Browse recorded clubs and coaches. Select a record for its sporting profile.</p></div>
 <div className="filter-grid"><label>Search<input value={query} onChange={e=>setQuery(e.target.value)} placeholder={mode==='clubs'?'Club name':'Coach or club name'}/></label><label>Category<select value={scope} onChange={e=>setScope(e.target.value)}><option value="all">All categories</option>{[...new Set(clubs.map(c=>c.competition_category))].map(c=><option key={c} value={c}>{c}</option>)}</select></label></div>
 {loading?<p>Loading directory…</p>:error?<p role="alert">{error}</p>:(mode==='clubs'?filteredClubs.length:filteredCoaches.length)===0?<p>No matching records.</p>:<div className="directory-grid">
 {mode==='clubs'?filteredClubs.map(c=><article key={c.id} className="sporting-panel"><button className="profile-inline-link" onClick={()=>onOpen({kind:'club',id:c.id})}><ClubBadge name={c.name} branded={c.competition_category==='men'}/> →</button><p className="sporting-muted">{c.competition_category} · {c.active?'Active':'Inactive'}</p><ClubLeagues clubs={leagues} id={c.id}/><PlacementSummary plan={preseason} id={c.id} compact/></article>):filteredCoaches.map(c=><article className="sporting-panel" key={c.id}><button className="profile-inline-link" onClick={()=>onOpen({kind:'coach',id:c.id})}><PortraitPlaceholder club={byId.get(c.team_id)?.name} branded={category(byId.get(c.team_id))==='men'}/><strong>{c.name} →</strong></button>{byId.has(c.team_id)?<ClubBadge name={byId.get(c.team_id)!.name} branded={category(byId.get(c.team_id))==='men'}/>:<p>Club unavailable</p>}<small>{category(byId.get(c.team_id))}</small></article>)}
 </div>}
 </section>;
}

