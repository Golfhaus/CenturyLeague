/** Server projections use a fixed, stable 100-row history page. Counts remain
 * unpaged so empty pages are not mistaken for an empty career record. */
export default function ProfileHistoryPagination({count,offset,busy,onPage,error}:{count:number;offset:number;busy:boolean;onPage:(offset:number)=>void;error:string}){
 const last=Math.max(0,Math.ceil(count/100)-1)*100;
 if(count<=100&&offset===0&&!error)return null;
 return <div className="profile-stack"><div className="directory-pagination" aria-label="History pagination">
 <button disabled={busy||offset===0} onClick={()=>onPage(0)}>First</button>
 <button disabled={busy||offset===0} onClick={()=>onPage(Math.max(0,offset-100))}>← Previous</button>
 <span role="status">{busy?'Loading…':offset>=count?'No entries on this page':`${offset+1}–${Math.min(offset+100,count)} of ${count}`}</span>
 <button disabled={busy||offset>=last} onClick={()=>onPage(offset+100)}>Next →</button>
 </div>{error&&<p role="alert">{error}</p>}</div>;
}
