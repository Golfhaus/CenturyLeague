import assert from 'node:assert/strict';
import {workspaceModes,effectiveWorkspace,workspaceAllows,officialControls} from '../apps/player-registry/src/lib/registry-workspace.ts';
import {noticeTarget} from '../apps/player-registry/src/lib/commissioner-workflow.ts';
const id='00000000-0000-4000-8000-000000000001';
assert.deepEqual(workspaceModes('viewer',['viewer']),['viewer']);
assert.deepEqual(workspaceModes(null,[]),['viewer']);
assert.deepEqual(workspaceModes('commissioner',['viewer','commissioner','technical']),['viewer','commissioner','technical']);
assert.equal(effectiveWorkspace('viewer','technical',['viewer']),'viewer');
assert.equal(effectiveWorkspace('viewer','commissioner',['viewer']),'viewer');
assert.equal(effectiveWorkspace('commissioner','technical',['technical']),'technical');
assert.deepEqual(workspaceModes('commissioner',['viewer','commissioner']),['viewer','commissioner']);
assert.deepEqual(workspaceModes('commissioner',['viewer','technical']),['viewer','technical']);
assert.deepEqual(workspaceModes('commissioner',[]),['viewer']);
assert.deepEqual(workspaceModes('viewer',['viewer','technical','commissioner']),['viewer']);
assert.equal(effectiveWorkspace('commissioner','technical',['commissioner']),'viewer');
for(const mode of ['viewer','commissioner','technical']){
 assert.equal(workspaceAllows(mode,'public'),true);
 assert.equal(workspaceAllows(mode,'technical'),mode==='technical');
 assert.equal(workspaceAllows(mode,'commissioner'),mode==='commissioner');
}
assert.deepEqual(officialControls('commissioner'),{sporting:true,discipline:false,technical:false});
assert.deepEqual(officialControls('discipline'),{sporting:false,discipline:true,technical:false});
assert.deepEqual(officialControls('technical'),{sporting:false,discipline:false,technical:true});
const notice=kind=>({kind,urgency:'urgent',detail:{planId:id,fixtureId:id,caseId:'case'}});
assert.equal(noticeTarget(notice('execution')).view,'settings');
assert.equal(noticeTarget(notice('emergency')).view,'competitions');
assert.equal(noticeTarget(notice('eligibility')).view,'competitions');
assert.equal(noticeTarget(notice('discipline')).view,'discipline');
assert.equal(noticeTarget(notice('season-complete')).view,'competitions');
console.log('Workspace and notification routing assertions passed.');

