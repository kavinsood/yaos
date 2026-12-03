import assert from 'node:assert/strict';
import {test} from 'node:test';
import {appendFileSync,mkdtempSync,readFileSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
import {createJournal,readJournal,recoverActionReplay} from './journal.mjs';
const root=()=>mkdtempSync(join(tmpdir(),'yaos-journal-'));
const fixture=()=>{
 const dir=root(),file=join(dir,'journal.ndjson');let ticks=0;
 const j=createJournal(file,{seed:91,vaultSeed:1,version:'1.14.5'},{wall:()=> '2026-11-11T00:00:00.000Z',mono:()=>String(++ticks),journalId:'recording-test'});
 return{dir,file,j,cleanup:()=>{j.close();rmSync(dir,{recursive:true,force:true});}};
};
const group={op:'concurrent-edit',steps:[[{dev:'a',op:'type',path:'n.md',text:'first'},{dev:'b',op:'type',path:'n.md',text:'second'}],[{dev:'a',op:'restart',how:'quit'}]]};
const begin=(j,stepId,actionIndex)=>j.append('action.begin',{actionId:`0:${stepId}:${actionIndex}`,groupId:0,stepId,actionIndex,action:group.steps[stepId][actionIndex]});
test('records are durable before teardown and survive abrupt process exit',()=>{
 const dir=root(),file=join(dir,'nested','recording','action-journal.ndjson');
 try{
  const script=`import {createJournal} from ${JSON.stringify(new URL('./journal.mjs',import.meta.url).href)}; const j=createJournal(${JSON.stringify(file)},{seed:23});j.append('group.plan',{groupId:0,group:${JSON.stringify(group)}});j.append('action.begin',{actionId:'0:0:0',groupId:0,stepId:0,actionIndex:0,action:${JSON.stringify(group.steps[0][0])}});process.exit(91);`;
  const child=spawnSync(process.execPath,['--input-type=module','-e',script],{encoding:'utf8'});
  assert.equal(child.status,91,child.stderr);
  const parsed=readJournal(file);assert.equal(parsed.records.length,3);assert.equal(statSync(file).mode&0o777,0o600);
  const{replay,report}=recoverActionReplay(parsed);assert.deepEqual(replay,[{...group,steps:[[group.steps[0][0]]]}]);assert.deepEqual(report.uncertainActionIds,['0:0:0']);assert.equal(report.safeToResumeExistingApp,false);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
test('recovery preserves concurrent dispatch, failed and uncertain actions, and excludes unstarted inputs',()=>{
 const f=fixture();try{
  f.j.append('group.plan',{groupId:0,group});begin(f.j,0,0);begin(f.j,0,1);
  f.j.append('action.end',{actionId:'0:0:0',status:'failed',error:'CDP transport disconnected'});
  const{replay,report}=recoverActionReplay(f.file);
  assert.deepEqual(replay,[{...group,steps:[group.steps[0]]}]);assert.deepEqual(report.failedActionIds,['0:0:0']);assert.deepEqual(report.uncertainActionIds,['0:0:1']);assert.deepEqual(report.notDispatchedActionIds,['0:1:0']);
  assert.deepEqual(recoverActionReplay(f.file,{includePlanned:true}).replay,[group]);
  f.j.append('session.finish',{status:'failed',violations:1});
  const finished=recoverActionReplay(f.file).report;
  assert.equal(finished.sessionFinished,true);assert.equal(finished.sessionStatus,'failed');
  assert.deepEqual(finished.uncertainActionIds,['0:0:1'],'a terminal record cannot invent acknowledgement of an unfinished input');
 }finally{f.cleanup();}
});
test('only an unterminated final tail can be recovered; committed corruption fails closed',()=>{
 const f=fixture();try{
  f.j.append('group.plan',{groupId:0,group});f.j.close();const prefix=readFileSync(f.file);
  appendFileSync(f.file,'{"schema":1,"seq":2');
  assert.throws(()=>readJournal(f.file),/truncated tail/);
  const recovery=recoverActionReplay(f.file);assert.equal(recovery.report.truncatedTail.bytes,19);assert.equal(recovery.report.plannedGroups,1);
  writeFileSync(f.file,Buffer.concat([prefix,Buffer.from('{broken}\n')]));assert.throws(()=>readJournal(f.file,{allowTruncatedTail:true}),/invalid journal JSON/);
  const lines=prefix.toString().trimEnd().split('\n');const changed=JSON.parse(lines[1]);changed.data.group.steps[0][0].text='silently changed';lines[1]=JSON.stringify(changed);writeFileSync(f.file,lines.join('\n')+'\n');assert.throws(()=>readJournal(f.file),/hash mismatch/);
 }finally{f.cleanup();}
});
test('an existing journal is never overwritten and a write-limit failure stops subsequent writes',()=>{
 const f=fixture();try{
  const before=readFileSync(f.file);assert.throws(()=>createJournal(f.file,{}),/EEXIST/);assert.deepEqual(readFileSync(f.file),before);
  const limited=createJournal(join(f.dir,'bounded.ndjson'),{seed:1},{maxRecordBytes:1000,maxBytes:2000});
  assert.throws(()=>limited.append('oversized',{payload:'x'.repeat(2000)}),/record byte limit/);
  assert.throws(()=>limited.append('retry',{}),/prior write failed/);limited.close();assert.equal(readJournal(join(f.dir,'bounded.ndjson')).records.length,1);
 }finally{f.cleanup();}
});
test('recovery rejects duplicated dispatch or actions outside the recorded plan',()=>{
 const f=fixture();try{
  f.j.append('group.plan',{groupId:0,group});begin(f.j,0,0);begin(f.j,0,0);assert.throws(()=>recoverActionReplay(f.file),/dispatched twice/);
 }finally{f.cleanup();}
});
test('CLI writes a fresh replay and uncertainty report without requiring session teardown',()=>{
 const f=fixture();try{
  f.j.append('group.plan',{groupId:0,group});begin(f.j,0,1);
  const output=join(f.dir,'recovered');const p=spawnSync(process.execPath,[new URL('./replay-journal.mjs',import.meta.url).pathname,'--journal',f.file,'--out',output],{encoding:'utf8'});
  assert.equal(p.status,0,p.stderr);assert.equal(JSON.parse(readFileSync(join(output,'recovery.json'))).dispatchedActions,1);assert.deepEqual(JSON.parse(readFileSync(join(output,'replay.json'))),[{...group,steps:[[group.steps[0][1]]]}]);
  assert.equal(spawnSync(process.execPath,[new URL('./replay-journal.mjs',import.meta.url).pathname,'--journal',f.file,'--out',output]).status,1);
 }finally{f.cleanup();}
});
