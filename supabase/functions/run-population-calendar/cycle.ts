import {runDailyRecruitment} from '../manage-matches/daily-recruitment.ts';
import {runAutonomousCompetitions} from '../manage-matches/autonomous-competition-worker.ts';
import {runWorldProgression} from '../manage-matches/world-progression-worker.ts';
import {runPopulationCalendar} from '../manage-matches/population-calendar-worker.ts';
import type {MatchDB} from '../manage-matches/shared.ts';

const held=()=>[{status:'technical-attention'}];
/** Keep the expensive January lifecycle computations in separate dispatcher
 * invocations. Ordinary competition work remains independent and runs even
 * when population or movement work is held. Every mutation is still gated
 * and reconciled by its canonical RPC. */
export async function runPopulationCycle(db:MatchDB){
 let receipts:Awaited<ReturnType<typeof runPopulationCalendar>>|ReturnType<typeof held>=[];
 let movement:Awaited<ReturnType<typeof runDailyRecruitment>>|ReturnType<typeof held>=[];
 let progression:Awaited<ReturnType<typeof runWorldProgression>>|ReturnType<typeof held>=[];
 let competitions:Awaited<ReturnType<typeof runAutonomousCompetitions>>|ReturnType<typeof held>=[];
 try{receipts=await runPopulationCalendar(db);}catch{receipts=held();}
 const completedCheckpoint=receipts.some(r=>'pool' in r&&'month' in r&&r.pool==='century-men'&&r.month==='2027-01-01'&&r.status==='completed');
 if(!completedCheckpoint){
  try{movement=await runDailyRecruitment(db);}catch{movement=held();}
  // A newly recorded or uncertain append must be reconciled on the next poll.
  if(movement.length===0)try{progression=await runWorldProgression(db);}catch{progression=held();}
 }
 try{competitions=await runAutonomousCompetitions(db);}catch{competitions=held();}
 return {receipts,movement,progression,competitions};
}
