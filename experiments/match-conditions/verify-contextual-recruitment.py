"""Independent audit of accepted match counts, roster transitions, priority and youth outcomes."""
import collections,csv,gzip,json,statistics,sys,datetime
from pathlib import Path
root,jan,cal,dec=map(Path,sys.argv[1:5])
read=lambda d,f:json.loads((d/f).read_text())
summary=read(root,'summary.json');manifest=read(root,'manifest.json');baseline=read(jan,'input.json');opening=read(root,'opening-contextual.json');initial=opening['result'];moderate=read(cal,'moderate.json')
assert summary['status']=='completed' and summary['liveWrites']==0
assert initial['development']==moderate['development'] and initial['attrition']==moderate['attrition']
assert len(manifest['fixtures'])==204 and len(summary['seasons'])==4
assert len({f['id'] for f in manifest['fixtures']})==204
journal=read(root,'final-journal.json');voided={e['operation']['resultId'] for e in journal['events'] if e['operation']['type']=='correct'}
accepted={e['accepted']['fixtureId']:e['accepted'] for e in journal['events'] if e.get('accepted') and e['accepted']['id'] not in voided}
clubs={c['id']:c['name'] for c in baseline['clubs']}
before_initial={p['id']:p['teamId'] for p in baseline['players'] if p['teamId']}
initial_active={p['id']:p for p in initial['players'] if p['status']=='active'}
assert sum(initial_active.get(pid,{}).get('teamId')==club for pid,club in before_initial.items())==summary['initialTransition']['originalRetained']
assert 630-summary['initialTransition']['originalRetained']==summary['initialTransition']['changed']
initial_ages=[p['ageYears'] for p in initial_active.values() if p['teamId']]
initial_players={p['id']:p for p in initial['players']}
initial_old={p['id']:p for p in baseline['players']}
assert len(initial['rosters'])==18 and all(len(r['matchTeam']['players'])==35 for r in initial['rosters'])
initial_minutes=collections.defaultdict(float)
for row in read(dec,'summary.json')['rows']:
 res=json.loads(gzip.decompress((dec/(row['accepted']['slotId']+'.json.gz')).read_bytes()))['payload']['result']
 for p in res['players']:initial_minutes[p['id']]+=p['secondsPlayed']
initial_core=0;initial_group=collections.defaultdict(list)
for cid in clubs:
 roster={p for p,t in before_initial.items() if t==cid};top=sorted(roster,key=lambda p:(-initial_minutes[p],p))[:15]
 changed=sum(initial_players[p]['teamId']!=cid for p in roster);initial_core+=sum(initial_players[p]['teamId']!=cid for p in top)
 initial_group[initial['recruitmentPolicy']['context'][cid]['movement']].append(changed)
