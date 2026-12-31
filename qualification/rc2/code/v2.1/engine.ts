// Isolated v2.1 release candidate. No official worker imports this module.
import { allowance, coachProfile, recallMargin, requiredGain } from './rotation.ts';
import { DEFAULT_MATCH_CONFIG } from '../../supabase/functions/manage-matches/simulation/match/input.ts';
import { createRandom, clamp, weightedChoice } from '../../supabase/functions/manage-matches/simulation/random.ts';
import type { AttributeKey } from '../../supabase/functions/manage-matches/simulation/types.ts';
import { calculateRoleRatings } from '../../supabase/functions/manage-matches/simulation/roleRatings.ts';
import { validateCompetitiveInput } from '../../supabase/functions/manage-matches/simulation/competitive/availability.ts';
import type { CompetitiveMatchInput } from '../../supabase/functions/manage-matches/simulation/competitive/availability.ts';
import { resolveScore } from '../../supabase/functions/manage-matches/simulation/match/scoring.ts';
import { projectStatistics } from '../../supabase/functions/manage-matches/simulation/match/statistics.ts';
import type { MatchConfig, MatchInput, MatchEvent, MatchPlayer, MatchResult,
  Side, ScoreState, ScoringKind, StatCredit, QuarterResult } from '../../supabase/functions/manage-matches/simulation/match/types.ts';

export const LAB_ENGINE_VERSION = '2.1.0-rc.2';
const MATCH_ENGINE_VERSION = LAB_ENGINE_VERSION;
import { resolveStreakSettings, psychologicalProbability, seriousFoulProbability, counter, recordProbability, telemetry } from '../../supabase/functions/manage-matches/v2/streaks.ts';
import type { StreakSettings, ResolvedStreakSettings, StreakTelemetry } from '../../supabase/functions/manage-matches/v2/streaks.ts';
import { resolveWeather, thermalMultipliers, weatherRange, weatherMovement, weatherWind, weatherProbability, WEATHER_CANDIDATE } from '../../supabase/functions/manage-matches/v2/weather.ts';
import type { WeatherSettings, WeatherAction } from '../../supabase/functions/manage-matches/v2/weather.ts';
interface WeatherTelemetry {
  conditions: WeatherSettings['conditions']; probabilities: Record<string, ReturnType<typeof counter>[]>;
  activePlayerSeconds: [number,number]; energySeconds: [number,number]; extraRequestedFatigue: [number,number];
  energyFloorSeconds: [number,number]; finalMeanEnergy?: [number,number];
}
type Team = MatchInput['teams'][0];
type PinnedTeam = Team & { coach: Team['coach'] & { sourceCoachId?: string } };
export interface LabMatchInput extends CompetitiveMatchInput {
  teams: [PinnedTeam, PinnedTeam];
  lab?: StreakSettings;
  weather?: WeatherSettings;
  halftime?: HalftimeSettings;
  // Optional temporary-knock model for qualification. A missing clearance
  // never implies fitness. No new incidence rate is assumed in ordinary runs.
  knocks?: { chancePerHealthyContest: number; clearedAfterSeconds: number | null };
}
type Reason = 'rotation' | 'fatigue' | 'rest' | 'recall';
export interface LabMatchResult extends MatchResult { labTelemetry?: StreakTelemetry; weatherTelemetry?: WeatherTelemetry; halftimeTelemetry?: {version:string;decisions:Decision[]} }
import {validateSettings,publicTotals,decideHalftime} from '../../supabase/functions/manage-matches/v2/policy.ts';
import type {HalftimeSettings,Decision,BeforeIntervalPlayer} from '../../supabase/functions/manage-matches/v2/policy.ts';
type Player = MatchPlayer & { side: Side; x: number; y: number; energy: number;
  roles: ReturnType<typeof calculateRoleRatings>; rank: number; total: number;
  stint: number; available: boolean; on: boolean; penaltyUntil: number | null };
interface Penalty { offenderId?: string; side: Side; playerId: string; duration: number }
interface Advantage { side: Side; playerId: string; x: number; y: number; scoreAllowed: boolean }
const other = (side: Side): Side => side === 0 ? 1 : 0;

/** Event simulation with broad spatial movement, not a frame-by-frame physics model. */
export function simulateLabMatch(input: LabMatchInput): LabMatchResult {
  const live = new AvailabilityMatch(input).run();
  const end = live.events[live.events.length - 1];
  if (end.type !== 'match_end' || live.playingSeconds !== end.playingSeconds || live.elapsedSeconds !== end.elapsedSeconds)
    throw new Error('Lab engine returned clocks inconsistent with its event ledger');
  // Own the public artifact before another match can run. V8 13.6 Maglev can
  // alias materialized numeric fields across activations (upstream 547819997).
  // Do not reconstruct or round clocks to hide a mismatch.
  return Object.freeze(JSON.parse(JSON.stringify(live)) as LabMatchResult);
}

class AvailabilityMatch {
  private readonly config: MatchConfig;
  private readonly rng;
  private effectiveTactics: CompetitiveMatchInput['teams'][0]['coach']['tactics'][];
  private halftimeDecisions: Decision[] = [];
  private readonly players: Player[];
  private readonly events: MatchEvent[] = [];
  private readonly quarters: QuarterResult[] = [];
  private score: ScoreState = { scores: [0, 0], bonuses: [[], []], winner: null };
  private playing = 0;
  private elapsed = 0;
  private quarter = 1;
  private quarterStart = { playing: 0, elapsed: 0, scores: [0, 0] };
  private ball = { x: 75, y: 47.5 };
  private carrier: Player | null = null;
  private freeMovement = false;
  private noDirectScore = false;
  private lastTurnoverAt = -1000;
  private pending: Penalty[] = [];
  private advantage: Advantage | null = null;
  private lastReview = 0;
  private readonly byId = new Map<string, Player>();
  private readonly exchanges = new Map<string, {inId: string; reason: Reason}>();
  private readonly assessments = new Map<string, number | null>();
  private readonly profiles: ReturnType<typeof coachProfile>[];
  private window?: {side: Side; back: number; recalled: boolean; debuts: Set<string>; rested: Set<string>};

  private readonly settings: ResolvedStreakSettings;
  private readonly labTelemetry: StreakTelemetry | undefined;
  private readonly weather: WeatherSettings | undefined;
  private readonly weatherTelemetry: WeatherTelemetry | undefined;
  private readonly thermal = new Map<string, {fatigue:number;recovery:number}>();
  private readonly movementMultiplier: number;

