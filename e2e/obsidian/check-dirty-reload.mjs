// A native reload must not turn this single writer's saved tail into a competing branch.
// node e2e/obsidian/check-dirty-reload.mjs CANDIDATE_DIR NEGATIVE_DIR
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {readNotes} from './restore.mjs';
const [candidate,negative]=process.argv.slice(2);
assert.ok(candidate&&negative,'candidate and actual failing control required');
const json=(dir,file)=>JSON.parse(readFileSync(join(dir,file),'utf8'));
const path='failure/trade-off/answer search worker.md';
const suffix=' zq2x782068 zq3x295215';
const old=json(negative,'result.json');
assert.equal(old.harnessError,null);
assert.equal(old.coverage.reload,1);
assert.equal(old.coverage['delete.restore-expected'],1);
const violation=old.violations.find(v=>v.kind==='conflict-copy'&&v.dev==='b');
assert.ok(violation,'control actually creates a false conflict after reload');
assert.ok(readFileSync(join(negative,'disk/b',violation.path),'utf8').endsWith(suffix),'the complete native input survives in the control copy');
const r=json(candidate,'result.json');
assert.equal(r.harnessError,null);assert.deepEqual(r.violations,[]);
assert.ok([2,3].includes(r.devices));assert.ok([2,3].includes(r.steps));
const postReloadToken=r.steps===3?' zq4-after-reload-623':'';
assert.equal(r.coverage.reload,1);assert.equal(r.coverage.net,2);
assert.equal(r.coverage['delete.restore-expected'],1);
assert.ok(r.nativeFocus.b.checks>0);
const trace=readFileSync(join(candidate,'trace-live-b.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
const checkpoints=trace.filter(e=>e.kind==='yaos.request'&&e.msg==='prepareQuit');
assert.equal(checkpoints.length,1,'the actual native reload executes one checkpoint');
for(const q of checkpoints)assert.ok(trace.some(e=>e.kind==='yaos.res'&&e.session===q.session&&e.id===q.id&&e.req==='prepareQuit'&&e.res==='ok'),'the checkpoint completed before reload');
assert.ok(trace.some(e=>e.kind==='trace.session'&&e.session>=2),'the renderer actually reloaded');
if(postReloadToken)assert.ok(trace.filter(e=>e.kind==='cm.update'&&e.session>=2&&e.ue?.startsWith('input')).reduce((sum,e)=>sum+e.after-e.before,0)>=postReloadToken.length,'the new editor receives actual native input after reload');
const model=json(candidate,'model.json');
for(const key of ['a','b','c'].slice(0,r.devices)){
 const d=device(r.label+'-'+key);assert.equal(resolve(d.vault),join(ROOT,'vaults',r.label+'-'+key));
 const disk=readNotes(d.vault);
 assert.deepEqual([...disk.keys()].sort(),model.map(e=>e.path).sort(),'exact modeled file set on '+key);
 assert.ok(disk.get(path)?.endsWith(suffix+postReloadToken),'every typed character survives on '+key);
 for(const e of model){assert.equal(e.par.length,0);assert.equal(e.may.length,0);assert.equal(createHash('sha256').update(disk.get(e.path)).digest('hex'),e.sha256,key+'/'+e.path)}
}
console.log(JSON.stringify({version:r.obsidianVersion,devices:r.devices,groups:r.steps,nativeReloads:1,postReloadInputs:postReloadToken?1:0,completedCheckpoints:1,offlineDeleteRestores:1,fullInputSurvives:true,negativeControlCaught:true,violations:0}));
