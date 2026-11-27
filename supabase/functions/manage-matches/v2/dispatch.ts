import {simulateLabMatch,LAB_ENGINE_VERSION} from './engine.ts';
import type {LabMatchInput} from './engine.ts';
import {simulateCompetitiveMatch,COMPETITIVE_SOURCE_SHA256,COMPETITIVE_ENGINE_VERSION} from '../simulation/competitive/index.ts';
import type {CompetitiveMatchInput} from '../simulation/competitive/index.ts';
import type {MatchInput,MatchResult} from '../simulation/match/types.ts';
export const V2_SOURCE='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7';
export function engineVersionFor(input:MatchInput){const source=input.provenance?.engineSourceSHA256;if(source===V2_SOURCE)return LAB_ENGINE_VERSION;if(source===COMPETITIVE_SOURCE_SHA256)return COMPETITIVE_ENGINE_VERSION;throw Error('Unknown pinned engine source; original adapter required');}
export function simulateVersioned(input:CompetitiveMatchInput):MatchResult{
 const version=engineVersionFor(input);
 if(version===COMPETITIVE_ENGINE_VERSION){if('lab' in input||'weather' in input||'halftime' in input)throw Error('v1 cannot receive v2 modifiers');return simulateCompetitiveMatch(input);}
 const p=input as LabMatchInput;
 if(!p.lab||!p.weather||!p.halftime||p.halftime.sides.some(s=>s!=='policy'))throw Error('Complete official v2 modifier inputs required');
 return simulateLabMatch(p);
}
