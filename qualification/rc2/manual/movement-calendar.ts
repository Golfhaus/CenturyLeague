// A population can serve multiple competitions. Never add league roster totals together.
export function reserveFloor(signed:number) {
  if (!Number.isSafeInteger(signed) || signed < 0) throw Error('Invalid signed population');
  return Math.max(300, Math.ceil(signed * 3 / 10));
}

export function populationCounts(pool:string, rows:Iterable<{
  pool:string; id:string; signed:boolean; available:boolean;
}>) {
  const signed=new Set<string>(), available=new Set<string>();
  for (const row of rows) {
    if (row.pool!==pool) continue;
    if (!row.id) throw Error('Missing player identity');
    if (row.signed) signed.add(row.id);
    if (row.available) available.add(row.id);
  }
  for(const id of signed) available.delete(id);
  const minimum=reserveFloor(signed.size);
  return {signed:signed.size,available:available.size,minimum,shortfall:Math.max(0,minimum-available.size)};
}

const eastern = new Intl.DateTimeFormat('en-US', {
  timeZone:'America/New_York',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',hourCycle:'h23'
});

// One original date per invocation. SQL separately enforces the first kickoff cutoff.
export function movementDue(now:Date, opening:string, firstMatchday:string, completed:Set<string>) {
  const {year,month,day,hour}=Object.fromEntries(eastern.formatToParts(now).map(p=>[p.type,p.value]));
  const today=[year,month,day].join('-');
  if(today<opening || today>firstMatchday) return null;
  let due=opening;
  for(const day of [...completed].sort()){
    if(day!==due || day>=firstMatchday) throw Error('Noncontiguous movement journal');
    due=new Date(Date.parse(due+'T00:00:00Z')+86400000).toISOString().slice(0,10);
  }
  return due<firstMatchday && (due<today || (due===today && Number(hour)>=10)) ? due : null;
}
