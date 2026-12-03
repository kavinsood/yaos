// Provenance gates for replayed action inputs. This does not promise identical OS/network execution.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,readdirSync} from 'node:fs';
import {homedir} from 'node:os';
import {dirname,join,resolve} from 'node:path';
import {isDeepStrictEqual} from 'node:util';
import {readJournal,recoverActionReplay} from './journal.mjs';
const sha256=bytes=>createHash('sha256').update(bytes).digest('hex');
const digest=path=>{const bytes=readFileSync(path);return{sha256:sha256(bytes),bytes:bytes.length};};
const sha=value=>assert.match(value??'',/^[a-f0-9]{64}$/,'replay input digest missing');
export function normalizeExtraPlugins(value=''){
 const plugins=Array.isArray(value)?value:String(value).split(',').map(v=>v.trim()).filter(Boolean);
 assert.ok(plugins.every(v=>typeof v==='string'&&/^[a-z0-9][a-z0-9-]*$/.test(v)),'invalid extra plugin identifier');
 assert.equal(new Set(plugins).size,plugins.length,'duplicate extra plugin identifier');return plugins;
}
export function captureAppInputs({app,version,benchRoot=join(homedir(),'yaos-bench'),platform=process.platform}){
 assert.ok(typeof app==='string'&&app.length>0,'actual Obsidian app path required');assert.match(version,/^\d+\.\d+\.\d+$/);
 app=resolve(app);const resources=platform==='darwin'?resolve(dirname(app),'../Resources'):join(dirname(app),'resources');
 const resourceFiles={};for(const name of ['app.asar','obsidian.asar']){const path=join(resources,name);resourceFiles[name]={path,...digest(path)};}
 const profileName='obsidian-'+version+'.asar';
 const override=[join(benchRoot,'asar',profileName),join(dirname(app),profileName)].find(existsSync);
 const selectedPath=override??join(resources,'obsidian.asar');
 return{schema:1,app:{path:app,...digest(app)},resources:resourceFiles,selectedAsar:{file:override?profileName:'obsidian.asar',source:override?'profile-copy':'bundled',path:selectedPath,...(override?digest(selectedPath):resourceFiles['obsidian.asar'])}};
}
function regular(path){const st=lstatSync(path);assert.ok(st.isFile()&&!st.isSymbolicLink(),'plugin/theme input must be a regular local file');return digest(path);}
export function captureDeviceInputs(vault,{productBuild}={}){
 const ob=join(resolve(vault),'.obsidian'),assets={},stateHashes={};
 const enabledPath=join(ob,'community-plugins.json');
 const enabled=existsSync(enabledPath)?JSON.parse(readFileSync(enabledPath,'utf8')):[];assert.ok(Array.isArray(enabled)&&enabled.every(id=>typeof id==='string'));
 for(const folder of ['plugins','themes']){
  const base=join(ob,folder);if(!existsSync(base))continue;
  assert.ok(lstatSync(base).isDirectory()&&!lstatSync(base).isSymbolicLink(),'plugin/theme directory must be local');
  for(const entry of readdirSync(base,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
   assert.ok(entry.isDirectory()&&!entry.isSymbolicLink(),'plugin/theme entry must be a local directory');
   const names=folder==='plugins'?['main.js','manifest.json','styles.css']:['manifest.json','theme.css'];
   for(const name of names){const path=join(base,entry.name,name);if(existsSync(path))assets[folder+'/'+entry.name+'/'+name]=regular(path);}
   // State is hashed, never copied to this metadata. YAOS state contains new
   // namespace/grant material on each fresh replay and is intentionally not an immutable code input.
   const state=join(base,entry.name,'data.json');if(folder==='plugins'&&existsSync(state))stateHashes[folder+'/'+entry.name+'/data.json']=regular(state);
  }
 }
 if(productBuild){for(const name of ['main.js','manifest.json'])assets['plugins/yaos/'+name]=regular(join(productBuild,name));if(!enabled.includes('yaos'))enabled.push('yaos');}
 for(const id of enabled){assert.ok(/^[a-z0-9][a-z0-9-]*$/.test(id),'invalid enabled plugin identifier');assert.ok(assets['plugins/'+id+'/main.js']&&assets['plugins/'+id+'/manifest.json'],'enabled plugin has no captured code/manifest: '+id);}
 const appearancePath=join(ob,'appearance.json');let theme=null;
 if(existsSync(appearancePath)){const appearance=JSON.parse(readFileSync(appearancePath,'utf8'));theme=appearance.cssTheme??null;}
 return{schema:1,enabledPlugins:[...enabled],theme,assets,stateHashes,limits:'Ready-time code/manifests, enabled order and selected theme are immutable replay inputs. Initial application/plugin settings are checked separately in setup.fixture.inputs before startup. Ready-time data.json is hashed only because initialization/enrollment can rewrite runtime state.'};
}
export function captureInitialFixture(vault){
 const root=resolve(vault),files={},excluded=['.obsidian/plugins/yaos/data.json'];
 assert.ok(lstatSync(root).isDirectory()&&!lstatSync(root).isSymbolicLink(),'fixture root must be local');
 const walk=(dir,prefix='')=>{for(const entry of readdirSync(dir,{withFileTypes:true}).sort((a,b)=>a.name.localeCompare(b.name))){
  const file=prefix+entry.name,path=join(dir,entry.name);assert.ok(!entry.isSymbolicLink(),'initial fixture contains a symlink');
  if(entry.isDirectory())walk(path,file+'/');else{assert.ok(entry.isFile(),'initial fixture contains a non-file entry');if(!excluded.includes(file))files[file]=regular(path);}
 }};walk(root);
 return{schema:1,files,excluded,limits:'Exact pre-up generated fixture bytes, including application/plugin settings and note inputs, are compared by digest. YAOS enrollment state is excluded; no configuration or note plaintext is copied into this manifest.'};
}
function appSignature(inputs){
 assert.equal(inputs?.schema,1,'capture lacks strict app/resource provenance');sha(inputs.app?.sha256);
 assert.deepEqual(Object.keys(inputs.resources??{}).sort(),['app.asar','obsidian.asar']);
 const resources=Object.fromEntries(Object.entries(inputs.resources).map(([name,value])=>{sha(value.sha256);assert.ok(Number.isSafeInteger(value.bytes)&&value.bytes>=0);return[name,{sha256:value.sha256,bytes:value.bytes}];}));
 sha(inputs.selectedAsar?.sha256);assert.ok(['bundled','profile-copy'].includes(inputs.selectedAsar?.source));
 return{app:{sha256:inputs.app.sha256,bytes:inputs.app.bytes},resources,selectedAsar:{file:inputs.selectedAsar.file,source:inputs.selectedAsar.source,sha256:inputs.selectedAsar.sha256,bytes:inputs.selectedAsar.bytes}};
}
function verifyRecordedNetworkSource(file,current,meta){
 assert.equal(typeof meta.networkReplayMode,'boolean','capture lacks strict network-mode provenance');
 assert.equal(typeof current.networkReplayMode,'boolean','current network mode missing');
 if(!current.networkReplayMode){assert.equal(meta.networkReplayMode,false,'strict replay cannot silently replace a recorded network replay with fresh scheduling');return{requested:false,modeChanged:false};}
 assert.ok(typeof current.networkReplaySource==='string'&&current.networkReplaySource.length>0,'explicit network replay source missing');
 const directory=join(dirname(resolve(file)),'recordings');assert.equal(resolve(current.networkReplaySource),directory,'network replay must target the original capture adjacent to the source action journal');
 const st=lstatSync(directory);assert.ok(st.isDirectory()&&!st.isSymbolicLink(),'network replay source must be a local capture directory');
 const stable=path=>{
  const info=lstatSync(path);assert.ok(info.isFile()&&!info.isSymbolicLink()&&info.nlink===1,'network replay input must be a regular local capture file');
  assert.equal(info.mode&0o077,0,'network replay source is not private');
  const before=digest(path),parsed=readJournal(path,{allowTruncatedTail:true});assert.deepEqual(digest(path),before,'network replay source changed during preflight');return{parsed,digest:before.sha256};
 };
 const control=stable(join(directory,'network-control.ndjson'));assert.equal(control.parsed.records[0].data.kind,'network-control');assert.equal(control.parsed.records[0].data.label,meta.label,'network replay control belongs to another action capture');
 const configured=new Map(control.parsed.records.filter(r=>r.type==='network.configure').map(r=>[r.data.device,r.data]));
 assert.deepEqual([...configured.keys()].sort(),[...meta.devices].sort(),'network replay device coverage differs');
 const devices={};
 for(const key of meta.devices){
  const expected='network-'+key+'.ndjson',config=configured.get(key),input=stable(join(directory,expected)),header=input.parsed.records[0].data;
  assert.equal(header.component,'network');assert.equal(header.sessionId,config.config.sessionId,'network replay device session differs');
  assert.equal(header.requestedJournalFile?.split(/[\\/]/).at(-1),expected,'network replay journal filename differs');
  const ready=control.parsed.records.findLast(r=>r.type==='network.ready'&&r.data.device===key);assert.ok(ready?.data.ack,'network replay source was never acknowledged');
  assert.equal(header.proxyRunId,ready.data.ack.proxyRunId,'network replay proxy identity differs');
  assert.equal(ready.data.ack.sessionId,header.sessionId);assert.ok(!ready.data.ack.error,'network replay source recorded a proxy failure');
  assert.ok(!input.parsed.records.some(r=>['network.divergence','network.config.error','network.error'].includes(r.type)),'network replay source is divergent or failed');
  devices[key]={journalId:input.parsed.journalId,lastHash:input.parsed.lastHash,sha256:input.digest,sessionId:header.sessionId,proxyRunId:header.proxyRunId,truncatedTail:input.parsed.truncatedTail};
 }
 return{requested:true,modeChanged:!meta.networkReplayMode,sourceDirectory:directory,controlJournalId:control.parsed.journalId,controlLastHash:control.parsed.lastHash,controlSha256:control.digest,devices,exactObservedNetworkReplay:false,limits:'Explicit recorded proxy-delay schedule replay; live internet/TLS/relay timing and OS scheduling remain external.'};
}
// A native scheduling mode changes behavioral inputs even when the declared
// action text is unchanged. Product-variant replay never relaxes this parity.
export function verifyNativeSchedulingInputs(recorded,current){
 const matched={};
 for(const key of ['watcherNativeBurst','pluginNativeBurst']){
  const previous=recorded[key]===undefined?false:recorded[key],next=current[key]===undefined?false:current[key];
  assert.equal(typeof previous,'boolean','invalid recorded native scheduling mode: '+key);
  assert.equal(typeof next,'boolean','invalid current native scheduling mode: '+key);
  assert.equal(next,previous,'strict replay native scheduling differs: '+key);
  matched[key]=previous;
 }
 const key='rapidQuitFocusHotkey',previous=recorded[key]===undefined?false:recorded[key],next=current[key]===undefined?false:current[key];
 for(const [label,value]of [['recorded',previous],['current',next]])assert.ok(value===false||(value&&typeof value==='object'&&!Array.isArray(value)&&typeof value.command==='string'&&Array.isArray(value.modifiers)&&typeof value.key==='string'),'invalid '+label+' native scheduling mode: '+key);
 assert.deepEqual(next,previous,'strict replay native scheduling differs: '+key);
 matched[key]=previous;
 return matched;
}
export function loadJournalReplay(file,{current,variant=false}={}){
 assert.ok(current,'current replay inputs required');const sourceDigest=digest(file),parsed=readJournal(file,{allowTruncatedTail:true}),recovered=recoverActionReplay(parsed),meta=recovered.report.metadata;
 assert.deepEqual(digest(file),sourceDigest,'source journal changed during replay preflight');
 assert.equal(meta.replayInputsSchema,1,'old capture has no strict replay-input provenance; use action-only JSON replay honestly');
 for(const key of ['seed','vaultSeed','version','profile','passwordStore','node','platform','arch','relay','networkPlanSha256']){assert.ok(meta[key]!==undefined,'strict replay metadata missing '+key);assert.deepEqual(current[key],meta[key],'strict replay input differs: '+key);}
 assert.ok(typeof meta.relay==='string'&&meta.relay.length>0,'strict replay relay URL missing');if(meta.networkPlanSha256!==null)sha(meta.networkPlanSha256);
 const nativeSchedulingInputs=verifyNativeSchedulingInputs(meta,current);
 const networkReplay=verifyRecordedNetworkSource(file,current,meta);
 assert.deepEqual(current.devices,meta.devices,'strict replay device matrix differs');
 assert.deepEqual(normalizeExtraPlugins(current.extraPlugins),normalizeExtraPlugins(meta.extraPlugins),'strict replay extra plugin order differs');
 assert.deepEqual(appSignature(current.appInputs),appSignature(meta.appInputs),'strict replay app binary/resources/ASAR differ');
 const productDifferences=[];for(const key of ['buildSha256','manifestSha256']){sha(current[key]);sha(meta[key]);if(current[key]!==meta[key])productDifferences.push(key);}
 if(variant)assert.ok(productDifferences.length>0,'--replay-variant requires a changed product build');
 else assert.deepEqual(productDifferences,[],'strict replay product differs; a fixed-build proof requires explicit --replay-variant');
 const inputs=parsed.records.find(r=>r.type==='session.inputs');assert.ok(inputs?.data.snapshot?.files,'strict replay lacks the captured harness input map');
 const ready=parsed.records.find(r=>r.type==='session.ready');assert.ok(ready?.data.devices,'strict replay lacks captured device plugin/theme provenance');
 const fixture=parsed.records.find(r=>r.type==='setup.fixture.inputs');assert.equal(fixture?.data.schema,1,'strict replay lacks exact pre-up fixture/settings provenance');
 for(const key of meta.devices){assert.equal(fixture.data.devices?.[key]?.schema,1,'strict replay fixture provenance missing for '+key);assert.ok(Object.keys(fixture.data.devices[key].files??{}).length>0,'strict replay fixture file map empty');}
 for(const key of meta.devices)assert.equal(ready.data.devices[key]?.inputAssets?.schema,1,'strict replay device assets missing for '+key);
 assert.ok(recovered.replay.length>0,'capture has no dispatched action inputs to replay');
 return{replay:recovered.replay,metadata:meta,ready:ready.data,sourceFixtures:fixture.data.devices,sourceSnapshot:inputs.data.snapshot,recovery:recovered.report,proof:{schema:1,mode:variant?'new-product-variant':'strict-recorded-action-inputs',sourceJournal:resolve(file),sourceJournalSha256:sourceDigest.sha256,sourceJournalId:parsed.journalId,sourceLastHash:parsed.lastHash,productDifferences,variant:!!variant,relay:meta.relay,networkPlanSha256:meta.networkPlanSha256,networkReplay,nativeSchedulingInputs,exactExecutionReplay:false,limits:'Strictly verifies the recorded app/resources, relay, network plan bytes, selected action inputs, pre-up generated fixture/settings bytes, plugin/theme assets and harness. Any explicit recorded-network scheduling-mode change is reported separately. Fresh labels/namespaces/grants/profile paths/CDP ports differ deliberately; post-start plugin initialization state and internet/TLS/OS scheduling are external.'}};
}
export function verifyReplayFixtureInputs(capture,currentFixtures){
 assert.deepEqual(Object.keys(currentFixtures).sort(),[...capture.metadata.devices].sort(),'strict replay fixture device coverage differs');
 for(const key of capture.metadata.devices){
  const previous=capture.sourceFixtures?.[key],current=currentFixtures[key];assert.equal(previous?.schema,1,'capture lacks pre-up settings provenance');assert.equal(current?.schema,1);
  assert.deepEqual(current.excluded,['.obsidian/plugins/yaos/data.json']);assert.deepEqual(previous.excluded,current.excluded,'fixture exclusion policy changed');
  for(const files of [previous.files,current.files])for(const [file,value]of Object.entries(files)){
   assert.ok(file&&!file.startsWith('/')&&file.split(/[\\/]/).every(part=>part&&part!=='.'&&part!=='..'),'unsafe fixture input path');sha(value.sha256);assert.ok(Number.isSafeInteger(value.bytes)&&value.bytes>=0);
  }
  assert.deepEqual(current.files,previous.files,'strict replay pre-up fixture/settings differ on '+key);
 }
 return{initialFixtureInputsMatched:true,devices:capture.metadata.devices,comparedFiles:Object.fromEntries(capture.metadata.devices.map(key=>[key,Object.keys(currentFixtures[key].files).length])),excludedEnrollmentState:true};
}
export function verifyReplayDeviceInputs(capture,key,currentAssets,{variant=false}={}){
 const previous=capture.ready?.devices?.[key]?.inputAssets;assert.equal(previous?.schema,1,'captured device immutable inputs missing');assert.equal(currentAssets?.schema,1);
 assert.deepEqual(currentAssets.enabledPlugins,previous.enabledPlugins,'strict replay enabled plugin order differs on '+key);assert.equal(currentAssets.theme,previous.theme,'strict replay selected theme differs on '+key);
 const changed=[];const paths=new Set([...Object.keys(previous.assets),...Object.keys(currentAssets.assets)]);
 for(const file of paths){
  const before=previous.assets[file],after=currentAssets.assets[file];if(isDeepStrictEqual(before,after))continue;
  if(variant&&['plugins/yaos/main.js','plugins/yaos/manifest.json'].includes(file)&&before&&after){changed.push(file);continue;}
  assert.deepEqual(after,before,'strict replay plugin/theme code differs: '+key+'/'+file);
 }
 return{device:key,immutableAssetsMatched:true,variantProductAssets:changed,volatileStateHashesCompared:false};
}
export function verifyReplayHarnessInputs(capture,snapshot){
 assert.ok(snapshot?.files&&capture.sourceSnapshot?.files,'strict replay harness inputs missing');
 assert.deepEqual(snapshot.files,capture.sourceSnapshot.files,'strict replay harness source/resource inputs differ');
 return{harnessInputsMatched:true,files:Object.keys(snapshot.files).length};
}
