import {readPreseason} from './Preseason';
import {useEffect,useState} from 'react';
import type {CompetitionProfile,CompetitionSummary} from './lib/competition-reference';
import {supabase} from './lib/supabase';

type Memberships=Map<string,Set<string>>;
const mensLeague='century-league-men';
const names:Record<string,string>={[mensLeague]:"Century League Men's",'century-league-women':'Century League'};

async function currentMemberships(){
  const client=supabase;
  if(!client)throw Error('Registry unavailable');
  const {data,error}=await client.rpc('registry_competition_catalog_v1');
  if(error||!Array.isArray(data))throw Error('Catalog unavailable');
  const catalog=data as unknown as CompetitionSummary[];
  const readProfile=async (c:CompetitionSummary)=>{
    const result=await client.rpc('registry_competition_profile_v1',{p_competition:c.id});
    if(result.error||!result.data)throw Error('Competition unavailable');
    return result.data as unknown as CompetitionProfile;
  };
  const [active,preview]=await Promise.all([
    Promise.all(catalog.filter(c=>c.status==='active').map(readProfile)),
    readPreseason().catch(()=>null)
  ]);
  const clubNames=new Map(active.flatMap(profile=>Object.entries(profile.teams)));
  const plans=active.flatMap(({competition,season})=>
    competition.status==='active'&&season?[season.plan]:[]);

  const preseason=plans.some(plan=>plan.leagueKey===mensLeague)?null:preview;
  // Prefer the approved successor. Only fall back during the gap before publication.
  // Carry one roster forward, never a union of past participants or cup entries.
  if(!preseason&&!plans.some(plan=>plan.leagueKey===mensLeague)){
    const latest=catalog.filter(c=>c.status==='complete'&&c.category==='men'&&
      c.pool==='century-men'&&c.format_id==='century-league-divisional'&&c.season_start)
      .sort((a,b)=>b.season_start!.localeCompare(a.season_start!))[0];
    if(latest){
      const {competition,season,teams}=await readProfile(latest);
      if(competition.status==='complete'&&season?.plan.leagueKey===mensLeague){
        plans.push(season.plan);
        for(const [id,name] of Object.entries(teams))clubNames.set(id,name);
      }
    }
  }

  const clubs:Memberships=new Map();
  for(const club of preseason?.clubs??[]){
    clubs.set(club.id,new Set([mensLeague]));
    clubNames.set(club.id,club.name);
  }
  for(const {leagueKey,membership} of plans){
    for(const id of Object.values(membership).flat()){
      const leagues=clubs.get(id)??new Set<string>();
      leagues.add(leagueKey);
      clubs.set(id,leagues);
    }
  }
  return {clubs,preseason,clubNames};
}

export function useClubLeagues(enabled=true){
  const [result,setClubs]=useState<Awaited<ReturnType<typeof currentMemberships>>|null>();
  useEffect(()=>{
    if(!enabled)return;
    let live=true;
    void currentMemberships().catch(()=>null).then(result=>{if(live)setClubs(result);});
    return ()=>{live=false;};
  },[enabled]);
  return {clubs:result===null?null:result?.clubs,preseason:result?.preseason,clubNames:result?.clubNames};
}

export function ClubLeagues({clubs,id}:{clubs:Memberships|null|undefined;id:string}){
  const list=Array.from(clubs?.get(id)??[],key=>names[key]??key.split('-').map(word=>word.charAt(0).toUpperCase()+word.slice(1)).join(' ')).sort();
  return <p className="club-leagues"><strong>{list.length>1?'Current leagues':'Current league'}</strong>{' · '}
    {clubs===undefined?'Loading…':clubs===null?'Unavailable':list.join(' · ')||'None recorded'}</p>;
}
