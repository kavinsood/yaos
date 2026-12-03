import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {cpSync,mkdtempSync,mkdirSync,readFileSync,rmSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname,join} from 'node:path';
import {createJournal} from './journal.mjs';
import {captureAppInputs,captureDeviceInputs,captureInitialFixture,loadJournalReplay,normalizeExtraPlugins,verifyReplayDeviceInputs,verifyReplayFixtureInputs,verifyReplayHarnessInputs} from './replay-inputs.mjs';
const hash=path=>createHash('sha256').update(readFileSync(path)).digest('hex');
function fixture(overrides={}){
 const dir=mkdtempSync(join(tmpdir(),'yaos-strict-replay-')),bench=join(dir,'bench'),app=join(dir,'app/obsidian'),build=join(dir,'build'),vault=join(dir,'vault');
 const write=(path,value)=>{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,typeof value==='string'?value:JSON.stringify(value));};
 write(app,'pinned electron binary');write(join(dirname(app),'resources/app.asar'),'pinned bootstrap');write(join(dirname(app),'resources/obsidian.asar'),'pinned Obsidian body');
 write(join(build,'main.js'),'product main');write(join(build,'manifest.json'),{id:'yaos',version:'3.0.0'});
 for(const id of ['owner-plugin','yaos']){write(join(vault,'.obsidian/plugins',id,'main.js'),id==='yaos'?'product main':'owner plugin');write(join(vault,'.obsidian/plugins',id,'manifest.json'),{id,version:'3.0.0'});write(join(vault,'.obsidian/plugins',id,'styles.css'),id+' css');write(join(vault,'.obsidian/plugins',id,'data.json'),{token:'must-not-appear-in-capture'});}
 write(join(vault,'.obsidian/community-plugins.json'),['owner-plugin','yaos']);write(join(vault,'.obsidian/appearance.json'),{cssTheme:'Minimal'});write(join(vault,'.obsidian/themes/Minimal/theme.css'),'theme bytes');write(join(vault,'.obsidian/themes/Minimal/manifest.json'),{name:'Minimal'});
 write(join(vault,'.obsidian/app.json'),{trashOption:'local'});write(join(vault,'.obsidian/hotkeys.json'),{});write(join(vault,'.obsidian/core-plugins.json'),['file-explorer']);write(join(vault,'.obsidian/snippets/focus.css'),'focused style');write(join(vault,'alpha.md'),'initial note input');
 const appInputs=captureAppInputs({app,version:'1.14.5',benchRoot:bench,platform:'linux'}),assets=captureDeviceInputs(vault),snapshot={files:{'harness.mjs':'1'.repeat(64)}};
 const meta={label:'replay-test',relay:'https://relay.test',networkPlanSha256:null,networkReplayMode:false,replayInputsSchema:1,seed:23,vaultSeed:1,version:'1.14.5',profile:'disrupt',devices:['a','b'],extraPlugins:'',passwordStore:'basic',node:process.version,platform:process.platform,arch:process.arch,appInputs,buildSha256:hash(join(build,'main.js')),manifestSha256:hash(join(build,'manifest.json')),...overrides};
 const journalFile=join(dir,'capture.ndjson'),j=createJournal(journalFile,meta),action={dev:'a',op:'type',path:'n.md',text:'exact typed input'},group={op:'typed',steps:[[action]]};
 const initial=captureInitialFixture(vault),fixtures={a:initial,b:initial};
 j.append('session.inputs',{snapshot});j.append('setup.fixture.inputs',{schema:1,devices:fixtures});j.append('session.ready',{devices:{a:{inputAssets:assets},b:{inputAssets:assets}}});j.append('group.plan',{groupId:0,group});j.append('action.begin',{actionId:'0:0:0',groupId:0,stepId:0,actionIndex:0,action});j.append('action.end',{actionId:'0:0:0',status:'passed'});j.append('session.finish',{status:'passed'});j.close();
 return{dir,bench,app,build,vault,assets,fixtures,snapshot,meta,journalFile,group,write,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
test('strict journal replay verifies immutable inputs and derives the dispatched action script',()=>{
 const f=fixture();try{const replay=loadJournalReplay(f.journalFile,{current:f.meta});assert.deepEqual(replay.replay,[f.group]);assert.equal(replay.proof.mode,'strict-recorded-action-inputs');assert.equal(replay.proof.exactExecutionReplay,false);assert.equal(verifyReplayDeviceInputs(replay,'a',f.assets).immutableAssetsMatched,true);assert.equal(verifyReplayHarnessInputs(replay,f.snapshot).harnessInputsMatched,true);}finally{f.cleanup();}
});
test('strict replay rejects seed/vault/version/device/plugin-order/backend/runtime or product drift',()=>{
 const f=fixture();try{
  for(const[key,value]of [['relay','https://other.test'],['networkPlanSha256','a'.repeat(64)],['networkReplayMode',true],['seed',24],['vaultSeed',2],['version','1.15.0'],['profile','mixed'],['devices',['a','b','c']],['extraPlugins','dataview'],['passwordStore','kwallet6'],['node','v26.0.0'],['arch','other'],['buildSha256','f'.repeat(64)],['manifestSha256','e'.repeat(64)]])assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:value}}),undefined,key);
  const order={...f.meta,extraPlugins:'linter,dataview'};assert.notDeepEqual(normalizeExtraPlugins(order.extraPlugins),normalizeExtraPlugins('dataview,linter'));
 }finally{f.cleanup();}
});
test('app binary, bootstrap resources and selected ASAR bytes are mandatory strict inputs',()=>{
 for(const file of ['obsidian','resources/app.asar','resources/obsidian.asar']){const f=fixture();try{
  f.write(join(dirname(f.app),file),'changed runtime bytes');const appInputs=captureAppInputs({app:f.app,version:'1.14.5',benchRoot:f.bench,platform:'linux'});assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,appInputs}}),/binary\/resources\/ASAR differ/);
 }finally{f.cleanup();}}
 const f=fixture();try{f.write(join(f.bench,'asar/obsidian-1.14.5.asar'),'profile version body');const appInputs=captureAppInputs({app:f.app,version:'1.14.5',benchRoot:f.bench,platform:'linux'});assert.equal(appInputs.selectedAsar.source,'profile-copy');assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,appInputs}}),/ASAR differ/);}finally{f.cleanup();}
});
test('new-product variant permits only explicit product code/manifest changes, not other replay drift',()=>{
 const f=fixture();try{
  const current={...f.meta,buildSha256:'f'.repeat(64)};assert.throws(()=>loadJournalReplay(f.journalFile,{current}));const variant=loadJournalReplay(f.journalFile,{current,variant:true});assert.equal(variant.proof.mode,'new-product-variant');assert.equal(variant.proof.variant,true);assert.equal(variant.proof.exactExecutionReplay,false);assert.deepEqual(variant.proof.productDifferences,['buildSha256']);assert.throws(()=>loadJournalReplay(f.journalFile,{current:f.meta,variant:true}),/changed product/);
  const changed=structuredClone(f.assets);changed.assets['plugins/yaos/main.js']={sha256:'f'.repeat(64),bytes:10};assert.equal(verifyReplayDeviceInputs(variant,'a',changed,{variant:true}).variantProductAssets.length,1);assert.throws(()=>verifyReplayDeviceInputs(variant,'a',changed));
  changed.assets['plugins/owner-plugin/main.js']={sha256:'e'.repeat(64),bytes:20};assert.throws(()=>verifyReplayDeviceInputs(variant,'a',changed,{variant:true}),/owner-plugin/);
  assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...current,seed:24},variant:true}),/seed/);
 }finally{f.cleanup();}
});
test('plugin/theme assets and load order are strict, while state is hashed without leaking new grants',()=>{
 const f=fixture();try{
  assert.ok(!JSON.stringify(f.assets).includes('must-not-appear-in-capture'));assert.match(f.assets.stateHashes['plugins/yaos/data.json'].sha256,/^[a-f0-9]{64}$/);
  const replay=loadJournalReplay(f.journalFile,{current:f.meta});f.write(join(f.vault,'.obsidian/plugins/yaos/data.json'),{token:'new independent namespace grant'});const ready=captureDeviceInputs(f.vault);assert.equal(verifyReplayDeviceInputs(replay,'a',ready).volatileStateHashesCompared,false);
  const changed=structuredClone(ready);changed.enabledPlugins.reverse();assert.throws(()=>verifyReplayDeviceInputs(replay,'a',changed),/order/);
  f.write(join(f.vault,'.obsidian/themes/Minimal/theme.css'),'changed theme');assert.throws(()=>verifyReplayDeviceInputs(replay,'a',captureDeviceInputs(f.vault)),/theme/);
  assert.throws(()=>verifyReplayHarnessInputs(replay,{files:{'harness.mjs':'e'.repeat(64)}}),/harness/);
 }finally{f.cleanup();}
});
test('pre-start overlay predicts actual installed product assets without launching an app',()=>{
 const f=fixture();try{
  const original=join(f.dir,'generated-original');cpSync(f.vault,original,{recursive:true});rmSync(join(original,'.obsidian/plugins/yaos'),{recursive:true});f.write(join(original,'.obsidian/community-plugins.json'),['owner-plugin']);
  const predicted=captureDeviceInputs(original,{productBuild:f.build});assert.equal(predicted.assets['plugins/yaos/main.js'].sha256,f.meta.buildSha256);assert.deepEqual(predicted.enabledPlugins,['owner-plugin','yaos']);
  // The bench copies main/manifest only; an unrelated old style is not fabricated by the overlay.
  assert.equal(predicted.assets['plugins/yaos/styles.css'],undefined);
 }finally{f.cleanup();}
});
test('old journals lacking strict provenance are rejected rather than silently upgraded',()=>{
 const f=fixture();try{const path=join(f.dir,'legacy.ndjson'),meta={...f.meta};delete meta.replayInputsSchema;const j=createJournal(path,meta);j.close();assert.throws(()=>loadJournalReplay(path,{current:f.meta}),/old capture/);}finally{f.cleanup();}
});
test('pre-up application/plugin settings, hotkeys, themes and initial note bytes must match even with unchanged plugin versions',()=>{
 for(const file of ['.obsidian/plugins/owner-plugin/data.json','.obsidian/app.json','.obsidian/appearance.json','.obsidian/hotkeys.json','.obsidian/core-plugins.json','.obsidian/community-plugins.json','.obsidian/snippets/focus.css','alpha.md']){
  const f=fixture();try{const replay=loadJournalReplay(f.journalFile,{current:f.meta});f.write(join(f.vault,file),'changed input bytes');const changed=captureInitialFixture(f.vault);assert.throws(()=>verifyReplayFixtureInputs(replay,{a:changed,b:changed}),/pre-up fixture\/settings differ/);assert.equal(hash(join(f.vault,'.obsidian/plugins/owner-plugin/manifest.json')),f.assets.assets['plugins/owner-plugin/manifest.json'].sha256);}finally{f.cleanup();}
 }
});
test('pre-up enrollment exclusion is narrow and hashes no plaintext settings into the manifest',()=>{
 const f=fixture();try{
  const replay=loadJournalReplay(f.journalFile,{current:f.meta});assert.equal(verifyReplayFixtureInputs(replay,f.fixtures).initialFixtureInputsMatched,true);assert.ok(!JSON.stringify(f.fixtures).includes('must-not-appear-in-capture'));
  f.write(join(f.vault,'.obsidian/plugins/yaos/data.json'),{token:'fresh private enrollment'});const changed=captureInitialFixture(f.vault);assert.equal(verifyReplayFixtureInputs(replay,{a:changed,b:changed}).excludedEnrollmentState,true);assert.equal(changed.files['.obsidian/plugins/yaos/data.json'],undefined);assert.match(changed.files['.obsidian/plugins/owner-plugin/data.json'].sha256,/^[a-f0-9]{64}$/);
 }finally{f.cleanup();}
});
test('explicit network schedule replay must use acknowledged journals beside the original capture',()=>{
 const f=fixture();try{
  const recordings=join(f.dir,'recordings');mkdirSync(recordings);
  const control=createJournal(join(recordings,'network-control.ndjson'),{kind:'network-control',label:f.meta.label});
  for(const key of f.meta.devices){
   const sessionId='source-'+key,proxyRunId='run-'+key,path=join(recordings,'network-'+key+'.ndjson');
   control.append('network.configure',{device:key,config:{sessionId}});
   const network=createJournal(path,{component:'network',sessionId,proxyRunId,requestedJournalFile:path});network.append('network.session.end',{});network.close();
   control.append('network.ready',{device:key,ack:{sessionId,proxyRunId,error:null}});
  }
  control.close();
  const current={...f.meta,networkReplayMode:true,networkReplaySource:recordings};
  const replay=loadJournalReplay(f.journalFile,{current});
  assert.equal(replay.proof.networkReplay.requested,true);assert.equal(replay.proof.networkReplay.modeChanged,true);assert.deepEqual(Object.keys(replay.proof.networkReplay.devices),['a','b']);
  assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...current,networkReplaySource:f.dir}}),/adjacent|source|recording/);
  assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...current,networkPlanSha256:'e'.repeat(64)}}),/networkPlan/);
 }finally{f.cleanup();}
});

