import {useEffect,useState} from 'react';
import type {CompetitionProfile,CompetitionSummary} from './lib/competition-reference';
import {supabase} from './lib/supabase';

type Memberships=Map<string,Set<string>>;
const names:Record<string,string>={'century-league-men':'Century League','century-league-women':'Century League'};

async function currentMemberships(){
  const client=supabase;
  if(!client)throw Error('Registry unavailable');
  const {data,error}=await client.rpc('registry_competition_catalog_v1');
  if(error||!Array.isArray(data))throw Error('Catalog unavailable');
  const active=(data as unknown as CompetitionSummary[]).filter(c=>c.status==='active');
  const profiles=await Promise.all(active.map(async c=>{
    const result=await client.rpc('registry_competition_profile_v1',{p_competition:c.id});
    if(result.error||!result.data)throw Error('Competition unavailable');
    return result.data as unknown as CompetitionProfile;
  }));
  const clubs:Memberships=new Map();
  for(const {competition,season} of profiles){
    if(competition.status!=='active'||!season)continue;
    const {leagueKey,membership}=season.plan;
    const name=names[leagueKey]??leagueKey.split('-').map(word=>word.charAt(0).toUpperCase()+word.slice(1)).join(' ');
    for(const id of Object.values(membership).flat()){
      const leagues=clubs.get(id)??new Set<string>();
      leagues.add(name);
      clubs.set(id,leagues);
    }
  }
  return clubs;
}

export function useClubLeagues(enabled=true){
  const [clubs,setClubs]=useState<Memberships|null>();
  useEffect(()=>{
    if(!enabled)return;
    let live=true;
    void currentMemberships().catch(()=>null).then(result=>{if(live)setClubs(result);});
    return ()=>{live=false;};
  },[enabled]);
  return clubs;
}

export function ClubLeagues({clubs,id}:{clubs:Memberships|null|undefined;id:string}){
  const list=Array.from(clubs?.get(id)??[]).sort();
  return <p className="club-leagues"><strong>{list.length>1?'Current leagues':'Current league'}</strong>{' · '}
    {clubs===undefined?'Loading…':clubs===null?'Unavailable':list.join(' · ')||'None recorded'}</p>;
}
