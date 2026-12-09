// Browser qualification of the actual compiled Registry against a synthetic HTTP fixture.
// No real authentication, secrets, external project, or hosted sporting records are used.
import assert from 'node:assert/strict';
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
 const fixturePlayer={id:'fixture-player',first_name:'Fixture',last_name:'Player',competition_category:'women',player_database_key:'century-women',player_database_name:'Fixture women',birthplace_city:null,birthplace_region_code:null,birthplace_country_code:null,primary_archetype:'central',secondary_archetype:null,status:'active',current_team_id:null,current_team_name:null,overall_rating:12,defensive_rating:11,central_rating:12,attacking_rating:10,best_role:'central'};
 const fixtureTransactions=Array.from({length:105},(_,i)=>({id:'history-'+i,type:'assignment',effectiveAt:'2026-12-01',endedAt:null,clubId:null,clubName:null,seasonLabel:'Fixture record '+(i+1)}));
 const teams=[{id:'club-a',name:'Fixture A'},{id:'club-b',name:'Fixture B'}];
 const catalog=['a','b'].map(id=>({id,name:'Fixture competition '+id.toUpperCase(),status:'active',category:'men',pool:'century-men',season_label:'Fixture season',season_start:'2026-12-01',format_id:null}));
 const profile=id=>({competition:{id,name:'Fixture competition '+id.toUpperCase(),category:'men',status:'active',pool:'century-men',seasonLabel:'Fixture season',seasonStart:'2026-12-01',formatId:null},teams:Object.fromEntries(teams.map(t=>[t.id,t.name])),season:null,bracket:null,fixtures:[{id:'fixture-'+id,ordinal:0,round_id:'Round One',teams,match_date:'2026-12-01',source_fixture_id:null,kickoff_at:null,sport_status:null,status:'accepted',scores:[100,75],accepted_at:'2026-12-01T23:00:00Z'}]});
 const match=id=>({fixtureId:'fixture-'+id,competitionId:id,matchDate:'2026-12-01',acceptedAt:'2026-12-01T23:00:00Z',scores:[100,75],winner:0,playingSeconds:3600,winningPlay:null,teams,quarters:[],teamStats:[],players:[]});
 async function run({width,mode,theme}){
  const context=await browser.newContext({viewport:{width,height:900},colorScheme:theme,serviceWorkers:'block'});
  const calls=[],errors=[],unexpected=[];
  await context.addInitScript(({session})=>{localStorage.setItem('sb-registry-qualification-auth-token',JSON.stringify(session));},{session});
  await context.route('**/*',async route=>{
   const req=route.request(),url=new URL(req.url());
   if(url.origin===host)return route.continue();
   if(url.origin!==fake){unexpected.push(url.origin);return route.abort();}
   const path=url.pathname;let payload=null;const headers={'access-control-allow-origin':'*','access-control-allow-methods':'GET,POST,OPTIONS','access-control-allow-headers':'*','content-type':'application/json'};
   if(req.method()==='OPTIONS')return route.fulfill({status:204,headers});
   calls.push(path);
   if(path.endsWith('/app_users'))payload={role:mode==='viewer'?'viewer':'commissioner'};
   else if(path.endsWith('/registry_account_roles_v1'))payload=(mode==='viewer'?['viewer']:['viewer','commissioner','technical']).map(role=>({role}));
   else if(path.endsWith('/auth/v1/user'))payload=user;
   else if(path.endsWith('/registry_recent_competitive_results_v1')||path.endsWith('/registry_upcoming_fixtures_v1'))payload=[];
   else if(path.endsWith('/registry_competition_catalog_v1'))payload=catalog;
   else if(path.endsWith('/registry_competition_profile_v1'))payload=profile(req.postDataJSON().p_competition);
   else if(path.endsWith('/registry_competition_match_v1'))payload=match(req.postDataJSON().p_competition);
   else if(path.endsWith('/player_databases'))payload=[{database_key:'century-men',display_name:'Fixture men'},{database_key:'century-women',display_name:'Fixture women'}];
   else if(path.endsWith('/registry_player_directory_v1')){const rows=req.postDataJSON().p_pool==='century-women'?[fixturePlayer]:[];payload={clubs:[],rows,filteredCount:rows.length,populationCount:rows.length};}
   else if(path.endsWith('/registry_player_profile_v1')){const offset=req.postDataJSON().p_history_offset??0;payload={player:fixturePlayer,snapshots:[],checkpoints:[],transactions:fixtureTransactions.slice(offset,offset+100),historyOffset:offset,historyCounts:{snapshots:0,checkpoints:0,transactions:105}};}
   else if(path.endsWith('/manage-matches'))payload=[];
   else {unexpected.push(path);return route.fulfill({status:404,headers,body:JSON.stringify({message:'Unregistered fixture route'})});}
   return route.fulfill({status:200,headers,body:JSON.stringify(payload)});
  });
  const page=await context.newPage();page.setDefaultTimeout(12000);page.on('pageerror',e=>errors.push(e.message));
  try{
  await page.goto(app);await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await page.getByRole('heading',{name:'Upcoming matches',exact:true}).waitFor();
  const nav=width<=768?page.getByRole('navigation',{name:'Primary mobile navigation'}):page.getByRole('navigation',{name:'Registry navigation'});
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme);
  assert.equal(await page.locator('.competition-selector').count(),0);
  assert.equal(calls.filter(x=>/\/players$|\/league_state$|\/generator_versions$/.test(x)).length,0);
  await nav.getByRole('button',{name:'Competitions',exact:true}).click();
  const selector=page.locator('.competition-selector select');
  await selector.waitFor();
  await selector.selectOption('a');
  await page.getByRole('button',{name:'Results',exact:true}).click();
  await page.getByRole('button',{name:'Match summary →'}).click();
  await page.getByText('Back to results',{exact:false}).waitFor();
  await nav.getByRole('button',{name:'Players',exact:true}).click();
  await page.getByRole('combobox',{name:'Player database',exact:true}).selectOption('century-women');
  assert.equal(await page.locator('.competition-selector').count(),0);
  await page.locator('[data-player-profile=fixture-player]:visible').click();
  await page.getByRole('heading',{name:'Fixture Player',exact:true}).waitFor();
  await page.getByRole('button',{name:'Club history',exact:true}).click();
  await page.getByText('1–100 of 105',{exact:true}).waitFor();
  assert.equal(await page.getByText('Fixture record 100',{exact:true}).count(),1);
  await page.getByRole('button',{name:'Next →',exact:true}).click();
  await page.getByText('101–105 of 105',{exact:true}).waitFor();
  assert.equal(await page.getByText('Fixture record 105',{exact:true}).count(),1);
  assert.equal(await page.getByText('Fixture record 100',{exact:true}).count(),0);
  assert.equal(await page.getByRole('button',{name:'Next →',exact:true}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>window.innerWidth+1),false,'Paged history overflow at '+width);
  await page.getByRole('button',{name:'First',exact:true}).click();
  await page.getByText('1–100 of 105',{exact:true}).waitFor();
  await page.getByRole('button',{name:'Back to players',exact:false}).click();
  await nav.getByRole('button',{name:'Competitions',exact:true}).click();
  await page.getByText('Back to results',{exact:false}).waitFor();
  assert.equal(await selector.inputValue(),'a');
  await selector.selectOption('b');
  await page.getByRole('heading',{name:'Fixture competition B',exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Standings',exact:true}).getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByText('Back to results',{exact:false}).count(),0);
  await page.getByLabel('Appearance',{exact:false}).selectOption(theme==='dark'?'light':'dark');
  assert.equal(await page.locator('html').getAttribute('data-theme'),theme==='dark'?'light':'dark');
  if(width<=768){await nav.getByRole('button',{name:'More',exact:true}).click();const menu=page.getByRole('region',{name:'More navigation'});await menu.waitFor();assert.equal(await menu.getByRole('button',{name:'Coaches',exact:true}).count(),1);await page.keyboard.press('Escape');assert.equal(await menu.count(),0);}
  if(mode==='viewer'){assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),0);assert.equal(await page.getByLabel('Workspace',{exact:true}).count(),0);}
  else{assert.equal(await page.getByRole('button',{name:'Commissioner operations',exact:true}).count(),1);assert.equal(await page.getByLabel('Workspace',{exact:true}).locator('option').count(),3);}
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
  sessions.push({width,mode,theme,fixtureRequests:calls.length,layoutFits:true});
    }catch(e){console.error(JSON.stringify({width,mode,theme,errors,unexpected,calls,visibleText:(await page.locator('body').innerText()).slice(0,5000)}));throw e;}finally{await context.close();}
 }
 for(const config of [{width:320,mode:'viewer',theme:'dark'},{width:390,mode:'commissioner',theme:'light'},{width:768,mode:'viewer',theme:'light'},{width:1440,mode:'commissioner',theme:'dark'}])await run(config);
 console.log(JSON.stringify({status:'passed',browser:'Chromium',sessions,transport:'synthetic local fixture',liveWrites:0}));
}finally{await browser?.close();preview.kill();}
