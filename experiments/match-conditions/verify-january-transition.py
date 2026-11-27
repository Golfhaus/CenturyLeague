"""Independent transaction, priority, roster and observed-season continuity audit."""
import collections,csv,datetime,gzip,json,statistics,sys
from pathlib import Path
dec,root=map(Path,sys.argv[1:3])
read=lambda d,f:json.loads((d/f).read_text())
inp=read(root,'input.json');out=read(root,'transition.json');r=out['result'];s=read(dec,'summary.json');opening=read(dec,'opening.json')
old={p['id']:p for p in inp['players']};new={p['id']:p for p in r['players']};clubs={c['id']:c for c in inp['clubs']};names={k:v['name'] for k,v in clubs.items()}
assert len(old)==900 and len(new)==905 and len(r['development'])==900
assert set(p['playerId'] for p in r['development'])==set(old)
assert len(r['initialPriority'])==18 and len(set(r['initialPriority']))==18
assert r['initialPriority']==[p for g in inp['placements'] for p in g] # this specific archived season has no shared ranks
assert len(r['rounds'])==4 and r['coachMoratorium'] and r['entryCount']==5
assert sum(p['status']=='exited_pool' for p in new.values())==5
assert sum(p['status']=='retired' for p in new.values())==0
assert len([p for p in new.values() if p.get('generated')])==5
assert len({(p['firstName'].strip().lower(),p['lastName'].strip().lower()) for p in new.values() if p['status']=='active'})==900
before={c:{p['id'] for p in old.values() if p['teamId']==c} for c in clubs}
membership={pid:p['teamId'] for pid,p in old.items()};status={pid:p['status'] for pid,p in old.items()}
available={};priority=r['initialPriority'].copy();daily=[];tradeGains=[]
for p in new.values():
 if p.get('generated'):
  membership[p['id']]=None;status[p['id']]='active';available[p['id']]=r['windowStart']
for t in r['transactions']:
 if t['kind'] in ('retirement','pool-exit'):
  assert status[t['playerId']]=='active' and membership[t['playerId']]==t['from'];membership[t['playerId']]=None;status[t['playerId']]='retired' if t['kind']=='retirement' else 'exited_pool'
def count(c):return sum(v==c and status[p]=='active' for p,v in membership.items())
def eligible(p,day):return status[p]=='active' and membership[p] is None and available.get(p,day)<=day
def next_day(day):return (datetime.date.fromisoformat(day)+datetime.timedelta(days=1)).isoformat()
def value(pid,club,team):
 p=new[pid];a=p['ratings'];t=clubs[club]['tactics'];f=lambda k:t.get(k,3)/5
 rr=p['roleRatings'];fit=statistics.mean([a['aerialMarking']*f('aerial_emphasis')+a['groundBallSkill']*(1-f('aerial_emphasis')),a['strength']*f('physicality')+a['agility']*(1-f('physicality')),a['tackling']*f('defensive_posture')+a['kickingAccuracy']*(1-f('defensive_posture')),a['speed']*f('tempo')+a['awareness']*(1-f('tempo')),a['stamina']*f('running_movement_emphasis')+a['decisionMaking']*(1-f('running_movement_emphasis'))])
 same=sum(new[q]['roleRatings']['bestRole']==rr['bestRole'] for q in team);depth=max(-2,min(2,(11-same)/4))
 quality=rr['overallRating'];versatility=statistics.mean([rr['defensiveRating'],rr['centralRating'],rr['attackingRating']])-quality
 return .55*quality+.25*fit+.12*(quality+depth+versatility*.25)+.08*p['profile']['developmentPotential']+(p.get('recentPerformance') or 0)*.035
