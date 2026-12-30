// Browser qualification of the actual compiled Registry against a synthetic HTTP fixture.
// No real authentication, secrets, external project, or hosted sporting records are used.
import assert from 'node:assert/strict';
import {checkTableLayouts} from './validate-registry-tables.mjs';
import {spawn} from 'node:child_process';
const {chromium}=await import(process.env.CENTURY_PLAYWRIGHT_MODULE??'playwright');

const host='http://127.0.0.1:4173';
const fake='https://registry-qualification.invalid';
const app=host+'/CenturyLeague/';
const preview=spawn(process.execPath,['../../node_modules/vite/bin/vite.js','preview','--host','127.0.0.1','--port','4173','--strictPort'],{cwd:'apps/player-registry',stdio:'inherit'});
let browser;
const sessions=[];
try{
 for(let i=0;i<60;i++){try{if((await fetch(app)).ok)break;}catch{}if(i===59)throw Error('Local Registry preview unavailable');await new Promise(r=>setTimeout(r,500));}
 browser=await chromium.launch({headless:true,...(process.env.CENTURY_CHROMIUM_EXECUTABLE?{executablePath:process.env.CENTURY_CHROMIUM_EXECUTABLE}:{})});
 const user={id:'00000000-0000-4000-8000-000000000001',aud:'authenticated',role:'authenticated',email:'fixture@example.invalid',app_metadata:{},user_metadata:{},created_at:'2026-12-01T00:00:00Z'};
 const jwt=(obj)=>Buffer.from(JSON.stringify(obj)).toString('base64url');
 const token=jwt({alg:'HS256',typ:'JWT'})+'.'+jwt({sub:user.id,role:'authenticated',aud:'authenticated',exp:Math.floor(Date.now()/1000)+3600})+'.fixture-not-a-real-signature';
 const session={access_token:token,refresh_token:'fixture-not-a-credential',expires_at:Math.floor(Date.now()/1000)+3600,expires_in:3600,token_type:'bearer',user};
 const totals={rostered:4,appearances:4,seconds:12840,points:10,completed_passes:22,kicks:24,catches:9,tackles:5,interceptions:3,recoveries:1};
 const playerStats={career:totals,seasons:[{...totals,season_id:'dec',competition_id:'a',club_id:'club-a',season_label:'Season 2 — December 2026',competition_name:'Century League 2026-12',club_name:'Wilmington Cape CC'}]};
 const fixturePlayer={id:'fixture-player',first_name:'Fixture',last_name:'Player',competition_category:'women',player_database_key:'century-women',player_database_name:'Fixture women',birthplace_city:null,birthplace_region_code:null,birthplace_country_code:null,primary_archetype:'central',secondary_archetype:null,status:'active',current_team_id:'club-a',current_team_name:'Fixture A',overall_rating:12,defensive_rating:11,central_rating:12,attacking_rating:10,best_role:'central'};
 const fixtureTransactions=Array.from({length:105},(_,i)=>({id:'history-'+i,type:'assignment',effectiveAt:'2026-12-01',endedAt:null,clubId:null,clubName:null,seasonLabel:'Fixture record '+(i+1)}));
 const team=(id,name)=>({id,name});
 const teams=[team('club-a','Fixture A'),team('club-b','Fixture B')];
 const championship=[team('club-c','Champion Club'),team('club-d','Challenger Club')];
 const divisionTwo=[team('club-e','Division Two Home'),team('club-f','Division Two Away')];
 const tournamentTeams=[team('club-g','Tournament Winner'),team('club-h','Tournament Runner-up')];
 const catalog=['a','b'].map(id=>({id,name:'Fixture competition '+id.toUpperCase(),status:'active',category:'men',pool:'century-men',season_label:'Fixture season',season_start:'2026-12-01',format_id:id==='a'?'fixture-divisional':'fixture-tournament'}));
 const fixture=(id,teams,status='accepted',source_fixture_id=null)=>({id,ordinal:0,round_id:'Round One',teams,match_date:'2026-12-01',source_fixture_id,kickoff_at:null,sport_status:null,status,scores:status==='accepted'?[100,75]:null,accepted_at:status==='accepted'?'2026-12-01T23:00:00Z':null});
 const fixturesA=[fixture('fixture-a',teams),fixture('fixture-champ',championship,'scheduled'),fixture('fixture-two-root',divisionTwo,'superseded'),fixture('fixture-two-new',divisionTwo,'scheduled','fixture-two-root')];
 const fixturesB=[fixture('fixture-b',tournamentTeams)];
 const stages=[{id:'Championship',kind:'series',size:2,winsRequired:2,hosting:[0,1,0]},{id:'Division One',kind:'round-robin',size:2,legs:1},{id:'Division Two',kind:'round-robin',size:2,legs:1}];
 const slot=(id,stageId,teams,round=1,conditional=false)=>({id,stageId,homeTeamId:teams[0].id,awayTeamId:teams[1].id,round,startsAt:'2026-12-01T23:00:00Z',conditional});
 const season={plan:{id:'a',leagueKey:'century-league-men',playerPoolKey:'century-men',category:'men',month:'2026-12',timeZone:'America/New_York',policy:{id:'fixture-divisional',version:1,label:'Fixture divisional season',stages,standings:{unit:'credits',win:2,loss:0,sweep:1,defensive:{threshold:59,credit:1},criteria:['credits','wins','pointDifference'],boundaryResolution:'public-draw'},movement:[{from:'Championship',position:'loser',to:'Division One'},{from:'Division One',position:'first',to:'Championship'},{from:'Division One',position:'last',to:'Division Two'},{from:'Division Two',position:'first',to:'Division One'}]},membership:{Championship:championship.map(t=>t.id),'Division One':teams.map(t=>t.id),'Division Two':divisionTwo.map(t=>t.id)},slots:[slot('fixture-champ','Championship',championship),slot('champ-2','Championship',[...championship].reverse(),2),slot('champ-3','Championship',championship,3,true),slot('fixture-a','Division One',teams),slot('fixture-two-root','Division Two',divisionTwo)]},results:[{slotId:'fixture-a',resultId:'result-a',fixtureId:'fixture-a',teamIds:teams.map(t=>t.id),scores:[100,75],winner:0}],draws:[],finalizationStatus:'pending'};
 const bracket={formatId:'fixture-tournament',startsOn:'2026-12-01',endsOn:'2026-12-01',slots:[{code:'T1',stage:'Final',fixtureId:'fixture-b',routes:['1','2'],teamIds:tournamentTeams.map(t=>t.id),status:'accepted'}],seeds:tournamentTeams.map((t,i)=>({seed:String(i+1),name:t.name,teamId:t.id})),divisions:{'Division One':tournamentTeams.map(t=>t.id)},complete:true,champion:tournamentTeams[0].id};
 const profile=id=>({competition:{id,name:'Fixture competition '+id.toUpperCase(),category:'men',status:'active',pool:'century-men',seasonLabel:'Fixture season',seasonStart:'2026-12-01',formatId:id==='a'?'fixture-divisional':'fixture-tournament'},teams:Object.fromEntries((id==='a'?[...teams,...championship,...divisionTwo]:tournamentTeams).map(t=>[t.id,t.name])),season:id==='a'?season:null,bracket:id==='b'?bracket:null,fixtures:id==='a'?fixturesA:fixturesB});
 const match=(id,fixtureId)=>{const f=(id==='a'?fixturesA:fixturesB).find(f=>f.id===fixtureId&&f.status==='accepted');return f?{fixtureId:f.id,competitionId:id,matchDate:f.match_date,acceptedAt:f.accepted_at,scores:f.scores,winner:0,playingSeconds:3600,winningPlay:null,teams:f.teams,quarters:[],teamStats:[],players:[]}:null;};
 const recent=[['b',fixturesB[0]],['a',fixturesA[0]]].map(([id,f])=>({...f,competition_id:id,competitions:{name:'Fixture competition '+id.toUpperCase(),classification:'competitive',competition_category:'men'}}));
 const disciplineCompetition='00000000-0000-4000-8000-000000000100',disciplineFixture='00000000-0000-4000-8000-000000000101';
 const recordNames=['Greensboro Crescent CC','Philadelphia Northwest','Silver Spring Athletic','Manchester Borough CC','Unbranded Athletic Club'];
 const recordRows=recordNames.map((name,i)=>({teamId:'record-'+i,name,played:6,wins:3,losses:3,pointsFor:575,pointsAgainst:561}));
 const incidentFixture={id:disciplineFixture,roundId:'Round One',matchDate:'2026-12-01',seasonId:'fixture-season',teams,proposalId:'proposal-a',acceptedId:'result-a',scores:[100,75],status:'accepted',blocked:false,eligibilityChanged:false,eligibleCounts:[35,35],availability:[]};
 const incidentCases=[
  {id:'case-a',competitionId:disciplineCompetition,fixtureId:disciplineFixture,playerId:'p-one',name:'Fixture Defender',reason:'serious_foul_review',eventIds:[3],tariff:{reason:'Recent suspension',reviewRange:[2,3],priorWarnings:0,priorSuspensions:1}},
  {id:'case-b',competitionId:disciplineCompetition,fixtureId:disciplineFixture,playerId:'p-two',name:'Fixture Carrier',reason:'serious_foul_review',eventIds:[5],tariff:null}
 ];
 const foulResult={id:disciplineFixture,status:'complete',scores:[100,75],config:{fieldLength:180},input:{teams},players:[{id:'p-one',name:'Fixture Defender',side:0},{id:'p-two',name:'Fixture Carrier',side:1}],events:[
  {id:1,type:'score',data:{scores:[62,58]}},
  {id:2,type:'carry',playerId:'p-two'},
  {id:3,type:'foul',quarter:3,playingSeconds:1234,side:0,playerId:'p-one',otherPlayerId:'p-two',x:30,data:{serious:true,shortHanded:true,durationSeconds:300,scoreAllowed:true}},
  {id:4,type:'carry',playerId:'p-one'},
  {id:5,type:'foul',quarter:3,playingSeconds:1310,side:1,playerId:'p-two',otherPlayerId:'p-one',x:120,data:{serious:true,shortHanded:true,durationSeconds:300,scoreAllowed:true}},
  {id:6,type:'score',data:{scores:[100,75]}}
 ]};
 const disciplineNotice={id:'notice-a',kind:'discipline',urgency:'urgent',occurred_at:'2026-12-01T23:00:00Z',title:'Fixture discipline referral',detail:{competitionId:disciplineCompetition,fixtureId:disciplineFixture,caseId:'case-a'}};

 async function run({width,mode,theme}){
  const context=await browser.newContext({viewport:{width,height:900},hasTouch:width<=768,isMobile:width<=768,colorScheme:theme,serviceWorkers:'block'});
  let testingClubs=false,betweenSeasons=false,published=false;
  const completed={...catalog[0],status:'complete',format_id:'century-league-divisional'};
  const past={...completed,id:'past',season_start:'2026-10-01'};
  const historyGame={fixture_id:'current',club_id:'club-a',competition_name:'Fixture League',match_date:'2026-12-11',
   opponent_id:'club-b',opponent_name:'Fixture B',points_for:100,points_against:93,won:true};
  const totalsForClub={played:32,wins:31,losses:1,points_for:3170,points_against:2983};
  const historyRecords={career:totalsForClub,competitions:[{...totalsForClub,competition_id:'a',club_id:'club-a',season_label:'Season One',competition_name:'Fixture League'}],
   recent:Array.from({length:30},(_,i)=>({...historyGame,fixture_id:'current-'+i}))};
  const gapCatalog=[past,{...catalog[1],status:'complete',season_start:'2026-12-31'},completed,
    {...completed,id:'future',status:'draft',season_start:'2027-01-01'}];
  const movementReads=[];
  const movement={seasonId:'jan',nextStart:'2027-01-01',through:'2026-12-29',roundCount:2,summary:{signings:1,exchanges:2},transactions:[
   {day:'2026-12-28',kind:'exchange',playerId:fixturePlayer.id,playerName:'Fixture Player',from:'Fixture A',to:'Fixture B',conditional:true},
   {day:'2026-12-29',kind:'exchange',playerId:fixturePlayer.id,playerName:'Fixture Player',from:'Tournament Winner',to:'Tournament Runner-up'},
   {day:'2026-12-28',kind:'signing',playerId:'entrant',playerName:'New Entrant',from:null,to:'Fixture A',contested:true},
   {day:'2026-12-28',kind:'retirement',playerId:fixturePlayer.id,playerName:'Fixture Player',from:'Fixture B',to:null}
  ]};
  const calls=[],matchCalls=[],errors=[],unexpected=[],disciplineCalls=[];
  await context.addInitScript(({session})=>{localStorage.setItem('sb-registry-qualification-auth-token',JSON.stringify(session));},{session});
  const alert={id:'00000000-0000-4000-8000-000000000099',received_at:'2026-12-18T23:00:00Z',
   declaration:'Synthetic Order 1',source_url:'https://example.gov/order',scope:'Test county through Dec 23',
   fixtures:'Dec 22 19:00 ET, Fixture A at Fixture B, Test Park'};
  const reviews=[];
  const commands=[];
  const outstanding=[{id:'review-a',resultId:'result-a',competitionId:disciplineCompetition},{id:'foreign-review',resultId:'other',competitionId:'other'}];
  const referrals=[...incidentCases,{...incidentCases[0],id:'foreign',competitionId:'other',name:'Foreign case'}];
  let rejectRead=width===390;
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.href===host+'/previous')return route.fulfill({contentType:'text/html',body:'<h1>Previous site</h1>'});
   if(url.origin===host)return route.continue();
   if(url.origin!==fake){unexpected.push(url.origin);return route.abort();}
   const path=url.pathname;let payload=null;const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*','content-type':'application/json'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   calls.push(path);
   if(path.endsWith('/app_users'))payload={role:mode==='viewer'?'viewer':'commissioner'};
   else if(path.endsWith('/registry_account_roles_v1'))payload=(mode==='viewer'?['viewer']:['viewer','commissioner','technical']).map(role=>({role}));
   else if(path.endsWith('/auth/v1/user'))payload=user;
   else if(path.endsWith('/registry_recent_competitive_results_v1'))payload=recent;
   else if(path.endsWith('/pending_emergency_alerts') && req.method()==='GET'){
    if(rejectRead){rejectRead=false;return route.fulfill({status:403,headers,body:'{}'});}
    payload=reviews.length?[]:[alert];
   }
   else if(path.endsWith('/emergency_reviews') && req.method()==='GET')payload=reviews;
   else if(path.endsWith('/emergency_reviews') && req.method()==='POST'){
    reviews.push({...req.postDataJSON(),id:'receipt',reviewer:user.id,reviewed_at:alert.received_at});
    return route.fulfill({status:201,headers,body:''});
   }
   else if(path.endsWith('/registry_upcoming_fixtures_v1')||path.endsWith('/seasons'))payload=[];
   else if(path.endsWith('/registry_preseason_v1'))payload=published?{
    month:'2027-01',previousMonth:'2026-12',divisions:['Championship','Division One'],
    clubs:[{...teams[0],division:'Championship',previous:'Division One'},{...teams[1],division:'Division One',previous:'Division One'},
      {...championship[0],division:'Division One',previous:'Championship'},{...championship[1],division:'Championship',previous:'Championship'}],
    fixtures:[{division:'Division One',round:1,startsAt:'2027-01-06T00:00:00Z',home:'club-b',away:'club-c',conditional:false,venue:'First Stadium'},
     {division:'Championship',round:3,startsAt:'2027-01-25T00:00:00Z',home:'club-a',away:'club-d',conditional:true,venue:'Final Stadium'}]
   }:null;
   else if(path.endsWith('/registry_competition_catalog_v1'))payload=betweenSeasons?gapCatalog:testingClubs?[...catalog,{...catalog[0],id:'extra'},past]:catalog;
   else if(path.endsWith('/registry_competition_profile_v1')){
    const id=req.postDataJSON().p_competition;
    assert.notEqual(id,'past');
    assert.notEqual(id,'future');
    payload=profile(id);
    if(betweenSeasons){
     assert.equal(id,'a','Only the latest completed league roster is needed');
     payload.competition.status='complete';
     payload.competition.formatId=completed.format_id;
    }
    if(id==='extra')payload.season={...season,plan:{...season.plan,id,leagueKey:'coastal-league',membership:{Championship:['club-a','club-c']}}};
   }
   else if(path.endsWith('/registry_club_opponents_v1')){
    const {p_club,p_opponent,p_offset}=req.postDataJSON();
    assert.equal(p_club,'club-a');
    if(!p_opponent)payload=[teams[1],tournamentTeams[0]];
    else if(p_opponent==='club-b')payload={count:31,matches:p_offset===0?historyRecords.recent:[{...historyGame,fixture_id:'older',competition_name:'Earlier League'}]};
    else if(p_opponent==='club-g')payload={count:1,matches:[{...historyGame,fixture_id:'old-cup',opponent_id:'club-g',opponent_name:'Tournament Winner',competition_name:'Earlier Cup',won:false,points_for:70,points_against:100}]};
    else payload={count:0,matches:[]};
   }
   else if(path.endsWith('/registry_club_profile_v1'))payload={club:{...teams.find(t=>t.id===req.postDataJSON().p_club),active:true,category:'men'},roster:[],rosterCount:0,records:req.postDataJSON().p_club==='club-a'?historyRecords:{career:{played:0,wins:0},competitions:[],recent:[]},divisions:[],movements:[],movementCount:0};
   else if(path.endsWith('/registry_competition_match_v1')){const args=req.postDataJSON();matchCalls.push(args);payload=args.p_competition===disciplineCompetition?{competitionId:disciplineCompetition,fixtureId:disciplineFixture,teams,players:[{id:'p-three',side:1},{id:'p-four',side:0}]}:match(args.p_competition,args.p_fixture);}
   else if(path.endsWith('/teams'))payload=[...teams,...tournamentTeams].map(t=>({...t,competition_category:'men',active:true}));
   else if(path.endsWith('/player_registry_scoped')&&req.method()==='GET'){
    movementReads.push([url.searchParams.get('select'),url.searchParams.get('id')]);
    payload=[{id:fixturePlayer.id,player_database_key:fixturePlayer.player_database_key}];
   }
   else if(path.endsWith('/player_registry_scoped')){
    assert.equal(req.method(),'HEAD');
    assert.equal(url.searchParams.get('status'),'eq.active');
    const men=url.searchParams.get('competition_category')==='eq.men';
    const signed=url.searchParams.get('current_team_id')==='not.is.null';
    const n=men?(signed?410:57):(signed?0:1);
    return route.fulfill({status:200,headers:{...headers,'access-control-expose-headers':'content-range','content-range':'*/'+n}});
   }
   else if(path.endsWith('/player_databases'))payload=[{database_key:'century-men',display_name:'Fixture men'},{database_key:'century-women',display_name:'Fixture women'}];
   else if(path.endsWith('/registry_player_directory_v1')){const rows=req.postDataJSON().p_pool==='century-women'?[fixturePlayer]:[];payload={clubs:[],rows,filteredCount:rows.length,populationCount:rows.length};}
   else if(path.endsWith('/registry_player_competitive_stats_v1'))payload=playerStats;
   else if(path.endsWith('/registry_player_profile_v1')){const offset=req.postDataJSON().p_history_offset??0;payload={player:fixturePlayer,snapshots:[],checkpoints:[],transactions:fixtureTransactions.slice(offset,offset+100),historyOffset:offset,historyCounts:{snapshots:0,checkpoints:0,transactions:105}};}
   else if(path.endsWith('/manage-matches')){
     const body=req.postDataJSON();
     if(body.action==='official-commissioner-inbox')payload=[disciplineNotice];
     else if(body.action==='official-commissioner-push-config')payload={enabled:false};
     else if(body.action==='season-transition-history')payload=[movement];
     else if(body.action==='official-list')payload=[...catalog,{id:disciplineCompetition,name:'Discipline fixture competition'}];
     else if(body.action==='official-detail'&&body.competitionId===disciplineCompetition)payload={id:disciplineCompetition,name:'Discipline fixture competition',status:'active',revision:1+commands.length,fixtures:[incidentFixture],records:recordRows,injuries:[{id:'injury',name:'Unrelated injury',recoveredOn:'2026-12-04'}],suspensions:[{id:'ban-1',name:'Fixture Suspended',remaining:2,matches:3,servedBy:['match1'],sourceResultId:'result-a',playerId:'p-three'}],disciplinePolicy:'test',
       disciplineTariffs:[
        {caseId:'warning',name:'Fixture Warned',matchDate:'2026-12-01',kind:'warning',reason:'Warning fixture',playerId:'p-four',sourceResultId:'result-a'},
        {caseId:'auto',name:'Fixture Suspended',matchDate:'2026-12-01',kind:'commissioner-review',reason:'Serious incident',playerId:'p-three',sourceResultId:'result-a',disposition:{id:'ban-1',reason:'Ban confirmed',matches:3}},
        {caseId:'served',name:'Ban completed',matchDate:'2026-12-01',kind:'automatic-suspension',matches:1,decisionEventId:'ended',sourceResultId:'result-a',playerId:'p-four',reason:'Routine ban'},
        {caseId:'case-a',name:'Pending referral',kind:'commissioner-review',disposition:null}
       ],incidents:referrals,reviews:outstanding,audit:[],tournament:null};
     else if(body.action==='official-command'){
       const op=body.operation;
       commands.push(body);
       if(op.type==='discipline')referrals.splice(referrals.findIndex(r=>r.id===op.caseId),1);
       if(op.type==='resolve-review')outstanding.splice(outstanding.findIndex(r=>r.id===op.reviewId),1);
       payload={ok:true};
     }
     else if(body.action==='official-detail')payload={id:body.competitionId,name:'Empty competition',status:'active',revision:1,fixtures:[],records:[],injuries:[],suspensions:[],incidents:[],reviews:[],audit:[],tournament:null};
     else if(body.action==='official-proposal'){
      disciplineCalls.push(body);
      if(disciplineCalls.length===1)return route.fulfill({status:503,headers,body:JSON.stringify({error:'Synthetic temporary evidence read failure'})});
      assert.equal(body.competitionId,disciplineCompetition);assert.equal(body.proposalId,'proposal-a');
      payload={id:'proposal-a',fixtureId:disciplineFixture,result:foulResult};
     }else payload=[];
   }
   else {unexpected.push(path);return route.fulfill({status:404,headers,body:JSON.stringify({message:'Unregistered fixture route'})});}
   return route.fulfill({status:200,headers,body:JSON.stringify(payload)});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  try{
  await page.goto(host+'/previous');
  await page.goto(app);await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Upcoming matches',exact:true}).waitFor();
  const nav=width<=768?page.getByRole('navigation',{name:'Primary mobile navigation'}):page.getByRole('navigation',{name:'Registry navigation'});
  const goBack=()=>page.goBack({timeout:6000});
  const goForward=()=>page.goForward({timeout:6000});
  const heading=name=>page.getByRole('heading',{name,exact:true}).waitFor();
  const rootLength=await page.evaluate(()=>history.length);
  await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
  assert.equal(await page.evaluate(()=>history.length),rootLength,'No duplicate Dashboard');
  await nav.getByRole('button',{name:'Exhibitions',exact:true}).click();
  await heading('Exhibitions');
  await goBack();await heading('Dashboard');
  await goForward();await heading('Exhibitions');
  await goBack();await heading('Dashboard');
  assert.equal(page.url(),app);
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
  assert.equal(await page.locator('.competition-selector').count(),0);
  assert.equal(calls.filter(x=>/\/players$|\/league_state$|\/generator_versions$/.test(x)).length,0);
  if(mode==='commissioner'){
   assert.equal(await page.locator('.emergency-log').count(),0);
   await page.getByRole('button',{name:'Open Inbox →'}).click();
   const inbox=page.locator('.commissioner-inbox > details');
   await inbox.waitFor();
   if(!await inbox.evaluate(el=>el.open))await inbox.locator(':scope > summary').click();
   await page.getByText('Emergency review log',{exact:true}).click();
   const log=page.locator('.emergency-log');
   if(width===390){
    await log.getByRole('alert').waitFor();
    await log.getByText('Refresh declarations and history').click();
   }
   await log.getByText(alert.fixtures).waitFor();
   assert.equal(await log.locator('a').getAttribute('href'),alert.source_url);
   assert.equal(reviews.length,0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
   if(width===390)await log.getByLabel('Optional review note').fill('Reviewed in test');
   await log.getByRole('button',{name:'No Action Required',exact:true}).click();
   await log.getByText('No declarations awaiting review in the Registry.').waitFor();
   await log.getByText('Reviewed — No Action Required',{exact:true}).filter({visible:true}).waitFor();
   assert.equal(reviews.length,1);
   assert.equal(reviews[0].alert_id,alert.id);
   for(const key of ['declaration','source_url','scope','fixtures'])assert.equal(reviews[0][key],alert[key]);
   if(width===390)assert.equal(reviews[0].reason,'Reviewed in test');
   await log.locator(':scope > summary').click();
   await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
   await page.getByRole('heading',{name:'Upcoming matches',exact:true}).waitFor();
  }else{
   assert.equal(await page.locator('.emergency-log').count(),0);
   assert.equal(calls.some(path=>/emergency_(reviews|alerts)$/.test(path)),false);
  }
  // The new name must appear in both navigation variants and the section heading.
  if(width<=768){
   const navigationFits=await nav.evaluate(el=>{
    const navBounds=el.getBoundingClientRect();
    return el.scrollWidth<=el.clientWidth+1&&[...el.querySelectorAll('button')].every(button=>{
     const bounds=button.getBoundingClientRect(),range=document.createRange();range.selectNodeContents(button);
     return bounds.left>=navBounds.left-1&&bounds.right<=navBounds.right+1&&[...range.getClientRects()].every(text=>text.left>=bounds.left-1&&text.right<=bounds.right+1);
    });
   });
   assert.equal(navigationFits,true,'Mobile navigation text must fit within its own buttons at '+width);
  }
  await nav.getByRole('button',{name:'Exhibitions',exact:true}).click();
  await page.getByRole('heading',{name:'Exhibitions',exact:true}).waitFor();
  await page.getByRole('combobox',{name:'Exhibition',exact:true}).waitFor();
  await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
  const recentPanel=page.locator('.sporting-panel').filter({has:page.getByRole('heading',{name:'Recent results',exact:true})});
  await recentPanel.getByRole('button',{name:'Match summary →'}).first().waitFor();
  assert.equal(await recentPanel.getByRole('button',{name:'Competition →'}).count(),0);
  await recentPanel.getByRole('button',{name:'Match summary →'}).first().click();
  const selector=page.locator('.competition-selector select');
  await page.getByText('Tournament Winner won',{exact:false}).waitFor();
  assert.equal(await selector.inputValue(),'b');
  assert.deepEqual(matchCalls.at(-1),{p_competition:'b',p_fixture:'fixture-b'});
  assert.equal(await page.getByRole('button',{name:'Results',exact:true}).getAttribute('aria-pressed'),'true');
  await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
  await recentPanel.getByRole('button',{name:'Match summary →'}).nth(1).click();
  await page.getByText('Fixture A won',{exact:false}).waitFor();
  assert.equal(await selector.inputValue(),'a');
  assert.deepEqual(matchCalls.at(-1),{p_competition:'a',p_fixture:'fixture-a'});
  await page.getByRole('button',{name:'Back to results',exact:false}).click();
  await page.getByRole('button',{name:'Fixtures',exact:true}).click();
  const division=page.getByRole('combobox',{name:'Division',exact:true});
  const status=page.getByRole('combobox',{name:'Fixture status',exact:true});
  const cards=page.locator('.competition-fixture');
  assert.deepEqual(await division.locator('option').allTextContents(),['All divisions','Championship','Division One','Division Two']);
  assert.equal(await cards.count(),4);
  await division.selectOption('Championship');
  assert.equal(await cards.count(),1);assert.match(await cards.first().innerText(),/Champion Club/);
  await division.selectOption('Division Two');
  assert.equal(await cards.count(),2);
  await status.selectOption('pending');
  assert.equal(await cards.count(),1);assert.match(await cards.first().innerText(),/Recorded replacement fixture/);
  await status.selectOption('accepted');
  await page.getByText('No fixtures match this view.',{exact:true}).waitFor();
  await division.selectOption('Division One');
  assert.equal(await cards.count(),1);assert.match(await cards.first().innerText(),/Fixture A/);
  await cards.first().getByRole('button',{name:'Match summary →'}).click();
  await page.getByText('Fixture A won',{exact:false}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'Fixture filters overflow at '+width);

  await goBack();
  await division.waitFor();
  assert.equal(await division.inputValue(),'Division One');
  assert.equal(await status.inputValue(),'accepted');
  await goForward();await page.getByText('Fixture A won',{exact:false}).waitFor();
  await page.getByRole('button',{name:'Back to results',exact:false}).click();
  await division.waitFor();
  await goForward();await page.getByText('Fixture A won',{exact:false}).waitFor();
  betweenSeasons=true;
  const openClubs=async()=>{
   if(width<=768)await nav.getByRole('button',{name:'More'}).click();
   await (width<=768?page.locator('#mobile-menu'):nav).getByRole('button',{name:'Clubs',exact:true}).click();
  };
  await openClubs();
  const gapLabels=page.locator('.club-leagues').filter({hasText:"Current league · Century League Men's"});
  await gapLabels.first().waitFor();
  assert.equal(await gapLabels.count(),2);
  assert.equal(await page.locator('.club-leagues').filter({hasText:'None recorded'}).count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await page.locator('.directory-grid button').filter({hasText:'Fixture A'}).click();
  await page.locator('.club-profile-hero .club-leagues').filter({hasText:"Current league · Century League Men's"}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  console.log('Between-season club directory and profile passed',width);
  published=true;
  await goBack();
  await page.locator('.directory-grid .preseason-placement').filter({hasText:'Promoted ↑'}).waitFor();
  await page.locator('.directory-grid button').filter({hasText:'Fixture A'}).click();
  const placement=page.locator('.club-profile-hero .preseason-placement');
  await placement.getByText('Preseason · January 2027').waitFor();
  assert.match(await placement.innerText(),/Current division · Championship · Promoted ↑/);
  assert.match(await placement.innerText(),/Previous division · Division One · December 2026/);
  const resultsTab=page.getByRole('button',{name:'Results & Records',exact:true});
  await resultsTab.click();
  const opponentPanel=page.locator('.opponent-history');
  const opponentSelect=opponentPanel.getByRole('combobox');
  await opponentSelect.waitFor();
  assert.deepEqual(await opponentSelect.locator('option').evaluateAll(options=>options.map(o=>o.value).sort()),['','club-b','club-c','club-d','club-g']);
  await opponentSelect.selectOption('club-c');
  await opponentPanel.getByText('No previous matches',{exact:true}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await nav.getByRole('button',{name:'Competitions',exact:true}).click();
  const previewButton=page.getByRole('button',{name:'Preseason · January 2027'});
  await previewButton.click();
  const previewPanel=page.locator('.preseason-view');
  await previewPanel.getByText('Fixtures · 2').waitFor();
  await previewPanel.getByText('Relegated ↓').waitFor();
  await previewPanel.getByText('Retained').first().waitFor();
  await previewPanel.getByText('If needed').waitFor();
  assert.equal(await previewPanel.getByText('Match summary',{exact:false}).count(),0);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const previewDivision=previewPanel.getByLabel('Preseason division');
  await previewDivision.selectOption('Division One');
  await previewPanel.getByText('Fixtures · 1').waitFor();
  await previewPanel.getByText('First Stadium').waitFor();
  assert.equal(await previewPanel.getByText('If needed').count(),0);
  await previewPanel.locator('.directory-grid button').filter({hasText:'Fixture B'}).click();
  await page.locator('.club-profile-hero .preseason-placement').filter({hasText:'Retained'}).waitFor();
  await goBack();await previewDivision.waitFor();
  assert.equal(await previewDivision.inputValue(),'Division One');
  await goBack();await page.getByText('Fixture A won',{exact:false}).waitFor();
  await goForward();await previewDivision.waitFor();
  published=false;betweenSeasons=false;
  await page.locator('.competition-reference').getByRole('button',{name:'Refresh',exact:true}).click();
  await page.getByRole('button',{name:'Standings',exact:true}).waitFor();
  assert.equal(await previewButton.count(),0);
  await goBack();await page.getByText('Fixture A won',{exact:false}).waitFor();
  console.log('Approved placements, preseason filtering, activation and history passed',width);
  await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
  await heading('Dashboard');
  betweenSeasons=false;
  testingClubs=true;
  await openClubs();
  await page.locator('.club-leagues').filter({hasText:'Century League'}).first().waitFor();
  assert.equal(await page.locator('.club-leagues').filter({hasText:'Century League'}).count(),2);
  assert.equal(await page.locator('.club-leagues').filter({hasText:'None recorded'}).count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  const bothLeagues="Century League Men's · Coastal League";
  assert.equal(await page.locator('.club-leagues').filter({hasText:bothLeagues}).count(),1);
  const clubSearch=page.getByPlaceholder('Club name',{exact:true});
  await clubSearch.fill('Fixture A');
  await page.locator('.directory-grid button').filter({hasText:'Fixture A'}).click();
  await page.locator('.club-profile-hero .club-leagues').filter({hasText:bothLeagues}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.getByRole('button',{name:'Roster',exact:true}).click();
  await goBack();await clubSearch.waitFor();
  assert.equal(await clubSearch.inputValue(),'Fixture A');
  await goForward();await page.locator('.club-profile-hero').waitFor();
  assert.equal(await page.getByRole('button',{name:'Roster',exact:true}).getAttribute('aria-pressed'),'true');
  await resultsTab.click();
  await page.getByRole('heading',{name:'Competitive Career Records',exact:true}).waitFor();
  const seasonFold=page.locator('details.club-records').filter({hasText:'Season and Competition Records'});
  const recentFold=page.locator('details.club-records').filter({hasText:'Recent Results'});
  for(const fold of [seasonFold,recentFold])assert.equal(await fold.evaluate(d=>d.open),false);
  await seasonFold.locator('summary').click();
  await seasonFold.getByText('Season One',{exact:true}).waitFor();
  await seasonFold.locator('summary').click();
  await recentFold.locator('summary').focus();
  await page.keyboard.press('Enter');
  await recentFold.locator('article').first().waitFor();
  assert.equal(await recentFold.locator('article').count(),30);
  await opponentSelect.waitFor();
  assert.deepEqual(await opponentSelect.locator('option').evaluateAll(options=>options.map(o=>o.value).sort()),['','club-b','club-c','club-d','club-e','club-f','club-g']);
  await opponentSelect.selectOption('club-b');
  await opponentPanel.getByText('1–30 of 31').waitFor();
  assert.equal(await opponentPanel.locator('article').first().innerHTML(),await recentFold.locator('article').first().innerHTML());
  await recentFold.locator('summary').click();
  await opponentPanel.getByRole('button',{name:'Next →'}).click();
  await opponentPanel.getByText(/Earlier League/).waitFor();
  await opponentSelect.selectOption('club-g');
  await opponentPanel.getByText(/Earlier Cup/).waitFor();
  await opponentPanel.getByText('70–100').waitFor();
  assert.equal(await opponentPanel.locator('article').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  await opponentSelect.selectOption('club-e');
  await opponentPanel.getByText('No previous matches',{exact:true}).waitFor();
  assert.equal(await opponentPanel.locator('article').count(),0);
  console.log('Club record disclosures, shared results, all-time and unplayed opponents passed',width);
  testingClubs=false;
  await nav.getByRole('button',{name:'Players',exact:true}).click();
  const summary=page.locator('.active-summary');
  await summary.getByText('468',{exact:true}).waitFor();
  for(const [label,values] of [['Men’s',['467','410','57']],['Women’s',['1','0','1']],['Both',['468','410','58']]]){
   await summary.getByRole('button',{name:label,exact:true}).click();
   assert.deepEqual(await summary.locator('strong').allTextContents(),values);
   assert.equal(await page.getByRole('combobox',{name:'Player database',exact:true}).inputValue(),'century-men');
  }
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false);
  await page.getByRole('combobox',{name:'Player database',exact:true}).selectOption('century-women');
  assert.equal(await page.locator('.competition-selector').count(),0);
  const playerSearch=page.getByPlaceholder('Player name',{exact:true});
  await playerSearch.fill('Fixture');
  await page.getByRole('combobox',{name:'Sort by',exact:true}).selectOption('name');
  await page.locator('[data-player-profile=fixture-player]:visible').click();
  await page.getByRole('heading',{name:'Fixture Player',exact:true}).waitFor();
  await page.getByRole('button',{name:'Statistics',exact:true}).click();
  const statsTable=page.locator('.player-profile .profile-history-table');
  await statsTable.getByText('Wilmington Cape CC',{exact:true}).waitFor();
  const statsFit=await statsTable.evaluate(table=>{
   const wrapper=table.parentElement,name=table.querySelector('.club-identity > span:last-child');
   const range=document.createRange();
   range.selectNodeContents(name);
   wrapper.scrollLeft=wrapper.scrollWidth;
   return {lines:range.getClientRects().length,fullName:name.scrollWidth<=name.clientWidth+1,
    lastColumn:table.rows[1].cells[10].getBoundingClientRect().right<=wrapper.getBoundingClientRect().right+1,
    fits:document.documentElement.scrollWidth<=innerWidth+1};
  });
  assert.deepEqual(statsFit,{lines:1,fullName:true,lastColumn:true,fits:true},'Player statistics layout at '+width);
  await page.getByRole('button',{name:'Club history',exact:true}).click();
  await page.getByText('1–100 of 105',{exact:true}).waitFor();
  assert.equal(await page.getByText('Fixture record 100',{exact:true}).count(),1);
  const middleRecord=page.getByText('Fixture record 50',{exact:true});
  await middleRecord.scrollIntoViewIfNeeded();
  const position=await page.evaluate(()=>window.scrollY);
  assert.ok(position>200,'The history fixture is long enough to test scroll restoration');
  await goBack();await playerSearch.waitFor();
  await goForward();await middleRecord.waitFor();
  await page.waitForFunction(y=>Math.abs(window.scrollY-y)<4,position,{timeout:4500}).catch(async error=>{
   console.error('Scroll mismatch',position,await page.evaluate(()=>({y:scrollY,height:document.body.scrollHeight,mode:history.scrollRestoration})));
   throw error;
  });
  console.log('Profile scroll restored',width,position);
  await page.getByRole('button',{name:'Next →',exact:true}).click();
  await page.getByText('101–105 of 105',{exact:true}).waitFor();
  assert.equal(await page.getByText('Fixture record 105',{exact:true}).count(),1);
  assert.equal(await page.getByText('Fixture record 100',{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Next →',exact:true}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'Paged history overflow at '+width);
  await page.getByRole('button',{name:'First',exact:true}).click();
  await page.getByText('1–100 of 105',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Statistics',exact:true}).click();
  await page.locator('.player-profile .profile-inline-link').filter({hasText:'Fixture A'}).click();
  await page.locator('.club-profile-hero').waitFor();
  await goBack();await statsTable.getByText('Wilmington Cape CC',{exact:true}).waitFor();
  await goBack();await playerSearch.waitFor();
  assert.equal(await playerSearch.inputValue(),'Fixture');
  assert.equal(await page.getByRole('combobox',{name:'Sort by',exact:true}).inputValue(),'name');
  assert.equal(await page.getByLabel('Player database',{exact:true}).inputValue(),'century-women');
  await goForward();await heading('Fixture Player');
  await goForward();await page.locator('.club-profile-hero').waitFor();
  await page.locator('.club-coach-profile .profile-back').click();
  await heading('Fixture Player');
  await page.getByRole('button',{name:'Back to players',exact:false}).click();
  await playerSearch.waitFor();
  assert.equal(await playerSearch.inputValue(),'Fixture');
  if(width<=768)await nav.getByRole('button',{name:'More'}).click();
  await (width<=768?page.locator('#mobile-menu'):nav).getByRole('button',{name:'Recruitment & Development',exact:true}).click();
  await page.getByRole('heading',{name:'Season Development and Player Movement',exact:true}).waitFor();
  const seasonSummary=page.locator('summary').filter({hasText:'Through 2026-12-29'});
  await seasonSummary.waitFor();
  assert.equal(movementReads.length,0);
  await seasonSummary.click();
  const days=page.locator('.movement-day');
  assert.deepEqual(await days.locator('summary').allTextContents(),['Dec 28, 2026 · 3 transactions','Dec 29, 2026 · 1 transaction']);
  assert.equal(await page.locator('.movement-day[open]').count(),0);
  await days.last().locator('summary').click();
  const clubs=days.last().locator('.table-club button');
  await clubs.nth(1).waitFor();
  assert.equal(await days.last().locator('tbody tr').count(),1);
  if(width<=390){
   const wrapped=await clubs.evaluateAll(links=>links.map(link=>{
    const range=document.createRange();
    range.selectNodeContents(link);
    return range.getClientRects().length>1 && link.scrollWidth<=link.clientWidth+1;
   }));
   assert.deepEqual(wrapped,[true,true],'Both team links should wrap at '+width);
  }
  await days.first().locator('summary').click();
  const rows=days.first().locator('tbody tr');
  await rows.nth(2).waitFor();
  assert.equal(await rows.count(),3);
  assert.equal(await page.locator('.movement-day[open]').count(),2);
  await days.last().locator('summary').click();
  assert.equal(await days.last().locator('table').isVisible(),false);
  const trade=rows.filter({hasText:'exchange'});
  const playerLink=trade.getByRole('button',{name:'Fixture Player'});
  await playerLink.waitFor();
  await trade.getByRole('button',{name:'Fixture B'}).waitFor();
  assert.match(await rows.nth(1).innerText(),/New Entrant.*Profile pending.*contested.*Free agent/s);
  assert.equal(await rows.nth(1).getByRole('button').count(),1);
  assert.equal(await rows.nth(2).locator('td').last().innerText(),'Inactive');
  assert.equal(await rows.nth(2).getByRole('button').count(),2);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
  const profileRequest=page.waitForRequest(r=>r.method()==='POST'&&r.url().endsWith('/registry_player_profile_v1'));
  await playerLink.click();
  assert.deepEqual((await profileRequest).postDataJSON(),{p_pool:'century-women',p_player:fixturePlayer.id});
  await page.getByRole('heading',{name:'Fixture Player',exact:true}).waitFor();
  await goBack();await playerLink.waitFor();
  await goForward();await heading('Fixture Player');
  await page.getByRole('button',{name:'Back to movement history'}).click();
  await playerLink.waitFor();
  for(const name of ['Fixture A','Fixture B']){
   const link=trade.getByRole('button',{name,exact:true});
   await link.click();
   await page.locator('.club-profile-hero').getByRole('heading',{name,exact:true}).waitFor();
   await page.locator('.club-coach-profile .profile-back').click();
   await link.waitFor();
   await page.locator('.profile-inline-link:focus').waitFor();
   assert.equal(await link.evaluate(el=>document.activeElement===el),true);
  }
  assert.deepEqual(movementReads,[['id,player_database_key','in.(fixture-player,entrant)']]);
  console.log('Movement profiles and return navigation passed',width);
  await nav.getByRole('button',{name:'Dashboard',exact:true}).click();
  await heading('Dashboard');
  await goBack();await playerLink.waitFor();
  assert.equal(await seasonSummary.evaluate(s=>s.parentElement.open),true);
  console.log('Native browser history and profile chains passed',width);
  await nav.getByRole('button',{name:'Competitions',exact:true}).click();
  await page.getByText('Back to results',{exact:false}).waitFor();
  assert.equal(await selector.inputValue(),'a');
  await selector.selectOption('b');
  await page.getByRole('heading',{name:'Fixture competition B',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Tournament',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByText('Back to results',{exact:false}).count(),0);
  await page.getByRole('button',{name:'Fixtures',exact:true}).click();
  assert.equal(await page.getByRole('combobox',{name:'Division',exact:true}).count(),0,'Tournament placements are not fixture divisions');
  assert.equal(await status.inputValue(),'all');
  assert.equal(await cards.count(),1);
  await selector.selectOption('a');
  await page.getByRole('heading',{name:'Fixture competition A',exact:true}).waitFor();
  await page.getByRole('button',{name:'Standings',exact:true}).click();
  const marked=page.locator('.competition-standings td .division-mark');
  await marked.first().waitFor();
  assert.deepEqual(await marked.allTextContents(),['x','z']);
  assert.equal(await marked.first().getAttribute('aria-label'),'Promotion clinched');
  assert.equal(await page.locator('.division-legend .mark-y').count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth+1),false,'Division marks overflow at '+width);
  await page.getByRole('button',{name:'Fixtures',exact:true}).click();
  assert.equal(await division.inputValue(),'');assert.equal(await status.inputValue(),'all');
  assert.equal(await cards.count(),4);

  await page.getByLabel('Appearance',{exact:false}).selectOption(theme==='dark'?'light':'dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme==='dark'?'light':'dark');
  if(width<=768){await nav.getByRole('button',{name:'More',exact:true}).click();const menu=page.getByRole('region',{name:'More navigation'});await menu.waitFor();assert.equal(await menu.getByRole('button',{name:'Coaches',exact:true}).count(),1);await page.keyboard.press('Escape');assert.equal(await menu.count(),0);}
  if(mode==='viewer'){assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),0);assert.equal(await page.getByLabel('Workspace',{exact:true}).count(),0);}
  else{assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),1);assert.equal(await page.getByLabel('Workspace',{exact:true}).locator('option').count(),3);}
  if(mode==='commissioner'){
   // Exercise the actual Inbox referral and dedicated review against the isolated HTTP fixture only.
   if(width<=768)await nav.getByRole('button',{name:'More',exact:true}).click();
   await page.getByRole('button',{name:'Commissioner Inbox',exact:true}).click();
   await page.getByText('Fixture discipline referral',{exact:true}).waitFor();
   await page.getByRole('button',{name:'Review action →',exact:true}).click();
   const first=page.locator('[id="discipline-case-a"]'),second=page.locator('[id="discipline-case-b"]');
   await first.getByRole('button',{name:'Retry incident details'}).waitFor();
   await second.getByRole('button',{name:'Retry incident details'}).waitFor();
   assert.equal(disciplineCalls.length,1,'Cases in the same fixture share one evidence read');
   await first.getByRole('button',{name:'Retry incident details'}).click();
   await first.getByText('Recorded match evidence',{exact:true}).waitFor();
   await second.getByRole('button',{name:'Retry incident details'}).click();
   await second.getByText('Recorded match evidence',{exact:true}).waitFor();
   assert.equal(disciplineCalls.length,2,'Successful retry is shared by both incident reviews');
   await first.getByText('Fixture Carrier (Fixture B) · ball carrier',{exact:true}).waitFor();
   await first.getByText('Fixture A 62 – Fixture B 58',{exact:true}).waitFor();
   await first.getByText('Q3 · 20:34 cumulative playing time',{exact:true}).waitFor();
   await first.getByText('Offender’s defensive half · 30 m from own end',{exact:true}).waitFor();
   await first.getByText('5:00 short-handed penalty assessed',{exact:true}).waitFor();
   await first.getByText('Score allowed (advantage may apply)',{exact:true}).waitFor();
   assert.ok((await first.innerText()).includes('Suggested suspension: 2–3 matches'));
   assert.ok((await first.innerText()).includes('Recent warnings: 0; prior suspensions: 1'));
   assert.equal(await first.getByRole('button',{name:'Record suspension'}).isDisabled(),true);
   assert.equal(await first.getByRole('button',{name:'Dismiss incident'}).isDisabled(),true);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'Discipline detail overflow at '+width);
   const discipline=page.getByRole('region',{name:'Discipline',exact:true});
   for(const label of ['Fixture evidence','Injuries and outstanding bans','Active accepted competition records','Inaugural bracket','Adopted recovery policy','Export competition','Commissioner audit','Unrelated injury']){
    assert.equal(await discipline.getByText(label,{exact:false}).count(),0,label);
   }
   assert.equal(await page.locator('.emergency-log').count(),0);
   assert.equal(await discipline.getByText(/Foreign case|Pending referral|Uphold reviewed match/).count(),0);
   const service=discipline.getByRole('table',{name:'Suspension service'});
   await service.getByText('Fixture Suspended',{exact:true}).waitFor();
   await service.getByText('Fixture B',{exact:true}).waitFor();
   assert.deepEqual((await service.locator('tbody tr td').allTextContents()).slice(1,4),['3','1','2']);
   await discipline.getByText('Fixture Warned',{exact:false}).waitFor();
   assert.equal(await discipline.locator('details').filter({hasText:'Disciplinary policy'}).evaluate(d=>d.open),false);
   assert.ok(await first.evaluate(el=>Boolean(el.compareDocumentPosition(el.closest('section[aria-label="Discipline"]').querySelector('table')) & Node.DOCUMENT_POSITION_FOLLOWING)));
   const history=page.locator('#discipline-history');
   await service.getByText('View decision →').click();
   assert.equal(await history.locator('tbody tr').count(),1);
   await history.getByText('Show all decisions').click();
   await history.getByLabel('Disposition').selectOption({label:'Completed suspension'});
   await history.getByText('Ban completed',{exact:false}).waitFor();
   assert.equal(await history.locator('tbody tr').count(),1);
   await history.getByText('Clear filters').click();
   await history.getByText('Load clubs for history').click();
   await history.getByRole('combobox',{name:'Club',exact:true}).selectOption({label:'Fixture A'});
   await history.getByLabel('Player',{exact:true}).fill('Warned');
   await history.getByLabel('Match date').fill('2026-12-01');
   assert.equal(await history.locator('tbody tr').count(),1);
   await history.getByText('Clear filters').click();
   await first.getByLabel(/Decision reason/).fill('Evidence for the first player');
   await first.getByLabel(/Ban length/).fill('21');
   assert.equal(await first.getByText('Record suspension').isDisabled(),true);
   await first.getByLabel(/Ban length/).fill('3');
   assert.equal(await second.getByText('Dismiss incident').isDisabled(),true);
   await second.getByLabel(/Decision reason/).fill('Separate evidence for player two');
   assert.equal(commands.length,0);
   await first.getByText('Record suspension').click();
   await first.waitFor({state:'detached'});
   assert.equal(await second.getByLabel(/Decision reason/).inputValue(),'Separate evidence for player two');
   await second.getByText('Dismiss incident').click();
   await discipline.getByText('No disciplinary decisions pending for this competition.').waitFor();
   assert.deepEqual(commands.map(x=>x.operation),[
    {type:'discipline',caseId:'case-a',matches:3,reason:'Evidence for the first player'},
    {type:'discipline',caseId:'case-b',matches:0,reason:'Separate evidence for player two'}
   ]);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1),true,'Discipline page width');
   // Check the full records table in its original competition workspace.
   await nav.getByRole('button',{name:'Competitions',exact:true}).click();
   await page.getByRole('button',{name:'Commissioner operations',exact:true}).click();
   const picker=page.getByRole('combobox',{name:'Saved competition',exact:true});
   await picker.selectOption(disciplineCompetition);
   const records=page.getByRole('table',{name:'Active accepted competition records',exact:true});
   await records.waitFor();
   const layout=await records.evaluate(table=>{
    const wrap=table.parentElement;
    const labels=Array.from(table.querySelectorAll('.club-identity > span:last-child'));
    const complete=labels.every(label=>{
     const r=document.createRange();r.selectNodeContents(label);
     return r.getClientRects().length===1 && label.scrollWidth<=label.clientWidth+1 &&
       label.getBoundingClientRect().right<=label.closest('th').getBoundingClientRect().right+1;
    });
    wrap.scrollLeft=wrap.scrollWidth;
    const last=table.rows[1].cells[5].getBoundingClientRect();
    const reachable=last.right<=wrap.getBoundingClientRect().right+1 && last.left>=wrap.getBoundingClientRect().left-1;
    const scrolls=wrap.scrollLeft>1;
    wrap.scrollLeft=0;
    return {names:labels.map(l=>l.textContent),complete,reachable,scrolls};
   });
   assert.deepEqual(layout,{names:recordNames,complete:true,reachable:true,scrolls:width<=390},'Competition records at '+width);
   console.log('Competition records',width,JSON.stringify(layout));
   const affected=page.getByRole('region',{name:'Affected-match reviews'});
   await affected.getByText('Affected-match reviews · 1').waitFor();
   assert.equal(await affected.getByText('Uphold reviewed match').isDisabled(),true);
   await affected.getByLabel('Reason for upholding the result').fill('Reviewed the corrected match');
   await affected.getByText('Uphold reviewed match').click();
   await affected.getByText('Affected-match reviews · 0').waitFor();
   assert.deepEqual(commands[2].operation,{type:'resolve-review',reviewId:'review-a',reason:'Reviewed the corrected match'});
   assert.deepEqual(commands.map(x=>x.expectedRevision),[1,2,3]);
   assert.equal(new Set(commands.map(x=>x.commandId)).size,3);
   assert.ok(commands.every(x=>x.competitionId===disciplineCompetition));
   console.log('Discipline routing, separate decisions, suspension service, history and affected-match checks passed',width);
  }else assert.equal(disciplineCalls.length,0);
  if(width===1440)await checkTableLayouts(page);
  // Exercise both standings table shapes with the built Registry stylesheet.
  const standingsLayout=await page.evaluate(()=>{
   const names=['Erie City Rovers','Sporting Durham','Lancaster Red Rose CC'];
   const host=document.createElement('div');
   host.className='database-panel competition-reference';
   document.body.append(host);
   try{
    return [true,false].map(detailed=>{
     const headers=detailed?['Rank','Club','P','W','L','PF','PA','Diff','Win CR','Sweep CR','Def CR','CR']:['Pos','Club','P','W','L','PF','PA','PD','CR'];
     host.innerHTML='<section class="sporting-panel profile-stack"><div class="'+(detailed?'match-table-wrap':'table-scroll')+'"><table class="'+(detailed?'competition-standings':'profile-history-table competition-standings')+'"><thead><tr>'+headers.map(h=>'<th>'+h+'</th>').join('')+'</tr></thead><tbody>'+names.map((name,i)=>{
      const badge='<span class="club-identity"><span class="club-fallback">CC</span><span>'+name+'</span></span>';
      return '<tr><td>'+(i+1)+'</td>'+(detailed?'<th>'+badge+'</th>':'<td><button class="profile-inline-link">'+badge+'</button></td>')+headers.slice(2).map(()=>'<td>100</td>').join('')+'</tr>';
     }).join('')+'</tbody></table></div></section>';
     const wrapper=host.querySelector('.match-table-wrap,.table-scroll');
     const nameLines=[...host.querySelectorAll('.club-identity>span:last-child')].map(span=>{
      const range=document.createRange();range.selectNodeContents(span);return range.getClientRects().length;
     });
     const pageFits=document.documentElement.scrollWidth<=window.innerWidth+1;
     wrapper.scrollLeft=wrapper.scrollWidth;
     return {detailed,nameLines,pageFits,scrolls:wrapper.scrollLeft>0};
    });
   }finally{host.remove();}
  });
  for(const layout of standingsLayout){
   assert.deepEqual(layout.nameLines,[1,1,1],'Standings club names must not wrap at '+width);
   assert.equal(layout.pageFits,true,'Standings must not widen the page at '+width);
   if(width<=390)assert.equal(layout.scrolls,true,'Standings statistics must be horizontally reachable at '+width);
  }
  const overflow=await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1);assert.equal(overflow,false,'Page overflow at '+width);
  assert.deepEqual(errors,[]);assert.deepEqual(unexpected,[]);
  if(mode==='viewer'){
   // Start an independent browsing context so a real first Back leaves the Registry.
   const fresh=await context.newPage();
   await fresh.goto(host+'/previous');await fresh.goto(app);
   await fresh.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
   await fresh.goBack();await fresh.getByRole('heading',{name:'Previous site',exact:true}).waitFor();
   await fresh.close();
  }
  sessions.push({width,mode,theme,nativeNavigation:true,fixtureRequests:calls.length,layoutFits:true,exhibitionsLabel:true,dashboardExactMatch:true,divisionAndStatusFilters:true,tournamentDivisionHidden:true,disciplineEvidence:mode==='commissioner'?'qualified':'not requested'});
    }catch(e){console.error(JSON.stringify({width,mode,theme,errors,unexpected,calls,visibleText:(await page.locator('body').innerText()).slice(0,5000)}));throw e;}finally{await context.close();}
 }
 for(const config of [{width:320,mode:'viewer',theme:'dark'},{width:390,mode:'commissioner',theme:'light'},{width:768,mode:'viewer',theme:'light'},{width:1440,mode:'commissioner',theme:'dark'}])await run(config);
 console.log(JSON.stringify({status:'passed',browser:'Chromium',sessions,transport:'synthetic local fixture',liveWrites:0}));
}finally{await browser?.close();preview.kill();}
