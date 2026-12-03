import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,readFileSync,writeFileSync,renameSync,unlinkSync,openSync,closeSync,readSync,constants,lstatSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {spawn,spawnSync} from 'node:child_process';
import {setTimeout as pause} from 'node:timers/promises';
import {nativeSaveReadWindow} from './save-read-native-window.mjs';
async function fixture(mode='success',initialCollapsed=false) {
 const out=mkdtempSync(join(tmpdir(),'yaos-save-read-protocol-')),config=join(out,'workspace.json'),parked=config+'.parked',fifo=config+'.fifo';
 writeFileSync(config,'{"before":true}');
 const f={out,initialCollapsed,collapsed:initialCollapsed,palettes:0,chars:[],calls:[],held:false,releases:0,restored:0,clock:0,listeners:new Set(),writer:null};
 const emit=e=>{for(const cb of [...f.listeners])cb({method:'Runtime.bindingCalled',params:{name:'__yaosTrace',payload:JSON.stringify(e)}})};
 const a={name:'fixture-a',o:{MOD:2,c:{on(cb){f.listeners.add(cb);return()=>f.listeners.delete(cb)}}},async palette(q){assert.equal(q,'Toggle left sidebar');f.calls.push('palette');f.palettes++;if(mode==='restore-failure'&&f.palettes===2)throw Error('native sidebar restore failed');f.collapsed=!f.collapsed},async focusEditor(){f.calls.push('focus')},async key(k,mod){assert.equal(k,'End');assert.equal(mod,2);f.calls.push('End')},async ev(js){
  if(js.includes('app.workspace.leftSplit.collapsed'))return f.collapsed;
  if(js.includes('window.__nativeDeleteObservation.events.some')){const end=Date.now()+5000;while(Date.now()<end&&!readFileSync('/proc/'+f.writer.pid+'/wchan','utf8').includes('wait_for_partner'))await pause(5);assert.ok(readFileSync('/proc/'+f.writer.pid+'/wchan','utf8').includes('wait_for_partner'),'fixture native writer must block on actual FIFO open');return mode!=='pending-timeout'};
  if(mode==='cursor-mismatch'&&js.includes('listSelections'))return{leaf:'leaf1',path:'note.md',focused:true,selections:[{anchor:{line:0,ch:2},head:{line:0,ch:2}}],lastLine:0,lastColumn:7};
  if(js.includes('listSelections'))return{leaf:'leaf1',path:'note.md',focused:true,selections:[{anchor:{line:0,ch:7},head:{line:0,ch:7}}],lastLine:0,lastColumn:7};
  assert.ok(js.includes('savePromise'));if(mode==='cm-timeout'&&f.chars.length===2)f.clock=11999;return{leaf:'leaf1',pending:f.chars.length>0,dirty:false,saves:f.chars.length};
 }};
 const b={async focusEditor(){f.calls.push('blur')}};
 const dependencies={now:()=>f.clock,sleep:async()=>{f.clock+=4000},async begin(){f.calls.push('observe')},async finish(){assert.equal(f.held,false);f.restored++;f.calls.push('restore');return[]},hold(){
  assert.equal(JSON.parse(readFileSync(join(out,'native-save-read-window.ndjson'),'utf8').trim().split('\n').at(-1)).stage,'hold.INTENT');
  renameSync(config,parked);assert.equal(spawnSync('mkfifo',[config]).status,0);f.held=true;
  f.writer=spawn(process.execPath,['-e',"require('node:fs').writeFileSync(process.argv[1],JSON.stringify({native:true}))",config],{stdio:'ignore'});
  const exited=new Promise((resolve,reject)=>{f.writer.once('exit',code=>code===0?resolve():reject(new Error('fixture writer exit '+code)));f.writer.once('error',reject)});exited.catch(()=>{});
  return async()=>{
   assert.equal(JSON.parse(readFileSync(join(out,'native-save-read-window.ndjson'),'utf8').trim().split('\n').at(-1)).stage,'release.INTENT');f.releases++;
   assert.equal(lstatSync(config).isFIFO(),true);renameSync(config,fifo);renameSync(parked,config);const fd=openSync(fifo,constants.O_RDONLY|constants.O_NONBLOCK),chunks=[];const end=Date.now()+5000;
   try{while(Date.now()<end){const buf=Buffer.alloc(4096);let n;try{n=readSync(fd,buf,0,buf.length,null)}catch(error){if(error.code!=='EAGAIN')throw error;n=-1}if(n>0)chunks.push(buf.subarray(0,n));else if(n===0&&chunks.length)break;await pause(5)}assert.ok(chunks.length,'real blocked FIFO writer must emit config');writeFileSync(config,Buffer.concat(chunks));await exited;}finally{closeSync(fd);unlinkSync(fifo);f.held=false}
  };
 }};
 const typed=async(d,path,where,ch)=>{assert.equal(d,a);assert.equal(path,'note.md');assert.equal(where,'end');assert.equal(f.held,true);assert.ok(f.calls.indexOf('End')>=0,'native End before modelled keys');f.chars.push(ch);
  if(mode==='input-failure'&&ch==='Y')throw Error('native key dispatch failed');
  if(ch==='Z'){
   const good={kind:'cm.update',view:'leaf1:note.md',ue:'input',dirty:true,t:42};
   emit({...good,view:'other:note.md'});emit({...good,ue:'delete'});emit({...good,view:'leaf1:other.md'});emit({...good,kind:'getViewData'});
   assert.equal(f.releases,0,'unrelated receipts must never release I/O');
   if(mode!=='cm-timeout')emit({...good,dirty:mode!=='not-dirty'});
  }
 };
 try{await nativeSaveReadWindow({a,b,path:'note.md',out,typed},dependencies);f.error=null}catch(error){f.error=error}
 f.receipts=readFileSync(join(out,'native-save-read-window.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
 f.dispose=()=>{if(f.writer?.exitCode===null)f.writer.kill('SIGKILL');rmSync(out,{recursive:true,force:true})};return f;
}
test('one native window: real FIFO, correct input receipt, durable ordered intents and restored config',async()=>{const f=await fixture();try{assert.equal(f.error,null);assert.equal(f.collapsed,f.initialCollapsed);assert.equal(f.palettes,2);assert.equal(f.calls.filter(x=>x==='End').length,2);assert.deepEqual(f.chars,['X','Y','Z']);assert.equal(f.releases,1);assert.equal(f.restored,1);assert.equal(f.listeners.size,0);assert.deepEqual(JSON.parse(readFileSync(join(f.out,'workspace.json'))),{native:true});const stages=f.receipts.map(x=>x.stage);assert.ok(stages.indexOf('hold.INTENT')<stages.indexOf('hold.COMPLETE'));assert.ok(stages.indexOf('save-two-waiting')<stages.indexOf('release.INTENT'));assert.ok(stages.indexOf('release.INTENT')<stages.indexOf('release.COMPLETE'));assert.equal(stages.at(-1),'cleanup.COMPLETE');assert.equal(f.receipts.at(-1).passed,true)}finally{f.dispose()}});
for(const [mode,message,keys] of [['pending-timeout','workspace write pending',[]],['input-failure','native key dispatch failed',['X','Y']],['not-dirty','did not re-dirty',['X','Y','Z']],['cm-timeout','input receipt timeout',['X','Y','Z']],['cursor-mismatch','Expected values to be strictly deep-equal',[]]])test(mode+': no retry, finally releases real FIFO and restores observer',async()=>{const f=await fixture(mode);try{assert.match(f.error?.message,new RegExp(message));assert.deepEqual(f.chars,keys);assert.equal(f.releases,1);assert.equal(f.restored,1);assert.equal(f.collapsed,f.initialCollapsed);assert.equal(f.palettes,2);assert.equal(f.listeners.size,0);assert.ok(f.receipts.some(x=>x.stage==='window.FAILURE'));assert.equal(f.receipts.at(-1).passed,false)}finally{f.dispose()}});
test('source guards preserve default concurrent duration and all original native validators',()=>{const source=readFileSync(new URL('./exp-edit.mjs',import.meta.url),'utf8'),helper=readFileSync(new URL('./save-read-native-window.mjs',import.meta.url),'utf8');assert.ok(source.includes('if (NATIVE_SAVE_READ && SCENARIO !== "concurrent")'));assert.ok(source.includes('configured !== "1.15.0" || live !== "1.15.0"'));assert.match(source,/else \{\n\t\t\tconst bt = typeFor\(B, x, "start", \{ ms: SECS \* 1000 \}\);\n\t\t\tawait typeFor\(A, x, "end", \{ ms: SECS \* 1000 \}\);\n\t\t\tawait bt;/);assert.ok(source.includes('const remaining = end - Date.now()'));assert.ok(source.includes('const end = Date.now() + SECS * 1000'));assert.ok(helper.includes('now()+12000'));assert.doesNotMatch(helper,/(?:\.dirty|\.savePromise|\.writeData|\.getViewData|\.setValue)\s*=(?!=)|\.save\(/);});

test('preserve initially closed sidebar through native toggles',async()=>{const f=await fixture('success',true);try{assert.equal(f.error,null);assert.equal(f.collapsed,true);assert.equal(f.palettes,2);const r=f.receipts.find(x=>x.stage==='sidebar.restore.COMPLETE');assert.equal(r.collapsed,true)}finally{f.dispose()}});
test('native sidebar restore failure stays failed without a retry',async()=>{const f=await fixture('restore-failure');try{assert.match(f.error?.message,/native sidebar restore failed/);assert.equal(f.releases,1);assert.equal(f.restored,1);assert.equal(f.palettes,2);assert.equal(f.receipts.at(-1).stage,'cleanup.FAILURE')}finally{f.dispose()}});
