"""Independent compact audit of the preserved full-season fixture/result journal."""
import json,gzip,sys,datetime,collections
from pathlib import Path
root=Path(sys.argv[1])
read=lambda f:json.loads((root/f).read_text())
opening=read('opening.json'); manifest=read('manifest.json'); summary=read('summary.json')
results={};decisions={};history=list(opening['history']);events=list(opening['state']['events'])
def ingest(e):
 op=e['operation']
 if op['type']=='accept': results[e['accepted']['id']]=dict(e['accepted'])
 elif op['type']=='correct': results[op['resultId']]['voidedBy']=e['id']
 elif op['type']=='discipline':
  case=next(c for r in results.values() for c in r['discipline'] if c['id']==op['caseId'])
  source=next(r for r in results.values() if case in r['discipline'])
  decisions[e['id']]=dict(playerId=case['playerId'],source=source['id'],matches=op['matches'],sequence=e['revision'])
for e in events:ingest(e)
def active():return [r for r in results.values() if not r['voidedBy']]
def instant(s):return datetime.datetime.fromisoformat(s.replace('Z','+00:00'))
def date(s):return datetime.date.fromisoformat(s)
def availability(player,day):
 injuries=sorted(i['id'] for r in active() for i in r['injuries'] if i['playerId']==player and i['startsOn']<=day<i['recoveredOn'])
 bans=sorted(k for k,d in decisions.items() if d['playerId']==player and d['source'] in {r['id'] for r in active()} and d['matches']>sum(k in r['suspensionService'] and r['sequence']>d['sequence'] for r in active()))
 return injuries,bans
played=[];skipped=[];checked=0;previous={};members=opening['plan']['membership'];names={r['teamId']:r['matchTeam']['name'] for r in opening['founding']['rosters']}
for slot in manifest['fixtures']:
 p=json.loads(gzip.decompress((root/(slot['id']+'.json.gz')).read_bytes()))['payload']
 if p['status']=='not-needed':
  assert slot['conditional'];skipped.append(slot['id']);continue
 res=p['result'];pin=p['pin']['payload'];e=p['acceptedEvent'];ev=e['accepted'];day=res['input']['availability']['matchDate'];kickoff=instant(slot['startsAt'])
 assert e['revision']==len(events)+1 and ev['fixtureId']==slot['id'] and res['input']['seed']==slot['seed']
 assert res['input']['teams'][0]['id']==slot['homeTeamId'] and res['input']['teams'][1]['id']==slot['awayTeamId']
 assert len(res['input']['availability']['players'])==70
 for av in res['input']['availability']['players']:
  i,b=availability(av['playerId'],day)
  assert av['injuryIds']==i and av['suspensionIds']==b and av['eligible']==(not i and not b)
  checked+=1
 for side,tid in enumerate(ev['teamIds']):
  prior=sorted((x for x in history if tid in x['teamIds'] and instant(x['kickoffAt'])<kickoff and instant(x['acceptedAt'])<=kickoff),key=lambda x:instant(x['kickoffAt']),reverse=True)
  streak=0
  if prior:
   win=prior[0]['winnerTeamId']==tid
   for x in prior:
    if (x['winnerTeamId']==tid)!=win:break
    streak+=1 if win else -1
  assert pin['form'][side]['streak']==streak
  assert pin['form'][side]['resultIds']==[x['resultId'] for x in prior[:abs(streak)]]
  assert len(res['input']['teams'][side]['players'])==35
  if tid in previous:
   gap=(date(day)-date(previous[tid])).days;assert gap>=1
   assert not (date(previous[tid]).weekday()==2 and gap==2)
   assert not (date(previous[tid]).weekday()==6 and gap==2)
  previous[tid]=day
 assert ev['scores']==res['scores'] and ev['winner']==res['winner']
 assert sorted(ev['suspensionService'])==sorted(next((k for k,d in decisions.items() if k in a['suspensionIds'] and d['matches']>sum(k in r['suspensionService'] and r['sequence']>d['sequence'] for r in active())),None) for a in res['input']['availability']['players'] if a['suspensionIds'] and not a['injuryIds'])
 for injury in ev['injuries']:
  assert 1<=(date(injury['recoveredOn'])-date(injury['startsOn'])).days<=28
  assert injury['startsOn']==day and injury['sourceResultId']==ev['id']
 ingest(e);events.append(e)
 for d in p['decisions']:ingest(d);events.append(d)
 history.append(dict(resultId=e['id'],fixtureId=slot['id'],historyScopeId='century-men',status='accepted',countsForForm=True,kickoffAt=slot['startsAt'],acceptedAt=e['at'],teamIds=ev['teamIds'],winnerTeamId=ev['teamIds'][ev['winner']]))
 played.append((slot,ev))
# Independently reconstruct credits and exact home/away balance from accepted results.
tables={}
for stage,ids in members.items():
 if stage=='Championship':continue
 table=[]
 for tid in ids:
  games=[(s,r) for s,r in played if s['stageId']==stage and tid in r['teamIds']]
  assert len(games)==6 and sum(s['homeTeamId']==tid for s,r in games)==3
  v=collections.Counter();head=collections.Counter()
  for s,r in games:
   i=r['teamIds'].index(tid);opp=r['teamIds'][1-i];pf,pa=r['scores'][i],r['scores'][1-i]
   v['pf']+=pf;v['pa']+=pa;v['wins']+=i==r['winner'];v['defensive']+=pa<=59;head[opp]+=i==r['winner']
  v['sweeps']=sum(x==2 for x in head.values());v['credits']=2*v['wins']+v['defensive']+v['sweeps']
  row=next(r for st in summary['projection']['stages'] if st['stageId']==stage for r in st['rows'] if r['teamId']==tid)
  assert [v[k] for k in ['pf','pa','wins','defensive','sweeps','credits']]==[row[k] for k in ['pointsFor','pointsAgainst','wins','defensiveCredits','sweepCredits','credits']]
  table.append(dict(name=names[tid],rank=row['rank'],**v))
 tables[stage]=sorted(table,key=lambda r:r['rank'])
series=[(s,r) for s,r in played if s['stageId']=='Championship'];assert len(series) in (2,3)
wins=collections.Counter(r['teamIds'][r['winner']] for s,r in series)
assert wins[summary['champion']]==2
assert len(played)+len(skipped)==51 and len(played)==summary['matchedFixtures']
assert sorted(skipped)==sorted(summary['skippedSlotIds'])
assert len(summary['projection']['moves'])==8
final=read('final-journal.json');assert final['events'][:-1]==events and final['events'][-1]['operation']['type']=='close'
out=dict(status='passed',accepted=len(played),skipped=len(skipped),playerAvailabilityChecks=checked,streakChecks=2*len(played),creditRows=16,champion=names[summary['champion']],tables=tables)
(root/'independent-verification.json').write_text(json.dumps(out,indent=2)+'\n')
print(json.dumps({k:v for k,v in out.items() if k!='tables'}))
