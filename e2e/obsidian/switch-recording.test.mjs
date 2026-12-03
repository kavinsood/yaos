import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appendFileSync,mkdtempSync,mkdirSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {currentCdpContext} from './cdp-record.mjs';
import {readJournal} from './journal.mjs';
import {createSwitchRecording,preserveSwitchFailure,recoverSwitchActions} from './switch-recording.mjs';
const scratch=t=>{const p=mkdtempSync(join(tmpdir(),'yaos-switch-recording-'));t.after(()=>rmSync(p,{recursive:true,force:true}));return p;};
test('resolved switch actions and failing evaluation context survive an unfinished capture',async t=>{
 const out=scratch(t),r=createSwitchRecording({out,metadata:{seed:11,gap:150}});
 const a={path:'folder/note.md',folder:false,gap:150};r.plan(0,a);
 await r.around('native-click',{i:0,path:a.path},async()=>{assert.equal(currentCdpContext().substep,'native-click');});r.end(0);
 r.plan(1,{path:'folder',folder:true,gap:150});
 await assert.rejects(r.around('view-state',{i:1,at:60},async()=>{throw new Error('renderer did not answer');}),/renderer did not answer/);
 assert.equal(r.context().substep,'view-state');assert.equal(r.context().i,1);assert.equal(r.context().latestFailure.at,60);r.close();
 appendFileSync(join(out,'switch-journal.ndjson'),'{"partial":');
 const recovered=recoverSwitchActions(join(out,'switch-journal.ndjson'));
 assert.deepEqual(recovered.actions,[a,{path:'folder',folder:true,gap:150}]);assert.deepEqual(recovered.incompleteActionIndexes,[1]);assert.ok(recovered.truncatedTail);
 assert.equal(statSync(join(out,'switch-journal.ndjson')).mode&0o077,0);
});
test('failure to persist switch context prevents native input invocation',async t=>{
 let invoked=false,closed=false;
 const r=createSwitchRecording({out:scratch(t),metadata:{},journalFactory:()=>({append(){throw new Error('ENOSPC');},close(){closed=true;}})});
 await assert.rejects(r.around('native-click',{i:0},()=>{invoked=true;}),/ENOSPC/);
 assert.equal(invoked,false);r.close();assert.equal(closed,true);
});
test('nested diagnostic boundaries retain each invocation context',async t=>{
 const out=scratch(t),r=createSwitchRecording({out,metadata:{}});
 await r.around('outer',{i:1},()=>r.around('inner',{i:1,at:60},async()=>{}));r.close();
 const ends=readJournal(join(out,'switch-journal.ndjson')).records.filter(r=>r.type==='switch.context.end');
 assert.deepEqual(ends.map(r=>r.data.substep),['inner','outer']);assert.equal(ends[1].data.at,undefined);
});
test('a later fatal evaluation replaces an earlier caught click failure context',async t=>{
 const r=createSwitchRecording({out:scratch(t),metadata:{}});
 await r.around('native-click',{i:1},async()=>{throw new Error('caught click failure');}).catch(()=>{});
 await assert.rejects(r.around('view-state',{i:1,at:150},async()=>{throw new Error('fatal evaluation');}),/fatal evaluation/);
 assert.equal(r.context().substep,'view-state');assert.equal(r.context().latestFailure.substep,'view-state');assert.equal(r.context().latestFailure.at,150);r.close();
});
test('switch failure capture preserves partial input and both Node-fs models without CDP',t=>{
 const out=scratch(t),a=join(out,'vault-a'),b=join(out,'vault-b');mkdirSync(a);mkdirSync(b);
 writeFileSync(join(a,'note.md'),'changed');writeFileSync(join(b,'note.md'),'expected');writeFileSync(join(b,'extra.md'),'extra');
 const actions=[{path:'note.md',folder:false,gap:150}],result={partial:true,problems:[{kind:'harness-error'}]};
 preserveSwitchFailure({out,actions,expected:new Map([['note.md','expected']]),vaults:{a,b},result,context:{i:0,substep:'view-state',at:60},error:new Error('CDP stalled')});
 const json=name=>JSON.parse(readFileSync(join(out,name),'utf8'));
 assert.deepEqual(json('actions.json'),actions);assert.deepEqual(json('result.json'),result);assert.equal(json('switch-failure-context.json').context.substep,'view-state');
 const checks=json('failure-disk-checks.json');assert.equal(checks.a.diff[0].kind,'changed');assert.equal(checks.b.diff[0].kind,'new-file');
 assert.equal(readFileSync(join(out,'disk-a/note.md'),'utf8'),'changed');assert.equal(readFileSync(join(out,'disk-b/extra.md'),'utf8'),'extra');
 assert.equal(json('expected-files.json').length,1);assert.equal(statSync(join(out,'disk-a/note.md')).mode&0o077,0);
});
test('CLI recovers switch inputs in a fresh private directory after interrupted capture',t=>{
 const out=scratch(t),r=createSwitchRecording({out,metadata:{seed:11,gap:150}}),action={path:'folder/note.md',folder:false,gap:150};
 r.plan(0,action);r.close();appendFileSync(join(out,'switch-journal.ndjson'),'{"partial":');
 const destination=join(out,'recovered'),args=[new URL('./replay-journal.mjs',import.meta.url).pathname,'--journal',join(out,'switch-journal.ndjson'),'--out',destination];
 const child=spawnSync(process.execPath,args,{encoding:'utf8'});assert.equal(child.status,0,child.stderr);
 assert.deepEqual(JSON.parse(readFileSync(join(destination,'actions.json'),'utf8')),[action]);
 const report=JSON.parse(readFileSync(join(destination,'recovery.json'),'utf8'));
 assert.equal(report.mode,'switch-action-input-only');assert.equal(report.safeToResumeExistingApp,false);assert.deepEqual(report.incompleteActionIndexes,[0]);assert.ok(report.truncatedTail);
 assert.equal(statSync(join(destination,'actions.json')).mode&0o077,0);
 assert.equal(spawnSync(process.execPath,args,{encoding:'utf8'}).status,1,'recovery cannot overwrite existing output');
});