  constructor(private readonly input: LabMatchInput) {
    validateSettings(input.halftime);
    if (input.knocks !== undefined) {
      const {chancePerHealthyContest: chance, clearedAfterSeconds: delay} = input.knocks;
      if (!Number.isFinite(chance) || chance < 0 || chance > 1 ||
          (delay !== null && (!Number.isFinite(delay) || delay <= 0))) throw new Error('Invalid knock policy');
    }
    this.profiles = input.teams.map(coachProfile);
    this.effectiveTactics=input.teams.map(t=>({...t.coach.tactics}));
    this.settings = resolveStreakSettings(input.lab);
    this.labTelemetry = input.lab ? telemetry(this.settings) : undefined;
    this.weather=resolveWeather(input.weather,input.teams.flatMap(t=>t.players.map(p=>p.id)));
    this.movementMultiplier=weatherMovement(this.weather);
    if(this.weather?.enabled.includes('weather'))this.weatherTelemetry={conditions:{...this.weather.conditions},
      probabilities:{},activePlayerSeconds:[0,0],energySeconds:[0,0],extraRequestedFatigue:[0,0],energyFloorSeconds:[0,0]};
    validateCompetitiveInput(input);
    this.config = { ...DEFAULT_MATCH_CONFIG, ...input.config };
    // Retain the frozen gameplay random namespace; availability must not reroll healthy matches.
    this.rng = createRandom(`0.1.0-exhibition:${input.seed}`);
    this.ball = { x: this.config.fieldLength / 2, y: this.config.fieldWidth / 2 };
    this.players = input.teams.flatMap((team, s) => team.players.filter(p => input.availability.players.find(a => a.playerId === p.id)!.eligible).map(p => ({
      ...p, ratings: { ...p.ratings }, side: s as Side, x: this.ball.x, y: this.ball.y,
      roles: calculateRoleRatings(p.ratings), rank: 0, total: 0, energy: 1, stint: 0, available: true, on: false, penaltyUntil: null
    })));
    for (const p of this.players) {
      this.byId.set(p.id, p);
      this.thermal.set(p.id, thermalMultipliers(this.weather,p.id));
    }
    for (const side of [0,1]) this.players.filter(p => p.side === side)
      .sort((a,b) => b.roles.overallRating - a.roles.overallRating)
      .forEach((p,i) => { p.rank = i + 1; });
  }

