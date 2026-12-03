// Authenticate actual native drag receivers and compare every stopped file to its input model.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {readCdpRecording} from './cdp-record.mjs';
import {checkModelFiles} from './stopped-oracle.mjs';
import {device,ROOT} from './bench.mjs';
const json=(d,n)=>JSON.parse(readFileSync(join(d,n),'utf8'));
const source="answer/loss's déjà-vu/environment benchmark.md",target='nd27 harbor',wrong='essay/environment benchmark.md';
function recorded(dir){
 const events=[],commands=[];let frames=0;
 for(const n of readdirSync(join(dir,'recordings')).filter(n=>/^cdp-.*\.ndjson$/.test(n))){
  const capture=readCdpRecording(join(dir,'recordings',n),{allowTruncatedTail:true});frames+=capture.frames.length;
  for(const f of capture.frames){
   const m=f.message;
   if(f.record.type==='cdp.command'&&m.method?.startsWith('Input.'))commands.push({actionId:f.record.data.context?.actionId,...m});
   if(m.method==='Runtime.bindingCalled'&&m.params.name==='__yaosTrace')events.push(JSON.parse(m.params.payload));
  }
 }
 return{events,commands,frames};
}
function stopped(dir,model){
 const r=json(dir,'result.json'),devices={};
 for(const k of ['a','b']){
  const name=r.label+'-'+k,d=device(name);assert.equal(d.profile,join(ROOT,'profiles',name));assert.equal(d.vault,join(ROOT,'vaults',name));
  assert.equal(spawnSync('pgrep',['-f','--','--user-data-dir='+d.profile+'( |$)']).status,1,'app must be stopped');
  devices[name]=checkModelFiles(d.vault,model);
 }
 return devices;
}
export function verifyDragTarget(candidate,negative,original){
 for(const p of [candidate,negative,original])assert(resolve(p).startsWith(ROOT+'/results/'));
 const prior=recorded(original),old=recorded(negative),current=recorded(candidate);
 const originalCommands=prior.commands.filter(c=>c.actionId==='196:0:0'&&c.method==='Input.dispatchDragEvent');
 assert.deepEqual(originalCommands.map(c=>c.params.type),['dragEnter','dragOver','dragOver','drop']);
 assert.equal(new Set(originalCommands.map(c=>JSON.stringify([c.params.x,c.params.y]))).size,1,'original reused one cached point');
 assert(prior.events.some(e=>e.kind==='vault.rename'&&e.path===source&&e.data==='30:"'+wrong+'"'&&!e.stack.includes('yaos:')),'original move initiated in native Obsidian');
 const originalModel=json(original,'model.json').map(r=>r.path===source?{...r,path:wrong}:r);
 const originalStopped=stopped(original,originalModel);
 const wheel=old.events.filter(e=>e.kind==='input.drag-wheel');assert.equal(wheel.length,1);assert.equal(wheel[0].deltaY,-27);assert.equal(wheel[0].after-wheel[0].before,-27);assert.equal(wheel[0].pathAtOldPoint,'essay');
 assert(old.events.some(e=>e.kind==='input.row-drag'&&e.type==='drop'&&e.path==='essay'));
 assert.equal(old.commands.filter(c=>c.method==='Input.dispatchMouseEvent'&&c.params.type==='mouseWheel'&&c.params.deltaY===-27).length,1);
 const nr=json(negative,'result.json');assert.equal(nr.violations.length,1);assert.equal(nr.violations[0].kind,'harness-error');
 const negativeStopped=stopped(negative,json(negative,'model.json').map(r=>r.path===source?{...r,path:wrong}:r));
 const r=json(candidate,'result.json'),fixture=JSON.parse(readFileSync(new URL('./replays/drag-target-scroll.json',import.meta.url),'utf8'));
 assert.deepEqual(json(candidate,'replay.json'),fixture);assert.equal(r.steps,fixture.length);assert.equal(r.devices,2);assert.deepEqual(r.violations,[]);assert.equal(r.harnessError,null);
 const windows=current.events.filter(e=>e.kind==='input.drag-wheel');assert.equal(windows.length,3);
 for(const e of windows){assert.equal(e.deltaY,-27);assert.equal(e.after-e.before,-27);assert.equal(e.pathAtOldPoint,'essay','must exercise a genuinely stale destination point');}
 const ack=current.events.filter(e=>e.kind==='input.drag-target');assert(ack.filter(e=>e.acknowledged&&e.intended===target&&e.actual===target&&e.pointPath===target&&e.nativeHover&&e.nativeHandler).length>=3);
 const drops=current.events.filter(e=>e.kind==='input.row-drag'&&e.type==='drop');assert.equal(drops.length,3);assert(drops.every(e=>e.path===target));
 assert.equal(current.commands.filter(c=>c.method==='Input.dispatchMouseEvent'&&c.params.type==='mouseWheel'&&c.params.deltaY===-27).length,3);
 const postStopDevices=stopped(candidate,json(candidate,'model.json'));
 return{native:true,passed:true,violations:0,groups:r.steps,staleDestinationWindows:windows.length,acknowledgedDrops:drops.length,authenticatedFrames:current.frames,negativeControlCaught:true,negativeAuthenticatedFrames:old.frames,originalAuthenticatedFrames:prior.frames,originalStopped,negativeStopped,postStopDevices};
}
if(process.argv[1]===new URL(import.meta.url).pathname)process.stdout.write(JSON.stringify(verifyDragTarget(...process.argv.slice(2)))+'\n');
