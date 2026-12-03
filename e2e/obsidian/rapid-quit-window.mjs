// Explicit rapid native-quit experiment: six existing restart cycles, with
// complete disk/editor checks after each cycle and immediate typed-burst->quit.
import assert from 'node:assert/strict';
import {existsSync,readFileSync,writeFileSync,appendFileSync} from 'node:fs';
import {join} from 'node:path';
import {readCdpRecording,withCdpContext,currentCdpContext} from './cdp-record.mjs';
import {NATIVE_SAVE_READ_OBSERVER_SOURCE} from './native-delete.mjs';

export const RAPID_QUIT_FOCUS={command:'editor:focus',modifiers:['Mod','Alt','Shift'],key:'F'};
const signature=h=>[...(h.modifiers??[])].sort().join('+')+':'+h.key?.toUpperCase();

export function validateRapidQuitInput(groups,enabled){
 const actions=groups?.flatMap(g=>g.steps.flat())??[],sequences=actions.filter(a=>a.op==='rapidQuitSequence');
 assert.ok(!actions.some(a=>a.postReadyTyped),'superseded postReadyTyped input is not accepted');
 if(!enabled){assert.equal(sequences.length,0,'rapidQuitSequence requires explicit --rapid-quit-focus-hotkey');return;}
 assert.equal(groups?.length,1);assert.equal(groups[0].op,'rapidQuit');assert.equal(sequences.length,1);
 assert.equal(actions.filter(a=>a.op==='restart').length,0,'sequence owns all six restart cycles');
 const sequence=sequences[0];assert.equal(sequence.dev,'a');assert.equal(sequence.how,'quit');assert.equal(sequence.bursts.length,6);
 assert.deepEqual(sequence.bursts.map(a=>a.text),Array.from({length:6},(_,i)=>` zq${i}xburst`));
 assert.ok(sequence.bursts.every(a=>a.path==='buffer/relay/training version.md'&&a.delay===0));
}

export function installRapidQuitFocusFixture(vault){
 const file=join(vault,'.obsidian','hotkeys.json'),hotkeys=existsSync(file)?JSON.parse(readFileSync(file,'utf8')):{};
 const expected=signature(RAPID_QUIT_FOCUS);
 for(const[id,keys]of Object.entries(hotkeys))if(id!==RAPID_QUIT_FOCUS.command)assert.ok(!keys.some(h=>signature(h)===expected),'rapid-quit focus hotkey collides with '+id);
 hotkeys[RAPID_QUIT_FOCUS.command]=[{modifiers:RAPID_QUIT_FOCUS.modifiers,key:RAPID_QUIT_FOCUS.key}];
 writeFileSync(file,JSON.stringify(hotkeys,null,2));
}

export async function verifyRapidQuitFocusFixture(d){
 const observation=await d.ev(`(()=>{
  const expected=${JSON.stringify(RAPID_QUIT_FOCUS)},manager=app.hotkeyManager;
  const normalize=h=>[...(h.modifiers??[])].map(m=>m==='Mod'?'Ctrl':m==='Control'?'Ctrl':m).sort().join('+')+':'+h.key?.toUpperCase();
  // listCommands() filters checkCallback(true): a registered focus command is
  // unavailable before any Markdown view exists. Inspect registration instead.
  const want=normalize(expected),commands=Object.values(app.commands.commands);
  const bindings=commands.filter(command=>(manager.getHotkeys(command.id)??manager.getDefaultHotkeys(command.id)??[]).some(h=>normalize(h)===want)).map(c=>c.id);
  return {registered:commands.some(c=>c.id===expected.command),bindings};
 })()`);
 assert.equal(observation.registered,true,'native core focus command missing');
 assert.deepEqual(observation.bindings,[RAPID_QUIT_FOCUS.command],'effective core/plugin bindings must not collide');return observation;
}

export async function installRapidQuitObservers(w,d){
 assert.equal(w.rapidQuitFocusHotkey,true);assert.ok(w.traceSrc,'native quit trace is mandatory');
 const quitTrace=d.traceFile?{path:d.traceFile.replace(/\.ndjson$/,'.quit.ndjson'),session:d.traceSession}:null;
 // Identical observation bodies, batched on the process that actually restarted.
 // The unchanged peers did not replace their execution world.
 await d.ev(`(async()=>{
  window.__yaosQuitTrace=${JSON.stringify(quitTrace)};
  if(!window.__yt?.patched)await (0,eval)(${JSON.stringify(w.traceSrc)});else window.__yt.hookYaos?.();
  if(!window.__yt?.patched)throw new Error('rapid quit trace was not installed');
  return (${NATIVE_SAVE_READ_OBSERVER_SOURCE});
 })()`);
}