  private emit(type: string, fields: Partial<MatchEvent> = {}): MatchEvent {
    const event: MatchEvent = { ...fields, id: this.events.length + 1, type, quarter: this.quarter,
      playingSeconds: this.playing, elapsedSeconds: this.elapsed };
    this.events.push(event);
    return event;
  }
  private on(side: Side): Player[] { return this.players.filter(p => p.side === side && p.on); }
  private tactic(side: Side, key: keyof MatchInput['teams'][0]['coach']['tactics']): number {
    return this.effectiveTactics[side][key];
  }
  private dir(side: Side): number { return side === 0 ? 1 : -1; }
  private progress(side: Side): number {
    return side === 0 ? this.ball.x : this.config.fieldLength - this.ball.x;
  }
  private skill(p: Player, keys: AttributeKey[]): number {
    const raw = keys.reduce((n, k) => n + p.ratings[k], 0) / keys.length;
    return raw * (0.64 + 0.36 * p.energy);
  }
  private distance(p: { x: number; y: number }, q = this.ball): number {
    return Math.hypot(p.x - q.x, p.y - q.y);
  }
  private pick(list: Player[], keys: AttributeKey[], at = this.ball): Player {
    if (!list.length) throw new Error('No eligible participant');
    const settled = list.filter(p => !this.exchanges.has(p.id));
    const chosen = weightedChoice(this.rng, (settled.length ? settled : list).map(p => ({ value: p,
      weight: Math.exp((this.skill(p, keys) - 10) / 4) / (1 + this.distance(p, at) / 9) ** 2 })));
    this.exchanges.delete(chosen.id);
    return chosen;
  }
  private executionProbability(probability: number, side: Side, category: string, opposing = false): number {
    if (!this.settings.enabled.includes('confidence') && !this.settings.enabled.includes('home-support')) return probability;
    return psychologicalProbability(probability, this.settings, side, opposing);
  }
  private recordWeather(category: WeatherAction, side: Side, baseline: number, adjusted: number, roll: number): void {
    if(!this.weatherTelemetry)return;
    const row=this.weatherTelemetry.probabilities[category]??=[counter(),counter()];
    recordProbability(row[side],baseline,adjusted,roll);
  }
  private executionRoll(probability: number, side: Side, category: string, opposing = false, physical?: {side:Side;category:WeatherAction}): number {
    const physicalProbability=physical?weatherProbability(probability,this.weather,physical.side,this.quarter,physical.category):probability;
    const adjusted = this.executionProbability(physicalProbability, side, category, opposing);
    const roll = this.rng.next();
    if(physical)this.recordWeather(physical.category,physical.side,probability,physicalProbability,roll);
    if (this.labTelemetry) {
      const row = this.labTelemetry.confidence[category] ??= [counter(), counter()];
      recordProbability(row[side], physicalProbability, adjusted, roll);
    }
    return roll < adjusted ? 1 : 0;
  }
  private chance(a: number, b: number, base = 0, side?: Side, category = 'unmodified', physical?: {side:Side;category:WeatherAction}): boolean {
    const probability = 1 / (1 + Math.exp(-((a - b) / 3.4 + base)));
    if (side !== undefined) return Boolean(this.executionRoll(probability, side, category, true, physical));
    const adjusted=physical?weatherProbability(probability,this.weather,physical.side,this.quarter,physical.category):probability;
    const roll=this.rng.next();
    if(physical)this.recordWeather(physical.category,physical.side,probability,adjusted,roll);
    return roll < adjusted;
  }
  private duration(base: number, side: Side): number {
    return Math.max(1, base * (1.3 - this.tactic(side, 'tempo') * 0.1) * (0.75 + this.rng.next() * 0.5));
  }
  private phaseMovement(seconds: number): void {
    const possessing = this.carrier?.side;
    for (const p of this.players.filter(p => p.on && p !== this.carrier)) {
      const r = p.roles;
      // Continuous ability-based supporting depth, recomputed every event; no position assignment.
      const bias = clamp((r.attackingRating - r.defensiveRating) / 3, -1, 1);
      const counter = this.playing - this.lastTurnoverAt < 20 ? this.tactic(p.side, 'transition_emphasis') - 3 : 0;
      const possessionOffset = possessing === p.side ? 9 + counter * 4 : -8;
      const posture = (this.tactic(p.side, 'defensive_posture') - 3) * 3;
      let tx = clamp(this.ball.x + this.dir(p.side) * (bias * 24 + possessionOffset + posture),
        5, this.config.fieldLength - 5);
      const width = 5 + this.tactic(p.side, 'width') * 5;
      let ty = clamp(this.ball.y + this.rng.normal(0, width), 2, this.config.fieldWidth - 2);
      if (this.exchanges.has(p.id)) { tx = this.config.fieldLength / 2; ty = 0; }
      const d = Math.hypot(tx - p.x, ty - p.y);
      const pace = (1.3 + p.ratings.speed / 7) * (0.6 + 0.4 * p.energy);
      const movement = Math.min(d, pace * seconds * this.movementMultiplier);
      if (d > 0) { p.x += (tx - p.x) * movement / d; p.y += (ty - p.y) * movement / d; }
    }
  }
  private tick(seconds: number, mode: 'playing' | 'stoppage' | 'interval'): void {
    let remaining = seconds;
    while (remaining > 1e-7) {
      const nextExpiry = mode === 'playing' ? Math.min(...this.players
        .filter(p => p.penaltyUntil !== null && p.penaltyUntil > this.playing + 1e-7)
        .map(p => p.penaltyUntil! - this.playing), remaining) : remaining;
      const step = Math.min(remaining, nextExpiry);
      this.emit('time', { side: this.carrier?.side, data: { seconds: step, mode } });
      for (const p of this.players) {
        if (mode === 'playing' && p.on) {
          const effort = 0.85 + this.tactic(p.side, 'pressure') * 0.07 +
            this.tactic(p.side, 'running_movement_emphasis') * 0.035 + this.tactic(p.side, 'physicality') * 0.02;
          const loss=step*this.config.fatiguePerSecond*effort*(1.5-p.ratings.stamina/25);
          const adjustedLoss=loss*this.thermal.get(p.id)!.fatigue;
          p.energy = clamp(p.energy-adjustedLoss,0.15,1);
          if(this.weatherTelemetry){
            this.weatherTelemetry.activePlayerSeconds[p.side]+=step;
            this.weatherTelemetry.energySeconds[p.side]+=step*p.energy;
            this.weatherTelemetry.extraRequestedFatigue[p.side]+=adjustedLoss-loss;
            if(p.energy===.15)this.weatherTelemetry.energyFloorSeconds[p.side]+=step;
          }
          p.total += step;
          p.stint += step;
        } else {
          const multiplier = mode === 'interval' ? 0.65 : p.on ? 0.18 : 1;
          p.energy = clamp(p.energy + step * this.config.benchRecoveryPerSecond *
            (0.6 + p.ratings.recovery / 20) * multiplier * this.thermal.get(p.id)!.recovery, 0.15, 1);
        }
      }
      this.elapsed += step;
      if (mode === 'playing') {
        this.playing += step;
        this.phaseMovement(step);
        for (const p of this.players) {
          if (p.penaltyUntil !== null && p.penaltyUntil <= this.playing + 1e-7) {
            p.penaltyUntil = null;
            if (p.available) {
              p.on = true; p.stint = 0; p.x = this.config.fieldLength / 2; p.y = 0;
            }
            this.emit('penalty_end', { side: p.side, playerId: p.id, data: { returns: p.available } });
          }
        }
        this.completeExchanges();
      }
      if (this.assessments.size) this.checkClearances();
      remaining -= step;
    }
  }
  private action(type: string, player: Player, seconds: number,
    fields: Partial<MatchEvent> = {}, credits: StatCredit[] = []): void {
    this.tick(seconds, 'playing');
    this.emit(type, { side: player.side, playerId: player.id, x: this.ball.x, y: this.ball.y,
      ...fields, credits: [...credits, ...(fields.credits ?? [])] });
  }
  private lineup(): void {
    for (const side of [0, 1] as const) {
      const remaining = this.players.filter(p => p.side === side);
      const selected: Player[] = [];
      // Initial coverage only; these roles are not retained as player positions.
      for (const role of ['defensiveRating', 'centralRating', 'attackingRating'] as const) {
        for (let n = 0; n < 5; n++) {
          remaining.sort((a, b) => b.roles[role] - a.roles[role]);
          selected.push(remaining.shift()!);
        }
      }
      selected.forEach((p, i) => {
        p.on = true;
        p.x = side === 0 ? this.config.fieldLength * (0.24 + Math.floor(i / 5) * 0.23)
          : this.config.fieldLength * (0.76 - Math.floor(i / 5) * 0.23);
        p.y = this.config.fieldWidth * ((i % 5 + 1) / 6);
      });
      this.emit('lineup', { side, data: { playerIds: selected.map(p => p.id) } });
    }
  }
  private value(p: Player): number {
    const r = p.roles;
    const attack = this.progress(p.side) / this.config.fieldLength;
    const relevant = r.defensiveRating * (1 - attack) + r.attackingRating * attack;
    return (relevant * 0.55 + r.centralRating * 0.45) * (0.45 + 0.55 * p.energy);
  }

  private recall(): void {
    const w = this.window;
    if (!w || w.recalled || this.score.winner !== null) return;
    const gap = this.score.scores[w.side] - this.score.scores[other(w.side)];
    if (gap > w.back) return;
    w.recalled = true;
    for (const [id, request] of this.exchanges) {
      const p = this.byId.get(id)!;
      if (p.side === w.side && (request.reason === 'rest' || p.rank <= 3)) this.exchanges.delete(id);
    }
    this.emit('rotation_recall', { side: w.side, data: { gap, back: w.back } });
  }

