// Offline version router. An unknown source always goes to the existing rejecting dispatcher.
import {simulateVersioned as legacy, engineVersionFor as oldVersion} from '../v2/dispatch.ts';
import {LAB_ENGINE_VERSION, simulateLabMatch} from '../../../../experiments/v2.1/engine.ts';
import type {LabMatchInput} from '../../../../experiments/v2.1/engine.ts';
import type {MatchInput, MatchResult} from '../simulation/match/types.ts';
import type {CompetitiveMatchInput} from '../simulation/competitive/availability.ts';
import {RC_SOURCE} from './identity.ts';
export {RC_SOURCE};
export function engineVersionFor(input: MatchInput) {
  return input.provenance?.engineSourceSHA256 === RC_SOURCE ? LAB_ENGINE_VERSION : oldVersion(input);
}
export function simulateVersioned(input: CompetitiveMatchInput): MatchResult {
  if (input.provenance?.engineSourceSHA256 !== RC_SOURCE) return legacy(input);
  const p=input as LabMatchInput;
  if (!p.lab || !p.weather || !p.halftime || p.halftime.sides.length!==2 || p.halftime.sides.some(s=>s!=='policy'))
    throw new Error('Complete match modifiers required');
  if ('knocks' in p || 'config' in p) throw new Error('Research overrides forbidden on the candidate match route');
  return simulateLabMatch(p);
}
