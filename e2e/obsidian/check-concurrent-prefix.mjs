// Authenticate the actual prefix-before-local-token native window; final text stays mandatory.
import assert from 'node:assert/strict';
import {readFileSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {readCdpRecording} from './cdp-record.mjs';
import {acceptable,World} from './fileops.mjs';
import {blob} from './fileops-actions.mjs';
import {checkStoppedDevices} from './stopped-oracle.mjs';
import {ROOT} from './bench.mjs';
const [candidate,negative]=process.argv.slice(2);
for(const p of [candidate,negative])assert.ok(resolve(p).startsWith(ROOT+'/results/'));
const json=(p,n)=>JSON.parse(readFileSync(join(p,n),'utf8'));
function observations(dir,path){
 const out=[];let frames=0;
 for(const name of readdirSync(join(dir,'recordings')).filter(n=>/^cdp-.*\.ndjson$/.test(n))){
  const r=readCdpRecording(join(dir,'recordings',name),{allowTruncatedTail:true});frames+=r.frames.length;
  for(const f of r.frames){if(f.record.type!=='cdp.response')continue;
   const value=f.message.result?.result?.value;
   if(Array.isArray(value))for(const leaf of value)if(leaf?.path===path&&typeof leaf.text==='string')out.push({text:leaf.text,mono:f.record.monoNs});
  }
 }
 return{out,frames};
}
const old=json(negative,'result.json');assert.equal(old.steps,161);assert.equal(old.violations.length,1);assert.equal(old.violations[0].kind,'editor-wrong-text');
const base=blob(139,400),local=' zq146x651279',remote=' zq147x589707';
const original=observations(negative,'ro145 quill.md'),bad=base+remote.slice(0,6)+local;
assert.ok(original.out.filter(x=>x.text===bad).length>=2,'original native prefix must be observed and confirmed');
// Load the actual old source from its immutable capture, rather than duplicating its matcher.
const {acceptable:oldAcceptable}=await import(new URL('file://'+resolve(negative,'harness/fileops.mjs')));
const w=new World({devs:{},orig:new Map([['note.md',base]]),out:'',traceSrc:null});w.typed('note.md',local,'par');w.typed('note.md',remote,'par');
assert.equal(oldAcceptable(bad,w.lineage.get('note.md')),false);assert.equal(acceptable(bad,w.lineage.get('note.md')),true);
const r=json(candidate,'result.json');assert.deepEqual(r.violations,[]);assert.equal(r.harnessError,null);assert.equal(r.devices,2);
const fixture=JSON.parse(readFileSync(new URL('./replays/concurrent-prefix-reconnect.json',import.meta.url),'utf8'));
assert.deepEqual(json(candidate,'replay.json'),fixture);assert.equal(r.steps,fixture.length);
const captured=observations(candidate,'context draft (question).md');let windows=0;
// Every allowed window is computed only from the independent fixture inputs.
// Require a proper remote prefix before the other device's whole local token.
const expected=new Set();let bases=[base];
for(const group of fixture.filter(g=>g.op==='netSame-prefix')){
 const a=group.steps[1][0].text,b=group.steps[2][0].text;
 for(const prior of bases)for(const [first,second]of[[a,b],[b,a]])for(let n=1;n<first.length;n++)expected.add(prior+first.slice(0,n)+second);
 bases=bases.flatMap(prior=>[prior+a+b,prior+b+a]);
}
for(const o of captured.out)if(expected.has(o.text))windows++;
assert.ok(windows>0,'native proof must actually observe a concurrent prefix before a complete token');
const stopped=checkStoppedDevices(['a','b'].map(k=>r.label+'-'+k),join(candidate,'model.json'),join(candidate,'post-stop-concurrent-prefix.json'));
console.log(JSON.stringify({native:true,passed:true,violations:0,groups:r.steps,concurrentPrefixObservations:windows,authenticatedFrames:captured.frames,negativeControlCaught:true,negativeAuthenticatedFrames:original.frames,negativeConfirmedPrefixObservations:original.out.filter(x=>x.text===bad).length,postStopDevices:stopped}));
