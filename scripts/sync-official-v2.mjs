import fs from 'node:fs';
import assert from 'node:assert/strict';
import {identity} from '../experiments/halftime-boundary/tools.mjs';
const candidate='951e810a900b39807bd7b4ed9b018d43b5934efeb70a4cf7367f1604b31b4cc7';
assert.equal(identity().sourceSHA256,candidate);
const out='supabase/functions/manage-matches/v2';fs.mkdirSync(out,{recursive:true});
const inputs={engine:'experiments/halftime-boundary/src/engine.ts',policy:'experiments/halftime-boundary/src/policy.ts',streaks:'experiments/v2/src/streaks.ts',weather:'experiments/v2/src/weather.ts'};
function retain(name,src){const p=out+'/'+name;if(process.argv.includes('--check'))assert.equal(fs.readFileSync(p,'utf8'),src,`Mirror drift: ${p}`);else fs.writeFileSync(p,src);}
for(const [name,p] of Object.entries(inputs)){retain(name+'.ts',fs.readFileSync(p,'utf8').replaceAll('../../../packages/simulation-core/src/','../simulation/').replaceAll('../../v2/src/','./').replace(/(from\s*['"][^'"]+)\.js(['"])/g,'$1.ts$2'));}
// Operations policy is copied unchanged except for imports and explicit versioned replay dispatch.
const ops=fs.readFileSync('packages/simulation-core/src/competitive/operations.ts','utf8').replace(/(from\s*['"])\.\.\//g,'$1../simulation/').replace(/(from\s*['"])\.\/engine\.js/g,'$1../simulation/competitive/engine.js').replace(/(from\s*['"])\.\/availability\.js/g,'$1../simulation/competitive/availability.js').replace(/(from\s*['"][^'"]+)\.js(['"])/g,'$1.ts$2').replace("import { simulateCompetitiveMatch } from '../simulation/competitive/engine.ts';","import { simulateVersioned, engineVersionFor } from './dispatch.ts';").replace('result.engineVersion!==COMPETITIVE_ENGINE_VERSION','result.engineVersion!==engineVersionFor(result.input)').replace('simulateCompetitiveMatch(input)','simulateVersioned(input)');
retain('operations.ts',ops);
const conditions=fs.readFileSync('experiments/match-conditions/conditions.mjs','utf8').replace('../../packages/simulation-core/src/random.ts','../simulation/random.ts');retain('conditions.js',conditions);
console.log(JSON.stringify({source:candidate,mirrored:6,verified:process.argv.includes('--check')}));
