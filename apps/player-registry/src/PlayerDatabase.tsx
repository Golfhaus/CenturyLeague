import ActivePlayers from './ActivePlayers';
import {useEffect,useRef,useState} from 'react';
import {supabase} from './lib/supabase';
import {ClubBadge,PortraitPlaceholder} from './Brand';
import PlayerProfile from './PlayerProfile';
import {birthplace,careerStatus,csvCell,directoryArgs,EXPORT_LIMIT,label,PAGE_SIZE,playerName,ratingValue} from './lib/player-profile';
import type {DirectoryFilters,DirectoryPage,DirectoryPlayer} from './lib/player-profile';

const defaults=(pool:string,status='active'):DirectoryFilters=>({pool,query:'',status,club:'',role:'all',min:'',sort:'rating'});
function Club({player}:{player:DirectoryPlayer}){return player.current_team_name?<ClubBadge name={player.current_team_name} branded={player.player_database_key==='century-men'}/>:<span className="sporting-muted">{careerStatus(player)}</span>;}
export default function PlayerDatabase({initialStatus='active',database:controlledDatabase,onDatabaseChange,onOpenClub}:{initialStatus?:string;database?:string;onDatabaseChange?:(id:string)=>void;onOpenClub?:(id:string,playerId:string,pool:string)=>void}={}){
 const [localDatabase,setLocalDatabase]=useState('century-men'),database=controlledDatabase??localDatabase,setDatabase=onDatabaseChange??setLocalDatabase;
 const [filters,setFilters]=useState(()=>defaults(database,initialStatus)),[query,setQuery]=useState(''),[page,setPage]=useState(0),[data,setData]=useState<DirectoryPage|null>(null),[clubs,setClubs]=useState<DirectoryPage['clubs']>([]),[loading,setLoading]=useState(true),[error,setError]=useState(''),[catalog,setCatalog]=useState<{database_key:string;display_name:string}[]>([]),[catalogError,setCatalogError]=useState(''),[selected,setSelected]=useState<{pool:string;id:string}|null>(null),[retry,setRetry]=useState(0),[exporting,setExporting]=useState(false),[exportError,setExportError]=useState('');
 const sectionRef=useRef<HTMLElement|null>(null),returnId=useRef<string|null>(null),resetKey=useRef(database+':'+initialStatus);
 const filtersForPool=filters.pool===database?filters:defaults(database,initialStatus);
 const isProfile=selected?.pool===database;
 const setFilter=(key:keyof DirectoryFilters,value:string)=>{setFilters(prev=>({...prev,pool:database,[key]:value}));setPage(0);};
 useEffect(()=>{let live=true;if(!supabase){setCatalogError('Registry connection unavailable.');setLoading(false);return;}
  void supabase.from('player_databases').select('database_key,display_name').order('display_name').then(({data,error})=>{if(!live)return;if(error)setCatalogError(error.message);else setCatalog(data??[]);},()=>{if(live)setCatalogError('Player database catalog unavailable.');});
  return()=>{live=false;};
 },[]);
 useEffect(()=>{const nextKey=database+':'+initialStatus;if(resetKey.current===nextKey)return;resetKey.current=nextKey;setFilters(defaults(database,initialStatus));setQuery('');setPage(0);setSelected(null);returnId.current=null;setClubs([]);setData(null);setExportError('');},[database,initialStatus]);
 useEffect(()=>{if(query===filters.query)return;const timer=setTimeout(()=>{setFilters(prev=>prev.query===query?prev:{...prev,query});setPage(0);},250);return()=>clearTimeout(timer);},[query]);
 useEffect(()=>{let live=true;if(filters.pool!==database)return;
  setLoading(true);setError('');setData(null);if(!supabase){setLoading(false);setError('Registry connection unavailable.');return;}
  void supabase.rpc('registry_player_directory_v1',directoryArgs(filters,page*PAGE_SIZE)).then(({data,error})=>{if(!live)return;if(error){setError(error.message);setLoading(false);return;}const result=data as unknown as DirectoryPage;if(!result){setError('Directory response unavailable.');setLoading(false);return;}setClubs(result.clubs);if(page>0&&page*PAGE_SIZE>=result.filteredCount){setPage(Math.max(0,Math.ceil(result.filteredCount/PAGE_SIZE)-1));return;}setData(result);setLoading(false);},()=>{if(live){setError('Directory connection unavailable.');setLoading(false);}});
  return()=>{live=false;};
 },[database,filters,page,retry]);
 useEffect(()=>{if(!isProfile&&data&&!loading&&returnId.current){const id=returnId.current;returnId.current=null;const buttons=sectionRef.current?.querySelectorAll<HTMLButtonElement>('[data-player-profile]');const target=Array.from(buttons??[]).find(b=>b.dataset.playerProfile===id&&b.offsetParent!==null);target?.focus();}},[isProfile,data,loading]);
 function selectPlayer(p:DirectoryPlayer){returnId.current=p.id;setSelected({pool:database,id:p.id});}
 async function exportCsv(){if(!supabase||!data||exporting)return;setExporting(true);setExportError('');const captured=filtersForPool;try{
  const expected=data.filteredCount;if(expected>EXPORT_LIMIT)throw Error('Filter the directory to '+EXPORT_LIMIT.toLocaleString()+' players or fewer before exporting.');
  const all:DirectoryPlayer[]=[],seen=new Set<string>();
  for(let offset=0;offset<expected;offset+=200){const {data,error}=await supabase.rpc('registry_player_directory_v1',directoryArgs(captured,offset,200));if(error)throw Error(error.message);const batch=data as unknown as DirectoryPage;if(batch.filteredCount!==expected)throw Error('Directory changed during export. Refresh and try again.');for(const row of batch.rows){if(seen.has(row.id))throw Error('Directory changed during export. Refresh and try again.');seen.add(row.id);all.push(row);}}
  if(all.length!==expected)throw Error('Incomplete export; refresh and try again.');
  const headers=['Player ID','Player','Database','Category','Status','Birthplace','Primary Archetype','Secondary Archetype','Overall','Defensive','Central','Attacking','Best Role','Club'];
  const lines=[headers.map(csvCell).join(','),...all.map(r=>[r.id,playerName(r),r.player_database_key,r.competition_category,careerStatus(r),birthplace(r),label(r.primary_archetype),label(r.secondary_archetype),r.overall_rating,r.defensive_rating,r.central_rating,r.attacking_rating,r.best_role,r.current_team_name].map(csvCell).join(','))];
  const url=URL.createObjectURL(new Blob([lines.join('\n')],{type:'text/csv;charset=utf-8'}));const anchor=document.createElement('a');anchor.href=url;anchor.download='century-player-registry-'+captured.pool+'.csv';anchor.click();setTimeout(()=>URL.revokeObjectURL(url),1000);
 }catch(e){setExportError(e instanceof Error?e.message:'Export unavailable');}finally{setExporting(false);}}
 if(isProfile&&selected)return <PlayerProfile key={selected.pool+':'+selected.id} pool={selected.pool} playerId={selected.id} onBack={()=>{setSelected(null);}} onOpenClub={onOpenClub?id=>onOpenClub(id,selected.id,selected.pool):undefined}/>;
 const total=data?.filteredCount??0,pages=Math.max(1,Math.ceil(total/PAGE_SIZE));const f=filtersForPool;
 return <section ref={sectionRef} className="database-panel player-directory" aria-label="Player directory"><ActivePlayers/><div className="database-toolbar"><div><p className="eyebrow">Player populations</p><h3>Player directory</h3><p role="status">{loading?'Loading players…':data?total.toLocaleString()+' of '+data.populationCount.toLocaleString()+' players':'Directory unavailable'}</p></div><button onClick={()=>void exportCsv()} disabled={loading||exporting||!data||!total||query.trim()!==f.query.trim()}>{exporting?'Exporting…':'Export filtered CSV'}</button></div>
 <div className="filter-grid directory-filters">
 <label>Search name<input type="search" maxLength={120} value={query} placeholder="Player name" onChange={e=>setQuery(e.target.value)}/></label>
 <label>Player database<select aria-label="Player database" value={database} onChange={e=>setDatabase(e.target.value)}>{!catalog.some(d=>d.database_key===database)&&<option value={database}>{database}</option>}{catalog.map(d=><option key={d.database_key} value={d.database_key}>{d.display_name}</option>)}</select></label>
 <label>Status<select value={f.status} onChange={e=>setFilter('status',e.target.value)}>{[['active','Active (all)'],['signed','Signed'],['unsigned','Unsigned'],['retired','Retired'],['exited_pool','Exited pool'],['all','All statuses']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <label>Club<select value={f.club} onChange={e=>setFilter('club',e.target.value)}><option value="">All clubs</option>{clubs.map(c=><option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
 <label>Best role<select value={f.role} onChange={e=>setFilter('role',e.target.value)}>{['all','defensive','central','attacking'].map(r=><option key={r} value={r}>{r==='all'?'All roles':label(r)}</option>)}</select></label>
 <label>Minimum overall<select value={f.min} onChange={e=>setFilter('min',e.target.value)}><option value="">Any rating</option>{Array.from({length:20},(_,i)=><option key={i+1} value={i+1}>{i+1}</option>)}</select></label>
 <label>Sort by<select value={f.sort} onChange={e=>setFilter('sort',e.target.value)}>{[['rating','Overall rating'],['name','Last name'],['defensive','Defensive rating'],['central','Central rating'],['attacking','Attacking rating']].map(([v,l])=><option key={v} value={v}>{l}</option>)}</select></label>
 <button className="profile-reset" onClick={()=>{setFilters(defaults(database));setQuery('');setPage(0);}}>Clear filters</button></div>
 {(error||catalogError||exportError)&&<div className="notice warning" role="alert">{error||catalogError||exportError} {error&&<button onClick={()=>setRetry(x=>x+1)}>Retry</button>}</div>}
 {loading?<div className="table-empty" role="status">Loading player directory…</div>:data&&data.rows.length===0?<div className="table-empty">No players match the current filters.</div>:data&&<>
 <div className="table-scroll directory-desktop"><table className="player-table directory-table"><thead><tr><th>Player</th><th>Club</th><th>Status</th><th>Role</th><th>OVR</th><th>DEF</th><th>CEN</th><th>ATT</th></tr></thead><tbody>{data.rows.map(p=><tr key={p.id}><td><button className="player-name-button" data-player-profile={p.id} onClick={()=>selectPlayer(p)}><PortraitPlaceholder club={p.current_team_name} branded={database==='century-men'}/><span><strong>{playerName(p)}</strong><small>{birthplace(p)}</small></span></button></td><td><Club player={p}/></td><td><span className={'player-status player-status-'+p.status}>{careerStatus(p)}</span></td><td>{label(p.best_role)}</td><td className="rating-cell">{ratingValue(p.overall_rating)}</td><td>{ratingValue(p.defensive_rating)}</td><td>{ratingValue(p.central_rating)}</td><td>{ratingValue(p.attacking_rating)}</td></tr>)}</tbody></table></div>
 <div className="directory-mobile">{data.rows.map(p=><article className="mobile-player" key={p.id}><button className="player-name-button" data-player-profile={p.id} onClick={()=>selectPlayer(p)}><PortraitPlaceholder club={p.current_team_name} branded={database==='century-men'}/><span><strong>{playerName(p)}</strong><small>{label(p.best_role)} · {careerStatus(p)}</small></span><span className="mobile-overall">{ratingValue(p.overall_rating)}<small>OVR</small></span></button><div className="mobile-player-meta"><Club player={p}/><span>DEF {ratingValue(p.defensive_rating)} · CEN {ratingValue(p.central_rating)} · ATT {ratingValue(p.attacking_rating)}</span></div></article>)}</div>
 <div className="directory-pagination"><button disabled={page===0||loading} onClick={()=>setPage(x=>x-1)}>← Previous</button><span>{page*PAGE_SIZE+1}–{Math.min((page+1)*PAGE_SIZE,total)} of {total.toLocaleString()} · Page {page+1}/{pages}</span><button disabled={page+1>=pages||loading} onClick={()=>setPage(x=>x+1)}>Next →</button></div></>}
 </section>;
}
