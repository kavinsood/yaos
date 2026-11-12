// Native title focus must be acknowledged on the intended note before any rename input.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {checkModelFiles,checkStoppedDevices} from './stopped-oracle.mjs';
import {readCdpRecording} from './cdp-record.mjs';
const [candidate,negative] = process.argv.slice(2);
for (const p of [candidate,negative]) assert.ok(resolve(p).startsWith(ROOT+'/results/'));
const json=(d,n)=>JSON.parse(readFileSync(join(d,n),'utf8'));
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const old=json(negative,'result.json');assert.equal(old.steps,99);assert.equal(old.violations.length,1);
const oldModel=json(negative,'model.json');
for(const k of ['a','b'])checkModelFiles(device(old.label+'-'+k).vault,oldModel);
let polls=0,clicks=0,renameInputs=0,authenticatedFrames=0;
const dir=join(negative,'recordings');
for(const file of readdirSync(dir).filter(x=>/^cdp-.*ndjson$/.test(x))){
 const r=readCdpRecording(join(dir,file));authenticatedFrames+=r.frames.length;const commands=new Map();
 for(const frame of r.frames){const m=frame.message;
  if(frame.record.type==='cdp.command')commands.set(m.id,frame);
  else if(frame.record.type==='cdp.response'){
   const c=commands.get(m.id);if(c?.record.data.context?.actionId!=='99:1:0')continue;
   if(c.message.method==='Input.dispatchMouseEvent'&&c.message.params.type==='mousePressed')clicks++;
   if(c.message.method==='Input.insertText'||c.message.method==='Input.dispatchKeyEvent')renameInputs++;
   if(c.message.params?.expression?.includes('document.activeElement?.classList.contains("inline-title")')){polls++;assert.equal(m.result?.result?.value,false);}
  }
 }
}
assert.equal(clicks,1);assert.equal(renameInputs,0);assert.ok(polls>50);
assert.notEqual(hash(join(negative,'harness/fileops-actions.mjs')),hash(new URL('./fileops-actions.mjs',import.meta.url)));
const r=json(candidate,'result.json');assert.equal(r.steps,10);assert.equal(r.devices,2);assert.equal(r.harnessError,null);assert.deepEqual(r.violations,[]);
assert.deepEqual(json(candidate,'replay.json'),JSON.parse(readFileSync(new URL('./replays/title-focus-split-scroll.json',import.meta.url),'utf8')));
assert.equal(r.coverage['split'],2);assert.equal(r.coverage['reload'],1);assert.equal(r.coverage['rename.title'],3);assert.equal(r.coverage['rename.title.nativePointer'],3);assert.equal(r.coverage['notice.nativeCopyPath'],3);assert.equal(r.coverage['rename.title.noticeBlocked'],3);assert.ok(r.coverage['rename.title.noticeDismissed']>=3);
const rows=readFileSync(join(candidate,'title-focus.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
const good=rows.filter(row=>row.receipt.focused&&row.receipt.path===row.path&&['pointerdown','pointerup'].every(k=>row.receipt.events[k]?.title&&row.receipt.events[k].path===row.path));
assert.equal(good.length,3);assert.equal(new Set(good.map(x=>x.device)).size,2);
for(const row of good){assert.ok(row.blockedPolls>0);assert.ok(row.noticePolls>0);for(const key of ['pointerdown','pointerup']){assert.equal(row.receipt.events[key].x,row.point.x);assert.equal(row.receipt.events[key].y,row.point.y);}}
for(const t of Object.values(r.trace))assert.equal(t.openDocInGap,0);
const postStopDevices=checkStoppedDevices(['a','b'].map(k=>r.label+'-'+k),join(candidate,'model.json'),join(candidate,'post-stop-title-focus.json'));
console.log(JSON.stringify({native:true,passed:true,violations:0,groups:10,focusedTitleRenames:3,scrolledTitleWindows:3,splitPanes:2,negativeControlCaught:true,negative:resolve(negative),negativeAuthenticatedFrames:authenticatedFrames,negativeClicks:clicks,negativeFailedFocusPolls:polls,negativeRenameInputs:renameInputs,postStopDevices,actionModuleSha256:hash(new URL('./fileops-actions.mjs',import.meta.url))}));
