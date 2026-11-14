// Explicit folder-watchers stimulus: actual native key frames in declaration
// order, durably journaled by c.send before each dispatch. Never pipeline focus
// changes, cross-window inputs, editor mutations, or application methods.
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {currentCdpContext} from './cdp-record.mjs';

export async function watcherNativeBurst(w,d,a,{focus}) {
 assert.equal(a.gap,50);
 return queuedNativeTextBurst(w,d,a,{focus,enabled:w.watcherNativeBurst,operation:'external.typed'});
}

export async function queuedNativeTextBurst(w,d,a,{focus,enabled,operation}) {
 assert.equal(enabled,true,'queued native typing requires explicit opt-in');
 assert.ok(['external.typed','plugin.typed.prefix'].includes(operation),'declared native typing suboperation required');
 assert.equal(a.op,'type');assert.equal(a.dev,currentCdpContext().device);
 assert.equal(a.delay,0);assert.ok(a.how===undefined||a.how==='must','queued native text must retain every declared character');
 assert.ok(typeof a.text==='string'&&/^[ -~]+$/.test(a.text),'queued burst requires explicitly declared printable native keys');
 const expected=w.model.get(a.path);assert.ok(expected&&!expected.par.size&&!expected.may.length,'queued burst needs exact modeled editor text');
 const before=expected.text,want=before+a.text,context=currentCdpContext();
 const own=await d.leaves(),peers=(await Promise.all(Object.values(w.devs).filter(peer=>peer!==d).map(peer=>peer.leaves()))).flat();
 const ctx=[own.some(l=>l.dirty)?'dirty-self':null,own.some(l=>l.path===a.path)?'open-self':null,peers.some(l=>l.path===a.path)?'open-peer':null,peers.some(l=>l.dirty&&l.path===a.path)?'dirty-peer':null].filter(Boolean);
 const operationReceipt={actionId:context.actionId,device:a.dev,path:a.path,typed:a};
 w.journal.append(operation+'.begin',operationReceipt);
 const c=d.o.c,binding='__yaosWatcherKeys'+randomUUID().replaceAll('-','');
 const receipts=[],submitted=[];let unlisten,installed=false,bound=false,finished=false,closed=false;
 const cleanup=async()=>{
  if(closed)return;closed=true;
  let failure;
  try{if(installed)await d.ev(`(()=>{const s=window[${JSON.stringify(binding+'Capture')}];if(s){removeEventListener('keydown',s,true);removeEventListener('keyup',s,true);delete window[${JSON.stringify(binding+'Capture')}];}})()`);}catch(e){failure=e;}
  finally{unlisten?.();if(bound)try{await c.send('Runtime.removeBinding',{name:binding});}catch(e){failure??=e;}}
  if(failure)throw failure;
 };
 try{
  // All observer installation and native focus/cursor work precedes the first
  // text frame. The supplied callback uses the existing real UI focus helpers.
  await focus();
  const state=await d.ev(`(()=>{const l=app.workspace.getMostRecentLeaf(),v=l?.view,e=v?.editor;return{path:v?.file?.path,source:v?.getMode?.()==='source',focused:document.hasFocus()&&window.electron.remote.getCurrentWindow().isFocused()&&app.workspace.activeLeaf===l&&v.contentEl.querySelector('.cm-content')?.contains(document.activeElement),end:e?.posToOffset(e.getCursor('from'))===e?.getValue().length&&e?.posToOffset(e.getCursor('to'))===e?.getValue().length,text:e?.getValue()};})()`);
  assert.equal(state.path,a.path);assert.equal(state.source,true);assert.equal(state.focused,true);assert.equal(state.end,true);assert.equal(state.text,before);
  await c.send('Runtime.addBinding',{name:binding});bound=true;
  unlisten=c.on(message=>{if(message.method==='Runtime.bindingCalled'&&message.params.name===binding)receipts.push(JSON.parse(message.params.payload));});
  await d.ev(`(()=>{const name=${JSON.stringify(binding)},listener=e=>{const l=app.workspace.getMostRecentLeaf(),v=l?.view;window[name](JSON.stringify({type:e.type,key:e.key,trusted:e.isTrusted,path:v?.file?.path,source:v?.getMode?.()==='source',focused:document.hasFocus()&&window.electron.remote.getCurrentWindow().isFocused()&&app.workspace.activeLeaf===l&&v.contentEl.querySelector('.cm-content')?.contains(document.activeElement)}));};window[${JSON.stringify(binding+'Capture')}]=listener;addEventListener('keydown',listener,true);addEventListener('keyup',listener,true);})()`);installed=true;
  const outcomes=[];
  // c.send records synchronously before ws.send; invocation order is the wire
  // order. Rejections are observed immediately, including a synchronous throw.
  dispatch: for(const ch of a.text)for(const frame of [{type:'keyDown',key:ch,text:ch,unmodifiedText:ch},{type:'keyUp',key:ch}]){
   submitted.push(frame);
   try{outcomes.push(Promise.resolve(c.send('Input.dispatchKeyEvent',frame)).then(()=>({ok:true}),error=>({ok:false,error})));}
   catch(error){outcomes.push(Promise.resolve({ok:false,error}));break dispatch;}
  }
  const completed=await Promise.all(outcomes),failed=completed.find(x=>!x.ok);
  if(failed)throw failed.error;
  assert.equal(receipts.length,a.text.length*2,'every queued native event must have its passive receipt');
  for(const[index,receipt]of receipts.entries()){
   assert.equal(receipt.type,index%2?'keyup':'keydown');assert.equal(receipt.key,a.text[Math.floor(index/2)]);
   assert.equal(receipt.trusted,true);assert.equal(receipt.path,a.path);assert.equal(receipt.source,true);assert.equal(receipt.focused,true);
  }
  // Preserve the original independent model update exactly once, after genuine
  // successful native input. The ordinary replica/dirty/disk overlap gate next
  // checks want, without another focus/cursor repair or post-typing DOM query.
  w.typed(a.path,a.text,'must');w.cover('type');for(const c of ctx)w.cover('type@'+c);
  assert.equal(w.model.get(a.path).text,want);
  w.actions.push({...a,ctx,compoundParent:context.actionId});
  w.journal.append(operation+'.end',{...operationReceipt,status:'passed',receipts});finished=true;
  return cleanup;
 }catch(error){
  w.journal.append(operation+'.end',{...operationReceipt,status:'failed',error:String(error.message??error),receipts});
  throw error;
 }finally{
  if(!finished){
   // Drain all submitted outcomes before releasing keys or removing listeners.
   // A best-effort keyUp for each declared key cannot add text or mask failure.
   for(const key of new Set(submitted.map(frame=>frame.key)))try{await c.send('Input.dispatchKeyEvent',{type:'keyUp',key});}catch{}
   await cleanup();
  }
 }
}

export function validateWatcherBurstInput(groups,enabled,version){
 const actions=groups?.flatMap(g=>g.steps.flat())??[],compound=actions.filter(a=>a.op==='external'&&a.typed);
 if(!enabled){assert.equal(compound.length,0,'compound watcher typing requires --watcher-native-burst');return;}
 assert.equal(version,'1.15.0');assert.equal(groups?.length,6);assert.equal(compound.length,2);
 assert.equal(actions.filter(a=>a.op==='type').length,0,'both original typing declarations belong to their compound outside edit');
 for(const[index,a]of compound.entries()){
  assert.equal(a.kind,'overwrite');assert.equal(a.expectOverlap,true);assert.ok(a.watchFolders);
  assert.equal(a.seed,127+index);assert.equal(a.size,6000);assert.equal(a.typed.op,'type');assert.equal(a.typed.dev,a.dev);assert.equal(a.typed.path,a.path);
  assert.equal(a.typed.delay,0);assert.equal(a.typed.gap,50);assert.equal(a.typed.text,index?' qa after second folder move':' zq126x52120');
 }
}
