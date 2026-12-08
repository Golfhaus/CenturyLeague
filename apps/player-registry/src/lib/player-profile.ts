export type DirectoryPlayer={id:string;first_name:string;last_name:string;competition_category:string;player_database_key:string;player_database_name:string;birthplace_city:string|null;birthplace_region_code:string|null;birthplace_country_code:string|null;primary_archetype:string;secondary_archetype:string|null;status:string;current_team_id:string|null;current_team_name:string|null;overall_rating:number|null;defensive_rating:number|null;central_rating:number|null;attacking_rating:number|null;best_role:string|null};
export type DirectoryFilters={pool:string;query:string;status:string;club:string;role:string;min:string;sort:string};
export type DirectoryPage={populationCount:number;filteredCount:number;clubs:{id:string;name:string}[];rows:DirectoryPlayer[]};
export const PAGE_SIZE=50,EXPORT_LIMIT=25000;
export function directoryArgs(f:DirectoryFilters,offset=0,limit=PAGE_SIZE){
 const min=f.min===''?undefined:Number(f.min);
 return {p_pool:f.pool,p_query:f.query.trim().slice(0,120),p_status:f.status,p_club:f.club||undefined,p_role:f.role,p_min:min!==undefined&&Number.isInteger(min)&&min>=1&&min<=20?min:undefined,p_sort:f.sort,p_offset:Math.max(0,offset),p_limit:limit};
}
export const label=(value:string|null|undefined)=>value?value.split('_').map(s=>s.charAt(0).toUpperCase()+s.slice(1)).join(' '):'—';
export const playerName=(p:Pick<DirectoryPlayer,'first_name'|'last_name'>)=>[p.first_name,p.last_name].filter(Boolean).join(' ');
export const careerStatus=(p:Pick<DirectoryPlayer,'status'|'current_team_id'>)=>p.status==='active'?(p.current_team_id?'Signed':'Unsigned'):p.status==='retired'?'Retired':p.status==='exited_pool'?'Exited pool':label(p.status);
export const birthplace=(p:DirectoryPlayer)=>[p.birthplace_city,p.birthplace_region_code??p.birthplace_country_code].filter(Boolean).join(', ')||'—';
export function csvCell(value:unknown){let t=value==null?'':String(value);if(/^[=+\-@\t\r]/.test(t))t="'"+t;return '"'+t.replaceAll('"','""')+'"';}
export const ATTRIBUTE_GROUPS=[
 {label:'Physical',attributes:['speed','acceleration','agility','strength','vertical_leap','stamina','durability','recovery']},
 {label:'Ball skills',attributes:['kicking_power','kicking_accuracy','kicking_on_run','opposite_side_skill','hand_passing','ball_carrying','evasion','aerial_marking','contested_possession','ground_ball_skill']},
 {label:'Defending',attributes:['tackling','defensive_spoiling']},
 {label:'Game intelligence',attributes:['awareness','decision_making','anticipation','composure','discipline']}
] as const;
export type Attribute=typeof ATTRIBUTE_GROUPS[number]['attributes'][number];
export type ProfilePlayer=DirectoryPlayer&Record<Attribute,number|null>&{date_of_birth:string|null;birthplace_region_name:string|null;birthplace_country_name:string|null;nationality_name:string|null;preferred_side:string|null;height_cm:number|null;weight_kg:number|null;retired_at:string|null;pool_exited_at:string|null;updated_at:string|null};
export type RatingsHistory={overall:number|null;defensive:number|null;central:number|null;attacking:number|null};
export type Snapshot=RatingsHistory&{seasonId:string;label:string;startsOn:string|null;age:number|null;status:string;clubId:string|null;clubName:string|null;bestRole:string|null};
export type Checkpoint=RatingsHistory&{month:string;pool:string};
export type Movement={id:string;type:string;effectiveAt:string;endedAt:string|null;clubId:string|null;clubName:string|null;seasonLabel:string|null};
export type Profile={historyOffset?:number;historyCounts?:{snapshots:number;checkpoints:number;transactions:number};player:ProfilePlayer;snapshots:Snapshot[];checkpoints:Checkpoint[];transactions:Movement[]};
export type StatsTotals={rostered:number;appearances:number;seconds:number;points:number;kicks:number;completed_passes:number;catches:number;tackles:number;interceptions:number;recoveries:number};
export type SeasonStats=StatsTotals&{season_id:string;season_label:string;starts_on:string|null;competition_id:string;competition_name:string;club_id:string|null;club_name:string|null};
export type PlayerStats={career:StatsTotals;seasons:SeasonStats[]};
export function shortDate(date:string|null|undefined){if(!date)return '—';const d=new Date(date.length===10?date+'T12:00:00Z':date);return Number.isFinite(d.getTime())?d.toLocaleDateString('en-US',{timeZone:'America/New_York',year:'numeric',month:'short',day:'numeric'}):'—';}
export const minutes=(seconds:number)=>Math.round(seconds/60).toLocaleString();
export function ratingValue(value:number|null|undefined){return value==null?'—':String(Math.round(value));}
