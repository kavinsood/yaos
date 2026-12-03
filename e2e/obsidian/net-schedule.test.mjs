import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal,readJournal} from './journal.mjs';
import {normalizeNetworkControl,networkControlHash,createNetworkSchedule,compileNetworkReplay,writeNetworkReplay} from './net-schedule.mjs';
const control={schema:1,sessionId:'record-1',mode:'record',journalFile:'/unused/capture',seed:42,delayMs:40,jitterMs:20,quantumBytes:16};
test('seeded delay choices are keyed by stream position, independent of call order and chunk segmentation',()=>{
 const a=createNetworkSchedule(control),b=createNetworkSchedule(control);
 const gates=chunks=>{const out=[];let offset=0,previous=-1;for(const bytes of chunks)for(let n=0;n<bytes;n++){const cell=Math.floor(offset/16);if(cell!==previous){out.push(cell*16);previous=cell;}offset++;}return out;};
 const coarse=gates([65]),fine=gates([1,5,18,2,39]);assert.deepEqual(fine,coarse);
 const first=coarse.map(offset=>a.delay(1,'relay.test:443','up',offset));
 const shuffled=new Map([...fine].reverse().map(offset=>[offset,b.delay(1,'relay.test:443','up',offset)]));
 assert.deepEqual(first,coarse.map(offset=>shuffled.get(offset)));assert.ok(first.every(n=>n>=20&&n<=60));
 assert.notDeepEqual(first,coarse.map(offset=>b.delay(2,'relay.test:443','up',offset)));
});
test('controls canonicalize hashing and reject unsafe values',()=>{
 const normalized=normalizeNetworkControl(control);assert.equal(networkControlHash(control),networkControlHash(normalized));
 assert.throws(()=>normalizeNetworkControl({...control,seed:-1}));assert.throws(()=>normalizeNetworkControl({...control,jitterMs:60001}));assert.throws(()=>normalizeNetworkControl({...control,quantumBytes:0}));assert.throws(()=>normalizeNetworkControl({...control,mode:'replay'}));
});
test('replay refuses a changed target, missing or repeated stream unit and mismatched quantum',()=>{
 const plan={schema:1,quantumBytes:16,connections:[{connection:1,target:'relay.test:443'}],units:[{connection:1,direction:'up',offset:0,delayMs:31}]};
 const config={...control,mode:'replay',replayFile:'/unused/plan'};
 const a=createNetworkSchedule(config,plan);assert.throws(()=>a.connection(1,'other.test:443'),/diverged/);assert.throws(()=>a.connection(2,'relay.test:443'),/diverged/);
 assert.deepEqual(a.remaining(),['1/up/0']);assert.equal(a.delay(1,'relay.test:443','up',0),31);assert.deepEqual(a.remaining(),[]);
 assert.throws(()=>a.delay(1,'relay.test:443','up',0),/repeated/);assert.throws(()=>a.delay(1,'relay.test:443','down',0),/missing/);
 assert.throws(()=>createNetworkSchedule({...config,quantumBytes:32},plan),/quantum/);
});
test('schedule extraction validates hash chain, preserves crash-prefix uncertainty, and writes an exclusive plan',()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-net-plan-'));
 try{
  const path=join(dir,'capture.ndjson'),j=createJournal(path,{component:'network',sessionId:control.sessionId});
  j.append('network.config',{control});j.append('network.connection',{connection:1,target:'relay.test:443'});j.append('network.unit.schedule',{connection:1,direction:'up',offset:0,delayMs:27});j.close();
  const incomplete=compileNetworkReplay(path);assert.equal(incomplete.source.complete,false);assert.equal(incomplete.units[0].delayMs,27);
  writeFileSync(path,'{"torn":',{flag:'a'});const recovered=compileNetworkReplay(path);assert.ok(recovered.source.truncatedTail.bytes>0);
  const output=join(dir,'plan.json');writeNetworkReplay(path,output);assert.equal(JSON.parse(readFileSync(output)).source.complete,false);assert.throws(()=>writeNetworkReplay(path,output),/EEXIST/);
  const rows=readJournal(path,{allowTruncatedTail:true}).records;rows[2].data.target='changed.test:443';writeFileSync(path,rows.map(r=>JSON.stringify(r)).join('\n')+'\n');assert.throws(()=>compileNetworkReplay(path),/hash mismatch/);
 }finally{rmSync(dir,{recursive:true,force:true});}
});
