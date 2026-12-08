export type DirectoryTarget={kind:'club'|'coach';id:string;section?:string}|{kind:'player';id:string;pool:string};
export type ClubIdentity={id:string;name:string;shortName:string|null;category:string;active:boolean};
export type Tendencies={label:string;tendency:string}[];
export type RecordTotals={played:number;wins:number;losses:number;points_for:number;points_against:number};
export type CompetitionRecord=RecordTotals&{competition_id:string;competition_name:string;season_id:string;season_label:string;season_start:string|null;club_id:string;club_name:string};
export type RecentResult={fixture_id:string;competition_id:string;competition_name:string;season_id:string;season_label:string;club_id:string;club_name:string;opponent_id:string|null;opponent_name:string|null;match_date:string|null;accepted_at:string;points_for:number;points_against:number;won:boolean};
export type Records={competitionCount?:number;career:RecordTotals;competitions:CompetitionRecord[];recent:RecentResult[]};
export type RosterPlayer={id:string;first_name:string;last_name:string;player_database_key:string;player_database_name:string;best_role:string|null;overall_rating:number|null;defensive_rating:number|null;central_rating:number|null;attacking_rating:number|null};
export type Division={planId:string;month:string;competitionName:string;division:string;competitionStatus:string;finalizationStatus:'pending'|'review'|'finalized';finish:number|null;recordedMovement:{from:string;to:string}|null};
export type Movement={id:string;player_id:string;first_name:string;last_name:string;player_database_key:string;transaction_type:string;effective_at:string;ended_at:string|null;destination_team_id:string|null;destination_team_name:string|null;season_label:string|null};
export type Venue={id:string;version:number;name:string;city:string;district:string;pitchLength:number;pitchWidth:number;effectiveFrom:string};
export type ClubProfileData={historyOffset?:number;divisionCount?:number;club:ClubIdentity;coach:{id:string;name:string;tendencies:Tendencies}|null;venue:Venue|null;rosterCount:number;roster:RosterPlayer[];records:Records;divisions:Division[];movementCount:number;movements:Movement[]};
export type CoachProfileData={historyOffset?:number;appointmentCount?:number;coach:{id:string;name:string;clubId:string;clubName:string;category:string;clubActive:boolean;hometown:string|null;tendencies:Tendencies};records:Records;appointments:{seasonId:string;seasonLabel:string;startsOn:string|null;clubId:string;clubName:string;category:string}[]};
export function activeDivision(divisions:Division[]){return divisions.find(d=>d.competitionStatus==='active')??divisions.find(d=>d.competitionStatus==='complete')??null;}
export function movementDirection(m:Movement,clubId:string){return m.destination_team_id===clubId?'To club':m.destination_team_id?'To '+(m.destination_team_name??'another club'):m.transaction_type==='retirement'||m.transaction_type==='pool-exit'?'Inactive':'Unsigned / no destination recorded';}
export const pointDifference=(r:RecordTotals)=>r.points_for-r.points_against;
export const signedNumber=(n:number)=>n>0?'+'+n.toLocaleString():n.toLocaleString();
export function pushDirectoryPath(path:DirectoryTarget[],target:DirectoryTarget,origin?:DirectoryTarget){return [...(path.length?path:origin?[origin]:[]).slice(-11),target];}
export function selectDirectorySection(path:DirectoryTarget[],section:string){return path.map((item,i)=>i===path.length-1&&item.kind!=='player'?{...item,section}:item);}
