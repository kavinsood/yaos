// CDP command-ordering prefilter. No real application or worker is started.
import assert from 'node:assert/strict';
import test from 'node:test';
import {mkdtempSync,rmSync,readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {OPS} from './fileops-actions.mjs';

function fixture(t,{inputFails=false,missingSuffix=false,atomic=true,durable=false,durableReady=true,cleanBase=false,baseOverrides={}}={}) {
 const out=mkdtempSync(join(tmpdir(),'yaos-fault-pipeline-'));t.after(()=>rmSync(out,{recursive:true,force:true}));
 const events=[];let resolveInput,rejectInput;
 const nativeInput=new Promise((resolve,reject)=>{resolveInput=resolve;rejectInput=reject});
 const complete=()=>{events.push('input-complete');if(inputFails)rejectInput(new Error('native input failed'));else resolveInput()};
 const snapshot={path:'note.md',state:'bound',pending:true,saved:'base',replica:'base prefix',durable:'base',recoveryBytes:20,editor:'base prefix'+(missingSuffix?'':' X0')};
 const w={out,cover:()=>{},typed:(path,text)=>{assert.equal(path,'note.md');events.push('model:'+text)}};
 const d={name:'fixture-a',workerSessions:new Map([['worker-session',{}]]),nativeFocusChecks:0,
  ev:async expression=>{
   if(expression.includes('nativeSavePending:false')){
    events.push('clean-base-observed');
    const view={file:{path:'note.md'},editor:{getValue:()=> 'base'},lastSavedData:'base',dirty:false,savePromise:null,...baseOverrides};
    const mirror={text:{toString:()=> 'base'},durable:{toString:()=> 'base'},recoveryBytes:0,...baseOverrides.mirror};
    const runtime={bindings:{slots:new Map([['slot',{view:{view},state:'bound',client:{pending:false},doc:{mirror}}]])}};
    const app={workspace:{getMostRecentLeaf:()=>({view})},plugins:{plugins:{yaos:{controller:{runtime}}}}};
    const actual=new Function('app','return '+expression)(app);
    if(!actual)throw Error('actual clean base predicate refused input');return actual;
   }
   if(expression.includes('document.hasFocus()')){events.push('focus-check');return !durable || durableReady}
   if(expression.includes('replica.startsWith(durable)'))return true;
   if(expression.includes('return { path: v.file.path')){events.push('snapshot-dispatched');if(missingSuffix)queueMicrotask(complete);return snapshot}
   if(expression.includes('engine.isStopped'))return true;
   throw new Error('unexpected observation');
  },
  o:{insertText:text=>{
   events.push('input:'+text);
   if(text===' prefix')return Promise.resolve();
   if(!atomic)queueMicrotask(complete);
   return nativeInput;
  },c:{evaluate:async expression=>{
   if(expression==='self.name')return 'yaos-engine';
   assert.ok(expression.includes('YAOS bench worker fault'));events.push('fault-dispatched');
   if(atomic)complete();
  }}},
 };
 const action={typed:{path:'note.md',text:' X0',input:'insertText'},...(durable?{atomicSnapshotMode:'durable'}:{prefix:{path:'note.md',text:' prefix',input:'insertText',...(cleanBase?{confirmBase:true}:{})}}),recover:false,...(atomic?{atomicSnapshot:true}:{})};
 return{w,d,action,events,out};
}

test('atomic fault input queues snapshot before Input acknowledgement and retains snapshot-to-fault adjacency',async t=>{
 const f=fixture(t);await OPS.workerCrash(f.w,f.d,f.action);
 const e=f.events;
 assert.ok(e.indexOf('input: X0')<e.indexOf('snapshot-dispatched'));
 assert.ok(e.indexOf('snapshot-dispatched')<e.indexOf('fault-dispatched'));
 assert.ok(e.indexOf('fault-dispatched')<e.indexOf('input-complete'));
 assert.ok(e.indexOf('input-complete')<e.indexOf('model: X0'));
 assert.equal(e.filter(x=>x==='model: X0').length,1);
 assert.equal(e.filter(x=>x==='fault-dispatched').length,1);
 assert.equal(e.filter(x=>x==='focus-check').length,2,'prefix and suffix retain native identity/focus/cursor checks');
 const receipt=JSON.parse(readFileSync(join(f.out,'worker-crash.ndjson'),'utf8').trim());
 assert.equal(receipt.pipelinedObservation,true);assert.equal(receipt.nativeSuffixObserved,true);
});

test('failed native Input never enters the model and makes the action fail',async t=>{
 const f=fixture(t,{inputFails:true});await assert.rejects(OPS.workerCrash(f.w,f.d,f.action),/native input failed/);
 assert.equal(f.events.filter(x=>x==='model: X0').length,0);
});

test('a snapshot without the declared native suffix cannot trigger a worker fault',async t=>{
 const f=fixture(t,{missingSuffix:true});await assert.rejects(OPS.workerCrash(f.w,f.d,f.action),/declared native suffix/);
 assert.equal(f.events.filter(x=>x==='fault-dispatched').length,0);
 assert.equal(f.events.filter(x=>x==='model: X0').length,1);
});

test('unflagged worker scenarios preserve sequential Input-acknowledgement-before-snapshot ordering',async t=>{
 const f=fixture(t,{atomic:false});await OPS.workerCrash(f.w,f.d,f.action);
 assert.ok(f.events.indexOf('input-complete')<f.events.indexOf('snapshot-dispatched'));
 const receipt=JSON.parse(readFileSync(join(f.out,'worker-crash.ndjson'),'utf8').trim());
 assert.equal(receipt.pipelinedObservation,undefined);
});

test('durable atomic fault requires a real durable prefix without fabricating an incidental fresh prefix',async t=>{
 const f=fixture(t,{durable:true});await OPS.workerCrash(f.w,f.d,f.action);
 assert.equal(f.events.filter(e=>e==='input: prefix').length,0);
 assert.equal(f.events.filter(e=>e==='model: X0').length,1);
 assert.ok(f.events.indexOf('snapshot-dispatched')<f.events.indexOf('fault-dispatched'));
 assert.ok(f.events.indexOf('fault-dispatched')<f.events.indexOf('input-complete'));
});
test('a missing durable prefix or unclassified no-prefix atomic mode cannot dispatch input or fault',async t=>{
 for(const ready of [false,true]){
  const f=fixture(t,{durable:true,durableReady:ready});if(ready)delete f.action.atomicSnapshotMode;
  await assert.rejects(OPS.workerCrash(f.w,f.d,f.action));
  assert.ok(!f.events.includes('input: X0'));assert.ok(!f.events.includes('fault-dispatched'));
 }
});
test('1.15 variants retain exact six original faults/quits and native strings, changing only observation scheduling',()=>{
 for(const mode of ['durable','uncommitted']){
  const read=name=>JSON.parse(readFileSync(new URL('./replays/'+name,import.meta.url)));
  const original=read('worker-quit-'+mode+'.json'),variant=read('worker-quit-'+mode+'-pipelined.json');
  let faults=0,quits=0;
  for(const g of variant)for(const step of g.steps)for(const a of step){if(a.op==='workerCrash'){faults++;assert.equal(a.atomicSnapshot,true);delete a.atomicSnapshot;if(mode==='durable'){assert.equal(a.atomicSnapshotMode,'durable');delete a.atomicSnapshotMode;}}if(a.op==='restart'&&a.how==='quit')quits++;}
  assert.equal(faults,6);assert.equal(quits,6);assert.deepEqual(variant,original);
 }
});

test('explicit clean-base scheduling observes actual saved/durable idle state before original prefix and fault',async t=>{
 const f=fixture(t,{cleanBase:true});await OPS.workerCrash(f.w,f.d,f.action);
 assert.ok(f.events.indexOf('clean-base-observed')<f.events.indexOf('input: prefix'));
 assert.equal(f.events.filter(e=>e==='input: prefix').length,1);assert.equal(f.events.filter(e=>e==='fault-dispatched').length,1);
 const base=JSON.parse(readFileSync(join(f.out,'worker-prefix-base.ndjson'),'utf8').trim());assert.equal(base.recoveryBytes,0);assert.equal(base.editorLength,4);assert.equal(base.durableLength,4);
});
test('actual clean-base predicate refuses unknown durable base, unfinished saves and dirty/saved drift before any new prefix',async t=>{
 for(const baseOverrides of [{mirror:{durable:null}},{mirror:{durable:{toString:()=> 'older'}}},{mirror:{recoveryBytes:3}},{savePromise:{}},{dirty:true},{lastSavedData:'older'}]){
  const f=fixture(t,{cleanBase:true,baseOverrides});await assert.rejects(OPS.workerCrash(f.w,f.d,f.action),/actual clean base predicate refused/);
  assert.ok(!f.events.some(e=>e.startsWith('input:')));assert.ok(!f.events.includes('fault-dispatched'));
 }
});
test('1.15 sibling clean-base variant retains exactly the original six cycles and every string',()=>{
 const read=name=>JSON.parse(readFileSync(new URL('./replays/'+name,import.meta.url),'utf8'));
 const original=read('worker-quit-siblings-atomic.json'),variant=read('worker-quit-siblings-atomic-cleanbase.json');let count=0;
 for(const g of variant)for(const step of g.steps)for(const a of step)if(a.op==='workerCrash'){assert.equal(a.prefix.confirmBase,true);delete a.prefix.confirmBase;count++;}
 assert.equal(count,6);assert.deepEqual(variant,original);
});
