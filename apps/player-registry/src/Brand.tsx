import { useState } from 'react';
import { clubBrand, leagueEmblem } from './lib/club-branding';

export function RegistryMark() {
  return <img className="registry-mark" src={leagueEmblem} alt="" width={52} height={36}/>;
}

export function ClubBadge({name, branded=true}:{name:string; branded?:boolean}) {
  const brand=branded?clubBrand(name):undefined;
  const [failed,setFailed]=useState<string|null>(null);
  return <span className="club-identity">
    {brand&&failed!==brand.image?<img src={brand.image} width={32} height={32} loading="lazy" decoding="async" alt="" onError={()=>setFailed(brand.image)}/>:<span className="club-fallback" aria-hidden="true">{name.split(/\s+/).slice(0,2).map(w=>w[0]).join('').toUpperCase()}</span>}
    <span>{name}</span>
  </span>;
}

export function PortraitPlaceholder({club,branded=true}:{club?:string|null;branded?:boolean}) {
  const brand=branded?clubBrand(club):undefined;
  return <span className="portrait-placeholder" aria-hidden="true"><svg viewBox="0 0 32 32" width="32" height="32"><circle cx="16" cy="11" r="6" fill="currentColor"/><path d="M3 32v-3a13 13 0 0 1 26 0v3z" fill={brand?.primary??'currentColor'}/></svg></span>;
}