initial_arrivals=[p for p in initial['players'] if p['teamId'] and before_initial.get(p['id'])!=p['teamId']]
acquisition_counts=collections.Counter(t['playerId'] for t in initial['transactions'] if t['kind'] in ('signing','exchange'))
prior=initial
metrics=[];all_departures=0;all_core=0;all_signings=0;all_exchanges=0;groups=collections.defaultdict(list);new_ids={p['id'] for p in initial['players'] if p.get('generated')};young_signings=0;initial_class_signed=sum(p['teamId'] is not None for p in initial['players'] if p.get('generated'));other_class_signed=0;all_accepted=0
for season in summary['seasons']:
 month=season['month'];receipt=read(root,month+'-transition.json');inp=receipt['transitionInput'];r=receipt['next'];plan=receipt['plan'];projection=receipt['projection']
 old={p['id']:p for p in inp['players']};new={p['id']:p for p in r['players']};assert old=={p['id']:{k:v for k,v in p.items() if k!='generated'} for p in prior['players'] if p['status']=='active'}
 assert set(old)=={p['playerId'] for p in r['development']}
 matches=0;minutes=collections.defaultdict(float);points=collections.Counter();wins=collections.Counter();played=collections.Counter()
 evidence={m['fixtureId']:m for m in receipt['evidenceMatches']}
 for s in plan['slots']:
  data=json.loads(gzip.decompress((root/(s['id']+'.json.gz')).read_bytes()))['payload']
  assert data['slotId']==s['id']
  if data['status']=='not-needed':
   assert s['conditional'] and s['id'] in summary['skippedSlotIds'];continue
  assert data['status']=='accepted'
  res=data['result'];ev=data['event']['accepted'];assert ev==accepted[s['id']]
  assert res['scores']==ev['scores'] and res['winner']==ev['winner']
  assert res['input']['teams'][0]['id']==s['homeTeamId'] and res['input']['teams'][1]['id']==s['awayTeamId']
  assert evidence[s['id']]['resultSHA256']==ev['resultSHA256']
  assert evidence[s['id']]['resultId']==ev['id'] and evidence[s['id']]['availability']==ev['availability']['players']
  assert evidence[s['id']]['playingSeconds']==res['playingSeconds'] and evidence[s['id']]['teamIds']==ev['teamIds']
  assert evidence[s['id']]['players']==[{k:p[k] for k in ('id','side','secondsPlayed','stats')} for p in res['players']]
  assert len(res['players'])==70
  for p in res['players']:
   minutes[p['id']]+=p['secondsPlayed'];assert old[p['id']]['teamId']==ev['teamIds'][p['side']]
   assert 0<=p['secondsPlayed']<=res['playingSeconds']+1e-5
  for side,tid in enumerate(ev['teamIds']):
   played[tid]+=1;wins[tid]+=int(res['winner']==side);points[tid]+=res['scores'][side]
  matches+=1
 assert matches==season['matched']==len(evidence);all_accepted+=matches
 assert projection['finalizable'] and len(projection['moves'])==8
 for stage in projection['stages']:
  for row in stage.get('rows',[]):assert played[row['teamId']]==6 and wins[row['teamId']]==row['wins'] and points[row['teamId']]==row['pointsFor']
 assert len(r['initialPriority'])==18 and set(r['initialPriority'])==set(clubs)
 priority=r['initialPriority'].copy();member={pid:p['teamId'] for pid,p in old.items()};status={pid:'active' for pid in old};released={}
 for pid,p in new.items():
  if pid not in old:
   assert p.get('generated');member[pid]=None;status[pid]='active';new_ids.add(pid)
 for rd in r['rounds']:
  assert rd['priorityBefore']==priority
  for d in rd['decisions']:
   if d['outcome']=='contested award':
    c=d['claim']['clubId'];priority.remove(c);priority.append(c)
  assert rd['priorityAfter']==priority
 assert priority==r['finalPriority']
 for tx in r['transactions']:
  pid=tx['playerId'];assert member[pid]==tx['from']
  if tx['kind']=='release':released[pid]=tx['day']
  if tx['kind']=='signing':assert released.get(pid)!=tx['day']
  if tx['kind']=='exchange':assert any(t['kind']=='exchange' and t['day']==tx['day'] and t['playerId']==tx['counterpartyPlayerId'] and t['counterpartyPlayerId']==pid and t['from']==tx['to'] and t['to']==tx['from'] for t in r['transactions'])
  if tx['kind'] in ('retirement','pool-exit'):status[pid]='retired' if tx['kind']=='retirement' else 'exited_pool'
  member[pid]=tx['to']
 for pid,p in new.items():assert member[pid]==p['teamId'] and status[pid]==p['status']
 assert len({(p['firstName'].strip().casefold(),p['lastName'].strip().casefold()) for p in new.values() if p['status']=='active'})==r['summary']['active']
 changes=core=0;quality_deltas=[];max_club=0
 for c in inp['clubs']:
  cid=c['id'];old_ids={p['id'] for p in old.values() if p['teamId']==cid};new_roster={p['id'] for p in new.values() if p['teamId']==cid}
  assert len(old_ids)==len(new_roster)==35
  snap=next(x for x in r['rosters'] if x['teamId']==cid);assert snap['coachId']==c['coachId'] and {p['id'] for p in snap['matchTeam']['players']}==new_roster
  change=len(old_ids-new_roster);changes+=change;max_club=max(max_club,change);quality_deltas.append(statistics.mean(new[p]['roleRatings']['overallRating'] for p in new_roster)-statistics.mean(new[p]['roleRatings']['overallRating'] for p in old_ids));top=sorted(old_ids,key=lambda pid:(-minutes[pid],pid))[:15];core+=len(set(top)-new_roster)
  stage=next(k for k,ids in plan['membership'].items() if cid in ids);move=next((m for m in projection['moves'] if m['teamId']==cid),None)
  if move:group='promoted' if plan['policy']['stages'].index(next(x for x in plan['policy']['stages'] if x['id']==move['to']))<plan['policy']['stages'].index(next(x for x in plan['policy']['stages'] if x['id']==move['from'])) else 'relegated'
  else:group='unchanged'
  ctx=r['recruitmentPolicy']['context'][cid];assert ctx['movement']==group
  assert 0<=ctx['relativeFinish']<=1 and set(ctx['roleNeed'])=={'defensive','central','attacking'} and all(0<=n<=1 for n in ctx['roleNeed'].values())
  ranked=next(x for x in projection['stages'] if x['stageId']==stage)
  order=ranked.get('resolvedOrder') or [[ranked['champion']],[next(t for t in plan['membership'][stage] if t!=ranked['champion'])]]
  offset=0
  for rank in order:
   if cid in rank:
    assert abs(ctx['relativeFinish']-(1-(offset+(len(rank)-1)/2)/max(1,len(plan['membership'][stage])-1)))<1e-8;break
   offset+=len(rank)
  groups[group].append(change)
  if stage=='Championship' and cid==projection['stages'][0]['champion']:groups['champion'].append(change)
 assert changes==season['changed'] and core==season['coreDepartures']
 arrivals=[p for p in new.values() if p['teamId'] and (p['id'] not in old or old[p['id']]['teamId']!=p['teamId'])]
 young=sum(p['ageYears']<23 for p in arrivals);assert young==season['arrivalsUnder23'];young_signings+=young
 other_class_signed+=sum(p['id'] not in old for p in arrivals)
 acquisition_counts.update(t['playerId'] for t in r['transactions'] if t['kind'] in ('signing','exchange'))
 ages=[p['ageYears'] for p in new.values() if p['teamId']]
 retained=sum(new.get(pid,{}).get('teamId')==tid for pid,tid in before_initial.items());assert retained==season['originalRetained']
 metrics.append(dict(month=month,matchCount=matches,changed=changes,coreDepartures=core,under23Arrivals=young,meanRosterAge=statistics.mean(ages),under23Roster=sum(a<23 for a in ages),freeAgentProspects=season['availableProspects'],newEntrants=season['entryCount'],entrantsSigned=season['newEntrantsSigned'],originalRetained=retained,maxClubChanges=max_club,meanOverallChangeFromTransactions=statistics.mean(quality_deltas)))
 all_departures+=changes;all_core+=core;all_signings+=r['summary']['signings'];all_exchanges+=r['summary']['exchanges'];prior=r