  private reviewSubstitutions(force = false): void {
    if (!force && this.playing - this.lastReview < this.config.substitutionReviewSeconds) return;
    this.lastReview = this.playing;
    for (const side of [0, 1] as const) {
      const active = this.on(side);
      const short = active.length < 15;
      const reserved = new Set([...this.exchanges.values()].map(x => x.inId));
      const bench = this.players.filter(p => p.side === side && !p.on && p.available &&
        p.penaltyUntil === null && !reserved.has(p.id));
      const candidates = active.filter(p => p !== this.carrier && !this.exchanges.has(p.id) &&
        !this.pending.some(q => q.playerId === p.id)).sort((a,b) => this.value(a) - this.value(b));
      const best = (a: Player, b: Player) => this.value(b) - this.value(a);
      let changes = 0;
      const send = (out: Player, incoming: Player, reason: Reason) => {
        bench.splice(bench.indexOf(incoming), 1);
        candidates.splice(candidates.indexOf(out), 1);
        this.exchanges.set(out.id, { inId: incoming.id, reason });
        changes++;
        this.emit('substitution_requested', { side, playerId: incoming.id, otherPlayerId: out.id,
          data: { gateX: this.config.fieldLength / 2, gateY: 0, reason } });
      };

      if (!force && this.quarter === 4) {
        const {id, lean} = this.profiles[side];
        const own = this.score.scores[side], against = this.score.scores[other(side)];
        const places = allowance(own, against, this.score.bonuses[other(side)].length,
          active.some(p => p.rank <= 3 && p.energy < .65), lean, short);
        const fresh = bench.filter(p => !p.total && p.energy >= .82).sort(best);
        if (!this.window && places && fresh.length) {
          this.window = { side, back: recallMargin(lean), recalled: false, debuts: new Set(), rested: new Set() };
          this.emit('rotation_open', { side, data: { coachId: id, lean, own, against, places, back: this.window.back } });
        }
        const w = this.window;
        if (w?.side === side && !w.recalled && places) {
          const pending = [...this.exchanges.values()].filter(x => x.reason === 'rest').length;
          const exits = candidates.filter(p => p.stint >= 90 && !w.debuts.has(p.id)).sort((a,b) =>
            Number(b.energy < .46) - Number(a.energy < .46) ||
            Number(b.rank <= 3) - Number(a.rank <= 3) || b.total - a.total);
          const n = Math.min(2, places - w.debuts.size - pending, fresh.length, exits.length);
          for (let i = 0; i < n; i++) send(exits[i], fresh[i], 'rest');
          if (bench.some(p => p.rank > 3 && p.energy >= .82)) {
            const protect = bench.filter(p => p.rank <= 3 && w.rested.has(p.id))
              .sort((a,b) => a.energy - b.energy).slice(0, places);
            for (const p of protect) bench.splice(bench.indexOf(p), 1);
          }
        } else if (w?.side === side && w.recalled) {
          const stars = bench.filter(p => p.rank <= 3 && p.energy >= .82).sort((a,b) => a.rank - b.rank);
          const exits = candidates.filter(p => p.stint >= 90 && p.rank > 3).sort((a,b) =>
            Number(w.debuts.has(b.id)) - Number(w.debuts.has(a.id)) || this.value(a) - this.value(b));
          for (const out of exits) {
            if (!stars.length || changes >= 3) break;
            if (this.value(stars[0]) > this.value(out)) send(out, stars.shift()!, 'recall');
          }
        }
      }

      if (!force) {
        const tired = candidates.filter(p => p.energy <= .57 && p.stint >= 90).sort((a,b) => a.energy - b.energy);
        const ready = bench.filter(p => p.energy >= .82).sort(best);
        for (const out of tired) {
          if (!ready.length || changes >= 3) break;
          if (this.value(ready[0]) >= this.value(out)) send(out, ready.shift()!, 'fatigue');
        }
      }
      bench.sort(best);
      while (bench.length && candidates.length && changes < 3) {
        const incoming = bench[0], out = candidates[0];
        const inTransit = active.filter(p => this.exchanges.has(p.id)).length;
        const gain = force ? .1 : requiredGain(out.stint, inTransit);
        if (incoming.energy < .82 || out.stint < 90 || this.value(incoming) < this.value(out) + gain) break;
        if (!force) send(out, incoming, 'rotation');
        else {
          candidates.shift();
          bench.shift();
          this.exchange(out, incoming, 'interval');
          changes++;
        }
      }
    }
  }

  private exchange(out: Player, incoming: Player, reason: Reason | 'interval' | 'injury' | 'assessment'): void {
    const medical = reason === 'injury' || reason === 'assessment';
    const gate = !medical && reason !== 'interval';
    if (incoming.on || !incoming.available || incoming.penaltyUntil !== null || incoming.side !== out.side)
      throw new Error('Illegal substitution');
    if (this.window?.side === out.side && out.rank <= 3 && !this.window.recalled) this.window.rested.add(out.id);
    // Reserve the slot at entry. Another review can occur at this same
    // timestamp, before the first active tick credits participation.
    if (!incoming.total && this.window?.side === incoming.side) this.window.debuts.add(incoming.id);
    out.on = false;
    incoming.on = true;
    incoming.stint = 0;
    incoming.x = this.config.fieldLength / 2;
    incoming.y = 0;
    this.exchanges.delete(out.id);
    this.emit('substitution', { side: incoming.side, playerId: incoming.id,
      // The injury event already removes a confirmed injury from the statistics ledger.
      otherPlayerId: reason === 'injury' ? undefined : out.id,
      data: { authorized: true, incomingEnergy: incoming.energy, outgoingEnergy: out.energy, reason,
        ...(medical ? { removedId: out.id } : {}),
        ...(gate ? { outgoingAtGate: true } : { duringIntervalOrInjuryStoppage: true }) },
      credits: [{ playerId: incoming.id, stat: 'entries' }] });
  }

