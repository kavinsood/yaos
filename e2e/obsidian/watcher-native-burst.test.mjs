import assert from 'node:assert/strict';
import test from 'node:test';
import {readFileSync} from 'node:fs';
import {watcherNativeBurst,validateWatcherBurstInput} from './watcher-native-burst.mjs';
import {withCdpContext} from './cdp-record.mjs';
const load=name=>JSON.parse(readFileSync(new URL('./replays/'+name,import.meta.url),'utf8'));
const replay=load('folder-move-outside-overwrite-native-burst.json');

test('only the two existing typing declarations move into their outside edits; six groups and bytes remain exact',()=>{
 const normalized=structuredClone(replay);
 for(const group of normalized){const i=group.steps.findIndex(s=>s[0].op==='external'&&s[0].typed);if(i<0)continue;const typed=group.steps[i][0].typed;delete group.steps[i][0].typed;group.steps.splice(i,0,[typed]);}
 assert.deepEqual(normalized,load('folder-move-outside-overwrite.json'));
 validateWatcherBurstInput(replay,true,'1.15.0');assert.throws(()=>validateWatcherBurstInput(replay,false,'1.15.0'),/requires/);assert.throws(()=>validateWatcherBurstInput(replay,true,'1.14.5'));
 const changed=structuredClone(replay);changed[5].steps[1][0].typed.text+='x';assert.throws(()=>validateWatcherBurstInput(changed,true,'1.15.0'));
});

function bench(fault){
 const typed=replay[3].steps[0][0].typed,before='independent original',events=[],journals=[],pending=[];let binding,listener,wire='',seen=0,mutations=0;
 const c={on(fn){listener=fn;return()=>{listener=null;events.push('unlisten');}},send(method,params){
  events.push({method,params});
  if(method==='Runtime.addBinding'){binding=params.name;return Promise.resolve({});}
  if(method!=='Input.dispatchKeyEvent')return Promise.resolve({});
  if(fault==='send-throw'&&seen===2)throw Error('send failed');
  seen++;
  if(params.type==='keyDown')wire+=params.text??'';
  if(fault!=='missing-receipt')listener?.({method:'Runtime.bindingCalled',params:{name:binding,payload:JSON.stringify({type:params.type==='keyDown'?'keydown':'keyup',key:params.key,trusted:fault!=='untrusted',path:fault==='wrong-path'?'other.md':typed.path,source:true,focused:fault!=='focus-loss'})}});
  // These ACKs deliberately cannot complete before EVERY declared frame is
  // dispatched. A serial per-frame-await implementation fails the test timeout.
  if(seen>typed.text.length*2)return Promise.resolve({});
  const result=new Promise((resolve,reject)=>pending.push({resolve,reject}));
  if(seen===typed.text.length*2)queueMicrotask(()=>pending.forEach((p,i)=>fault==='rejected-ack'&&i===1?p.reject(Error('native key rejected')):p.resolve({})));
  if(fault==='send-throw')queueMicrotask(()=>pending.forEach(p=>p.resolve({})));
  return result;
 }};
 const d={o:{c},leaves:async()=>[{path:typed.path}],ev:async js=>{
  new Function(js);
  if(js.includes('return{path:'))return {path:typed.path,source:true,focused:fault!=='bad-initial-focus',end:true,text:before};
  return true;
 }};
 const model=new Map([[typed.path,{text:before,par:new Set(),may:[]}]]);
 const w={watcherNativeBurst:true,model,devs:{b:d,a:{leaves:async()=>[{path:typed.path}]}},actions:[],journal:{append(type,data){journals.push({type,data});}},cover(k){events.push('cover:'+k);},typed(path,text,mode){assert.equal(mode,'must');mutations++;model.get(path).text+=text;}};
 const run=()=>withCdpContext({phase:'action',actionId:'3:0:0',device:'b',group:3,step:0},()=>watcherNativeBurst(w,d,typed,{focus:async()=>events.push('native-focus')}));
 return {run,events,journals,typed,w,get wire(){return wire;},get mutations(){return mutations;}};
}

test('durable sender queues exact key frame order before ACKs, proves native receipts and models prefix once', {timeout:2000},async()=>{
 const b=bench(),cleanup=await b.run();
 const frames=b.events.filter(e=>e?.method==='Input.dispatchKeyEvent').map(e=>e.params);
 assert.deepEqual(frames,b.typed.text.split('').flatMap(ch=>[{type:'keyDown',key:ch,text:ch,unmodifiedText:ch},{type:'keyUp',key:ch}]));
 assert.equal(b.wire,b.typed.text);assert.equal(b.mutations,1);assert.equal(b.w.model.get(b.typed.path).text,'independent original'+b.typed.text);
 assert.equal(b.w.actions[0].compoundParent,'3:0:0');assert.ok(b.events.includes('cover:type@open-peer'));
 assert.equal(b.journals.at(-1).data.status,'passed');assert.equal(b.journals.at(-1).data.receipts.length,frames.length);
 await cleanup();await cleanup();assert.equal(b.events.filter(e=>e?.method==='Runtime.removeBinding').length,1);
});
for(const fault of ['bad-initial-focus','wrong-path','focus-loss','untrusted','missing-receipt','rejected-ack','send-throw'])test('failed native '+fault+' never models text and releases submitted keys/listeners',{timeout:2000},async()=>{
 const b=bench(fault);await assert.rejects(b.run());assert.equal(b.mutations,0);
 assert.equal(b.journals.at(-1).data.status,'failed');
 const frames=b.events.filter(e=>e?.method==='Input.dispatchKeyEvent');
 if(frames.length){const lastKeyDown=frames.findLastIndex(e=>e.params.type==='keyDown');assert.ok(frames.slice(lastKeyDown+1).every(e=>e.params.type==='keyUp'));assert.ok(b.events.includes('unlisten'));}
});