assert all_accepted==summary['matchedFixtures']==summary['engineResults'];assert all_accepted+len(summary['skippedSlotIds'])==204
audit={'status':'passed','initialTransition':{**summary['initialTransition'],'coreDepartures':initial_core,'under23Arrivals':sum(p['ageYears']<23 for p in initial_arrivals),'groups':{k:{'clubWindows':len(v),'changed':sum(v),'meanChanges':statistics.mean(v)} for k,v in initial_group.items()}},'matchesChecked':all_accepted,'skipped':len(summary['skippedSlotIds']),'transitionsChecked':4,'months':metrics,'allFollowOnChanges':all_departures,'allFollowOnCoreDepartures':all_core,'allFollowOnSignings':all_signings,'allFollowOnExchanges':all_exchanges,'allFollowOnUnder23Arrivals':young_signings,'followOnNewEntrantsSigned':other_class_signed,'initialNewEntrantsSigned':initial_class_signed,'initialMeanRosterAge':statistics.mean(initial_ages),'initialUnder23Roster':sum(a<23 for a in initial_ages),'entryClassPlayersOnFinalRosters':sum(p['id'] in new_ids and p['teamId'] is not None for p in prior['players'] if p['status']=='active'),'groups':{k:{'clubWindows':len(v),'changed':sum(v),'meanChanges':statistics.mean(v)} for k,v in groups.items()},'multipleAcquisitionPlayers':sum(v>1 for v in acquisition_counts.values()),'distinctAcquiredPlayers':len(acquisition_counts),'liveWrites':0}
(root/'independent-verification.json').write_text(json.dumps(audit,indent=2)+'\n');print(json.dumps(audit,separators=(',',':')))
