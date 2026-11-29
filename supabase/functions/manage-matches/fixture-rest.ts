// Century League Rules 1.2 §7.2: elapsed time, independent of civil dates or time zones.
export const MIN_FIXTURE_REST_MS = 60 * 60 * 60 * 1000;
export const sufficientFixtureRest = (a:number,b:number) =>
 Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)>=MIN_FIXTURE_REST_MS;
export function validateFixtureRest(slots:readonly {homeTeamId:string;awayTeamId:string;startsAt:string}[]){
 const teams=new Map<string,number[]>();
 for(const f of slots){
  const t=Date.parse(f.startsAt);
  if(!Number.isFinite(t))throw Error('Invalid kickoff timestamp');
  for(const team of [f.homeTeamId,f.awayTeamId]){
   const times=teams.get(team)??[];times.push(t);teams.set(team,times);
  }
 }
 for(const [team,times] of teams){
  times.sort((a,b)=>a-b);
  for(let i=1;i<times.length;i++)if(!sufficientFixtureRest(times[i-1],times[i]))
   throw Error('Minimum 60-hour fixture turnaround violated for club '+team);
 }
}
