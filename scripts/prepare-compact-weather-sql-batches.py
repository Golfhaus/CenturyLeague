import csv, pathlib, hashlib, json, datetime, itertools, sys
if len(sys.argv)!=3: raise SystemExit('Usage: prepare-compact-weather-sql-batches.py PREPARED_CSV_DIR NEW_OUTPUT_DIR')
base=pathlib.Path(sys.argv[1]);out=pathlib.Path(sys.argv[2]);out.mkdir()
def sql(s):return "'"+str(s).replace("'","''")+"'"
with (base/'sources.csv').open() as f:sources={int(r['source_id']):r for r in csv.DictReader(f)}
source_values=','.join('('+','.join([str(k),sql(r['source']),sql(r['response_sha256'])])+')' for k,r in sources.items())
(out/'sources.sql').write_text('insert into private.v2_weather_sources_v1(source_id,source,response_sha256) values '+source_values+';')
expected=[];batch=[];batches=[]
cols=['temperature','humidity','rain','wind','gust','direction']
with (base/'hours.csv').open() as f:
 for sid,group in itertools.groupby(csv.DictReader(f),key=lambda r:int(r['source_id'])):
  rows=list(group);v=rows[0]['venue_id'];version=int(rows[0]['venue_version']);start=rows[0]['valid_at'];d=datetime.datetime.fromisoformat(start.replace('Z','+00:00'));source=sources[sid];digest=hashlib.sha256();raw=[]
  for i,r in enumerate(rows):
   assert r['venue_id']==v and int(r['venue_version'])==version
   t=(d+datetime.timedelta(hours=i)).isoformat(timespec='milliseconds').replace('+00:00','Z');assert t==r['valid_at'];hexid=hashlib.sha256(json.dumps(['century-era5-hourly-v1',v,version,t,source['response_sha256']],separators=(',',':')).encode()).hexdigest();assert r['record_id']=='\\x'+hexid
   n=[r[k] for k in cols];raw.append('['+','.join(n)+']');digest.update(('|'.join([hexid,t,*n])+'\n').encode())
  expected.append({'source_id':sid,'venue':v,'year':d.year,'count':len(rows),'sha256':digest.hexdigest()});
  arr='['+','.join(raw)+']';batch.append('('+f'{sid},{sql(v)},{version},{sql(start)}::timestamptz,{sql(arr)}::jsonb'+')')
  if len(batch)==4 or sid==len(sources):
   # Retain deterministic record ID derived from exact pinned archive identity, no server-side file reads.
   q="""with src(source_id,venue_id,venue_version,starts_at,observations) as (values %s), expanded as (select s.source_id,s.venue_id,s.venue_version,s.starts_at+(x.ordinality-1)*interval '1 hour' valid_at,x.value raw,p.response_sha256 from src s join private.v2_weather_sources_v1 p using(source_id) cross join lateral jsonb_array_elements(s.observations) with ordinality x(value,ordinality)), ins as (insert into private.v2_weather_hours_v1 select venue_id,venue_version,valid_at,sha256(convert_to(format('["century-era5-hourly-v1","%%s",%%s,"%%s","%%s"]',venue_id,venue_version,to_char(valid_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'),response_sha256),'UTF8')),source_id,(raw->>0)::numeric,(raw->>1)::numeric,(raw->>2)::numeric,(raw->>3)::numeric,(raw->>4)::numeric,(raw->>5)::numeric from expanded on conflict (venue_id,venue_version,valid_at) do nothing returning 1) select count(*) as inserted from ins;"""%(','.join(batch));fn=f'batch-{len(batches)+1:02}.sql';(out/fn).write_text(q);batches.append({'file':fn,'bytes':len(q.encode()),'end_source':sid});batch=[]
assert sum(x['count'] for x in expected)==788832 and len(expected)==90 and max(x['bytes'] for x in batches)<1800000
(out/'expected.json').write_text(json.dumps(expected,indent=2));(out/'batches.json').write_text(json.dumps(batches,indent=2));print('batches',len(batches),'max bytes',max(x['bytes'] for x in batches),'total observations',sum(x['count'] for x in expected))
