import { useMemo, useState } from 'react';
import { supabase } from './lib/supabase';

type SamplePlayer = {
  firstName: string;
  lastName: string;
  competitionCategory: 'men' | 'women';
  dateOfBirth: string;
  ageYears: number;
  birthplaceCity: string;
  birthplaceRegionCode: string | null;
  birthplaceRegionName: string | null;
  birthplaceCountryCode: string;
  birthplaceCountryName: string;
  preferredSide: string;
  heightCm: number;
  weightKg: number;
  primaryArchetype: string;
  secondaryArchetype: string | null;
  ratings: Record<string, number>;
  roleRatings: {
    defensive: number;
    central: number;
    attacking: number;
    overall: number;
    bestRole: string;
  };
};

type GenerationResponse = {
  generationProtocol?: string;
  seed: string;
  action: 'preview' | 'commit';
  generatorVersion: string;
  generatorModelVersion: string;
  developmentModelVersion: string;
  activeNameSnapshotHash: string;
  season: {
    id: string;
    number: number;
    year: number;
    month: number;
    label: string;
    eventName: string | null;
  };
  summary: {
    generatedCount: number;
    competitionCategory: 'men' | 'women';
    averageOverall: number;
    averageAgeYears: number;
    talentClasses: Record<string, number>;
    archetypes: Record<string, number>;
    entryAges: Record<string, number>;
    birthplaceTiers: Record<string, number>;
    internationalCount: number;
  };
  samplePlayers: SamplePlayer[];
  previewPlayers?: SamplePlayer[];
  committed?: boolean;
  commitResult?: {
    batchId?: string;
    generatedCount?: number;
  };
};

const ATTRIBUTE_LABELS: Record<string,string> = {
  speed:'Speed',
  acceleration:'Acceleration',
  agility:'Agility',
  strength:'Strength',
  verticalLeap:'Vertical Leap',
  stamina:'Stamina',
  durability:'Durability',
  recovery:'Recovery',
  kickingPower:'Kicking Power',
  kickingAccuracy:'Kicking Accuracy',
  kickingOnRun:'Kicking on the Run',
  oppositeSideSkill:'Opposite-Side Skill',
  handPassing:'Hand-Passing',
  ballCarrying:'Ball Carrying',
  evasion:'Evasion',
  aerialMarking:'Aerial Marking',
  contestedPossession:'Contested Possession',
  groundBallSkill:'Ground-Ball Skill',
  tackling:'Tackling',
  defensiveSpoiling:'Defensive Spoiling',
  awareness:'Awareness',
  decisionMaking:'Decision-Making',
  anticipation:'Anticipation',
  composure:'Composure',
  discipline:'Discipline'
};

function archetypeLabel(value: string) {
  return value.split('_').map((part) => part[0].toUpperCase() + part.slice(1)).join(' ');
}

function csvCell(value: unknown): string {
  const text = value == null ? '' : String(value);
  return '"' + text.replaceAll('"', '""') + '"';
}

