import assert from 'node:assert/strict';
import{readFileSync}from'node:fs';import{join}from'node:path';
const root=process.argv[2];assert.ok(root,'RESULT_DIR required');
const read=p=>JSON.parse(readFileSync(join(root,p),'utf8'));
const negative=process.argv[3];
if(negative){
 const old=JSON.parse(readFileSync(join(negative,'result.json'),'utf8'));
 assert.equal(old.harnessError,null);
 assert.ok(old.violations.some(v=>v.kind==='encryption-key-missing-after-process-crash'));
 const setup=JSON.parse(readFileSync(join(negative,'setup-lifecycle.json'),'utf8'));
 assert.equal(setup.firstSession,true);assert.equal(setup.warmSetupQuit,false);
 const s=JSON.parse(readFileSync(join(negative,'process-crash.ndjson'),'utf8').trim());
 assert.equal(s.editor,s.durable);assert.notEqual(s.saved,s.editor);assert.ok(s.appUptimeMs<180000);
}
const result=read('result.json'),setup=read('setup-lifecycle.json');
assert.equal(setup.firstSession,true);assert.equal(setup.warmSetupQuit,false);
assert.equal(result.harnessError,null);assert.equal(result.violations.length,0);assert.equal(result.steps,1);
assert.equal(result.coverage['processCrash.kill9'],1);assert.equal(result.coverage['processCrash.durable-prefix'],1);
const rows=readFileSync(join(root,'process-crash.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
assert.equal(rows.length,1);const s=rows[0];assert.equal(s.editor,s.durable);assert.notEqual(s.saved,s.editor,'kill must hit the unsaved durable prefix');
assert.ok(s.appUptimeMs<180000,'kill must occur in the first three minutes without any preparatory quit');
const recovery=JSON.parse(readFileSync(join(root,'process-recovery.ndjson'),'utf8').trim());assert.notEqual(recovery.phase,'key-missing');
console.log(JSON.stringify({obsidianVersion:result.obsidianVersion,backend:s.backend,firstSessionKill9:1,unsavedDurablePrefixes:1,appUptimeMs:s.appUptimeMs,violations:0},null,2));