for rd in r['rounds']:
 day=rd['day'];assert rd['priorityBefore']==priority
 transactions=[t for t in r['transactions'] if t['day']==day and t['kind'] not in ('retirement','pool-exit')]
 pending=list(sorted(rd['claims'],key=lambda c:(c['rank'],c['clubId'],c['playerId'])))
 assert len({(c['clubId'],c['playerId']) for c in pending})==len(pending)
 assert len({(c['clubId'],c['releaseId']) for c in pending if 'releaseId'in c})==sum('releaseId'in c for c in pending)
 assert all(eligible(c['playerId'],day) and (membership[c['releaseId']]==c['clubId'] if 'releaseId'in c else count(c['clubId'])<35) for c in pending)
 awards=[d for d in rd['decisions'] if d['outcome'].endswith('award')];expected=[];contested=0;signings=0;releases=0
 def valid(c):return eligible(c['playerId'],day) and (membership[c['releaseId']]==c['clubId'] if 'releaseId'in c else count(c['clubId'])<35)
 while pending:
  pending=[c for c in pending if valid(c)]
  if not pending:break
  counts=collections.Counter(c['playerId'] for c in pending)
  selected=next((c for c in pending if counts[c['playerId']]==1),None)
  if selected is None:
   hc=next(c for c in priority if any(q['clubId']==c for q in pending))
   selected=next(c for c in pending if c['clubId']==hc)
  pid,c=selected['playerId'],selected['clubId'];is_contested=counts[pid]>1
  expected.append({'claim':selected,'outcome':'contested award' if is_contested else 'uncontested award'})
  if 'releaseId'in selected:
   q=selected['releaseId'];t=transactions.pop(0);assert t['kind']=='release' and t['playerId']==q and t['from']==c and t['conditional']
   membership[q]=None;available[q]=next_day(day);releases+=1
  t=transactions.pop(0);assert t['kind']=='signing' and t['playerId']==pid and t['to']==c and bool(t['contested'])==is_contested
  membership[pid]=c;available.pop(pid,None);signings+=1
  if is_contested:priority.remove(c);priority.append(c);contested+=1
  pending.remove(selected)
 assert expected==awards and rd['priorityAfter']==priority
 assert len(rd['decisions'])==len(rd['claims'])
 seen=set();exchanges=0;supplementary=0
 while transactions:
  t=transactions.pop(0)
  if t['kind']=='exchange':
   u=transactions.pop(0);a,b=t['playerId'],u['playerId']
   assert u['kind']=='exchange' and t['counterpartyPlayerId']==b and u['counterpartyPlayerId']==a
   assert t['from']==u['to'] and t['to']==u['from'] and t['from']!=t['to']
   assert membership[a]==t['from'] and membership[b]==u['from'] and a not in seen and b not in seen
   assert status[a]==status[b]=='active'
   ca,cb=membership[a],membership[b];ra=[p for p,c in membership.items() if c==ca and p!=a];rb=[p for p,c in membership.items() if c==cb and p!=b]
   ga=value(b,ca,ra)-value(a,ca,ra);gb=value(a,cb,rb)-value(b,cb,rb);assert ga>.20-1e-10 and gb>.20-1e-10
   tradeGains.append(dict(weakerApproval=min(ga,gb),strongerApproval=max(ga,gb),combined=ga+gb))
   membership[a],membership[b]=membership[b],membership[a];seen.update([a,b]);exchanges+=1
  else:
   assert t['kind']=='signing' and t['supplementary'] and day==r['rounds'][-1]['day'] and eligible(t['playerId'],day) and count(t['to'])<35
   membership[t['playerId']]=t['to'];supplementary+=1
 assert exchanges==rd['tradeCount'] and all(count(c)<=35 for c in clubs)
 daily.append(dict(day=day,claims=len(rd['claims']),contested=contested,uncontested=signings-contested,signings=signings,releases=releases,exchanges=exchanges,supplementary=supplementary))
assert priority==r['finalPriority'] and all(count(c)==35 for c in clubs)
assert all(membership[pid]==p['teamId'] and status[pid]==p['status'] for pid,p in new.items())
for roster in r['rosters']:
 c=roster['teamId'];assert roster['coachId']==clubs[c]['coachId']
 assert {p['id'] for p in roster['matchTeam']['players']}=={pid for pid,tid in membership.items() if tid==c}
assert all(x['eligible']==35 for x in out['eligibility'])
assert out['januaryPlan']['membership']==s['projection']['nextMembership']
# Independent retrospective measure: December playing-time ranking, not a new input to the algorithm.
minutes=collections.defaultdict(float)
for row in s['rows']:
 p=json.loads(gzip.decompress((dec/(row['slot']['id']+'.json.gz')).read_bytes()))['payload']['result']
 for q in p['players']:minutes[q['id']]+=q['secondsPlayed']/60
after={c:{pid for pid,tid in membership.items() if tid==c} for c in clubs};transactions=r['transactions'];clubRows=[]
for c in clubs:
 top=sorted(before[c],key=lambda pid:(-minutes[pid],pid))[:15];avg=lambda ids:statistics.mean(new[pid]['roleRatings']['overallRating'] for pid in ids)
 clubRows.append(dict(club=names[c],clubId=c,retained=len(before[c]&after[c]),departures=len(before[c]-after[c]),mostUsed15Retained=len(set(top)&after[c]),signings=sum(t['kind']=='signing' and t['to']==c for t in transactions),exchangeArrivals=sum(t['kind']=='exchange' and t['to']==c for t in transactions),overallRosterChange=round(avg(after[c])-avg(before[c]),4)))
initial=[names[c] for c in r['initialPriority']];final=[names[c] for c in r['finalPriority']]
retained=sum(x['retained'] for x in clubRows);core=sum(x['mostUsed15Retained'] for x in clubRows)
moved=collections.Counter(t['playerId'] for t in transactions if t['kind'] in ('signing','exchange'))
audit={'status':'passed','daily':daily,'clubRows':clubRows,'initialPriority':initial,'finalPriority':final,'retained':retained,'changedRosterPlaces':630-retained,'retentionPercent':retained/630*100,'mostUsed15Retained':core,'mostUsed15Departed':270-core,'playersWithMultipleAcquisitions':sum(v>1 for v in moved.values()),'newEntrantsRostered':sum(bool(p.get('generated')) and p['teamId'] is not None for p in new.values()),'minEligible':min(x['eligible'] for x in out['eligibility']),'priorityAwardsChecked':sum(d['contested'] for d in daily),'totalClaims':sum(d['claims'] for d in daily),'tradeGainReview':{'trades':len(tradeGains),'medianWeakerApproval':statistics.median(x['weakerApproval'] for x in tradeGains),'underPointFourWeakerApproval':sum(x['weakerApproval']<.4 for x in tradeGains),'maximumWeakerApproval':max(x['weakerApproval'] for x in tradeGains),'meanCombined':statistics.mean(x['combined'] for x in tradeGains)},'allRosterAndTransactionChecks':True,'liveWrites':0}
(root/'independent-verification.json').write_text(json.dumps(audit,indent=2)+'\n')
print(json.dumps({k:v for k,v in audit.items() if k not in ('clubRows','initialPriority','finalPriority','daily')}))
