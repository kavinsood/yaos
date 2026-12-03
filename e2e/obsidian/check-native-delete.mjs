// Reconstruct every expected byte from the fixture and authenticate native queue observations.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {fileURLToPath} from 'node:url';
import {generate} from './gen-vault.mjs';
import {nativeDeleteRecreation} from './native-delete.mjs';
import {readCdpRecording} from './cdp-record.mjs';
import {checkModelFiles} from './stopped-oracle.mjs';
import {device} from './bench.mjs';
import {spawnSync} from 'node:child_process';
const sha=s=>createHash('sha256').update(s).digest('hex');
export function verifyNativeDelete(dir) {
 const json=n=>JSON.parse(readFileSync(join(dir,n),'utf8'));
 const result=json('result.json'),fixture=JSON.parse(readFileSync(new URL('./replays/native-delete-save.json',import.meta.url),'utf8'));
 assert.equal(result.harnessError,null);assert.deepEqual(result.violations,[]);assert.equal(result.steps,fixture.length);
 assert.deepEqual(json('groups.json'),fixture);
 const observations=readFileSync(join(dir,'native-delete-windows.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
 const expected=new Map(generate(3).notes),modeled=[];let at=0,recreated=0,ordinary=0;
 for(const group of fixture)for(const step of group.steps)for(const action of step){
  if(action.op==='type'){assert(expected.has(action.path));expected.set(action.path,expected.get(action.path)+action.text)}
  else if(action.op==='delete'){
   if(action.nativeQueue){assert.equal(typeof action.typed?.text,'string');expected.set(action.path,expected.get(action.path)+action.typed.text)}
   const row=observations[at++];assert.equal(row.path,action.path);assert.equal(row.device,result.label+'-'+action.dev);
   for(const [i,event] of row.events.entries()){assert.equal(event.seq,i);assert.equal(event.path,action.path)}
   const recreation=nativeDeleteRecreation(row.events,expected.get(action.path));assert.deepEqual(row.recreated,recreation);
   if(recreation)recreated++;else{expected.delete(action.path);ordinary++}
  }else assert.equal(action.op,'open');
 }
 assert.equal(at,observations.length);assert.ok(recreated>=3,'at least three actual native save-after-trash windows required');assert.ok(ordinary>=3,'ordinary native deletions still require absence');
 assert.equal(result.coverage['delete.native-save-recreated'],recreated);
 const recorded=[];let frames=0;
 for(const name of readdirSync(join(dir,'recordings')).filter(n=>/^cdp-.*\.ndjson$/.test(n))){
  const capture=readCdpRecording(join(dir,'recordings',name));frames+=capture.frames.length;
  const commands=new Map(capture.frames.filter(f=>f.record.type==='cdp.command').map(f=>[f.message.id,f]));
  for(const frame of capture.frames){
   if(frame.record.type!=='cdp.response')continue;
   const command=commands.get(frame.message.id),value=frame.message.result?.result?.value;
   if(command?.message.params?.expression?.includes('for (const restore of o.restores.reverse())'))recorded.push(value);
  }
 }
 for(const row of observations)assert.equal(recorded.filter(events=>JSON.stringify(events)===JSON.stringify(row.events)).length,1,'native observer receipt must be authenticated by exactly one complete CDP response');
 const model=json('model.json');assert.deepEqual(model.map(r=>r.path).sort(),[...expected.keys()].sort());
 for(const row of model){assert.deepEqual(row.par,[]);assert.deepEqual(row.may,[]);assert.equal(row.sha256,sha(expected.get(row.path)))}
 assert.ok([2,3].includes(result.devices));
 for(const key of ['a','b','c'].slice(0,result.devices)){
  const d=device(result.label+'-'+key);assert.equal(spawnSync('pgrep',['-f','--','--user-data-dir='+d.profile+'( |$)']).status,1);
  modeled.push(checkModelFiles(d.vault,model));
 }
 return {passed:true,native:true,version:result.obsidianVersion,violations:0,nativeSaveRecreations:recreated,ordinaryDeletions:ordinary,groups:fixture.length,actions:fixture.reduce((n,g)=>n+g.steps.flat().length,0),authenticatedFrames:frames,independentStoppedModels:modeled,expectedSource:'generate(3) plus exact fixture inputs and authenticated native operation ordering; no resulting bytes adopted'};
}
if(process.argv[1]&&resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(verifyNativeDelete(process.argv[2])));
