import {test} from 'node:test';
import {runInNewContext} from 'node:vm';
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
const good=['first','continued'].map(stage=>({stage,trusted:true,target:true,path:true,focus:true,cursor:true}));
const updates=[{before:10,after:11},{before:11,after:12}];
const firstInput={kind:'cm.update',ue:'input',view:'leaf:n.md',before:10,after:11,t:1};
const continuedInput={...firstInput,before:11,after:12,t:4};
const nativeSave=[{kind:'save',file:'n.md',t:2},{kind:'yaos.post',msg:'bodyPush',docId:'doc',viewId:1,view:'n.md',base:0,after:null,t:2},{kind:'yaos.post',msg:'bodySaveMark',docId:'doc',viewId:1,view:'n.md',version:0,pending:[[0,'Z'],10],t:2},{kind:'getViewData',file:'n.md',t:3}];
const traced=[firstInput,...nativeSave,continuedInput];
test('strict receipt validation rejects wrong target/path/focus and missing actual CM input',()=>{
 assertFirstSaveReceipts(good,updates,traced,'n.md');
 for(const field of ['trusted','target','path','focus','cursor'])assert.throws(()=>assertFirstSaveReceipts(good.map((r,i)=>i===1?{...r,[field]:false}:r),updates,traced,'n.md'));
 assert.throws(()=>assertFirstSaveReceipts([...good].reverse(),updates,traced,'n.md'));
 assert.throws(()=>assertFirstSaveReceipts(good,updates.slice(0,1),traced,'n.md'));
 assert.throws(()=>assertFirstSaveReceipts(good,[{before:10,after:12},updates[1]],traced,'n.md'));
});
test('actual native save must occur on the intended path between both input updates',()=>{
 for(const trace of [[firstInput,continuedInput,...nativeSave],[...nativeSave,firstInput,continuedInput],traced.filter(e=>e.kind!=='save'),traced.map(e=>e.kind==='save'?{...e,file:'other.md'}:e)])assert.throws(()=>assertFirstSaveReceipts(good,updates,trace,'n.md'));
 // Mark versions/pending remain the caller's existing strict-window gate.
 for(const change of [{pending:null},{version:1}])assertFirstSaveReceipts(good,updates,traced.map(e=>e.msg==='bodySaveMark'?{...e,...change}:e),'n.md');
});
function nativeRealm({deliverSaveKey=false,wrongContinuationTarget=false,omitSave=false}={}){
 let listener,name,disposed=false,cursor=0;const methods=[],modeled=[],handlers=new Map();
 const content={contains:target=>target===content};
 const view={file:{path:'n.md'},containerEl:{querySelector:()=>content},editor:{getCursor:()=>({line:0,ch:cursor})}};
 const document={hasFocus:()=>true,addEventListener:(type,fn)=>handlers.set(type,fn),removeEventListener:type=>handlers.delete(type)};
 const window={electron:{remote:{getCurrentWindow:()=>({isFocused:()=>true})}}};
 const context={window,document,app:{workspace:{getMostRecentLeaf:()=>({view})}}};
 const trace=e=>listener({method:'Runtime.bindingCalled',params:{name:'__yaosTrace',payload:JSON.stringify(e)}});
 const c={on(fn){listener=fn;return()=>{disposed=true;};},send(method,params){
  methods.push(method);
  if(method==='Runtime.addBinding'){name=params.name;window[name]=payload=>listener({method:'Runtime.bindingCalled',params:{name,payload}});}
  if(method==='Runtime.evaluate')runInNewContext(params.expression,context);
  if(method==='Input.dispatchKeyEvent'&&params.type.endsWith('Down')){
   const save=params.key==='s';
   if(!save||deliverSaveKey)handlers.get('keydown')?.({key:params.key,isTrusted:true,target:wrongContinuationTarget&&params.key==='q'?{}:content,ctrlKey:save,metaKey:false});
   if(save){if(!omitSave)nativeSave.forEach(trace);}else{cursor++;trace(params.key==='Z'?firstInput:continuedInput);}
  }
  return Promise.resolve();
 }};
 return {run:()=>nativeFirstSaveBurst({c,ev:async js=>runInNewContext(js,context),path:'n.md',chars:'Zq',mod:2,onCharacter:ch=>modeled.push(ch)}),methods,modeled,handlers,get disposed(){return disposed;}};
}
for(const deliverSaveKey of [false,true])test('actual renderer listener accepts '+(deliverSaveKey?'delivered':'browser-consumed')+' save accelerator and gates both typing receipts',async()=>{
 const realm=nativeRealm({deliverSaveKey}),proof=await realm.run();
 assert.deepEqual(proof,{nativeSaveBurst:true,keyReceipts:2,cmInputs:2,nativeSaveBetweenInputs:true});
 assert.deepEqual(realm.modeled,['Z','q']);assert.equal(realm.disposed,true);assert.equal(realm.handlers.size,0);assert.equal(realm.methods.at(-1),'Runtime.removeBinding');
});
test('actual renderer listener rejects wrong continuation receiver and absent actual native save',async()=>{
 for(const fault of [{wrongContinuationTarget:true},{omitSave:true}]){const realm=nativeRealm(fault);await assert.rejects(realm.run());assert.equal(realm.disposed,true);assert.equal(realm.handlers.size,0);}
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
