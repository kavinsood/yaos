import assert from 'node:assert/strict';
import test from 'node:test';
import {runInNewContext} from 'node:vm';
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {validateRapidQuitInput,installRapidQuitFocusFixture,verifyRapidQuitFocusFixture,installRapidQuitObservers,typeRapidQuitBeforeQuit,runRapidQuitSequence,writeRapidQuitTimings} from './rapid-quit-window.mjs';
import {NATIVE_SAVE_READ_OBSERVER_SOURCE} from './native-delete.mjs';
import {captureInitialFixture} from './replay-inputs.mjs';
import {createCdpRecorder,withCdpContext} from './cdp-record.mjs';

const replay=JSON.parse(readFileSync(new URL('./replays/rapid-quit-window.json',import.meta.url),'utf8'));
const sequence=replay[0].steps.flat().find(a=>a.op==='rapidQuitSequence');

test('six native quit cycles retain original bursts once and require explicit opt-in',()=>{
 validateRapidQuitInput(replay,true);assert.throws(()=>validateRapidQuitInput(replay,false),/explicit/);
 assert.equal(sequence.bursts.length,6);assert.equal(sequence.how,'quit');
 assert.deepEqual(sequence.bursts.map(t=>t.text),Array.from({length:6},(_,i)=>` zq${i}xburst`));
 const duplicate=structuredClone(replay);duplicate[0].steps[2][0].bursts[1]=structuredClone(sequence.bursts[0]);
 assert.throws(()=>validateRapidQuitInput(duplicate,true));
});

test('fixture hotkey is an immutable input and effective/custom collisions fail',async t=>{
 const vault=mkdtempSync(join(tmpdir(),'rq-fixture-'));t.after(()=>rmSync(vault,{recursive:true,force:true}));mkdirSync(join(vault,'.obsidian'));
 const before=captureInitialFixture(vault);installRapidQuitFocusFixture(vault);const after=captureInitialFixture(vault);
 assert.equal(before.files['.obsidian/hotkeys.json'],undefined);assert.ok(after.files['.obsidian/hotkeys.json']);
 writeFileSync(join(vault,'.obsidian/hotkeys.json'),JSON.stringify({other:[{modifiers:['Shift','Alt','Mod'],key:'f'}]}));
 assert.throws(()=>installRapidQuitFocusFixture(vault),/collides/);
 await assert.rejects(verifyRapidQuitFocusFixture({ev:async()=>({registered:true,bindings:['editor:focus','plugin:other']})}),/must not collide/);
});

test('registered focus command is recognized before a Markdown editor exists; inactive collisions still fail',async()=>{
 const focus={id:'editor:focus',checkCallback:()=>false},other={id:'plugin:other',checkCallback:()=>false};
 const hotkey={modifiers:['Mod','Alt','Shift'],key:'F'};
 const inspect=commands=>({ev:async js=>JSON.parse(JSON.stringify(runInNewContext(js,{app:{commands:{commands,listCommands(){throw new Error('availability filter must not run');}},hotkeyManager:{getHotkeys:()=>[hotkey],getDefaultHotkeys:()=>undefined}}})))});
 const observation=await verifyRapidQuitFocusFixture(inspect({'editor:focus':focus}));
 assert.equal(observation.registered,true);assert.deepEqual(observation.bindings,['editor:focus']);
 await assert.rejects(verifyRapidQuitFocusFixture(inspect({'editor:focus':focus,'plugin:other':other})),/must not collide/);
 await assert.rejects(verifyRapidQuitFocusFixture(inspect({})),/command missing/);
});

