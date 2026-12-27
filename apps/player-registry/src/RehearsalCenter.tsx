import {useEffect,useRef,useState} from 'react';
import {supabase} from './lib/supabase';
import {request as requestMatch,download} from './lib/match-api';
import type {Review} from './lib/match-api';
import type {ReplayReport,CompetitiveMatchInput} from '@century-league/simulation-core';
import {APPROVED_RECOVERY_POLICY} from '@century-league/simulation-core/competitive/policies';
import MatchReview from './MatchReview';
import DisciplineEvidence from './DisciplineEvidence';
import type {EvidenceCache,IncidentCase} from './lib/discipline-evidence';
import {ClubBadge} from './Brand';
import {closurePresentation} from './lib/commissioner-workflow';
import {officialControls} from './lib/registry-workspace';
import type {MatchSurface} from './lib/registry-workspace';
import type {ClosureEvidence,FormatStatus,NoticeTarget} from './lib/commissioner-workflow';

type Team={id:string;name:string};
type Planned={id:string;seasonId:string;roundId:string;matchDate:string;teamIds:[string,string];names:string[]};
type Fixture={id:string;engineSourceSHA256?:string;seasonId:string;roundId:string;matchDate:string;teams:Team[];proposalId:string|null;acceptedId:string|null;
  scores:number[]|null;status:string;eligibilityChanged:boolean;blocked:boolean;eligibleCounts:number[];
  availability:{playerId:string;name:string;eligible:boolean;injuryIds:string[];suspensionIds:string[]}[]};
type Tariff={caseId:string;kind:string;matches:number|null;reason:string;ordinary:number;serious:number;priorWarnings:number;priorSuspensions:number;reviewRange?:[number,number];name:string;matchDate:string|null;disposition:{matches:number;reason:string}|null};
type Detail={closureReadiness?:ClosureEvidence;disciplinePolicy?:string|null;disciplineTariffs?:Tariff[];id:string;name:string;status:string;revision:number;fixtures:Fixture[];policy:typeof APPROVED_RECOVERY_POLICY;
  tournament?:{rosterPolicy:string;complete:boolean;champion:string|null;seeds:{teamId:string;seed:number;name:string}[];divisions:Record<string,(string|null)[]>;
    slots:{code:string;matchDate:string;startsAt:string;stage:string;routes:string[];teamIds:(string|null)[];status:string}[]}|null;
  records:{teamId:string;name:string;played:number;wins:number;losses:number;pointsFor:number;pointsAgainst:number}[];
  injuries:{id:string;name:string;recoveredOn:string}[];suspensions:{id:string;name:string;remaining:number}[];
  incidents:(IncidentCase & {competitionId?:string;name:string;tariff?:Tariff|null})[];reviews:{id:string;resultId:string;competitionId?:string|null}[];
  audit:{id:string;at:string;actor?:string;operation:{type:string;reason?:string}}[]};
