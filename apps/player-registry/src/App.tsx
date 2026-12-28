import { FormEvent, lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import type { Session } from '@supabase/supabase-js';
import { supabase, supabaseConfigured } from './lib/supabase';
import {RegistryMark} from './Brand';
import SportingDashboard from './SportingDashboard';
import type {DirectoryTarget} from './lib/club-profile';
import {pushDirectoryPath,selectDirectorySection} from './lib/club-profile';
import type {NoticeTarget} from './lib/commissioner-workflow';
import {effectiveWorkspace,workspaceModes,workspaceAllows} from './lib/registry-workspace';
import type {WorkspaceMode} from './lib/registry-workspace';
import {competitionLocation, emptyCompetitionLocation, matchSummaryLocation, type CompetitionLocation, type DirectoryFilter} from './lib/registry-navigation';

const CommissionerInbox = lazy(() => import('./CommissionerInbox'));
const MovementHistory = lazy(() => import('./MovementHistory'));
const GeneratePlayers = lazy(() => import('./GeneratePlayers'));
const PlayerDatabase = lazy(() => import('./PlayerDatabase'));
const Venues = lazy(() => import('./Venues'));
const LeagueDirectory = lazy(() => import('./LeagueDirectory'));
const ClubCoachProfile = lazy(() => import('./ClubCoachProfile'));
const PlayerProfile = lazy(() => import('./PlayerProfile'));
const MatchCenter = lazy(() => import('./MatchCenter'));

const SeasonCenter = lazy(() => import('./SeasonCenter'));
const TechnicalCenter=lazy(()=>import('./TechnicalCenter'));
const DisciplineCenter=lazy(()=>import('./DisciplineCenter'));
const OfficialCenter = lazy(() => import('./OfficialCenter'));
const CompetitionReference = lazy(() => import('./CompetitionReference'));

type View = 'dashboard' | 'competitions' | 'matches' | 'venues' | 'generate' | 'database' | 'development' | 'inbox' | 'settings' | 'clubs' | 'coaches' | 'history' | 'preparation' | 'discipline';
type NavItem = { id: View; label: string; description: string; scope?: 'commissioner'|'technical' };
const NAV_GROUPS: { label: string; items: NavItem[] }[] = [
  { label: 'Overview', items: [
    { id: 'dashboard', label: 'Dashboard', description: 'Action items, recent results and upcoming matches' },
    { id: 'competitions', label: 'Competitions', description: 'Official competitions, standings, fixtures and results' },
    { id: 'matches', label: 'Exhibitions', description: 'Exhibition approval and match records' }
  ] },
  { label: 'Directory', items: [
    { id: 'clubs', label: 'Clubs', description: 'Registered clubs and identities' },
    { id: 'database', label: 'Players', description: 'Search player populations, ratings and career status' },
    { id: 'coaches', label: 'Coaches', description: 'Registered club coaches' },
    { id: 'venues', label: 'Venues', description: 'Home grounds, geography and pitch orientations' },
    { id: 'history', label: 'Historical Records', description: 'Accepted official competitive results' }
  ] },
  { label: 'Commissioner', items: [
    { id: 'inbox', label: 'Commissioner Inbox', description: 'Decisions and operational summaries', scope: 'commissioner' },
    { id: 'preparation', label: 'Season Preparation', description: 'Preview and register seasons under existing gates', scope: 'commissioner' },
    { id: 'development', label: 'Recruitment & Development', description: 'Registered player movement and career changes' },
    { id: 'generate', label: 'Population Management', description: 'Authorized player generation', scope: 'commissioner' },
    { id: 'discipline', label: 'Discipline', description: 'Exceptional cases and recorded decisions', scope: 'commissioner' }
  ] },
  { label: 'Technical', items: [{ id: 'settings', label: 'Technical Administration', description: 'Execution, recovery, rehearsal and audit evidence', scope: 'technical' }] }
];
const NAV_ITEMS = NAV_GROUPS.flatMap(group => group.items);
const MOBILE_PRIMARY: View[] = ['dashboard','competitions','matches','database'];

function ThemeControl() {
  const [theme, setTheme] = useState<'system'|'light'|'dark'>(() => {
    try { const value = localStorage.getItem('century-theme'); return value === 'light' || value === 'dark' ? value : 'system'; } catch { return 'system'; }
  });
  useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    function apply() { document.documentElement.dataset.theme = theme === 'system' ? (media.matches ? 'dark' : 'light') : theme; }
    apply(); media.addEventListener('change', apply);
    try { localStorage.setItem('century-theme', theme); } catch { /* Theme still applies for this session. */ }
    return () => media.removeEventListener('change', apply);
  }, [theme]);
  return <label className="theme-control">Appearance <select aria-label="Appearance" value={theme} onChange={e=>setTheme(e.target.value as typeof theme)}><option value="system">Device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>;
}