  private completeExchanges(): void {
    for (const [outId, {inId, reason}] of this.exchanges) {
      const outgoing = this.byId.get(outId)!;
      const incoming = this.byId.get(inId)!;
      if (!outgoing.on || !outgoing.available || !incoming.available || incoming.on ||
          incoming.penaltyUntil !== null || this.pending.some(q => q.playerId === outId)) {
        this.exchanges.delete(outId);
        continue;
      }
      if (outgoing === this.carrier || this.distance(outgoing, { x: this.config.fieldLength / 2, y: 0 }) > 1) continue;
      this.exchange(outgoing, incoming, reason);
    }
  }
  private startPenalties(): void {
    // Advantage may persist through neutral contests; its delayed penalties
    // cannot start until the advantage has ended or a point score stands.
    if (this.advantage) return;
    const waiting: Penalty[] = [];
    for (const penalty of this.pending) {
      const p = this.players.find(x => x.id === penalty.playerId)!;
      if (this.on(p.side).length <= this.config.minimumPlayers || !p.on) { waiting.push(penalty); continue; }
      this.exchanges.delete(p.id);
      p.on = false; p.penaltyUntil = this.playing + penalty.duration;
      this.emit('penalty_start', { side: p.side, playerId: p.id,
        data: { durationSeconds: penalty.duration, expiresAtPlayingSeconds: p.penaltyUntil },
        credits: [{ playerId: penalty.offenderId ?? p.id, stat: 'penalties' }] });
    }
    this.pending = waiting;
  }
  private ballUp(center = false): void {
    this.carrier = null; this.freeMovement = false; this.noDirectScore = false;
    if (center) this.ball = { x: this.config.fieldLength / 2, y: this.config.fieldWidth / 2 };
    this.tick(center ? 22 : 9, 'stoppage');
    this.startPenalties();
    this.reviewSubstitutions();
    const a = this.pick(this.on(0), ['verticalLeap', 'strength', 'contestedPossession']);
    const b = this.pick(this.on(1), ['verticalLeap', 'strength', 'contestedPossession']);
    const winner = this.chance(this.skill(a, ['verticalLeap', 'strength', 'contestedPossession']),
      this.skill(b, ['verticalLeap', 'strength', 'contestedPossession']), 0, a.side, 'ball-up') ? a : b;
    this.action('ball_up', winner, 3, { otherPlayerId: winner === a ? b.id : a.id,
      data: { center }, credits: [{ playerId: winner.id, stat: 'ballUpsWon' }] });
    if (this.advantage && winner.side !== this.advantage.side) { this.enforceAdvantage(); return; }
    this.carrier = winner;
    winner.x = this.ball.x; winner.y = this.ball.y;
  }
  private possession(p: Player, protectedCatch = false): void {
    if (this.advantage && p.side !== this.advantage.side) { this.enforceAdvantage(); return; }
    if (this.carrier && this.carrier.side !== p.side) this.lastTurnoverAt = this.playing;
    this.carrier = p; this.freeMovement = protectedCatch;
    this.exchanges.delete(p.id);
    p.x = this.ball.x; p.y = this.ball.y;
  }
  private looseBall(): void {
    const a = this.pick(this.on(0), ['groundBallSkill', 'contestedPossession', 'anticipation']);
    const b = this.pick(this.on(1), ['groundBallSkill', 'contestedPossession', 'anticipation']);
    const winner = this.chance(this.skill(a, ['groundBallSkill', 'contestedPossession']),
      this.skill(b, ['groundBallSkill', 'contestedPossession']), 0, a.side, 'ground-recovery') ? a : b;
    const previous = this.carrier;
    this.action('ground_recovery', winner, 3, { otherPlayerId: winner === a ? b.id : a.id,
      credits: [{ playerId: winner.id, stat: 'recoveries' },
        ...(previous && previous.side !== winner.side ? [{ playerId: previous.id, stat: 'turnovers' }] : [])] });
    this.noDirectScore = false;
    this.possession(winner);
  }
  // Sample both participants at contact, before another possession, restart,
  // ordinary review or second of playing time. Use one draw per participant.
  private contactInjuries(a: Player, b: Player): void {
    const cases: [Player, 'injury' | 'assessment'][] = [];
    for (const p of [a,b]) {
      if (!p.on) continue;
      const risk = this.config.injuryChancePerContest * (1.5 - p.ratings.durability / 25) * (1.4 - p.energy * 0.4);
      const roll = this.rng.next();
      if (roll < risk) cases.push([p, 'injury']);
      else if (roll < risk + (1 - risk) * (this.input.knocks?.chancePerHealthyContest ?? 0))
        cases.push([p, 'assessment']);
    }
    for (const [p, reason] of cases) this.removeHurt(p, reason);
    if (cases.length) this.tick(20, 'stoppage');
  }

  private removeHurt(p: Player, reason: 'injury' | 'assessment'): void {
    if (!p.on || !p.available) throw new Error('Invalid medical exit');
    p.available = false;
    p.on = false;
    this.exchanges.delete(p.id);
    if (this.carrier === p) this.carrier = null;
    if (reason === 'injury') {
      this.emit('injury', { side: p.side, playerId: p.id,
        data: { availability: 'out_for_this_match', persistsAfterMatch: true },
        credits: [{ playerId: p.id, stat: 'injuries' }] });
    } else {
      const delay = this.input.knocks?.clearedAfterSeconds ?? null;
      this.assessments.set(p.id, delay === null ? null : this.elapsed + delay);
      this.emit('assessment_start', { side: p.side, playerId: p.id, data: { persistsAfterMatch: false } });
    }

    // Injury priority supersedes a pending gate reservation, entry energy,
    // the 90-second floor, the coaching plan and the normal review budget.
    const bench = this.players.filter(x => x.side === p.side && x.available && !x.on && x.penaltyUntil === null);
    const incoming = bench.sort((x,y) => this.value(y) - this.value(x))[0];
    if (!incoming) throw new Error('Insufficient eligible players after injury; commissioner disposition required, no result or forced winner recorded');
    for (const [id, request] of this.exchanges) if (request.inId === incoming.id) this.exchanges.delete(id);
    this.exchange(p, incoming, reason);
    // The team still owes any delayed short-handed time. The substitute
    // serves at the ordinary restart. The infraction stays with the offender.
    for (const penalty of this.pending) if (penalty.playerId === p.id) {
      penalty.offenderId ??= p.id;
      penalty.playerId = incoming.id;
    }
  }

