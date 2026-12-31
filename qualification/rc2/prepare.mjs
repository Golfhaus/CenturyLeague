// Copy the adapters to ephemeral work trees. Production imports never point to this folder.
import {cpSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {createHash} from 'node:crypto';
import assert from 'node:assert/strict';
const base='qualification/rc2', mm='supabase/functions/manage-matches';
const identity=JSON.parse(readFileSync(base+'/code/identity.json'));
const sha=x=>createHash('sha256').update(x).digest('hex');
assert.equal(sha(JSON.stringify(identity.files,Object.keys(identity.files).sort())),identity.rcSource);
assert.equal(identity.rcSource,'814547b8857fd48afe0016fcf8d9c95414f04c4ea92e306da8f42f4f373b5f46');
assert.equal(process.env.GITHUB_ACTIONS,'true');
const hosts=JSON.parse(readFileSync(base+'/hosts.json'));
const target=process.argv[2];
assert(['native','local'].includes(target));
for(const variant of target==='native'?['runner','manual']:['manual']){
 const differences=[];
 for(const [name,digest] of Object.entries(hosts[variant])){
   try{if(sha(readFileSync('supabase/functions/'+name))!==digest)differences.push(name)}
   catch{differences.push(name)}
 }
 console.log('Base differences',variant,differences.length,differences.join(' '));
 const root=resolve(base,'work',variant), d=root+'/'+mm;
 mkdirSync(root,{recursive:true});
 cpSync(mm,d,{recursive:true});
 cpSync(base+'/code/v2.1',root+'/experiments/v2.1',{recursive:true});
 for(const [name,digest] of Object.entries(identity.files))assert.equal(sha(readFileSync(root+'/'+name)),digest,name);
 cpSync(base+'/code/qualification',d+'/qualification',{recursive:true});
 cpSync(base+'/code/official.ts',d+'/v2/official.ts');
 writeFileSync(d+'/v2/execution.ts',"export * from '../qualification/execution.ts';\n");
 cpSync(base+'/'+variant,d,{recursive:true});
 if(target==='local'){
   // Edge mounts functions/ only. Relocate the two relative imports in this copy.
   const stack=resolve(process.env.RUNNER_TEMP,'century-qualification',mm);
   assert.notEqual(stack,resolve(mm));
   cpSync(d,stack,{recursive:true});
   cpSync(root+'/experiments/v2.1',stack+'/qualification/rc2',{recursive:true});
   for(const [file,from,to] of [['dispatch.ts','../../../../experiments/v2.1/','./rc2/'],['rc2/engine.ts','../../supabase/functions/manage-matches/','../../']]){
     const path=stack+'/qualification/'+file, original=readFileSync(path,'utf8');
     assert(original.includes(from));
     writeFileSync(path,original.replaceAll(from,to));
   }
 }
 console.log('Verified candidate source and prepared isolated '+variant+' tree',identity.rcSource);
}
