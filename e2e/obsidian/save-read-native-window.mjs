// One prescribed native window, not a retry. Only private configuration FIFO
// I/O is delayed. App methods/promises, note bytes and editor state stay native.
import assert from 'node:assert/strict';
import {openSync,writeFileSync,fsyncSync,closeSync} from 'node:fs';
import {join} from 'node:path';
import {holdNativeIo} from './native-delete-scheduling.mjs';
import {beginNativeDelete,finishNativeDelete} from './native-delete.mjs';
import {sleep} from './ui.mjs';
// Dependency injection exercises the actual protocol against FIFO/event fixtures;
// the app entrypoint always uses these real default dependencies.
export async function nativeSaveReadWindow({a,b,path,out,typed,hosts,receipt=()=>{}}, dependencies={}) {
 const hold=dependencies.hold??holdNativeIo,begin=dependencies.begin??beginNativeDelete,finish=dependencies.finish??finishNativeDelete;
 const pause=dependencies.sleep??sleep,now=dependencies.now??Date.now;
 const deadline=now()+12000;
 const fd=openSync(join(out,'native-save-read-window.ndjson'),'ax',0o600);
 const directory=openSync(out,'r');try{fsyncSync(directory)}finally{closeSync(directory)};
 const record=(stage,data={})=>{const r={stage,device:a.name,path,at:now(),nativeSaveRead:true,...data};writeFileSync(fd,JSON.stringify(r)+'\n');fsyncSync(fd);receipt(r)};
 const wait=async(label,pred)=>{while(now()<deadline){const x=await pred();if(x)return x;await pause(20)}throw new Error('native save-read window not exercised: '+label)};
 const state=()=>a.ev(`(()=>{const vs=app.workspace.getLeavesOfType('markdown').filter(l=>l.view.file?.path===${JSON.stringify(path)});if(vs.length!==1)throw Error('native save-read requires exact single editor');const l=vs[0],v=l.view;return{leaf:l.id,dirty:v.dirty===true,pending:v.savePromise!==null&&v.savePromise!==undefined,saves:window.__yt.events.filter(e=>e.kind==='save'&&e.file===${JSON.stringify(path)}).length}})()`);
 const sidebar=()=>a.ev("(()=>{const x=app.workspace.leftSplit.collapsed;if(typeof x!=='boolean')throw Error('native sidebar state unavailable');return x})()");
 const nativeEnd=async(expectedLeaf,stage)=>{
  await a.focusEditor();await a.key('End',a.o.MOD);
  const cursor=await a.ev(`(()=>{const l=app.workspace.getMostRecentLeaf(),v=l?.view,e=v?.editor;if(v?.file?.path!==${JSON.stringify(path)}||!e)throw Error('save-read input editor path differs');const ss=e.listSelections(),line=e.lastLine(),ch=e.getLine(line).length;return{leaf:l.id,path:v.file.path,focused:document.hasFocus()&&window.electron.remote.getCurrentWindow().isFocused()&&!!document.activeElement?.closest('.cm-content'),selections:ss,lastLine:line,lastColumn:ch}})()`);
  assert.equal(cursor.path,path);assert.equal(cursor.leaf,expectedLeaf);assert.equal(cursor.focused,true);assert.equal(cursor.selections.length,1);
  assert.deepEqual(cursor.selections[0],{anchor:{line:cursor.lastLine,ch:cursor.lastColumn},head:{line:cursor.lastLine,ch:cursor.lastColumn}});
  record(stage,cursor);
 };
 let release,releasePromise,unlisten,observing=false,primaryError,sidebarBefore,initialLeaf;
 const releaseOnce=()=>{
  if(releasePromise)return releasePromise;
  if(!release)return Promise.resolve();
  releasePromise=(async()=>{
   // A failed evidence write must not leave the actual FIFO held.
   let intentError;try{record('release.INTENT')}catch(error){intentError=error}
   try{await release();record('release.COMPLETE')}catch(error){try{record('release.FAILURE',{error:String(error.stack??error)})}catch{}throw error}
   if(intentError)throw intentError;
  })();
  return releasePromise;
 };
 try{
  sidebarBefore=await sidebar();record('sidebar.BEFORE',{collapsed:sidebarBefore});
  await begin(a,path);observing=true;
  const before=await state();initialLeaf=before.leaf;assert.equal(before.pending,false,'start with no pending native save');
  record('hold.INTENT',{hosts});release=hold(a,out);record('hold.COMPLETE');
  await a.palette('Toggle left sidebar');
  await wait('real workspace write pending',()=>a.ev("window.__nativeDeleteObservation.events.some(e=>e.kind==='queue.write'&&!window.__nativeDeleteObservation.events.some(c=>c.kind==='queue.write.complete'&&c.start===e.seq))"));
  record('native-config-pending');
  // The palette may restore a different selection. Position natively, then
  // prove the exact active file and collapsed end cursor before modelled input.
  await nativeEnd(before.leaf,'native-cursor-end');
  await typed(a,path,'end','X');await b.focusEditor();
  const first=await wait('first native save pending',async()=>{const s=await state();return s.pending&&s.saves>before.saves&&s});record('save-one-pending',first);
  await typed(a,path,'end','Y');await b.focusEditor();
  const second=await wait('second native save waiting',async()=>{const s=await state();return s.pending&&!s.dirty&&s.saves>first.saves&&s});record('save-two-waiting',second);
  let resolveInput,rejectInput;
  const inputReceipt=new Promise((resolve,reject)=>{resolveInput=resolve;rejectInput=reject});inputReceipt.catch(()=>{});
  unlisten=a.o.c.on(m=>{
   if(m.method!=='Runtime.bindingCalled'||m.params.name!=='__yaosTrace')return;
   let e;try{e=JSON.parse(m.params.payload)}catch{return}
   if(e.kind!=='cm.update'||e.view!==second.leaf+':'+path||typeof e.ue!=='string'||!e.ue.split(',').includes('input'))return;
   unlisten();unlisten=null;
   if(e.dirty!==true){rejectInput(new Error('third native input did not re-dirty held save'));return}
   // Existing CDP recorder already persisted this actual input receipt.
   // Open the real FIFO before any additional CDP observation round trip.
   releaseOnce().then(()=>{record('redirtied-input-released',{traceAt:e.t,dirty:e.dirty});resolveInput(e)}).catch(rejectInput);
  });
  const watchdog=setTimeout(()=>rejectInput(new Error('native re-dirty input receipt timeout')),Math.max(1,deadline-now()));
  try{await typed(a,path,'end','Z');await inputReceipt}finally{clearTimeout(watchdog)}
 }catch(error){primaryError=error;try{record('window.FAILURE',{error:String(error.stack??error)})}catch{}throw error}
 finally{
  if(unlisten)unlisten();
  try{
   try{await releaseOnce()}finally{
    try{if(observing){const events=await finish(a);record('native-io-drained',{events})}}
    finally{if(sidebarBefore!==undefined){
     const current=await sidebar();
     if(current!==sidebarBefore){record('sidebar.restore.INTENT',{collapsed:current,expected:sidebarBefore});await a.palette('Toggle left sidebar')}
     const restored=await sidebar();assert.equal(restored,sidebarBefore,'native window must restore its original sidebar state');
     record('sidebar.restore.COMPLETE',{collapsed:restored});
     if(!primaryError&&initialLeaf)await nativeEnd(initialLeaf,'native-cursor-restored');
    }}
   }
   record('cleanup.COMPLETE',{passed:!primaryError});
  }catch(error){try{record('cleanup.FAILURE',{error:String(error.stack??error)})}catch{}if(!primaryError)throw error}
  finally{closeSync(fd)}
 }
}