export default function GeneratePlayers() {
  const [count, setCount] = useState('');
  const [pool,setPool] = useState<'men'|'women'>('men');
  const [protectedBatch,setProtected] = useState(false);
  const [preview, setPreview] = useState<GenerationResponse | null>(null);
  const [busy, setBusy] = useState<'preview' | 'commit' | null>(null);
  const [error, setError] = useState('');
  const [committed, setCommitted] = useState<GenerationResponse | null>(null);

  const total = Number(count) || 0;

  const previewStillMatches = useMemo(
    () => preview
      ? preview.summary.generatedCount === total && preview.summary.competitionCategory === pool
      : false,
    [preview, total, pool]
  );

  function updateCount(value: string) {
    if (!/^\d*$/.test(value)) return;
    setCount(value);
    setPreview(null);
    setCommitted(null);
    setError('');
  }

  async function invoke(
    action: 'preview' | 'commit',
    seed?: string,
    activeNameSnapshotHash?: string
  ) {
    if (!supabase) return;
    if(action==='preview'){setPreview(null);setCommitted(null);}
    setBusy(action);
    setError('');

    const { data, error:invokeError } = await supabase.functions.invoke<GenerationResponse>(
      'generate-players',
      {
        body:{
          action,
          competitionCategory:pool,
          count:total,
          seed,
          entryType:'entry_window',
          entryClassLabel:protectedBatch?'Expansion reserve':'Supplemental intake',
          seasonId:action==='commit'?preview?.season.id:undefined,
          protectedBatch,
          activeNameSnapshotHash
        }
      }
    );

    setBusy(null);

    if (invokeError) {
      let message = invokeError.message;
      const context = (invokeError as { context?: { json?: () => Promise<unknown> } }).context;
      if (context?.json) {
        try {
          const payload = await context.json() as { error?: string };
          if (payload?.error) message = payload.error;
        } catch {
          // Keep the SDK's fallback message when the response body is not JSON.
        }
      }
      setError(message);
      return null;
    }
    if (!data) {
      setError('The generator returned no data.');
      return null;
    }
    if(data.generationProtocol!=='population-v2'){setError('The updated generation service is required.');return null;}
    return data;
  }

  async function previewPlayers() {
    const result = await invoke('preview');
    if (result) {
      setPreview(result);
      setCommitted(null);
    }
  }

  async function commitPlayers() {
    if (!preview || !previewStillMatches) return;
    const result = await invoke('commit', preview.seed, preview.activeNameSnapshotHash);
    if (result) setCommitted(result);
  }

  function downloadPreviewCsv() {
    if (!preview?.previewPlayers?.length) return;

    const ratingKeys = Object.keys(ATTRIBUTE_LABELS);
    const headers = [
      'First Name','Last Name','League','Date of Birth','Age on Season Start',
      'Birthplace City','Birthplace Region','Birthplace Country',
      'Height (cm)','Weight (kg)','Preferred Side','Primary Archetype','Secondary Archetype',
      'Overall','Defensive','Central','Attacking','Best Role',
      ...ratingKeys.map((key) => ATTRIBUTE_LABELS[key])
    ];

    const rows = preview.previewPlayers.map((player) => [
      player.firstName,
      player.lastName,
      player.competitionCategory,
      player.dateOfBirth,
      player.ageYears.toFixed(4),
      player.birthplaceCity,
      player.birthplaceRegionCode ?? '',
      player.birthplaceCountryName,
      player.heightCm.toFixed(1),
      player.weightKg.toFixed(1),
      player.preferredSide,
      archetypeLabel(player.primaryArchetype),
      player.secondaryArchetype ? archetypeLabel(player.secondaryArchetype) : '',
      player.roleRatings.overall.toFixed(2),
      player.roleRatings.defensive.toFixed(2),
      player.roleRatings.central.toFixed(2),
      player.roleRatings.attacking.toFixed(2),
      player.roleRatings.bestRole,
      ...ratingKeys.map((key) => player.ratings[key])
    ]);

    const csv = [
      headers.map(csvCell).join(','),
      ...rows.map((row) => row.map(csvCell).join(','))
    ].join('\n');

    const blob = new Blob([csv], { type:'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `century-preview-${preview.summary.generatedCount}-${pool}-${preview.seed.slice(0, 8)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="generate-stack">
      <section className="generator-panel">
        <div className="section-heading">
          <div>
            <span className="status-tag">Population Management</span>
            <h3>Add players to an existing pool</h3>
            <p>Keep at least 300 unsigned players or 30% of signed players, rounded up, whichever is higher.
              A protected expansion batch stays outside the open market until allocation.</p>
          </div>
        </div>
        <fieldset disabled={busy!==null} style={{border:0,padding:0,margin:0,minWidth:0}}>
        <div className="preset-row">
          <label>Population{' '}
            <select value={pool} onChange={e=>{setPool(e.target.value==='men'?'men':'women');updateCount('');}}>
              <option value="men">Men’s</option>
              <option value="women">Women’s (requires activation)</option>
            </select>
          </label>
          <label>Purpose{' '}
            <select value={protectedBatch?'hold':'open'} onChange={e=>{setProtected(e.target.value==='hold');updateCount('');}}>
              <option value="open">Supplemental free agents</option>
              <option value="hold">Protected expansion batch</option>
            </select>
          </label>
        </div>
        <div className="count-grid single-league">
          <div className="league-box">
            <span>Eligibility season</span>
            <strong>{preview?.season.label??'Current season'}</strong>
            <small>{protectedBatch?'Held for expansion':'Open recruitment'}</small>
          </div>
          <label>
            Players to generate
            <input
              inputMode="numeric"
              value={count}
              onChange={(event) => updateCount(event.target.value)}
            />
          </label>
          <div className="total-box">
            <span>Batch size</span>
            <strong>{total.toLocaleString()}</strong>
            <small>1–2,000 per batch</small>
          </div>
        </div>

        </fieldset>
        <div className="generator-actions">
          <button
            className="primary-button"
            disabled={busy !== null || total < 1 || total > 2000}
            onClick={previewPlayers}
          >
            {busy === 'preview' ? 'Generating preview…' : 'Preview generation'}
          </button>
          <p>
            No individual ability can be edited before or after generation.
          </p>
        </div>

        {error && <div className="notice warning">{error}</div>}
      </section>

      {preview && (
        <section className="preview-panel">
          <div className="preview-header">
            <div>
              <p className="eyebrow">Preview locked</p>
              <h3>{preview.summary.generatedCount.toLocaleString()} generated players</h3>
              <p>
                {preview.season.label}
                {preview.season.eventName ? ` · ${preview.season.eventName}` : ''}
              </p>
            </div>
            <div className="preview-tools">
              <button
                className="primary-button"
                onClick={downloadPreviewCsv}
                disabled={!preview.previewPlayers?.length}
              >
                Download full preview CSV
              </button>
              <div className="seed-chip">
                <span>Reproducible seed</span>
                <code>{preview.seed}</code>
              </div>
            </div>
          </div>

          <div className="metric-grid compact">
            <article>
              <span>League</span>
              <strong>{pool==="men"?"Men’s":"Women’s"}</strong>
              <small>{preview.season.label}</small>
            </article>
            <article>
              <span>Players</span>
              <strong>{preview.summary.generatedCount}</strong>
              <small>Generated</small>
            </article>
            <article>
              <span>Avg Overall</span>
              <strong>{preview.summary.averageOverall.toFixed(1)}</strong>
              <small>Role-weighted</small>
            </article>
            <article>
              <span>International</span>
              <strong>{preview.summary.internationalCount}</strong>
              <small>~1% target</small>
            </article>
          </div>

          <div className="sample-grid">
            {preview.samplePlayers.map((player, index) => (
              <article className="player-card" key={`${player.firstName}-${player.lastName}-${index}`}>
                <div className="player-card-title">
                  <div>
                    <h4>{player.firstName} {player.lastName}</h4>
                    <p>
                      {archetypeLabel(player.primaryArchetype)}
                      {player.secondaryArchetype ? ` / ${archetypeLabel(player.secondaryArchetype)}` : ''}
                    </p>
                  </div>
                  <strong>{player.roleRatings.overall.toFixed(1)}</strong>
                </div>
                <dl className="player-meta">
                  <div><dt>League</dt><dd>{player.competitionCategory}</dd></div>
                  <div><dt>Birthplace</dt><dd>{player.birthplaceCity}, {player.birthplaceRegionCode ?? player.birthplaceCountryCode}</dd></div>
                  <div><dt>DOB</dt><dd>{player.dateOfBirth}</dd></div>
                  <div><dt>Body</dt><dd>{player.heightCm.toFixed(1)} cm · {player.weightKg.toFixed(1)} kg</dd></div>
                  <div><dt>Best role</dt><dd>{player.roleRatings.bestRole}</dd></div>
                  <div><dt>Preferred side</dt><dd>{player.preferredSide}</dd></div>
                </dl>
                {preview.samplePlayers.length === 1 && (
                  <div className="ratings-grid">
                    {Object.entries(player.ratings).map(([key, value]) => (
                      <div key={key}>
                        <span>{ATTRIBUTE_LABELS[key] ?? key}</span>
                        <strong>{value}</strong>
                      </div>
                    ))}
                  </div>
                )}
              </article>
            ))}
          </div>

          <div className="commit-box">
            <div>
              <h4>{protectedBatch?'Hold this batch for expansion':'Add these free agents'}</h4>
              <p>
                {protectedBatch?'Save this exact group privately. No club can claim these players during staging.':'These players will join the active population. Ratings cannot be adjusted after commit.'}
              </p>
            </div>
            <button
              className="dangerous-button"
              disabled={busy !== null || !previewStillMatches || Boolean(committed)}
              onClick={commitPlayers}
            >
              {busy === 'commit'
                ? 'Committing…'
                : committed
                  ? 'Committed'
                  : `Commit ${preview.summary.generatedCount.toLocaleString()} players`}
            </button>
          </div>

          {committed && (
            <div className="notice success">
              {protectedBatch?'Expansion batch held.':'Players added.'} Batch {committed.commitResult?.batchId ?? 'recorded'} contains{' '}
              {committed.commitResult?.generatedCount ?? committed.summary.generatedCount} players.
            </div>
          )}
        </section>
      )}
    </div>
  );
}
