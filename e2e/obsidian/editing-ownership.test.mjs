import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
import {join,dirname} from 'node:path';

// Execute the actual production run block with inert dependencies, not a copy
// of its ownership algorithm. No app, CDP connection, timer or real I/O exists.
const source=readFileSync(new URL('./exp-edit.mjs',import.meta.url),'utf8').split('// ---- run ----\n')[1];
assert.ok(source?.includes('await runNativeEditing();'));
async function exercise(fault){
 const events=[],connections=[],orig=new Map([['note.md','base']]);let untilCalls=0,finishMonitor;
 const context={A:null,B:null,devs:null,stopMonitor:false,failed:false,model:new Map(),orig,notes:{},problems:[],actions:[],samples:[],nativeSaveReadHosts:null,
  NAME_A:'a',NAME_B:'b',SCENARIO:'concurrent',SEED:1,SECS:60,OUT:'/private/evidence',ORIG:'/private/originals',
  nativeFirstSaveEnabled:fault==='first-save-guard',NATIVE_SAVE_READ:fault==='save-read-guard',
  baseCopies:new Map(),seenNotices:new Set(),join,dirname,
  process:{argv:[],exitCode:undefined,exit(){throw Error('forced process.exit bypassed owned cleanup');}},console:{log(){},error(){}},
  device:()=>({asar:'1.15.0'}),assertNativeFirstSaveConfig(){throw Error('first-save live guard');},
  async drive(name){events.push('drive:'+name);if(fault==='B-initialization'&&name==='b')throw Error('B initialization');
   let closed;const o={c:{closed:new Promise(resolve=>closed=resolve)},async closeNotes(){},close(){events.push('close:'+name);closed();finishMonitor?.();}};connections.push(o);return o;},
  Dev:class{constructor(name,o){events.push('construct:'+name);if(fault==='B-constructor'&&name==='b')throw Error('B constructor');this.name=name;this.o=o;this.vault='/private/'+name;}
   async ev(js){if(js.includes('document.title'))return this.name==='b'?'1.14.5':'1.15.0';return [];}
   diskNotes(){return orig;}async status(){return {phase:'LIVE',counts:{conflictCopiesToday:0},notices:[]};}},
  async input(d,fn){return fn();},async sleep(){},restoreFiles:()=>[],readNotes:()=>orig,
  async until(fn){untilCalls++;if(fault==='setup-not-settled'&&untilCalls===1)return false;if(fault==='pending-monitor'&&untilCalls===2)throw Error('settle observation failed');return await fn();},
  monitor(){events.push('monitor:start');return fault==='pending-monitor'?new Promise(resolve=>finishMonitor=()=>{events.push('monitor:settled');resolve();}):Promise.resolve();},
  SCENARIOS:{concurrent:async()=>events.push('scenario')},finalText:()=> 'base',whose:()=> 'base',problem:p=>context.problems.push(p),
  mkdirSync(){},writeExpectedText(){},writeFileSync(file){events.push('evidence:'+file);if(fault==='evidence')throw Error('evidence failed');},
  existsSync:()=>false,saveIndexedDB:async()=>{},diskDiff:()=>[],copyFileSync(){},Buffer,
 };
 let error;try{await vm.runInNewContext('(async()=>{'+source+'})()',context,{timeout:1000});}catch(e){error=e;}
 return {events,connections,error,context};
}
for(const fault of ['B-initialization','B-constructor','first-save-guard','save-read-guard','evidence','pending-monitor'])test('production editing ownership closes acquired transports after '+fault,{timeout:2000},async()=>{
 const r=await exercise(fault);assert.ok(r.error);assert.equal(r.context.stopMonitor,true);
 const expected=fault==='B-initialization'?['close:a']:['close:a','close:b'];assert.deepEqual(r.events.filter(e=>e.startsWith('close:')),expected);
 if(fault==='pending-monitor'){assert.ok(r.events.indexOf('close:a')<r.events.indexOf('monitor:settled'),'close must release in-flight CDP observation before awaiting monitor');}
});
test('setup non-settle retains exit3 while naturally closing both transports',async()=>{
 const r=await exercise('setup-not-settled');assert.ifError(r.error);assert.equal(r.context.process.exitCode,3);assert.deepEqual(r.events.filter(e=>e.startsWith('close:')),['close:a','close:b']);assert.ok(!r.events.includes('scenario'));
});
test('ordinary successful scenario/evidence precedes closure and uses natural exitCode',async()=>{
 const r=await exercise();assert.ifError(r.error);assert.equal(r.context.process.exitCode,0);assert.equal(r.context.stopMonitor,true);
 assert.ok(r.events.indexOf('scenario')<r.events.findIndex(e=>e.startsWith('evidence:')));assert.ok(r.events.findLastIndex(e=>e.startsWith('evidence:'))<r.events.indexOf('close:a'));
 assert.deepEqual(r.events.filter(e=>e.startsWith('close:')),['close:a','close:b']);
});