export default function RehearsalCenter({mode='rehearsal', competition, onCompetitionChange,attentionTarget,formatStatus,onOfficialChange,surface='commissioner',onDiscipline}:{mode?:'rehearsal'|'official';competition?:string;onCompetitionChange?:(id:string)=>void;attentionTarget?:NoticeTarget;formatStatus?:FormatStatus;onOfficialChange?:()=>void;surface?:Exclude<MatchSurface,'discipline'>;onDiscipline?:(id:string)=>void}){
  const official=mode==='official',label=official?'competition':'rehearsal';
  const controls=officialControls(surface),technical=!official||controls.technical,sporting=!official||controls.sporting,discipline=!official;
  async function request<T>(body:Record<string,unknown>):Promise<T>{
    const audited=technical?{...body,technicalReason:reason}:body;
    return requestMatch<T>(official?{...audited,action:String(body.action).replace('rehearsal-','official-'),competitionId:body.rehearsalId}:audited);
  }
  const [list,setList]=useState<{id:string;name:string}[]>([]),[localSelected,setLocalSelected]=useState(''),[detail,setDetail]=useState<Detail|null>(null);
  const selected=official && competition!==undefined ? competition : localSelected;
  const setSelected=(id:string)=>{if(official&&onCompetitionChange)onCompetitionChange(id);else setLocalSelected(id);};
  const [closureReason,setClosureReason]=useState(''),[closureConfirm,setClosureConfirm]=useState(false);
  const [conditions,setConditions]=useState<any>(null);
  const [review,setReview]=useState<Review|null>(null),[message,setMessage]=useState(''),[error,setError]=useState(''),[busy,setBusy]=useState(false);
  const [seasons,setSeasons]=useState<{id:string;label:string;starts_on:string|null}[]>([]),[season,setSeason]=useState(''),[teams,setTeams]=useState<Team[]>([]);
  const [first,setFirst]=useState(''),[second,setSecond]=useState(''),[date,setDate]=useState(''),[round,setRound]=useState('Round 1');
  const [name,setName]=useState('Competitive readiness rehearsal'),[plan,setPlan]=useState<Planned[]>([]),[draft,setDraft]=useState(()=>crypto.randomUUID());
  const [reason,setReason]=useState(''),[kind,setKind]=useState<'technical'|'administrative'>('administrative'),[bans,setBans]=useState<Record<string,number>>({});
  const [reviewReasons,setReviewReasons]=useState<Record<string,string>>({});
  const [replacementOptions,setReplacementOptions]=useState<Team[]>([]),[replacementFirst,setReplacementFirst]=useState(''),[replacementSecond,setReplacementSecond]=useState('');
  const requests=useRef(new Map<string,string>());
  const disciplineEvidence=useRef<EvidenceCache>(new Map());
  const reviewed=detail?.fixtures.find(f=>f.id===review?.fixtureId);
  function key(value:unknown){const k=JSON.stringify(value);if(!requests.current.has(k))requests.current.set(k,crypto.randomUUID());return requests.current.get(k)!;}
  async function loadList(){setList(await request({action:'rehearsal-list'}));}
  async function reload(){if(selected){setDetail(await request({action:'rehearsal-detail',rehearsalId:selected}));if(official)onOfficialChange?.();}}
  useEffect(()=>{let ignore=false;
    Promise.all([request<{id:string;name:string}[]>({action:'rehearsal-list'}),official?Promise.resolve({data:[],error:null}):supabase!.from('seasons').select('id,label,starts_on').neq('status','complete').order('starts_on',{ascending:false})])
      .then(([items,s])=>{if(ignore)return;if(s.error)throw s.error;setList(items);setSeasons(s.data??[]);setSeason(s.data?.[0]?.id??'');setDate(s.data?.[0]?.starts_on??'');}).catch(e=>{if(!ignore)setError(e.message);});
    return()=>{ignore=true;};
  },[mode]);
  useEffect(()=>{let ignore=false;setDetail(null);setReview(null);setConditions(null);setClosureReason('');setClosureConfirm(false);setReason('');setBans({});setReviewReasons({});if(!selected)return;
    disciplineEvidence.current.clear();
    request<Detail>({action:'rehearsal-detail',rehearsalId:selected}).then(d=>{if(!ignore)setDetail(d);}).catch(e=>{if(!ignore)setError(e.message);});return()=>{ignore=true;};
  },[selected,mode]);
  useEffect(()=>{let ignore=false;setTeams([]);setFirst('');setSecond('');if(!season)return;
    supabase!.from('team_season_rosters').select('team_id,match_team').eq('season_id',season).then(({data,error:e})=>{
      if(ignore)return;if(e){setError(e.message);return;}setTeams((data??[]).map(r=>({id:r.team_id,name:(r.match_team as unknown as {name:string}).name})).sort((a,b)=>a.name.localeCompare(b.name)));
    });return()=>{ignore=true;};
  },[season]);
  useEffect(()=>{let ignore=false;setReplacementOptions([]);if(!reviewed)return;
    setReplacementFirst(reviewed.teams[0].id);setReplacementSecond(reviewed.teams[1].id);
    supabase!.from('team_season_rosters').select('team_id,match_team').eq('season_id',reviewed.seasonId).then(({data,error:e})=>{
      if(ignore)return;if(e){setError(e.message);return;}setReplacementOptions((data??[]).map(r=>({id:r.team_id,name:(r.match_team as unknown as {name:string}).name})).sort((a,b)=>a.name.localeCompare(b.name)));
    });return()=>{ignore=true;};
  },[reviewed?.id,reviewed?.seasonId]);
  async function run(work:()=>Promise<void>){setBusy(true);setError('');setMessage('');try{await work();}catch(e){setError(e instanceof Error?e.message:'Rehearsal operation failed');}finally{setBusy(false);}}
  async function operate(operation:Record<string,unknown>){if(detail?.id!==selected)throw Error('Selected competition changed; refresh before authorizing a decision.');await request({action:'rehearsal-command',rehearsalId:selected,commandId:key(operation),expectedRevision:detail!.revision,operation});await reload();setMessage('Commissioner decision recorded.');}
  async function reviewMatch(f:Fixture){setReview(await request({action:'rehearsal-proposal',rehearsalId:selected,proposalId:f.proposalId}));}
  const reasonReady=reason.trim().length>=10;
  const format=formatStatus?.competitionId===selected?formatStatus:undefined;
  const formatComplete=detail?.tournament?.complete??format?.complete;
  const knownV2=Boolean(detail?.fixtures.some(f=>f.engineSourceSHA256==='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'));
  const closure=detail?closurePresentation(detail.status,detail.closureReadiness,formatComplete):undefined;
  useEffect(()=>{
    if(!official||!detail||detail.id!==attentionTarget?.competitionId)return;
    const anchor=attentionTarget.section==='closure'?'competition-closure':attentionTarget.section==='overview'?'competition-overview':undefined;
    if(anchor)document.getElementById(anchor)?.scrollIntoView({block:'start'});
  },[official,detail?.id,attentionTarget]);

  const incidents=detail?.incidents.filter(c=>!official||c.competitionId===selected)??[];
  const pendingReviews=detail?.reviews.filter(r=>!official||r.competitionId===selected)??[];
  const unscoped=official&&Boolean(detail?.incidents.some(c=>!c.competitionId)||detail?.reviews.some(r=>!r.competitionId));
  const recoveryPolicy=detail?.policy??APPROVED_RECOVERY_POLICY,totalWeight=recoveryPolicy.bands.reduce((s,b)=>s+b.weight,0);
  return <section className="generate-stack rehearsal-center" aria-label={official?(surface==='technical'?'Technical match recovery':'Official competition'):'Competitive rehearsal'} aria-busy={busy}>

    <p>{official?'Official results share injury recovery and suspension service across competitions and monthly seasons.':'Test persistent injury recovery, bans and corrections. These matches do not count toward official league records.'}</p>
    <p className="match-note">{recoveryPolicy.id===APPROVED_RECOVERY_POLICY.id?'Adopted recovery policy':'Pinned historical recovery policy'}: {recoveryPolicy.bands.map(b=>`${100*b.weight/totalWeight}% take ${b.minimumDays}–${b.maximumDays} calendar days`).join(', ')}. Disciplinary outcomes follow the applicable competition tariff; exceptional referrals require commissioner review.</p>
    <div role="status" aria-live="polite">{busy?`Working on ${label}…`:message}</div>{error?<p role="alert" className="notice warning">{error}</p>:null}
    <div className="match-controls"><label>{official?"Selected competition":"Saved rehearsal"}<select aria-label={`Saved ${label}`} value={selected} disabled={busy} onChange={e=>setSelected(e.target.value)}><option value="">Choose {label}</option>{list.map(r=><option key={r.id} value={r.id}>{r.name}</option>)}</select></label><button className="primary-button" disabled={busy} onClick={()=>run(async()=>{await Promise.all([reload(),loadList()]);})}>Refresh {label}</button></div>
    {technical&&<label>Technical intervention reason<textarea value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Record at least 10 characters before an intervention"/></label>}
    {detail&&detail.id===selected?<>
      <h3 id="competition-overview">{detail.name} <span className="status-tag">{official?'official':'rehearsal'} · {detail.status}</span></h3>
      {official&&sporting&&closure&&<section id="competition-closure" className="workflow-panel" aria-label="Competition certification">
        <div className="workflow-heading"><h4>Competition lifecycle</h4><span className={'workflow-tag '+closure.tone}>{closure.label}</span></div>
        {detail.closureReadiness?<ul className="workflow-checklist">
          <li><span>Accepted materialized fixtures</span><strong>{detail.closureReadiness.acceptedFixtures} / {detail.closureReadiness.requiredFixtures}</strong></li>
          <li><span>Disciplinary decisions in this competition</span><strong>{detail.closureReadiness.pendingIncidents} outstanding</strong></li>
          <li><span>Affected-match reviews in this competition</span><strong>{detail.closureReadiness.pendingReviews} outstanding</strong></li>
          <li><span>Full competition format</span><strong>{formatComplete===true?'Complete':formatComplete===false?'Outstanding matches':'Not verified'}</strong></li>
          {format&&<li><span>Boundary draws / movement</span><strong>{format.pendingDraws?format.pendingDraws+' draws required':format.finalized?'Finalized':'Not finalized'}</strong></li>}
        </ul>:<p>Scoped closure evidence is not available from this backend. Refresh after the qualified adapter is released.</p>}
        {format?.stale&&<p role="alert">Historical movement finalization differs from current results. Review is required; do not overwrite history.</p>}
        <p>Certification is an explicit commissioner decision. The official command rechecks the journal revision and all sporting prerequisites. Regular-season movement finalization remains a separate recorded operation in Season Preparation.</p>
        {(detail.status==='active'||detail.status==='closed')&&<><label>Certification reason<textarea value={closureReason} onChange={e=>{setClosureReason(e.target.value);setClosureConfirm(false);}} maxLength={1000} disabled={busy} placeholder="Record at least 10 characters"/></label>
        <label className="workflow-confirm"><input type="checkbox" checked={closureConfirm} onChange={e=>setClosureConfirm(e.target.checked)} disabled={busy}/> {detail.status==='closed'?'Confirm explicit reopening for review':'Confirm competition results and authorize closure'}</label>
        <button className="primary-button" disabled={busy||!closureConfirm||closureReason.trim().length<10||(detail.status!=='closed'&&(closure.blocked||!detail.closureReadiness||(knownV2&&formatComplete!==true)))} onClick={()=>run(async()=>{await operate({type:detail.status==='closed'?'reopen':'close',reason:closureReason});setClosureReason('');setClosureConfirm(false);})}>{detail.status==='closed'?'Reopen competition':'Certify and close competition'}</button></>}
      </section>}
      {official&&technical&&detail.fixtures.some(f=>f.engineSourceSHA256==='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7')&&<button disabled={busy||!reasonReady} onClick={()=>run(async()=>{const r=await requestMatch<{status:string;added:boolean}>({action:'official-v2-advance',technicalReason:reason,competitionId:selected});await reload();setMessage('Championship series: '+r.status+(r.added?' · final match registered':''));})}>Check championship series</button>}
      {detail.tournament?<details><summary>Inaugural bracket · all match slots</summary>
        <p>{detail.tournament.rosterPolicy}. Starts: 7 p.m. Eastern. W / L means winner / loser of the named match; A / B identifies a placement pool ranked by original seed.</p>
        {technical&&<button className="primary-button" disabled={busy||!reasonReady||detail.status==='closed'} onClick={()=>run(async()=>{await requestMatch({action:'official-advance',technicalReason:reason,competitionId:selected,expectedRevision:detail.revision});await reload();setMessage('Resolved bracket fixtures prepared from accepted results.');})}>Prepare resolved bracket fixtures</button>}
        <div className="match-table-wrap"><table><caption>Inaugural tournament schedule</caption><thead><tr><th>Match</th><th>Date</th><th>Stage</th><th>Participants / feeder</th><th>Status</th></tr></thead><tbody>{detail.tournament.slots.map(s=><tr key={s.code}><th>{s.code}</th><td className="table-value">{s.matchDate}</td><td>{s.stage}</td><td>{s.teamIds.map((id,i)=><span key={i}>{i>0?' v ':''}<span className="table-club">{detail.tournament!.seeds.find(t=>t.teamId===id)?.name??s.routes[i].replace(':',' ')}</span></span>)}</td><td>{s.status.replaceAll('-',' ')}</td></tr>)}</tbody></table></div>
        {detail.tournament.complete?<ul>{Object.entries(detail.tournament.divisions).map(([division,ids])=><li key={division}>{division}: {ids.map(id=>detail.tournament!.seeds.find(t=>t.teamId===id)?.name).join(', ')}</li>)}</ul>:null}
      </details>:null}
      {official&&sporting&&detail.status==='draft'?<button className="primary-button" disabled={busy} onClick={()=>run(async()=>{await requestMatch({action:'official-activate',competitionId:selected,expectedRevision:0});await reload();setMessage('Official competition activated.');})}>Activate competition</button>:null}
      <details open><summary>Fixture evidence</summary><div className="match-table-wrap"><table><caption>{official?"Official competition":"Rehearsal"} fixtures</caption><thead><tr><th>Date / round</th><th>Match</th><th>Eligible</th><th>Score / status</th><th>Action</th></tr></thead><tbody>{detail.fixtures.map(f=><tr key={f.id}>
        <td><span className="table-value">{f.matchDate}</span><br/>{f.roundId}</td><th><span className="fixture-clubs">{f.teams.map(t=><ClubBadge key={t.id} name={t.name}/>)}</span></th><td>{f.eligibleCounts.join(' / ')}</td><td><span className="table-value">{f.scores?.join('–')??'—'}</span> · {f.status}{f.eligibilityChanged?' · eligibility changed':''}{f.blocked?' · review required':''}</td>
        <td>{official&&f.engineSourceSHA256==='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7'&&<><button disabled={busy} onClick={()=>run(async()=>{setConditions(await requestMatch({action:'official-v2-conditions',fixtureId:f.id}));})}>Match conditions</button>{technical&&f.status==='scheduled'&&<button disabled={busy||!reasonReady} onClick={()=>run(async()=>{await requestMatch({action:'official-v2-weather',technicalReason:reason,fixtureId:f.id});setConditions(await requestMatch({action:'official-v2-conditions',fixtureId:f.id}));})}>Prepare weather</button>}</>}{f.proposalId?<button className="primary-button" disabled={busy} onClick={()=>run(()=>reviewMatch(f))}>Review {label} match</button>:technical?(f.eligibilityChanged?<button className="primary-button" disabled={busy||!reasonReady||detail.status==='closed'} onClick={()=>run(async()=>{await request({action:'rehearsal-replace',rehearsalId:selected,fixtureId:f.id,newFixtureId:key({repin:f.id,reason}),expectedRevision:detail.revision,reason});await reload();setMessage('Changed fixture repinned through an audited replacement.');})}>Repin changed fixture</button>:<button className="primary-button" disabled={busy||!reasonReady||detail.status!=='active'||f.status==='superseded'||f.blocked||f.eligibleCounts.some(n=>n<15)} onClick={()=>run(async()=>{const p=await request<{id:string}>({action:'rehearsal-simulate',rehearsalId:selected,fixtureId:f.id});await reload();setReview(await request({action:'rehearsal-proposal',rehearsalId:selected,proposalId:p.id}));setMessage('Proposal saved; no records or absences count until acceptance.');})}>Simulate {label} match</button>):<span>Awaiting execution</span>}</td>
      </tr>)}</tbody></table></div></details>
      <div className="match-table-wrap"><table><caption>Active accepted {label} records</caption><thead><tr><th>Team</th><th>Played</th><th>Wins</th><th>Losses</th><th>For</th><th>Against</th></tr></thead><tbody>{detail.records.map(r=><tr key={r.teamId}><th><ClubBadge name={r.name}/></th>{[r.played,r.wins,r.losses,r.pointsFor,r.pointsAgainst].map((n,i)=><td key={i}>{n}</td>)}</tr>)}</tbody></table></div>
      <details><summary>Injuries and outstanding bans</summary>{!detail.injuries.length&&!detail.suspensions.length?<p>No recorded absences.</p>:<ul>{detail.injuries.map(i=><li key={i.id}>{i.name}: recovered on {i.recoveredOn}.</li>)}{detail.suspensions.map(s=><li key={s.id}>{s.name}: {s.remaining} eligible match(es) remaining.</li>)}</ul>}</details>
      {!technical&&<label>Commissioner decision reason<textarea value={reason} maxLength={1000} disabled={busy} onChange={e=>setReason(e.target.value)} placeholder="Describe the decision in at least 10 characters"/></label>}
      {discipline&&detail.disciplinePolicy&&<section className="preview-panel"><h4>Post-match disciplinary tariff</h4><p>Routine warnings and one-match suspensions are recorded automatically when an official result is accepted. Exceptional referrals remain for the commissioner.</p>{!!detail.disciplineTariffs?.length&&<div className="match-table-wrap"><table><caption>Recorded tariff decisions</caption><thead><tr><th>Date / player</th><th>Disposition</th><th>Reason</th></tr></thead><tbody>{detail.disciplineTariffs.map(t=><tr key={t.caseId}><td><span className="table-value">{t.matchDate}</span><br/>{t.name}</td><td>{t.kind==='warning'?'Recorded warning':t.kind==='automatic-suspension'?'Automatic one-match suspension':t.disposition?(t.disposition.matches?'Commissioner: '+t.disposition.matches+' match(es)':'Commissioner: no additional suspension'):'Commissioner review pending'}</td><td className="table-prose">{t.reason}{t.kind==='commissioner-review'&&t.disposition&&<p>Decision: {t.disposition.reason}</p>}</td></tr>)}</tbody></table></div>}</section>}
      {official&&sporting&&onDiscipline&&<section className="workflow-panel"><h4>Discipline</h4><p>{detail.closureReadiness?detail.closureReadiness.pendingIncidents+' outstanding incidents':'Review recorded disciplinary evidence in the dedicated workspace.'}</p><button className="primary-button" onClick={()=>onDiscipline(selected)}>Open Discipline →</button></section>}
      {discipline&&<><div id="competition-discipline"/>
      {unscoped&&<p role="alert">Unscoped legacy cases are not actionable here. The qualified backend must provide their originating competition.</p>}
      {!incidents.length&&!pendingReviews.length&&!unscoped&&<p>No outstanding cases for this competition.</p>}
      {incidents.map(c=><section id={'discipline-'+c.id} className="preview-panel" key={c.id}><h4>{c.name} · incident review</h4><p>{c.reason.replaceAll('_',' ')}. Source events: {c.eventIds.join(', ')}.</p><DisciplineEvidence incident={c} fixture={detail.fixtures.find(f=>f.id===c.fixtureId)} competition={selected} official={official} cache={disciplineEvidence.current}/>{c.tariff&&<p>{c.tariff.reason} {c.tariff.reviewRange&&<>Suggested suspension: {c.tariff.reviewRange[0]}–{c.tariff.reviewRange[1]} matches. </>}Recent warnings: {c.tariff.priorWarnings}; prior suspensions: {c.tariff.priorSuspensions}.</p>}<label>Ban length for {c.name}<input type="number" min={1} max={20} value={bans[c.id]??Math.max(1,c.tariff?.reviewRange?.[0]??1)} disabled={busy} onChange={e=>setBans(v=>({...v,[c.id]:Number(e.target.value)}))}/></label><div className="generator-actions"><button className="primary-button" disabled={busy||!reasonReady||detail.status==='closed'} onClick={()=>run(()=>operate({type:'discipline',caseId:c.id,matches:bans[c.id]??Math.max(1,c.tariff?.reviewRange?.[0]??1),reason}))}>Record suspension</button><button className="primary-button" disabled={busy||!reasonReady||detail.status==='closed'} onClick={()=>run(()=>operate({type:'discipline',caseId:c.id,matches:0,reason}))}>Dismiss incident</button></div></section>)}
      {pendingReviews.map(r=><p key={r.id}>Affected match {r.resultId}. <button className="primary-button" disabled={busy||!reasonReady||detail.status==='closed'} onClick={()=>run(()=>operate({type:'resolve-review',reviewId:r.id,reason}))}>Uphold reviewed match</button></p>)}</>}
      {official&&sporting&&<section className="workflow-panel review-decision" aria-label="Affected-match reviews">
        <h4>Affected-match reviews · {pendingReviews.length}</h4>
        {detail.reviews.some(r=>!r.competitionId)&&<p role="alert">A review is missing its originating competition and cannot be decided here.</p>}
        {pendingReviews.length>0&&<p>Check whether a corrected result affected eligibility in a later match. Uphold the result only after reviewing it. Outstanding reviews block certification.</p>}
        {pendingReviews.map(r=>{
          const f=detail.fixtures.find(x=>x.acceptedId===r.resultId);
          const explanation=reviewReasons[r.id]??'';
          return <article key={r.id}>
            <p>{f?f.matchDate+' · '+f.teams.map(t=>t.name).join(' v ')+' · '+(f.scores?.join('–')??''):'Affected result '+r.resultId}</p>
            {f?.proposalId&&<button className="link-button" disabled={busy} onClick={()=>run(()=>reviewMatch(f))}>Review affected match</button>}
            <label>Reason for upholding the result
              <textarea maxLength={1000} disabled={busy||detail.status==='closed'} value={explanation}
                onChange={e=>setReviewReasons(prev=>({...prev,[r.id]:e.target.value}))}/>
            </label>
            <button className="primary-button" disabled={busy||explanation.trim().length<10||detail.status==='closed'}
              onClick={()=>run(()=>operate({type:'resolve-review',reviewId:r.id,reason:explanation.trim()}))}>Uphold reviewed match</button>
          </article>;
        })}
      </section>}
      <div className="generator-actions">{!official&&<button className="primary-button" disabled={busy||!reasonReady} onClick={()=>run(()=>operate({type:detail.status==='closed'?'reopen':'close',reason}))}>{detail.status==='closed'?`Reopen ${label}`:`Close ${label}`}</button>}
      {[...new Set(detail.fixtures.map(f=>f.roundId))].map(r=><button key={r} className="primary-button" disabled={busy} onClick={()=>run(async()=>{download(`century-${mode}-${selected}-${r.replaceAll(/[^a-zA-Z0-9-]/g,'_')}.json`,await request({action:'rehearsal-briefing',rehearsalId:selected,roundId:r}));setMessage('Briefing exported from active accepted results.');})}>Export {label} {r}</button>)}</div>
      <details><summary>Commissioner audit ({detail.audit.length})</summary><ul>{detail.audit.map(a=><li key={a.id}>{a.at}: {a.operation.type}{a.actor?` · actor ${a.actor}`:''}{a.operation.reason?` — ${a.operation.reason}`:''}</li>)}</ul></details>
    </>:null}
    {conditions&&<section className="preview-panel"><h4>Match conditions · v2.0</h4><p>{conditions.fixture.venue.name} · {new Date(conditions.fixture.kickoffAt).toLocaleString('en-US',{timeZone:conditions.fixture.venue.timeZone})} · {conditions.pinned?'Pinned':'Not yet pinned'}</p>{conditions.weather?<><p>{conditions.weather.method} · {conditions.weather.source} · {conditions.weather.validAt}</p><p>{conditions.weather.raw.temperatureC} °C · {conditions.weather.raw.relativeHumidity}% humidity · {conditions.weather.raw.rainMmPerHour} mm/h rain · {conditions.weather.raw.windKmh} km/h wind · gusts {conditions.weather.raw.gustKmh} km/h · wind from {conditions.weather.raw.windFromDegrees}°</p>{conditions.weather.approximations?.length>0&&<p>Engine approximations: {conditions.weather.approximations.map((x:any)=>x.field+': '+x.raw+' → '+x.used).join(', ')}</p>}</>:<p>Weather preparation pending.</p>}{conditions.form&&<p>Form: {conditions.form.map((r:any)=>((detail?.records.find(t=>t.teamId===r.teamId)?.name??r.teamId)+': '+r.streak)).join(' · ')} · Home: {detail?.records.find(t=>t.teamId===conditions.fixture.homeTeamId)?.name??conditions.fixture.homeTeamId} · Crowd enthusiasm {conditions.contributions?.[conditions.psychology.psychology.homeSide]?.crowdEnthusiasm?.toFixed(2)}× · Automatic halftime adjustments for both coaches</p>}{conditions.contributions&&<ul>{conditions.contributions.map((c:any,i:number)=><li key={i}>{detail?.records.find(t=>t.teamId===conditions.fixture.teamIds[i])?.name??conditions.fixture.teamIds[i]}: confidence {(100*c.confidenceOddsBonus).toFixed(2)}%, home support {(100*c.homeOddsBonus).toFixed(2)}%, applied combined execution-odds adjustment {(100*c.appliedOddsBonus).toFixed(2)}%</li>)}</ul>}<button onClick={()=>setConditions(null)}>Close conditions</button></section>}
    {review&&reviewed?<>
      <MatchReview review={review} accepted={reviewed.status==='accepted'} mode={official?'official':'rehearsal'} statusLabel={reviewed.status==='voided'||reviewed.status==='superseded'?`${reviewed.status} source · retained for audit`:undefined}/>
      <details><summary>Pinned availability in this proposal</summary><ul>{(review.result.input as CompetitiveMatchInput).availability.players.filter(p=>!p.eligible).map(p=><li key={p.playerId}>{review.result.input.teams.flatMap(t=>t.players).find(x=>x.id===p.playerId)?.name}: {p.injuryIds.length?'injury recovery':''}{p.suspensionIds.length?' suspension':''}</li>)}</ul></details>
      <div className="generator-actions">
        {technical&&reviewed.status==='proposed'?<button className="primary-button" disabled={busy||!reasonReady||detail?.status!=='active'||reviewed.blocked||reviewed.eligibilityChanged} onClick={()=>run(async()=>{await request({action:'rehearsal-accept',rehearsalId:selected,proposalId:review.id,commandId:key({accept:review.id}),expectedRevision:detail!.revision});await reload();setMessage('Result and availability effects accepted together, once.');})}>Accept {label} result</button>:null}
        {technical&&<button className="primary-button" disabled={busy||!reasonReady} onClick={()=>run(async()=>{const r=await request<{replay:ReplayReport}>({action:'rehearsal-verify',rehearsalId:selected,proposalId:review.id});setMessage(r.replay.exact?'Replay passed exactly.':`Replay passed with ${r.replay.coordinateDifferences} bounded coordinate rounding differences; all match facts agree.`);})}>Verify {label} replay</button>}
        <button className="primary-button" disabled={busy} onClick={()=>download(`century-${mode}-${review.fixtureId}.json`,{classification:official?'competitive':'competitive-rehearsal',status:reviewed.status,...review})}>Export {label} match</button>
      </div>
      {sporting&&reviewed.status==='accepted'?<div className="match-controls"><label>Correction type<select value={kind} disabled={busy} onChange={e=>setKind(e.target.value as typeof kind)}><option value="administrative">Administrative error</option><option value="technical">Technical error</option></select></label><button className="primary-button" disabled={busy||!reasonReady||detail?.status==='closed'} onClick={()=>run(()=>operate({type:'correct',resultId:reviewed.acceptedId,kind,reason}))}>Void {label} result</button></div>:null}
      {technical&&['voided','proposed','pinned','scheduled'].includes(reviewed.status)?<div className="preview-panel"><h4>Prepare an audited replacement</h4><p>The original proposal and seed are retained. These selections use canonical season rosters.</p><div className="match-controls"><label>Replacement first team<select value={replacementFirst} disabled={busy} onChange={e=>setReplacementFirst(e.target.value)}>{replacementOptions.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label>Replacement second team<select value={replacementSecond} disabled={busy} onChange={e=>setReplacementSecond(e.target.value)}>{replacementOptions.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><button className="primary-button" disabled={busy||!reasonReady||detail?.status==='closed'||!replacementOptions.length||replacementFirst===replacementSecond} onClick={()=>run(async()=>{await request({action:'rehearsal-replace',rehearsalId:selected,fixtureId:reviewed.id,newFixtureId:key({replace:reviewed.id,reason,replacementFirst,replacementSecond}),teamIds:[replacementFirst,replacementSecond],expectedRevision:detail!.revision,reason});setReview(null);await reload();setMessage('Replacement fixture prepared; original history preserved.');})}>Prepare replacement fixture</button></div></div>:null}
    </>:null}
    {!official?<details><summary>Prepare a competitive rehearsal</summary>
      <div className="match-controls"><label>Rehearsal name<input value={name} maxLength={160} disabled={busy} onChange={e=>setName(e.target.value)}/></label><label>Rehearsal season<select value={season} disabled={busy} onChange={e=>{setSeason(e.target.value);setDate(seasons.find(s=>s.id===e.target.value)?.starts_on??'');}}>{seasons.map(s=><option key={s.id} value={s.id}>{s.label}</option>)}</select></label></div>
      <div className="match-controls"><label>Rehearsal round<input value={round} maxLength={100} disabled={busy} onChange={e=>setRound(e.target.value)}/></label><label>Match date<input type="date" value={date} disabled={busy} onInput={e=>setDate(e.currentTarget.value)}/></label><label>Rehearsal first team<select value={first} disabled={busy} onChange={e=>setFirst(e.target.value)}><option value="">Choose team</option>{teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label><label>Rehearsal second team<select value={second} disabled={busy} onChange={e=>setSecond(e.target.value)}><option value="">Choose opponent</option>{teams.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label></div>
      <button className="primary-button" disabled={busy||!first||!second||first===second||!date||!round.trim()||plan.length>=32} onClick={()=>{if(plan.some(f=>f.roundId===round.trim()&&f.teamIds.some(id=>id===first||id===second))){setError('A team can appear only once in each rehearsal round.');return;}setPlan(p=>[...p,{id:crypto.randomUUID(),seasonId:season,roundId:round.trim(),matchDate:date,teamIds:[first,second],names:[teams.find(t=>t.id===first)!.name,teams.find(t=>t.id===second)!.name]}]);}}>Add rehearsal fixture</button>
      <ol>{plan.map(f=><li key={f.id}>{f.matchDate} · {f.roundId}: {f.names.join(' v ')} <button className="link-button" disabled={busy} onClick={()=>setPlan(p=>p.filter(x=>x.id!==f.id))}>Remove rehearsal fixture</button></li>)}</ol>
      <button className="primary-button" disabled={busy||!reasonReady||!plan.length||!name.trim()} onClick={()=>run(async()=>{const r=await request<{id:string}>({action:'rehearsal-create',rehearsalId:draft,name,fixtures:plan});await loadList();setSelected(r.id);setPlan([]);setDraft(crypto.randomUUID());setMessage('Competitive rehearsal prepared from canonical rosters.');})}>Create competitive rehearsal</button>
    </details>:null}
  </section>;
}