test('strict native scheduling inputs require explicit recorded parity; missing legacy modes mean ordinary input',()=>{
 const modes={watcherNativeBurst:true,pluginNativeBurst:true,rapidQuitFocusHotkey:{command:'editor:focus',modifiers:['Mod','Alt','Shift'],key:'F'}};
 for(const[key,value]of Object.entries(modes)){
  const f=fixture();try{
   const ordinary={...f.meta,watcherNativeBurst:false,pluginNativeBurst:false,rapidQuitFocusHotkey:false};
   assert.deepEqual(loadJournalReplay(f.journalFile,{current:ordinary}).proof.nativeSchedulingInputs,{watcherNativeBurst:false,pluginNativeBurst:false,rapidQuitFocusHotkey:false});
   assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:value}}),/native scheduling differs/);
   assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:value,buildSha256:'f'.repeat(64)},variant:true}),/native scheduling differs/);
  }finally{f.cleanup();}
  { const f=fixture({[key]:value});try{
   assert.deepEqual(loadJournalReplay(f.journalFile,{current:f.meta}).proof.nativeSchedulingInputs[key],value);
   for(const ordinary of [undefined,false])assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:ordinary}}),/native scheduling differs/);
   assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:false,buildSha256:'f'.repeat(64)},variant:true}),/native scheduling differs/);
  }finally{f.cleanup();} }
 }
});
test('malformed native modes and altered focus shortcut descriptor are rejected',()=>{
 for(const key of ['watcherNativeBurst','pluginNativeBurst','rapidQuitFocusHotkey']){
  const f=fixture({[key]:'true'});try{assert.throws(()=>loadJournalReplay(f.journalFile,{current:f.meta}),/invalid recorded native scheduling/);}finally{f.cleanup();}
 }
 for(const key of ['watcherNativeBurst','pluginNativeBurst','rapidQuitFocusHotkey']){const f=fixture();try{assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,[key]:null}}),/invalid current native scheduling/);}finally{f.cleanup();}}
 const descriptor={command:'editor:focus',modifiers:['Mod','Alt','Shift'],key:'F'},f=fixture({rapidQuitFocusHotkey:descriptor});try{
  assert.throws(()=>loadJournalReplay(f.journalFile,{current:{...f.meta,rapidQuitFocusHotkey:{...descriptor,key:'G'}}}),/native scheduling differs/);
 }finally{f.cleanup();}
});
