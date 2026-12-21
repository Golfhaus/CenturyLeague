import {runDailyRecruitment} from '../manage-matches/daily-recruitment.ts';
import {createClient} from 'npm:@supabase/supabase-js@2.118.0';
import {runAutonomousCompetitions} from '../manage-matches/autonomous-competition-worker.ts';
import {runWorldProgression} from '../manage-matches/world-progression-worker.ts';
import {runPopulationCalendar} from '../manage-matches/population-calendar-worker.ts';
Deno.serve(async req=>{
 if(req.method!=='POST')return new Response('Method not allowed',{status:405});
 const token=req.headers.get('Authorization')?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
 if(!token)return new Response('Unauthorized',{status:401});
 try{
 const encoded=Deno.env.get('SUPABASE_SECRET_KEYS');
 const key=encoded?JSON.parse(encoded).default:Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
 if(!key)throw Error('Backend unavailable');
 const db=createClient(Deno.env.get('SUPABASE_URL')!,key,{auth:{persistSession:false,autoRefreshToken:false}});
 const auth=await db.rpc('population_calendar_authorize_v1',{p_token:token});
 if(auth.error||auth.data!==true)return new Response('Unauthorized',{status:401});
 let receipts:unknown=[],progression:unknown=[],competitions:unknown=[];
 try{receipts=await runPopulationCalendar(db);}catch{receipts=[{status:'technical-attention'}];}
 let movement:unknown;
 try{movement=await runDailyRecruitment(db);}catch{movement=[{status:'technical-attention'}];}
 try{progression=await runWorldProgression(db);}catch{progression=[{status:'technical-attention'}];}
 try{competitions=await runAutonomousCompetitions(db);}catch{competitions=[{status:'technical-attention'}];}
 return Response.json({receipts,progression,competitions,movement});
 }catch(e){console.error('Population checkpoint failed',e instanceof Error?e.message:'Unknown error');return new Response('Checkpoint failed',{status:500});}
});
