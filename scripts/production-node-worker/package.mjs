import fs from 'node:fs/promises';import path from 'node:path';
const out=process.argv[2];if(!out)throw Error('Specify a new bundle directory');await fs.mkdir(out);for(const name of ['index.mjs','worker.mjs'])await fs.copyFile('scripts/production-node-worker/'+name,path.join(out,name));
for(const name of ['number-retention-probe.cjs','V8-LICENSE'])await fs.copyFile('experiments/v2/fixtures/'+name,path.join(out,name));
for(const name of ['simulation','v2'])await fs.cp('supabase/functions/manage-matches/'+name,path.join(out,'manage-matches',name),{recursive:true});await fs.writeFile(path.join(out,'package.json'),'{"type":"module"}\n');