test('all six cycles preserve type-to-quit adjacency, each oracle and the unchanged ready anchor',async()=>{
 const events=[],tokens=[],counts={},records=[];
 const d={name:'unit-a',front:async()=>{},ev:async js=>{new Function(js);return true},o:{MOD:2,c:{recordingPath:'/private/recording'},press:async()=>{},type:async text=>{events.push('type');tokens.push(text)}}};
 const w={rapidQuitFocusHotkey:true,traceSrc:'trace',violations:[],journal:{append(type,data){records.push({type,data})}},cover(k){counts[k]=(counts[k]??0)+1},typed(path,text,mode){assert.equal(mode,'must');events.push('model')}};
 await runRapidQuitSequence(w,d,sequence,{
  restartCycle:async a=>{
   const original=d.relaunchReadyAt;
   await typeRapidQuitBeforeQuit(w,d,a.typed,a.rapidQuitCycle);
   assert.equal(d.relaunchReadyAt,original,'typing cannot reset readiness');
   events.push('quit');d.relaunchReadyAt=100+a.rapidQuitCycle;d.rapidQuitReadyClock={readyBeforeNs:'100',readyAfterNs:'110'};
  },
  observeCycle:async()=>events.push('oracle'),
 });
 assert.deepEqual(events,Array.from({length:6},()=>['type','model','quit','oracle']).flat());
 assert.deepEqual(tokens,Array.from({length:6},(_,i)=>` zq${i}xburst`));assert.equal(counts.restart,6);
 assert.equal(w.rapidQuitWindows.length,5);assert.deepEqual(w.rapidQuitWindows.map(r=>r.readyAtPerformanceMs),[100,101,102,103,104]);
 assert.equal(records.filter(r=>r.type==='rapid-quit.cycle.begin').length,6);assert.equal(records.filter(r=>r.type==='rapid-quit.cycle.end').length,6);
});

test('an independent per-cycle violation stops remaining dependent cycles without retry',async()=>{
 let cycles=0,checks=0;
 const w={rapidQuitFocusHotkey:true,violations:[],journal:{append(){}},cover(){}};
 await runRapidQuitSequence(w,{},sequence,{restartCycle:async()=>cycles++,observeCycle:async()=>{checks++;w.violations.push({kind:'conflict-copy'})}});
 assert.equal(cycles,1);assert.equal(checks,1);
});

test('batched restarted-process observers contain the unchanged native-save observation body',async()=>{
 let source;
 await installRapidQuitObservers({rapidQuitFocusHotkey:true,traceSrc:'window.__yt={patched:true};'},{traceFile:'/private/trace-a.ndjson',traceSession:2,ev:async text=>{source=text;new Function(text);return true}});
 assert.ok(source.includes(NATIVE_SAVE_READ_OBSERVER_SOURCE));assert.ok(source.includes('window.__yaosQuitTrace='));
});

test('startup timing uses authenticated dispatch and a conservative original ready bound',t=>{
 const out=mkdtempSync(join(tmpdir(),'rq-clock-'));t.after(()=>rmSync(out,{recursive:true,force:true}));
 const recorder=createCdpRecorder({directory:join(out,'recordings'),port:9451});
 for(let i=0;i<5;i++)withCdpContext({phase:'rapid-quit-typing',probe:'rapid-quit-'+i},()=>{
  recorder.frame('cdp.command',{id:i+1,method:'Input.dispatchKeyEvent',params:{type:'keyDown',key:' ',text:' '}});
  recorder.append('cdp.sent',{id:i+1,method:'Input.dispatchKeyEvent',beforeSendMonoNs:'650000100',afterSendMonoNs:'650000110'});
 });recorder.close();
 const windows=Array.from({length:5},()=>({probe:'rapid-quit-0',device:'unit-a',path:'note.md',chars:10,firstChar:' ',readyAtPerformanceMs:123,readyBeforeNs:'100',readyAfterNs:'110',recording:recorder.path}));
 const w={out,rapidQuitWindows:windows,cover(){}};assert.throws(()=>writeRapidQuitTimings(w),/distinct/);
 windows.forEach((window,i)=>window.probe='rapid-quit-'+i);writeRapidQuitTimings(w);
 const rows=readFileSync(join(out,'startup-typing.ndjson'),'utf8').trim().split('\n').map(s=>JSON.parse(s));
 assert.equal(rows.length,5);assert.ok(rows.every(row=>row.msSinceReady===650.00001&&row.dispatchBasis==='cdp.sent.afterSendMonoNs'));
 const partial=join(out,'negative');mkdirSync(partial);const failed={...w,out:partial,rapidQuitWindows:windows.slice(0,1)};
 assert.throws(()=>writeRapidQuitTimings(failed),/all five/);
 assert.doesNotThrow(()=>writeRapidQuitTimings(failed,{requireComplete:false}),'an early oracle failure cannot become a timing-count harness error');
});
