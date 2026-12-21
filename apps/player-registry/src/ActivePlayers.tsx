import {useEffect,useState} from 'react';
import {supabase} from './lib/supabase';

type Category='men'|'women';
type Counts={signed:number;unsigned:number};
const choices=[['both','Both'],['men','Men’s'],['women','Women’s']] as const;

async function counts(category:Category):Promise<Counts>{
  async function count(signed:boolean){
    if(!supabase) throw Error('Registry unavailable');
    const query=supabase.from('player_registry_scoped').select('id',{head:true,count:'exact'})
      .eq('competition_category',category).eq('status','active');
    const result=await (signed?query.not('current_team_id','is',null):query.is('current_team_id',null));
    if(result.error||result.count===null) throw Error('Count unavailable');
    return result.count;
  }
  const [signed,unsigned]=await Promise.all([count(true),count(false)]);
  return {signed,unsigned};
}

export default function ActivePlayers(){
  const [scope,setScope]=useState<Category|'both'>('both');
  const [data,setData]=useState<Partial<Record<Category,Counts|null>>>({});
  useEffect(()=>{
    let live=true;
    for(const category of ['men','women'] as const){
      void counts(category).catch(()=>null).then(value=>{
        if(live)setData(previous=>({...previous,[category]:value}));
      });
    }
    return ()=>{live=false;};
  },[]);
  const selected=scope==='both'?[data.men,data.women]:[data[scope]];
  const sum=(key:keyof Counts)=>selected.reduce((total,row)=>total+(row?.[key]??0),0);
  const signed=sum('signed'),unsigned=sum('unsigned');
  return <section className="active-summary" aria-label="Active players">
    <div className="database-toolbar">
      <h3>Active players</h3>
      <div className="profile-tabs" role="group" aria-label="Summary population">
        {choices.map(([id,name])=><button key={id} aria-pressed={scope===id}
          className={scope===id?'active':''} onClick={()=>setScope(id)}>{name}</button>)}
      </div>
    </div>
    <div aria-live="polite" aria-atomic="true">
      {selected.includes(null)?<p>Player counts unavailable.</p>:selected.includes(undefined)?<p>Loading counts…</p>:
        <div className="profile-stat-grid">
          {Object.entries({Total:signed+unsigned,Signed:signed,Unsigned:unsigned}).map(([label,n])=>
            <div className="profile-stat" key={label}><span>{label}</span><strong>{n.toLocaleString()}</strong></div>)}
        </div>}
    </div>
  </section>;
}
