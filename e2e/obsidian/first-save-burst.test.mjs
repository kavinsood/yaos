import {test} from 'node:test';
import assert from 'node:assert/strict';
import {queueFirstSaveKeys,assertFirstSaveReceipts,nativeFirstSaveBurst,createFirstSaveOracleGate,assertNativeFirstSaveConfig} from './first-save-burst.mjs';
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return{promise,resolve,reject};};
test('all six native frames are dispatched before any ACK; model changes only for successful character keydowns',async()=>{
 const sent=[],pending=[],model=[];
 const c={send(method,params){sent.push(params);if(sent.length>6)return Promise.resolve();const d=deferred();pending.push(d);return d.promise;}};
 const done=queueFirstSaveKeys(c,'Zq',2,ch=>model.push(ch));
 assert.equal(sent.length,6);assert.deepEqual(model,[]);
 assert.deepEqual(sent.map(x=>[x.type,x.key]),[['keyDown','Z'],['rawKeyDown','s'],['keyUp','s'],['keyUp','Z'],['keyDown','q'],['keyUp','q']]);
 assert.equal(sent[1].modifiers,2);assert.equal(sent[1].text,undefined);
 pending.forEach(d=>d.resolve());await done;assert.deepEqual(model,['Z','q']);
 assert.deepEqual(sent.slice(6).map(x=>[x.type,x.key,x.modifiers]),[['keyUp','Z',0],['keyUp','q',0],['keyUp','s',0]]);
});
test('a rejected character is not modeled and all held keys are released on failure',async()=>{
 const sent=[],model=[];const c={send(method,params){sent.push(params);return sent.length===1?Promise.reject(new Error('failed input')):Promise.resolve();}};
 await assert.rejects(queueFirstSaveKeys(c,'Zq',2,ch=>model.push(ch)),/failed input/);
 assert.deepEqual(model,['q']);assert.equal(sent.length,9);
});
test('a synchronous transport exception still drains outcomes and releases every held key',async()=>{
 const sent=[];const c={send(method,params){sent.push(params);if(sent.length===2)throw new Error('transport');return Promise.resolve();}};
 await assert.rejects(queueFirstSaveKeys(c,'Zq',2,()=>{}),/transport/);assert.equal(sent.length,9);
});
const good=['first','save','continued'].map(stage=>({stage,trusted:true,target:true,path:true,focus:true,cursor:true}));
const updates=[{before:10,after:11},{before:11,after:12}];
test('strict receipt validation rejects wrong target/path/focus and missing actual CM input',()=>{
 assertFirstSaveReceipts(good,updates);
 for(const field of ['trusted','target','path','focus','cursor'])assert.throws(()=>assertFirstSaveReceipts(good.map((r,i)=>i===1?{...r,[field]:false}:r),updates));
 assert.throws(()=>assertFirstSaveReceipts([good[0],good[2],good[1]],updates));
 assert.throws(()=>assertFirstSaveReceipts(good,updates.slice(0,1)));
 assert.throws(()=>assertFirstSaveReceipts(good,[{before:10,after:12},updates[1]]));
});
test('same-target passive receipts and actual CM input gate the burst; listener cleanup is bounded',async()=>{
 let listener,name,disposed=false;const methods=[],modeled=[];
 const c={on(fn){listener=fn;return()=>{disposed=true;};},send(method,params){methods.push(method);if(method==='Runtime.addBinding')name=params.name;if(method==='Input.dispatchKeyEvent'&&params.type.endsWith('Down')){
  const stage=params.key==='Z'?'first':params.key==='s'?'save':'continued';
  listener({method:'Runtime.bindingCalled',params:{name,payload:JSON.stringify({...good.find(x=>x.stage===stage),modifier:true})}});
  if(stage!=='save')listener({method:'Runtime.bindingCalled',params:{name:'__yaosTrace',payload:JSON.stringify({kind:'cm.update',ue:'input',view:'leaf:n.md',before:10,after:11})}});
 }return Promise.resolve();}};
 const proof=await nativeFirstSaveBurst({c,ev:async()=>{},path:'n.md',chars:'Zq',mod:2,onCharacter:ch=>modeled.push(ch)});
 assert.deepEqual(proof,{nativeSaveBurst:true,keyReceipts:3,cmInputs:2});assert.deepEqual(modeled,['Z','q']);assert.equal(disposed,true);assert.equal(methods.at(-1),'Runtime.removeBinding');
});

test('oracle gate finishes in-flight reads before input and defers new reads until model commit plus immediate full check',async()=>{
 const gate=createFirstSaveOracleGate(),log=[],sample=deferred(),input=deferred();
 const active=gate(async()=>{log.push('sample-start');await sample.promise;log.push('sample-end');});
 await Promise.resolve();
 const burst=gate(async()=>{log.push('native-start');await input.promise;log.push('model-committed');},async()=>{log.push('immediate-full-check');});
 const next=gate(async()=>{log.push('next-sample');});
 await Promise.resolve();assert.deepEqual(log,['sample-start']);
 sample.resolve();await active;await Promise.resolve();assert.deepEqual(log,['sample-start','sample-end','native-start']);
 input.resolve();await burst;await next;
 assert.deepEqual(log,['sample-start','sample-end','native-start','model-committed','immediate-full-check','next-sample']);
});
test('failed native burst still gets its full oracle check and releases queued monitor reads',async()=>{
 const gate=createFirstSaveOracleGate(),log=[];
 await assert.rejects(gate(async()=>{log.push('native-failed');throw new Error('input failure');},async()=>{log.push('full-check');}),/input failure/);
 await gate(async()=>log.push('monitor-resumed'));
 assert.deepEqual(log,['native-failed','full-check','monitor-resumed']);
});

test('explicit native variant rejects other scenarios or either non-1.15 actual device',()=>{
 assertNativeFirstSaveConfig('first-save',['1.15.0','1.15.0']);
 for(const versions of [['1.14.5','1.15.0'],['1.15.0',null],['1.15.0']])assert.throws(()=>assertNativeFirstSaveConfig('first-save',versions));
 assert.throws(()=>assertNativeFirstSaveConfig('concurrent',['1.15.0','1.15.0']));
});
