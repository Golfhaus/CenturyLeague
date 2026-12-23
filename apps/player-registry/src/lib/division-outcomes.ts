import type {SeasonReference} from './competition-reference.ts';
import {projectSeason} from '../../../../supabase/functions/manage-matches/season-format.ts';
import type {Row,Accepted} from '../../../../supabase/functions/manage-matches/season-format.ts';

export const meanings={x:'Promotion clinched',y:'Division retained',z:'Relegation confirmed'};
export type Outcome=keyof typeof meanings;
type Table={stageId:string;rows:Row[];resolvedOrder:string[][];complete:boolean};

// A signed margin is positive for a home win. Each range has exactly
// one winner and one defensive-credit value. Zero is never a final margin.
type Range=[number,number];
type Game={id:string;home:string;away:string;range?:Range};

export function divisionOutcomes(season:SeasonReference,tables:Table[]){
 const marks=new Map<string,Outcome>();
 const {plan,results,draws}=season;
 if(season.finalizationStatus==='review')return marks;
 const {standings:rules,movement,stages}=plan.policy;
 const accepted=new Map(results.map(r=>[r.slotId,r]));
 for(const table of tables){
  if(!table.rows)continue;
  const id=table.stageId,stage=stages.find(s=>s.id===id);
  const edges=movement.filter(m=>m.from===id);
  if(stage?.kind!=='round-robin'||!edges.length)continue;
  const up=edges.some(m=>m.position==='first'),down=edges.some(m=>m.position==='last');
  if(edges.some(m=>!stages.some(s=>s.id===m.to)||
    (m.position==='first'?stages.findIndex(s=>s.id===m.to)>=stages.indexOf(stage):
     m.position==='last'?stages.findIndex(s=>s.id===m.to)<=stages.indexOf(stage):true)))continue;
  const size=table.rows.length;
  const outcome=(rank:number):Outcome=>rank===1&&up?'x':rank===size&&down?'z':'y';
  // Unresolved public draws leave every position within the tied group possible.
  function settled(t:Table,team:string){
   let rank=1;
   for(const group of t.resolvedOrder){
    if(group.includes(team)){
     if(draws.some(d=>d.stageId===id&&d.teamIds.length===group.length&&d.teamIds.every(x=>group.includes(x))))
      return outcome(rank+group.indexOf(team));
     return outcome(rank)===outcome(rank+group.length-1)?outcome(rank):undefined;
    }
    rank+=group.length;
   }
  }
  if(table.complete){
   for(const row of table.rows){
    const mark=settled(table,row.teamId);
    if(mark)marks.set(row.teamId,mark);
   }
   continue;
  }
  // Only prove early outcomes for the supported Century credit ordering.
  if(rules.criteria.slice(0,3).join()!=='credits,wins,pointDifference'||rules.win<rules.loss||size>4)continue;
  const slots=plan.slots.filter(s=>s.stageId===id);
  const games:Game[]=slots.filter(s=>!accepted.has(s.id)).map(s=>({id:s.id,home:s.homeTeamId,away:s.awayTeamId}));
  if(games.length>12)continue;
  const threshold=100-rules.defensive.threshold;
  const ranges:Range[]=[[threshold,100],[-100,-threshold]];
  if(threshold>1)ranges.push([1,threshold-1],[1-threshold,-1]);
  const wins=new Map<string,number>();
  const key=(a:string,b:string)=>a+'|'+b;
  for(const slot of slots){
   const r=accepted.get(slot.id);
   if(r)wins.set(key(r.teamIds[r.winner],r.teamIds[1-r.winner]),1);
  }

  // Bound each club's best and worst possible credits, wins and differential.
  // Count a possible sweep only once, including pairs with both legs left.
  function bounds(row:Row,best:boolean){
   let credits=row.credits,victories=row.wins,diff=row.pointDifference;
   const opponents=new Set<string>();
   for(const g of games){
    const home=g.home===row.teamId;
    if(!home&&g.away!==row.teamId)continue;
    const margin=g.range?(home?g.range[best?1:0]:-g.range[best?0:1]):best?100:-100;
    diff+=margin;
    if(margin<0){credits+=rules.loss;continue;}
    victories++;
    credits+=rules.win+(margin>=threshold?rules.defensive.credit:0);
    const other=home?g.away:g.home;
    if(wins.has(key(row.teamId,other))||opponents.has(other))credits+=rules.sweep;
    opponents.add(other);
   }
   return {credits,victories,diff};
  }
  type Bound=ReturnType<typeof bounds>;
  const compare=(a:Bound,b:Bound)=>a.credits-b.credits||a.victories-b.victories||a.diff-b.diff;

  // A mark must survive every branch. Stop on ambiguity or budget exhaustion.
  for(const row of table.rows){
   const team=row.teamId;
   games.sort((a,b)=>Number(b.home===team||b.away===team)-Number(a.home===team||a.away===team));
   function guaranteed(){
    const high=bounds(row,true),low=bounds(row,false);
    let first=1,last=size;
    for(const rival of table.rows){
     if(rival===row)continue;
     if(compare(bounds(rival,false),high)>0)first++;
     if(compare(bounds(rival,true),low)<0)last--;
    }
    return outcome(first)===outcome(last)?outcome(first):undefined;
   }
   // Two legal finishes with distinct outcomes disprove a clinch immediately.
   function witness(win:boolean){
    for(const g of games){
     const homeWins=g.home===team?win:g.away===team?!win:true;
     g.range=homeWins?[100,100]:[-100,-100];
    }
    const result=guaranteed();
    for(const g of games)g.range=undefined;
    return result;
   }
   const best=witness(true),worst=witness(false);
   if(best&&worst&&best!==worst)continue;
   let budget=3000;
   function prove():Outcome|undefined{
    if(--budget<0)return;
    const fixed=guaranteed();
    if(fixed)return fixed;
    const game=games.find(g=>!g.range)??games.find(g=>g.range![0]!==g.range![1]);
    if(!game){
     // Exact ties use the Registry's own recursive head-to-head and draw logic.
     const future=games.map((g):Accepted=>{
      const m=g.range![0];
      return {slotId:g.id,resultId:'possible-'+g.id,fixtureId:g.id,teamIds:[g.home,g.away],
       winner:m>0?0:1,scores:m>0?[100,100-m]:[100+m,100]};
     });
     const projected=projectSeason(plan,[...results,...future],draws);
     return settled(projected.stages.find(t=>t.stageId===id),team);
    }
    const old=game.range;
    let choices=ranges;
    if(old){
     const mid=Math.floor((old[0]+old[1])/2);
     choices=[[old[0],mid],[mid+1,old[1]]];
    }
    let common:Outcome|undefined;
    for(const choice of choices){
     game.range=choice;
     const result=prove();
     game.range=old;
     if(!result||(common&&result!==common))return;
     common=result;
    }
    return common;
   }
   const mark=prove();
   if(mark)marks.set(team,mark);
  }
 }
 return marks;
}