  private checkClearances(): void {
    for (const [id, due] of this.assessments) {
      if (due === null || this.elapsed < due) continue;
      this.assessments.delete(id);
      const p = this.byId.get(id)!;
      p.available = true;
      this.emit('assessment_cleared', { side: p.side, playerId: id });
    }
  }
  private foul(offender: Player, victim: Player, scoreAllowed: boolean): void {
    const baseline = 0.09;
    const adjusted = this.settings.enabled.includes('frustration') ? seriousFoulProbability(baseline,
      this.settings.streaks[offender.side], offender.ratings.discipline, this.settings.frustrationScale) : baseline;
    const roll = this.rng.next();
    const serious = roll < adjusted;
    if (this.labTelemetry) recordProbability(this.labTelemetry.severity[offender.side], baseline, adjusted, roll);
    const duration = serious ? this.config.seriousPenaltySeconds : this.config.standardPenaltySeconds;
    const shortHanded = serious || this.rng.next() < 0.13;
    if (shortHanded && !this.pending.some(p => p.playerId === offender.id)) {
      this.pending.push({ side: offender.side, playerId: offender.id, duration });
    }
    this.action('foul', offender, 1, { otherPlayerId: victim.id,
      data: { serious, shortHanded, durationSeconds: shortHanded ? duration : 0, scoreAllowed: serious || scoreAllowed },
      credits: [{ playerId: offender.id, stat: 'fouls' }, { playerId: victim.id, stat: 'freeKicksWon' }] });
    if (!this.advantage && this.carrier === victim && this.progress(victim.side) > this.config.fieldLength * 0.45 && this.rng.next() < 0.6) {
      this.advantage = { side: victim.side, playerId: victim.id, ...this.ball, scoreAllowed: serious || scoreAllowed };
      this.emit('advantage', { side: victim.side, playerId: victim.id });
      return;
    }
    this.freeKick(victim, serious || scoreAllowed);
  }
  private freeKick(player: Player, scoreAllowed: boolean): void {
    this.tick(9, 'stoppage');
    // Assessed penalties start at the next ball-up, not at this free kick.
    this.carrier = player; this.freeMovement = true; this.noDirectScore = !scoreAllowed;
    player.x = this.ball.x; player.y = this.ball.y;
    this.emit('free_kick', { side: player.side, playerId: player.id, ...this.ball, data: { scoreAllowed } });
  }
  private enforceAdvantage(): void {
    const advantage = this.advantage!;
    this.advantage = null;
    this.ball = { x: advantage.x, y: advantage.y };
    const taker = this.players.find(p => p.id === advantage.playerId && p.on) ??
      this.pick(this.on(advantage.side), ['kickingAccuracy', 'decisionMaking']);
    this.emit('advantage_recalled', { side: advantage.side, playerId: taker.id });
    this.freeKick(taker, advantage.scoreAllowed);
  }
  private scored(p: Player, kind: ScoringKind, deflected = false): void {
    const resolution = resolveScore(this.score, p.side, p.id, kind, this.events.length + 1);
    this.score = resolution.state;
    const category = kind === 'central_air' ? 'centralAirScores' : kind === 'central_bounce'
      ? 'centralBounceScores' : kind === 'outer_air' ? 'outerAirScores' : kind === 'outer_deflection'
        ? 'outerDeflectedScores' : 'bonusesEarned';
    this.emit('score', { side: p.side, playerId: p.id, ...this.ball,
      data: { kind, deflected, nominalPoints: resolution.nominalPoints,
        awardedPoints: resolution.awardedPoints, pointsCapped: resolution.pointsCapped,
        bonusesConverted: resolution.bonusesConverted, bonusesLost: resolution.bonusesLost,
        scores: [...this.score.scores], winning: resolution.winning,
        bonusCredits: resolution.credits.filter(c => c.source === 'bonus') },
      credits: [{ playerId: p.id, stat: category },
        ...resolution.credits.map(c => ({ playerId: c.playerId, stat: 'points', amount: c.points })),
        ...resolution.credits.filter(c => c.source === 'bonus').map(c => ({ playerId: c.playerId, stat: 'bonusesConverted' }))] });
    this.recall();
    if (kind === 'bonus') { this.ballUp(true); return; }
    const delayed = this.advantage;
    this.advantage = null;
    if (this.score.winner !== null) { this.finishQuarter(); return; }
    if (Math.max(...this.score.scores) >= this.quarter * 25 && this.quarter < 4) {
      const halftime=this.quarter===2&&this.input.halftime!==undefined;
      const beforeInterval=halftime?([0,1] as const).map(side=>this.on(side).map(p=>({id:p.id,energy:p.energy,stint:p.stint}))):[];
      this.finishQuarter();
      const prefixEnd=this.events.length;
      this.tick(this.config.intervalSeconds[this.quarter - 1], 'interval');
      this.exchanges.clear();
      this.quarter++;
      this.quarterStart = { playing: this.playing, elapsed: this.elapsed, scores: [...this.score.scores] };
      const reviewStart=this.events.length;
      this.reviewSubstitutions(true);
      if(halftime)this.applyHalftime(prefixEnd,beforeInterval as [BeforeIntervalPlayer[],BeforeIntervalPlayer[]],reviewStart);
    }
    if (delayed && this.rng.next() < 0.65) {
      // Optional restart after scoring during advantage. No kick-back can score.
      this.carrier = null; this.ball = { x: this.config.fieldLength / 2, y: this.config.fieldWidth / 2 };
      this.tick(22, 'stoppage'); this.startPenalties(); this.reviewSubstitutions();
      const kicker = this.pick(this.on(other(p.side)), ['kickingPower', 'kickingAccuracy']);
      this.action('kick_back', kicker, 6, { data: { scoringPermitted: false, receivingSide: p.side } });
      this.ball.x += this.dir(other(p.side)) * 25;
      this.carrier = this.pick(this.on(p.side), ['aerialMarking', 'anticipation']);
      this.carrier.x = this.ball.x; this.carrier.y = this.ball.y;
      this.freeMovement = true; this.noDirectScore = false;
    } else this.ballUp(true);
  }
  private applyHalftime(prefixEnd:number,beforeInterval:[BeforeIntervalPlayer[],BeforeIntervalPlayer[]],reviewStart:number):void {
    const totals=publicTotals(this.events.slice(0,prefixEnd));
    this.halftimeDecisions=([0,1] as const).map(side=>decideHalftime({side,scores:[...this.score.scores],root:{...this.input.teams[side].coach.tactics},
      ownOnField:this.on(side).map(p=>({id:p.id,energy:p.energy,ratings:{...p.ratings}})),ownBeforeInterval:beforeInterval[side],publicTotals:totals,
      personnelReview:this.events.slice(reviewStart).filter(e=>e.side===side)},this.input.halftime!.sides[side]));
    this.effectiveTactics=this.halftimeDecisions.map(d=>({...d.effectiveTactics}));
    for(const decision of this.halftimeDecisions)this.emit('halftime_decision',{side:decision.side,data:{...decision}});
  }
  private finishQuarter(): void {
    const row: QuarterResult = { quarter: this.quarter, cumulative: [...this.score.scores],
      points: [this.score.scores[0] - this.quarterStart.scores[0], this.score.scores[1] - this.quarterStart.scores[1]],
      playingSeconds: this.playing - this.quarterStart.playing,
      elapsedSeconds: this.elapsed - this.quarterStart.elapsed };
    this.quarters.push(row);
    this.emit('quarter_end', { data: { ...row } });
  }
  private shot(p: Player): void {
    const distance = this.config.fieldLength - this.progress(p.side);
    const goalY = this.config.fieldWidth * (p.side === 0 ? 0.36 : 0.64);
    const anglePenalty = Math.abs(this.ball.y - goalY) / this.config.fieldWidth;
    const protectedKick = this.freeMovement;
    const defender = this.pick(this.on(other(p.side)), ['defensiveSpoiling', 'anticipation']);
    const power = this.skill(p, ['kickingPower']);
    const accuracy = this.skill(p, protectedKick ? ['kickingAccuracy', 'composure', 'oppositeSideSkill']
      : ['kickingOnRun', 'composure', 'oppositeSideSkill']);
    this.action('shot', p, this.duration(protectedKick ? 11 : 5, p.side), {
      otherPlayerId: defender.id, data: { distance, protectedKick,
        transition: this.playing - this.lastTurnoverAt < 20 },
      credits: [{ playerId: p.id, stat: 'shots' }, { playerId: p.id, stat: 'kicks' }] });
    this.freeMovement = false;
    const blocked = this.distance(defender) < 18 && this.rng.next() <
      clamp(0.07 + (this.skill(defender, ['defensiveSpoiling', 'verticalLeap']) - power) * 0.012, 0.02, 0.25);
    if (blocked) {
      const deflectThrough = this.rng.next() < 0.24;
      this.emit('shot_deflection', { side: defender.side, playerId: defender.id, otherPlayerId: p.id,
        data: { control: false, groundContact: !deflectThrough },
        credits: [{ playerId: defender.id, stat: 'spoils' }] });
      if (deflectThrough) {
        // Rule 9.2.1: untouched ground + no control -> four central, two outer.
        this.scored(p, this.rng.next() < 0.7 ? 'central_air' : 'outer_deflection', true); return;
      }
      this.looseBall(); return;
    }
    const baseReaches=clamp(0.95-Math.max(0,distance-(20+power*2))*.02,.2,.98);
    const reaches=clamp(0.95-Math.max(0,distance-(20+power*2)*weatherRange(this.weather,p.side,this.quarter))*.02,.2,.98);
    const reachRoll=this.rng.next();this.recordWeather('shot-reach',p.side,baseReaches,reaches,reachRoll);
    if (reachRoll > reaches) { this.looseBall(); return; }
    const central = clamp(0.48 + (accuracy - 11) * 0.035 - distance * 0.003 - anglePenalty * 0.3,
      0.12, 0.78);
    const outer = 0.27;
    const bounce = this.rng.next() < clamp(0.11 + distance * 0.003 - power * 0.004, 0.05, 0.45);
    const weatherCentral=weatherProbability(central,this.weather,p.side,this.quarter,'shot-central');
    const adjustedCentral = this.executionProbability(weatherCentral, p.side, 'shot-central');
    const roll = this.rng.next();
    this.recordWeather('shot-central',p.side,central,weatherCentral,roll);
    if (this.labTelemetry) {
      const row = this.labTelemetry.confidence['shot-central'] ??= [counter(), counter()];
      recordProbability(row[p.side], weatherCentral, adjustedCentral, roll);
    }
    if (roll < adjustedCentral) this.scored(p, bounce ? 'central_bounce' : 'central_air');
    else if (roll < adjustedCentral + outer) this.scored(p, bounce ? 'bonus' : 'outer_air');
    else this.ballIn(other(p.side), true);
  }
  private ballIn(side: Side, endLine = false): void {
    if (this.advantage) { this.enforceAdvantage(); return; }
    this.tick(9, 'stoppage');
    const taker = this.pick(this.on(side), ['awareness']);
    this.emit('ball_in', { side, playerId: taker.id, ...this.ball,
      data: { method: 'backward_overhead_throw', minimumFeet: 6, freeMovement: false, endLine } });
    this.ball.x = clamp(this.ball.x - this.dir(other(side)) * 6, 3, this.config.fieldLength - 3);
    this.ball.y = clamp(this.ball.y, 4, this.config.fieldWidth - 4);
    // The awarded team administers the throw; either team can win the live contest.
    this.carrier = null; this.freeMovement = false; this.looseBall();
  }
  private pass(p: Player, kick: boolean): void {
    const risk = this.tactic(p.side, 'ball_risk');
    const aerial = this.tactic(p.side, 'aerial_emphasis');
    const counter = this.playing - this.lastTurnoverAt < 20 ? (this.tactic(p.side, 'transition_emphasis') - 3) * 3 : 0;
    const advance = kick ? 16 + this.skill(p, ['kickingPower']) * 1.4 + (risk - 3) * 3 + counter
      : 6 + this.rng.next() * 10;
    const target = {
      x: clamp(this.ball.x + this.dir(p.side) * advance * (kick?weatherRange(this.weather,p.side,this.quarter):1), 3, this.config.fieldLength - 3),
      y: clamp(this.ball.y + this.rng.normal(0, 3 + this.tactic(p.side, 'width') * 2.5) +
        (kick?weatherWind(this.weather,p.side,this.quarter).cross*WEATHER_CANDIDATE.crosswindDriftMetresPerKmh:0), 2, this.config.fieldWidth - 2)
    };
    const receiver = this.pick(this.on(p.side).filter(q => q !== p),
      kick ? ['aerialMarking', 'anticipation'] : ['awareness', 'groundBallSkill'], target);
    const defender = this.pick(this.on(other(p.side)), ['anticipation', 'defensiveSpoiling'], target);
    const skill = this.skill(p, kick ? ['kickingAccuracy', 'decisionMaking', 'oppositeSideSkill']
      : ['handPassing', 'decisionMaking']);
    const defense = this.skill(defender, ['anticipation', 'defensiveSpoiling']);
    const accurate = this.chance(skill, defense, (kick ? 0.9 : 1.8) - (risk - 3) * 0.17, p.side, 'disposal',{side:p.side,category:kick?'kick':'hand'});
    this.action(kick ? 'kick' : 'hand_punch', p, this.duration(kick ? 7 : 4, p.side), {
      otherPlayerId: receiver.id, data: { targetX: target.x, targetY: target.y, aerial: kick && aerial >= 3 },
      credits: [{ playerId: p.id, stat: kick ? 'kicks' : 'handPunches' }] });
    this.freeMovement = false;
    this.ball = target;
    this.noDirectScore = false; // another participant touches every resolved pass below
    if (!accurate && this.rng.next() < 0.12) { this.ballIn(other(p.side)); return; }
    const caught = kick && accurate && this.chance(this.skill(receiver, ['aerialMarking', 'verticalLeap', 'anticipation']),
      this.skill(defender, ['defensiveSpoiling', 'verticalLeap']), 0.6 + (aerial - 3) * 0.08,undefined,'unmodified',{side:p.side,category:'catch'});
    if (caught) {
      this.emit('catch', { side: p.side, playerId: receiver.id, otherPlayerId: defender.id, ...this.ball,
        data: { freeMovement: true }, credits: [{ playerId: receiver.id, stat: 'catches' },
          { playerId: p.id, stat: 'completedPasses' }] });
      this.possession(receiver, true);
    } else if (accurate && !kick) {
      this.emit('receive', { side: p.side, playerId: receiver.id, ...this.ball,
        credits: [{ playerId: p.id, stat: 'completedPasses' }] });
      this.possession(receiver);
    } else if (!accurate && this.rng.next() < 0.55) {
      this.emit(kick ? 'intercept_catch' : 'interception', { side: defender.side, playerId: defender.id,
        otherPlayerId: p.id, ...this.ball, data: { freeMovement: kick },
        credits: [{ playerId: defender.id, stat: 'interceptions' }, { playerId: p.id, stat: 'turnovers' },
          ...(kick ? [{ playerId: defender.id, stat: 'catches' }] : [])] });
      this.possession(defender, kick);
    } else {
      if (kick) this.emit('aerial_spoil', { side: defender.side, playerId: defender.id,
        otherPlayerId: receiver.id, ...this.ball, credits: [{ playerId: defender.id, stat: 'spoils' }] });
      this.looseBall();
    }
  }
  private carry(p: Player): void {
    // Running explicitly relinquishes the protected movement granted by a clean kick catch.
    this.freeMovement = false;
    const defender = this.pick(this.on(other(p.side)), ['tackling', 'acceleration', 'anticipation']);
    const seconds = this.duration(5, p.side);
    this.action('carry', p, seconds, { data: { protectedMovementEnded: true },
      credits: [{ playerId: p.id, stat: 'carries' }] });
    const pressure = this.tactic(defender.side, 'pressure');
    const challenge = this.tactic(defender.side, 'defensive_aggression');
    const contact = this.rng.next() < clamp(0.25 + pressure * 0.055 + challenge * 0.025 +
      (this.tactic(defender.side, 'physicality') - 3) * 0.015 -
      this.distance(defender) * 0.007, 0.08, 0.8);
    if (contact) {
      if (this.labTelemetry) this.labTelemetry.contacts[defender.side]++;
      const foulRisk = 0.025 + Math.max(0, challenge - 3) * 0.013 +
        Math.max(0, 12 - defender.ratings.discipline) * 0.006;
      if (this.rng.next() < foulRisk) { this.foul(defender, p, this.progress(p.side) > this.config.fieldLength - 35); return; }
      const tackled = this.chance(this.skill(defender, ['tackling', 'strength', 'acceleration']),
        this.skill(p, ['evasion', 'agility', 'ballCarrying', 'strength']), 0.25);
      if (tackled) {
        const dislodged = this.rng.next() < 0.22;
        this.emit(dislodged ? 'tackle_dislodged' : 'tackle_complete', { side: defender.side,
          playerId: defender.id, otherPlayerId: p.id, ...this.ball,
          credits: [{ playerId: defender.id, stat: 'tackles' }, { playerId: p.id, stat: 'timesTackled' }] });
        this.contactInjuries(p, defender);
        if (dislodged) this.looseBall(); else this.ballUp();
        return;
      }
      this.emit('evasion', { side: p.side, playerId: p.id, otherPlayerId: defender.id,
        credits: [{ playerId: p.id, stat: 'evasions' }] });
    }
    const distance = (1.2 + this.skill(p, ['speed', 'acceleration']) / 8) * seconds * this.movementMultiplier;
    const through = this.progress(p.side) + distance >= this.config.fieldLength;
    this.ball.x = clamp(this.ball.x + this.dir(p.side) * distance, 1, this.config.fieldLength - 1);
    p.x = this.ball.x; p.y = this.ball.y;
    this.emit('bounce', { side: p.side, playerId: p.id, credits: [{ playerId: p.id, stat: 'bounces' }] });
    if (through && !this.noDirectScore) {
      const goalY = this.config.fieldWidth * (p.side === 0 ? 0.36 : 0.64);
      const lateral = Math.abs(this.ball.y - goalY);
      if (lateral <= 6) { this.scored(p, 'central_bounce'); return; }
      if (lateral <= 12) { this.scored(p, 'bonus'); return; }
      this.ballIn(other(p.side), true); return;
    }
    if (this.rng.next() < Math.max(0.005, 0.06 - this.skill(p, ['ballCarrying', 'agility']) * 0.003)) this.looseBall();
  }
  run(): LabMatchResult {
    this.emit('match_start', { data: { engineVersion: MATCH_ENGINE_VERSION, seed: this.input.seed, coachProfiles: this.profiles } });
    this.lineup(); this.ballUp(true);
    while (this.score.winner === null) {
      if (this.events.length > this.config.maxEvents || this.playing > this.config.maxPlayingSeconds) {
        throw new Error(`Competitive ${this.input.id} exceeded safety limit; no result or forced winner recorded`);
      }
      this.reviewSubstitutions();
      if (!this.carrier || !this.carrier.on) { this.ballUp(); continue; }
      const p = this.carrier;
      const distance = this.config.fieldLength - this.progress(p.side);
      const decision = this.skill(p, ['decisionMaking', 'awareness']);
      const wantsShot = !this.noDirectScore && distance < 25 + this.skill(p, ['kickingPower']) * 2.4 &&
        this.rng.next() < clamp(0.7 - distance * 0.007 + (this.tactic(p.side, 'ball_risk') - 3) * 0.04 +
          (this.score.scores[p.side] >= 95 ? 0.14 : 0) + (decision - 11) * 0.01, 0.1, 0.92);
      if (wantsShot) { this.shot(p); continue; }
      const kickWeight = 2.5 + this.tactic(p.side, 'aerial_emphasis') * 0.65 +
        this.tactic(p.side, 'transition_emphasis') * 0.25;
      const choice = weightedChoice(this.rng, [
        { value: 'kick', weight: kickWeight },
        { value: 'hand', weight: 3 + (6 - this.tactic(p.side, 'ball_risk')) * 0.35 },
        { value: 'carry', weight: 1.5 + this.tactic(p.side, 'running_movement_emphasis') * 0.65 +
          (this.tactic(p.side, 'physicality') - 3) * 0.12 * (p.ratings.strength - p.ratings.evasion) }
      ]);
      if (choice === 'carry') this.carry(p); else this.pass(p, choice === 'kick');
    }
    this.emit('match_end', { side: this.score.winner, data: { scores: [...this.score.scores],
      pendingBonuses: this.score.bonuses.map(b => b.length),
      finalCondition: this.players.map(p => ({ playerId: p.id, energy: p.energy, available: p.available })) } });
    const stats = projectStatistics(this.input, this.events);
    if(this.weatherTelemetry)this.weatherTelemetry.finalMeanEnergy=[0,1].map(side=>{
      const players=this.players.filter(p=>p.side===side);return players.reduce((s,p)=>s+p.energy,0)/players.length;
    }) as [number,number];
    return { engineVersion: MATCH_ENGINE_VERSION, status: 'complete', id: this.input.id, seed: this.input.seed,
      input: JSON.parse(JSON.stringify(this.input)) as MatchInput, config: this.config,
      winner: this.score.winner, scores: [...this.score.scores], playingSeconds: this.playing,
      elapsedSeconds: this.elapsed, quarters: this.quarters, events: this.events, ...stats,
      ...(this.labTelemetry ? { labTelemetry: this.labTelemetry } : {}),
      ...(this.weatherTelemetry ? {weatherTelemetry:this.weatherTelemetry}: {}),
      ...(this.input.halftime?{halftimeTelemetry:{version:'restored-halftime-policy-v2-boundary-canonical',decisions:this.halftimeDecisions}}:{}) };
  }
}