export async function typeRapidQuitBeforeQuit(w,d,input,cycle){
 assert.equal(w.rapidQuitFocusHotkey,true);assert.ok(Number.isInteger(cycle)&&cycle>=0&&cycle<6);
 await d.front();const path=JSON.stringify(input.path);
 assert.equal(await d.ev(`(()=>{const v=app.workspace.getMostRecentLeaf()?.view;return v?.file?.path===${path}&&v.getMode?.()==='source'})()`),true,'intended reopened source view before native focus');
 await d.o.press('f',d.o.MOD|1|8);await d.o.press('End',d.o.MOD);
 assert.equal(await d.ev(`(()=>{
  const l=app.workspace.getMostRecentLeaf(),v=l?.view,e=v?.editor;
  return document.hasFocus()&&window.electron.remote.getCurrentWindow().isFocused()
   &&app.workspace.activeLeaf===l&&v?.file?.path===${path}&&v.getMode?.()==='source'
   &&v.contentEl.querySelector('.cm-content')?.contains(document.activeElement)
   &&e.posToOffset(e.getCursor('from'))===e.getValue().length&&e.posToOffset(e.getCursor('to'))===e.getValue().length;
 })()`),true,'native focus and collapsed end cursor must be observed');
 d.nativeFocusChecks=(d.nativeFocusChecks??0)+1;w.cover('editor.nativeFocus');
 const probe=`rapid-quit-${cycle}`;
 if(cycle>0){
  assert.ok(Number.isFinite(d.relaunchReadyAt),'unchanged ready anchor must already exist');
  assert.ok(d.rapidQuitReadyClock&&d.o.c.recordingPath,'authentic dispatch recording and ready clock required');
  const timing={probe,device:d.name,path:input.path,chars:input.text.length,firstChar:input.text[0],readyAtPerformanceMs:d.relaunchReadyAt,...d.rapidQuitReadyClock,recording:d.o.c.recordingPath};
  (w.rapidQuitWindows??=[]).push(timing);w.journal.append('rapid-quit.ready',{...timing,actionId:currentCdpContext()?.actionId,cycle});
 }
 await withCdpContext({...currentCdpContext(),phase:'rapid-quit-typing',probe,cycle},()=>d.o.type(input.text,{delayMs:input.delay}));
 w.typed(input.path,input.text,'must');
 // Return directly to existing restart() quit: no oracle or recording reread
 // interposes between the end of native typing and the native close operation.
}

export async function runRapidQuitSequence(w,d,input,{restartCycle,observeCycle}){
 assert.equal(w.rapidQuitFocusHotkey,true);assert.equal(input.how,'quit');assert.equal(input.bursts.length,6);
 for(const[cycle,typed]of input.bursts.entries()){
  const actionId=currentCdpContext()?.actionId;
  w.journal.append('rapid-quit.cycle.begin',{actionId,cycle,how:'quit',typed});
  try{
   await withCdpContext({...currentCdpContext(),phase:'rapid-quit-cycle',cycle},()=>restartCycle({dev:input.dev,op:'restart',how:'quit',typed,rapidQuitCycle:cycle}));
   w.cover('restart');
   await observeCycle(cycle); // Full independent checks after EVERY lifecycle cycle.
  }catch(error){w.journal.append('rapid-quit.cycle.end',{actionId,cycle,status:'failed',error:String(error.message??error)});throw error;}
  w.journal.append('rapid-quit.cycle.end',{actionId,cycle,status:w.violations.length?'oracle-failure':'passed',violations:w.violations.length});
  if(w.violations.length)break;
 }
}

export function writeRapidQuitTimings(w,{requireComplete=true}={}){
 const windows=w.rapidQuitWindows??[];
 if(requireComplete)assert.equal(windows.length,5,'all five post-ready bursts must execute');
 assert.equal(new Set(windows.map(window=>window.probe)).size,windows.length,'timing windows require distinct probes');
 for(const window of windows){
  const capture=readCdpRecording(window.recording,{frameTypes:['cdp.command']});
  const first=capture.frames.find(f=>f.record.data.context?.phase==='rapid-quit-typing'&&f.record.data.context.probe===window.probe&&f.message.method==='Input.dispatchKeyEvent'&&f.message.params?.type==='keyDown'&&f.message.params.text===window.firstChar);
  assert.ok(first,'actual first native text command not recorded');
  const sent=capture.records.find(r=>r.type==='cdp.sent'&&r.data.id===first.message.id);assert.ok(sent?.data.afterSendMonoNs,'actual WebSocket dispatch timestamp missing');
  const ms=Number(BigInt(sent.data.afterSendMonoNs)-BigInt(window.readyBeforeNs))/1e6;assert.ok(ms>=0);
  const row={device:window.device,path:window.path,chars:window.chars,msSinceReady:ms,dispatchBasis:'cdp.sent.afterSendMonoNs',dispatchMonoNs:sent.data.afterSendMonoNs,readyBeforeNs:window.readyBeforeNs,readyAfterNs:window.readyAfterNs,readyAtPerformanceMs:window.readyAtPerformanceMs,probe:window.probe};
  appendFileSync(join(w.out,'startup-typing.ndjson'),JSON.stringify(row)+'\n');
  w.cover('type.afterRelaunch');if(ms<2000)w.cover('type.within2sOfRelaunchReady');if(ms<700)w.cover('type.within700msOfRelaunchReady');
 }
}
