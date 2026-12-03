// Real keyboard input on one prevalidated, foreground CDP target. No editor mutation.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
export function assertNativeFirstSaveConfig(scenario,versions){
 assert.equal(scenario,'first-save','native first-save burst requires first-save scenario');
 assert.equal(versions.length,2);
 assert.ok(versions.every(version=>version==='1.15.0'),'native first-save burst requires two actual Obsidian 1.15.0 devices');
}
const outcome=p=>Promise.resolve(p).then(value=>({ok:true,value}),error=>({ok:false,error}));
// Serialize only the opt-in burst and its oracle. An already running sample
// finishes before input; queued samples resume after ACK/model commit and a full check.
export function createFirstSaveOracleGate(){
 let tail=Promise.resolve();
 return (fn,after)=>{
  const job=tail.then(async()=>{
   let result,primaryError;
   try{result=await fn();}catch(error){primaryError=error;}
   try{if(after)await after();}catch(error){if(primaryError)throw new AggregateError([primaryError,error],'native burst and oracle failed');throw error;}
   if(primaryError)throw primaryError;
   return result;
  });
  tail=job.catch(()=>{});
  return job;
 };
}
const key=(type,ch,modifiers=0)=>({type,key:ch,...(type==='keyDown'?{text:ch,unmodifiedText:ch}:{}),modifiers});
export async function queueFirstSaveKeys(c,chars,mod,onCharacter){
 assert.equal(chars.length,2);
 const frames=[key('keyDown',chars[0]),{type:'rawKeyDown',key:'s',code:'KeyS',windowsVirtualKeyCode:83,nativeVirtualKeyCode:83,modifiers:mod},key('keyUp','s',mod),key('keyUp',chars[0]),key('keyDown',chars[1]),key('keyUp',chars[1])];
 const pending=[];let primaryError;
 try {
  // c.send fsyncs its intent and sends synchronously. Attach each rejection handler
  // immediately; no response or observer roundtrip separates these six frames.
  for(const frame of frames){try{pending.push(outcome(c.send('Input.dispatchKeyEvent',frame)));}catch(error){pending.push(outcome(Promise.reject(error)));}}
  const results=await Promise.all(pending);
  // Only successful character keydowns enter the model, once and in input order.
  for(const [index,ch] of [[0,chars[0]],[4,chars[1]]])if(results[index].ok)onCharacter(ch);
  const bad=results.find(result=>!result.ok);if(bad)throw bad.error;
 } catch(error){primaryError=error;throw error;} finally {
  // Release every potentially held key even if recording/transport/input failed.
  // These releases do not retry any character or save command.
  const releases=await Promise.all([chars[0],chars[1],'s'].map(ch=>{try{return outcome(c.send('Input.dispatchKeyEvent',key('keyUp',ch),undefined,{timeoutMs:1000}));}catch(error){return Promise.resolve({ok:false,error});}}));
  if(!primaryError&&releases.some(result=>!result.ok))throw new Error('native first-save key release failed');
 }
}
export function assertFirstSaveReceipts(receipts,updates,trace,path){
 assert.deepEqual(receipts.map(r=>r.stage),['first','continued'],'native first-save typing keydown order was not observed');
 assert.ok(receipts.every(r=>r.trusted&&r.target&&r.path&&r.focus&&r.cursor),'native first-save keydown receiver/focus mismatch');
 assert.equal(updates.length,2,'native first-save did not produce exactly two CM input updates on the intended path');
 assert.ok(updates.every(e=>e.after===e.before+1),'native first-save CM input did not insert one character');
 const inputs=trace.map((e,index)=>({e,index})).filter(({e})=>e.kind==='cm.update'&&e.ue?.startsWith('input')&&e.view?.endsWith(':'+path));
 assert.equal(inputs.length,2,'native first-save needs exactly two matching traced editor inputs');
 const between=trace.slice(inputs[0].index+1,inputs[1].index);
 const save=between.findIndex(e=>e.kind==='save'&&e.file===path);
 assert.ok(save>=0,'actual native save must occur between first and continued CM input');
 // The caller retains the unchanged firstSaveWindows pending/version gate and
 // its existing bounded probes; a genuine save is not itself a window pass.
}
export async function nativeFirstSaveBurst({c,ev,path,chars,mod,onCharacter}){
 const name='__yaosFirstSave'+randomUUID().replaceAll('-','');
 const cleanup=name+'Cleanup',receipts=[],updates=[],trace=[];
 let wake;const tick=()=>wake?.();
 const off=c.on(message=>{
  try{
   if(message.method!=='Runtime.bindingCalled')return;
   if(message.params.name===name){receipts.push(JSON.parse(message.params.payload));tick();}
   if(message.params.name==='__yaosTrace'){
    const e=JSON.parse(message.params.payload);
    const input=e.kind==='cm.update'&&e.ue?.startsWith('input')&&typeof e.view==='string'&&e.view.endsWith(':'+path);
    if(input||(e.file===path&&['save','getViewData'].includes(e.kind))||(e.kind==='yaos.post'&&e.view===path&&['bodyPush','bodySaveMark'].includes(e.msg)))trace.push(e);
    if(input){updates.push({before:e.before,after:e.after});tick();}
   }
  }catch{/* A malformed receipt fails validation below; listeners must not throw. */}
 });
 let timer;
 try{
  await c.send('Runtime.addBinding',{name});
  await ev(`(() => {
   const path=${JSON.stringify(path)},chars=${JSON.stringify(chars)},name=${JSON.stringify(name)};
   let index=0;
   const listener=e=>{
    // Native accelerators may consume Ctrl+S before a renderer keydown.
    // Only actual typing keys advance this passive receiver proof.
    const expected=chars[index];
    if(!expected||e.key!==expected)return;
    const leaf=app.workspace.getMostRecentLeaf(),view=leaf?.view;
    const content=view?.containerEl?.querySelector('.cm-content');
    const from=view?.editor?.getCursor('from'),to=view?.editor?.getCursor('to'),ch=index===0?0:1;
    const cursor=from?.line===0&&to?.line===0&&from.ch===ch&&to.ch===ch;
    window[name](JSON.stringify({stage:['first','continued'][index++],trusted:e.isTrusted,target:!!content&&(e.target===content||content.contains(e.target)),path:view?.file?.path===path,cursor,focus:document.hasFocus()&&window.electron.remote.getCurrentWindow().isFocused(),modifier:!e.ctrlKey&&!e.metaKey}));
   };
   document.addEventListener('keydown',listener,true);
   window[${JSON.stringify(cleanup)}]=()=>document.removeEventListener('keydown',listener,true);
  })()`);
  await queueFirstSaveKeys(c,chars,mod,onCharacter);
  if(receipts.length<2||updates.length<2)await new Promise((resolve,reject)=>{
   wake=()=>{if(receipts.length>=2&&updates.length>=2)resolve();};
   timer=setTimeout(()=>reject(new Error('native first-save receipt/CM input observation timed out')),5000);wake();
  });
  assertFirstSaveReceipts(receipts,updates,trace,path);
  assert.ok(receipts.every(r=>r.modifier),'native first-save modifier mismatch');
  return {nativeSaveBurst:true,keyReceipts:receipts.length,cmInputs:updates.length,nativeSaveBetweenInputs:true};
 }finally{
  clearTimeout(timer);wake=null;off();
  try{await c.send('Runtime.evaluate',{expression:`window[${JSON.stringify(cleanup)}]?.();delete window[${JSON.stringify(cleanup)}]`,returnByValue:true,timeout:1000},undefined,{timeoutMs:1000});}catch{}
  try{await c.send('Runtime.removeBinding',{name},undefined,{timeoutMs:1000});}catch{}
 }
}