function LoginPanel() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [sending, setSending] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!supabase || !email) return;
    setSending(true);
    setMessage('');
    const redirectTo = new URL('/CenturyLeague/', window.location.origin).toString();
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: { emailRedirectTo: redirectTo }
    });
    setSending(false);
    setMessage(error ? error.message : 'Check your email for the CenturyLeague sign-in link.');
  }

  return (
    <main className="login-shell">
      <section className="login-card">
        <div className="registry-brand"><RegistryMark/><p className="eyebrow">Century League</p></div>
        <h1>Century Registry</h1>
        <p className="lede">
          The official record of Century players, clubs, competitions and sporting history.
        </p>

        {!supabaseConfigured ? (
          <div className="notice warning">
            Supabase environment variables are not configured for this deployment.
          </div>
        ) : (
          <form onSubmit={submit} className="login-form">
            <label>
              Email address
              <input
                type="email"
                value={email}
                onChange={(event) => setEmail(event.target.value)}
                placeholder="name@example.com"
                required
              />
            </label>
            <button type="submit" disabled={sending}>
              {sending ? 'Sending…' : 'Email me a sign-in link'}
            </button>
          </form>
        )}
        {message && <p className="form-message">{message}</p>}
      </section>
    </main>
  );
}

function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [view, setView] = useState<View>('dashboard');
  const [competitionOperations,setCompetitionOperations]=useState(false);
  const [directoryPath,setDirectoryPath]=useState<DirectoryTarget[]>([]);
  const [directoryReturnView,setDirectoryReturnView]=useState<View|null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [attentionTarget,setAttentionTarget]=useState<NoticeTarget|undefined>();
  const [workspaceMessage,setWorkspaceMessage]=useState('');
  const [competition, setCompetition] = useState('');
  const [database, setDatabase] = useState('century-men');
  const [authorization, setAuthorization] = useState<'checking' | 'authorized' | 'unauthorized'>('checking');
  const [role, setRole] = useState<string | null>(null);
  const [roleGrants,setRoleGrants]=useState<string[]>([]);
  const [preferredMode,setPreferredMode]=useState<WorkspaceMode>('commissioner');
  const [referenceLocation,setReferenceLocation]=useState<CompetitionLocation>(emptyCompetitionLocation(''));
  const [directoryFilters,setDirectoryFilters]=useState<Record<'clubs'|'coaches',DirectoryFilter>>({clubs:{query:'',scope:'all'},coaches:{query:'',scope:'all'}});
  useEffect(()=>{setReferenceLocation(prev=>competitionLocation(prev,competition));},[competition]);
  const moreButton=useRef<HTMLButtonElement>(null);
  const menuRef=useRef<HTMLElement>(null);
  useEffect(()=>{
    if(!menuOpen)return;
    menuRef.current?.querySelector('button')?.focus();
    const escape=(event:KeyboardEvent)=>{if(event.key==='Escape'){setMenuOpen(false);moreButton.current?.focus();}};
    document.addEventListener('keydown',escape);
    return()=>document.removeEventListener('keydown',escape);
  },[menuOpen]);

  useEffect(() => {
    if (!supabase) {
      setAuthorization('unauthorized');
      return;
    }

    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_event, nextSession) => setSession(nextSession));
    return () => data.subscription.unsubscribe();
  }, []);

  useEffect(() => {
    let cancelled=false;
    async function loadAuthorization() {
      setAuthorization('checking');setRole(null);setRoleGrants([]);
      if (!supabase || !session) {
        setAuthorization('checking');
        setRole(null);setRoleGrants([]);
        return;
      }

      const { data: userRow } = await supabase
        .from('app_users')
        .select('role')
        .eq('user_id', session.user.id)
        .maybeSingle();

      if(cancelled)return;
      if (!userRow) {
        setAuthorization('unauthorized');
        return;
      }

      const {data:grants,error:grantError}=await supabase.from('registry_account_roles_v1').select('role').eq('user_id',session.user.id);
      if(cancelled)return;
      if(grantError||!grants?.length){setRole(null);setRoleGrants([]);setAuthorization('unauthorized');return;}
      setRoleGrants(grants.map(g=>g.role));setRole(userRow.role);setAuthorization('authorized');


    }

    void loadAuthorization();
    return ()=>{cancelled=true;};
  }, [session]);

  const mode=effectiveWorkspace(role,preferredMode,roleGrants);
  const allowedItems = useMemo(() => NAV_ITEMS.filter(item=>workspaceAllows(mode,item.scope??'public')), [mode]);
  const selected = allowedItems.find(item=>item.id===view) ?? allowedItems[0];
  const navigate = (next: View) => { if(allowedItems.some(item=>item.id===next)) { setDirectoryPath([]);setDirectoryReturnView(null);setCompetitionOperations(false);setView(next); setMenuOpen(false); setAttentionTarget(undefined); setWorkspaceMessage(''); } };
  const openMatchSummary=(competitionId:string,fixtureId:string)=>{setCompetition(competitionId);setReferenceLocation(matchSummaryLocation(competitionId,fixtureId));navigate('competitions');};
  const directoryTarget=directoryPath.at(-1);
  const directoryView=(t:DirectoryTarget):View=>t.kind==='club'?'clubs':t.kind==='coach'?'coaches':'database';
  const openDirectory=(target:DirectoryTarget,origin?:DirectoryTarget)=>{
    if(!directoryPath.length)setDirectoryReturnView(!origin&&(view==='competitions'||view==='development')?view:null);
    setDirectoryPath(path=>pushDirectoryPath(path,target,origin));
    if(target.kind==='player')setDatabase(target.pool);
    setView(directoryView(target));setMenuOpen(false);setAttentionTarget(undefined);
  };
  const backDirectory=()=>{
    const previous=directoryPath.at(-2);
    setDirectoryPath(path=>path.slice(0,-1));
    if(previous){if(previous.kind==='player')setDatabase(previous.pool);setView(directoryView(previous));}else if(directoryReturnView){setView(directoryReturnView);setDirectoryReturnView(null);}
  };
  const switchMode=(next:WorkspaceMode)=>{
    if(!workspaceModes(role,roleGrants).includes(next))return;
    setDirectoryPath([]);setDirectoryReturnView(null);setCompetitionOperations(false);setWorkspaceMessage('');setPreferredMode(next);setView(next==='technical'?'settings':'dashboard');setMenuOpen(false);setAttentionTarget(undefined);
  };
  const openAttention = (target?:NoticeTarget) => {
    if(!workspaceModes(role,roleGrants).includes('commissioner'))return;
    const dest=target?.view??'competitions';
    const desired=dest==='settings'?'technical':'commissioner';
    if(!workspaceModes(role,roleGrants).includes(desired)){setWorkspaceMessage('This notice requires an assigned Technical Administration role. Refer it to a technical administrator.');return;}
    setWorkspaceMessage('');
    setPreferredMode(desired);
    setDirectoryPath([]);setDirectoryReturnView(null);setCompetitionOperations(dest==='competitions');setView(dest);setMenuOpen(false);
    if(target?.competitionId)setCompetition(target.competitionId);
    setAttentionTarget(target);
  };
  useEffect(()=>{setPreferredMode('commissioner');setDirectoryPath([]);setDirectoryReturnView(null);setCompetitionOperations(false);setAttentionTarget(undefined);setView('dashboard');setCompetition('');setReferenceLocation(emptyCompetitionLocation(''));setDirectoryFilters({clubs:{query:'',scope:'all'},coaches:{query:'',scope:'all'}});setDatabase('century-men');setMenuOpen(false);},[session?.user.id]);

  if (!session) return <><ThemeControl/><LoginPanel/></>;

  if (authorization === 'checking') {
    return <main className="center-message">Checking CenturyLeague authorization…</main>;
  }

  if (authorization === 'unauthorized') {
    return (
      <main className="login-shell">
        <section className="login-card">
          <p className="eyebrow">Authenticated</p>
          <h1>Access not yet authorized</h1>
          <p className="lede">
            This Supabase account is valid, but it has not yet been added to the CenturyLeague
            Registry role catalog.
          </p>
          <button onClick={() => supabase?.auth.signOut()}>Sign out</button>
        </section>
      </main>
    );
  }

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div>
          <div className="registry-brand"><RegistryMark/><p className="eyebrow">Century League</p></div>
          <h1>Century Registry</h1>
        </div>
        <nav aria-label="Registry navigation">
          {NAV_GROUPS.filter(group=>group.items.some(item=>allowedItems.some(a=>a.id===item.id))).map(group=><section key={group.label} className="nav-group">
            <h2>{group.label}</h2>
            {group.items.filter(item=>allowedItems.some(a=>a.id===item.id)).map(item=>
              <button key={item.id} className={selected.id===item.id?'nav-item active':'nav-item'} aria-current={selected.id===item.id?'page':undefined} onClick={()=>navigate(item.id)}><strong>{item.label}</strong></button>)}
          </section>)}
        </nav>
        <div className="sidebar-footer">
          <span>{session.user.email}</span>
          <span className="pill">{mode} workspace</span>
          <button className="link-button" onClick={() => supabase?.auth.signOut()}>
            Sign out
          </button>
        </div>
      </aside>

      <main className="main-content">
        <header className="page-header">
          <div>
            <div className="registry-brand mobile-brand"><RegistryMark/><p className="eyebrow">Century Registry</p></div>
            <h2>{selected.label}</h2>
            <p>{selected.description}</p>
          </div>
          <div className="workspace-header-controls"><ThemeControl/>{workspaceModes(role,roleGrants).length>1&&<label className="theme-control">Workspace <select aria-label="Workspace" value={mode} onChange={e=>switchMode(e.target.value as WorkspaceMode)}>{workspaceModes(role,roleGrants).map(m=><option key={m} value={m}>{m==='technical'?'Technical Administration':m==='commissioner'?'Commissioner':'Viewer'}</option>)}</select></label>}</div>
        </header>

        {workspaceMessage&&<p role="alert">{workspaceMessage}</p>}
        {mode==='commissioner'&&<div className="inbox-host"><Suspense fallback={<p role="status">Loading action items…</p>}><CommissionerInbox actorId={session.user.id} onReview={openAttention} onOpen={()=>navigate('inbox')} expanded={selected.id==='inbox'}/></Suspense></div>}

        <Suspense fallback={<p role="status">Loading {selected.label}…</p>}>
        {(selected.id==='development'||directoryReturnView==='development')&&(
          <MovementHistory visible={selected.id==='development'} onOpen={openDirectory}/>
        )}
        {selected.id === 'dashboard' ? (
          <>
            <SportingDashboard key="dashboard" commissioner={mode==='commissioner'} onCompetition={id=>{setCompetition(id);navigate('competitions');}} onMatch={openMatchSummary}/>
            <section>
              <div className="section-heading"><h3>Explore the league</h3><p>Official competition operations and player records.</p></div>
              <div className="action-grid">
                {allowedItems.filter(item=>['competitions','matches','database','development'].includes(item.id)).map(item=><button key={item.id} className="action-card dashboard-link" onClick={()=>navigate(item.id)}><h4>{item.label}</h4><p>{item.description}</p><span className="status-tag">Open section</span></button>)}
              </div>
            </section>
          </>
        ) : selected.id === 'competitions' ? (
          <Suspense fallback={<p>Loading competitions…</p>}>{mode==='commissioner'&&<div className="competition-mode-switch"><button className="profile-back" aria-pressed={!competitionOperations} onClick={()=>{setCompetitionOperations(false);setAttentionTarget(undefined);}}>Sporting reference</button><button className="profile-back" aria-pressed={competitionOperations} onClick={()=>setCompetitionOperations(true)}>Commissioner operations</button></div>}{mode==='commissioner'&&competitionOperations?<OfficialCenter competition={competition} onCompetitionChange={setCompetition} attentionTarget={attentionTarget} onReviewClosure={id=>openAttention({view:'competitions',section:'closure',competitionId:id})} onDiscipline={id=>openAttention({view:'discipline',section:'discipline',competitionId:id})}/>:<CompetitionReference competition={competition} onCompetitionChange={setCompetition} onOpen={openDirectory} location={competitionLocation(referenceLocation,competition)} onLocationChange={setReferenceLocation}/>}</Suspense>
        ) : selected.id === 'matches' ? (
          <Suspense fallback={<p>Loading exhibitions…</p>}><MatchCenter role={mode==='commissioner'?role:'viewer'}/></Suspense>
        ) : selected.id === 'clubs' || selected.id === 'coaches' ? (
          directoryTarget&&directoryTarget.kind!=='player'&&directoryView(directoryTarget)===selected.id?<ClubCoachProfile key={directoryTarget.kind+':'+directoryTarget.id} target={directoryTarget} onOpen={openDirectory} onBack={backDirectory} onSection={section=>setDirectoryPath(path=>selectDirectorySection(path,section))}/>:<LeagueDirectory key={selected.id} mode={selected.id} onOpen={openDirectory} filter={directoryFilters[selected.id]} onFilter={filter=>setDirectoryFilters(prev=>({...prev,[selected.id]:filter}))}/>
        ) : selected.id === 'history' ? (
          <SportingDashboard key='history' history commissioner={mode==='commissioner'} onCompetition={id=>{setCompetition(id);navigate('competitions');}}/>
        ) : selected.id === 'preparation' ? (
          <Suspense fallback={<p>Loading season preparation…</p>}><SeasonCenter competition={competition} onCompetitionChange={setCompetition} attentionTarget={attentionTarget} onReviewClosure={id=>openAttention({view:'competitions',section:'closure',competitionId:id})}/></Suspense>
        ) : selected.id === 'venues' ? (
          <Venues />
        ) : selected.id === 'generate' ? (
          <GeneratePlayers />
        ) : selected.id === 'database' ? (
          directoryTarget?.kind==='player'?<PlayerProfile key={directoryTarget.pool+':'+directoryTarget.id} pool={directoryTarget.pool} playerId={directoryTarget.id} backLabel={directoryReturnView==='development'&&directoryPath.length===1?'Back to movement history':undefined} onBack={backDirectory} onOpenClub={id=>openDirectory({kind:'club',id})}/>:<PlayerDatabase database={database} onDatabaseChange={setDatabase} onOpenClub={(id,playerId,pool)=>openDirectory({kind:'club',id},{kind:'player',id:playerId,pool})}/>
        ) : selected.id === 'discipline' ? (
          <Suspense fallback={<p>Loading discipline…</p>}><DisciplineCenter onMatch={openMatchSummary} competition={competition} onCompetitionChange={setCompetition} attentionTarget={attentionTarget}/></Suspense>
        ) : selected.id === 'settings' ? (
          <Suspense fallback={<p>Loading technical administration…</p>}><TechnicalCenter competition={competition} onCompetitionChange={setCompetition} attentionTarget={attentionTarget}/></Suspense>
        ) : null}
        </Suspense>
      </main>
      <nav className="mobile-nav" aria-label="Primary mobile navigation">
        {MOBILE_PRIMARY.flatMap(id=>allowedItems.filter(item=>item.id===id)).map(item=><button key={item.id} aria-current={selected.id===item.id?'page':undefined} className={selected.id===item.id?'active':''} onClick={()=>navigate(item.id)}>{item.label}</button>)}
        <button ref={moreButton} className={!MOBILE_PRIMARY.includes(selected.id)?'active':undefined} aria-expanded={menuOpen} aria-controls={menuOpen?'mobile-menu':undefined} onClick={()=>setMenuOpen(v=>!v)}>More</button>
      </nav>
      {menuOpen&&<section ref={menuRef} className="mobile-menu" id="mobile-menu" aria-label="More navigation">
        <button className="link-button" onClick={()=>{setMenuOpen(false);moreButton.current?.focus();}}>Close menu</button>
        {allowedItems.filter(item=>!MOBILE_PRIMARY.includes(item.id)).map(item=><button key={item.id} className={selected.id===item.id?'nav-item active':'nav-item'} aria-current={selected.id===item.id?'page':undefined} onClick={()=>navigate(item.id)}>{item.label}</button>)}
        <button className="link-button" onClick={()=>supabase?.auth.signOut()}>Sign out</button>
      </section>}
    </div>
  );
}

export default App;





