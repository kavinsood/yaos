// Validate the captured inputs, not the product oracle or OS scheduling determinism.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {existsSync,lstatSync,readFileSync,readdirSync,writeFileSync} from 'node:fs';
import {basename,dirname,join,relative,resolve,sep} from 'node:path';
import {readJournal,recoverActionReplay} from './journal.mjs';
import * as Cdp from './cdp-record.mjs';
import {getCdpRecordingFailures} from './cdp.mjs';
import {networkControlHash} from './net-schedule.mjs';
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const badTypes=new Set(['network.divergence','network.config.error','network.error','cdp.recording.failed','cdp.recorder.error','journal.error']);
const disruptions=new Set(['restart','reload','workerCrash','engineRestart','plugin']);

export function validateRecording(directory,{requireFinished=false}={}){
 const root=resolve(directory),inputs=[];
 const local=(file,{privateFile=true,directory=false}={})=>{
  file=resolve(file);assert.ok(file===root||file.startsWith(root+sep),'recording evidence escapes result directory');
  const rel=relative(root,file);let at=root;
  for(const part of rel?rel.split(sep):[]){at=join(at,part);assert.ok(!lstatSync(at).isSymbolicLink(),'recording evidence contains a symlink');}
  const st=lstatSync(file);assert.ok(directory?st.isDirectory():st.isFile(),'recording evidence has the wrong file type');
  if(privateFile&&!directory){assert.equal(st.mode&0o077,0,'recording evidence is not private');assert.equal(st.nlink,1,'recording evidence has external hard links');}
  if(process.getuid)assert.equal(st.uid,process.getuid(),'recording evidence has a different owner');
  if(!directory)inputs.push({file:relative(root,file),bytes:st.size,sha256:hash(readFileSync(file))});
  return file;
 };
 assert.ok(lstatSync(root).isDirectory()&&!lstatSync(root).isSymbolicLink(),'result directory must be a real local directory');
 const recordings=local(join(root,'recordings'),{directory:true});assert.equal(lstatSync(recordings).mode&0o077,0,'recordings directory must be private');
 // Check every traversed component before decrypting any referenced payload.
 const walk=dir=>{for(const entry of readdirSync(dir,{withFileTypes:true})){
  const path=join(dir,entry.name);assert.ok(!entry.isSymbolicLink(),'recording evidence contains a symlink');
  if(entry.isDirectory()){local(path,{directory:true});walk(path);}else local(path);
 }};walk(recordings);
 const actionPath=local(join(root,'action-journal.ndjson'));
 const action=readJournal(actionPath,{allowTruncatedTail:!requireFinished});const recovered=recoverActionReplay(action);
 const meta=action.records[0].data;
 assert.ok(Number.isSafeInteger(meta.seed)&&Number.isSafeInteger(meta.vaultSeed),'session/vault RNG seeds missing');
 assert.ok(typeof meta.version==='string'&&Array.isArray(meta.devices)&&meta.devices.length>=2&&meta.devices.length<=3,'session app/device metadata missing');
 assert.match(meta.buildSha256??'',/^[a-f0-9]{64}$/,'exact build digest missing');
 const source=action.records.find(r=>r.type==='session.inputs');assert.ok(source,'harness snapshot provenance missing');
 const snapshotPath=local(join(root,'harness-snapshot.json'),{privateFile:false});
 assert.equal(hash(readFileSync(snapshotPath)),source.data.snapshotSha256,'harness snapshot changed');
 const snapshot=JSON.parse(readFileSync(snapshotPath,'utf8'));assert.deepEqual(snapshot,source.data.snapshot,'harness snapshot metadata changed');
 assert.ok(snapshot.files&&Object.keys(snapshot.files).length>0,'harness source input list missing');
 for(const [file,sha]of Object.entries(snapshot.files)){
  assert.ok(file&&!file.startsWith('/')&&file.split(/[\\/]/).every(part=>part&&part!=='.'&&part!=='..'),'unsafe harness input path');
  assert.match(sha,/^[a-f0-9]{64}$/);const path=local(join(root,'harness',file),{privateFile:false});assert.equal(hash(readFileSync(path)),sha,'captured harness input changed: '+file);
 }
 const ready=action.records.find(r=>r.type==='session.ready');
 if(ready)for(const key of meta.devices){const d=ready.data.devices?.[key];assert.ok(d,'ready device metadata missing');assert.equal(d.installedBuildSha256,meta.buildSha256,'a device used another build');}
 if(requireFinished){assert.ok(recovered.report.sessionFinished,'action session did not finish');assert.deepEqual(recovered.report.uncertainActionIds,[],'finished capture contains unacknowledged actions');}
 for(const record of action.records)assert.ok(!badTypes.has(record.type),'recorder failure in action journal');
 const recorderFailures=getCdpRecordingFailures().filter(f=>f.recordingPath&&resolve(f.recordingPath).startsWith(recordings+sep));
 assert.deepEqual(recorderFailures,[],'CDP recorder failed during this process');
 const actionStarts=new Map(action.records.filter(r=>r.type==='action.begin').map(r=>[r.data.actionId,r]));
 const actionEnds=new Map(action.records.filter(r=>r.type==='action.end').map(r=>[r.data.actionId,r]));
 const cdpFiles=readdirSync(recordings).filter(n=>/^cdp-.*\.ndjson$/.test(n)).sort();
 if(ready)assert.ok(cdpFiles.length>0,'ready app session has no CDP command journals');
 const cdp=[];let verifiedPayloads=0;
 for(const file of cdpFiles){
  const path=join(recordings,file),capture=Cdp.verifyCdpRecording(path,{allowTruncatedTail:!requireFinished});verifiedPayloads+=capture.payloadsVerified;
  const header=capture.records[0].data;assert.equal(header.kind,'cdp');assert.equal(header.encryptedPayloads,true,'CDP plaintext capture is not accepted');
  const commands=new Map(),responses=new Set(),timeouts=new Set(),sendFailures=new Set();const closures=[];let closeRequested=false;
  for(const record of capture.records){const d=record.data;
   assert.ok(!badTypes.has(record.type),'CDP recorder failure recorded');
   if(record.type==='session.start')continue;
   assert.equal(d.connectionId,header.connectionId,'CDP connection identity changed');assert.equal(d.port,header.port,'CDP port identity changed');
   if(record.type==='cdp.command'){
    assert.ok(Number.isSafeInteger(d.id)&&typeof d.method==='string'&&!commands.has(d.id),'CDP command identity missing or repeated');
    commands.set(d.id,record);
    if(d.context?.phase==='action'){const begin=actionStarts.get(d.context.actionId);assert.ok(begin,'CDP input lacks durable action dispatch');assert.equal(d.context.device,begin.data.action.dev,'CDP action device identity changed');assert.equal(d.context.group,begin.data.groupId,'CDP group identity changed');assert.equal(d.context.step,begin.data.stepId,'CDP step identity changed');}
   }
   if(record.type==='cdp.response'){assert.ok(commands.has(d.id)&&!responses.has(d.id),'CDP response lacks a unique command');responses.add(d.id);}
   if(record.type==='cdp.timeout'){assert.ok(commands.has(d.id),'timeout lacks a dispatched command');timeouts.add(d.id);}
   if(record.type==='cdp.send.failed'){assert.ok(commands.has(d.id),'send failure lacks a dispatched command');sendFailures.add(d.id);}
   if(record.type==='cdp.close.request')closeRequested=true;
   if(record.type==='cdp.closed'){
    const during=[];
    const deviceKey=Object.keys(ready?.data.devices??{}).find(key=>ready.data.devices[key].port===header.port)??[...commands.values()].findLast(r=>r.data.context?.device)?.data.context.device;
    for(const[id,begin]of actionStarts){const end=actionEnds.get(id);if(begin.data.action.dev===deviceKey&&disruptions.has(begin.data.action.op)&&BigInt(begin.monoNs)<=BigInt(record.monoNs)&&(!end||BigInt(end.monoNs)>=BigInt(record.monoNs)))during.push(id);}
    closures.push({code:d.code,pendingIds:d.pendingIds??[],requestedByHarness:closeRequested,disruptionActionIds:during});
   }
  }
  const unacknowledged=[...commands].filter(([id])=>!responses.has(id)).map(([id,r])=>({id,method:r.data.method,actionId:r.data.context?.actionId??null,outcome:timeouts.has(id)?'timeout':sendFailures.has(id)?'send-failed':closures.length?'target-disconnected':'unknown'}));
  cdp.push({file,connectionId:header.connectionId,port:header.port,commands:commands.size,responses:responses.size,timeouts:timeouts.size,unacknowledged,closures,openPrefix:closures.length===0,truncatedTail:capture.truncatedTail,lastHash:capture.lastHash});
 }
 const control=readJournal(local(join(recordings,'network-control.ndjson')),{allowTruncatedTail:!requireFinished});
 assert.equal(control.records[0].data.kind,'network-control');
 const configs=new Map();for(const record of control.records){assert.ok(!badTypes.has(record.type),'network controller failure recorded');if(record.type==='network.configure'){assert.ok(!configs.has(record.data.device),'device proxy configured twice without a fresh session');configs.set(record.data.device,record.data);}}
 assert.deepEqual([...configs.keys()].sort(),[...meta.devices].sort(),'proxy/device coverage differs from action session');
 const networkState=JSON.parse(readFileSync(local(join(recordings,'network-session.json')),'utf8'));
 assert.equal(networkState.schema,1);assert.equal(networkState.label,meta.label);
 const network=[];
 for(const[key,configured]of configs){
  const state=networkState.paths?.[key];assert.ok(state,'proxy journal absent from network snapshot');
  assert.equal(resolve(configured.config.journalFile),resolve(state.journal),'proxy journal filename changed');
  assert.deepEqual(state.config,configured.config,'proxy controls changed outside captured setup');
  assert.equal(state.proxy,configured.proxy,'proxy port changed');
  const expected=join(recordings,'network-'+key+'.ndjson');assert.equal(resolve(state.journal),expected,'proxy journal must live in its local device recording path');
  const capture=readJournal(local(expected),{allowTruncatedTail:!requireFinished});
  const header=capture.records[0].data;assert.equal(header.component,'network');assert.equal(header.sessionId,configured.config.sessionId,'proxy session identity differs');assert.equal(resolve(header.requestedJournalFile),expected,'proxy captured another journal');
  const cfg=capture.records.filter(r=>r.type==='network.config');assert.ok(cfg.length>0,'proxy never recorded its active controls');
  for(const r of cfg){assert.deepEqual(r.data.control,configured.config,'proxy used another delay/replay configuration');assert.equal(r.data.configHash,networkControlHash(configured.config));}
  if(configured.config.replayFile)local(configured.config.replayFile);
  const acknowledged=control.records.some(r=>r.type==='network.ready'&&r.data.device===key);
  if(acknowledged)assert.ok(state.ack,'acknowledged proxy lacks a captured latest acknowledgement');
  if(state.ack){assert.ok(!state.ack.error,'proxy reported a recorder/configuration failure');assert.equal(state.ack.sessionId,header.sessionId);assert.equal(state.ack.configHash,networkControlHash(configured.config));}
  for(const record of capture.records)assert.ok(!badTypes.has(record.type),'network replay/config/recorder failure recorded');
  const complete=capture.records.some(r=>r.type==='network.session.end');
  network.push({device:key,file:basename(expected),config:configured.config,complete,openPrefix:!complete,truncatedTail:capture.truncatedTail,lastHash:capture.lastHash,connections:capture.records.filter(r=>r.type==='network.connection').length,injectedUnits:capture.records.filter(r=>r.type==='network.unit.schedule').length,transportErrors:capture.records.filter(r=>r.type==='network.connection.error').length});
 }
 let oracle=null;const resultFile=join(root,'result.json');if(existsSync(resultFile)){const result=JSON.parse(readFileSync(local(resultFile,{privateFile:false}),'utf8'));oracle={harnessError:result.harnessError??null,violations:result.violations?.length??null};}
 const untorn=!action.truncatedTail&&!control.truncatedTail&&cdp.every(c=>!c.truncatedTail)&&network.every(n=>!n.truncatedTail);
 if(requireFinished)assert.ok(oracle,'finished session lacks its product-oracle result');
 const sessionPassed=untorn&&recovered.report.sessionStatus==='passed'&&recovered.report.failedActionIds.length===0&&recovered.report.uncertainActionIds.length===0&&!!oracle&&oracle.harnessError===null&&oracle.violations===0;
 return{schema:1,recordingQualityGreen:true,sessionPassed,requireFinished,journalId:action.journalId,sessionStatus:recovered.report.sessionStatus,setupReady:!!ready,metadata:meta,harness:{gitHead:snapshot.gitHead,snapshotSha256:source.data.snapshotSha256,files:Object.keys(snapshot.files).length},actions:{plannedGroups:recovered.report.plannedGroups,dispatched:recovered.report.dispatchedActions,completed:recovered.report.completedActions,failedActionIds:recovered.report.failedActionIds,uncertainActionIds:recovered.report.uncertainActionIds,notDispatchedActionIds:recovered.report.notDispatchedActionIds,truncatedTail:action.truncatedTail,lastHash:action.lastHash},cdp,network,networkControl:{lastHash:control.lastHash,truncatedTail:control.truncatedTail},verifiedEncryptedPayloads:verifiedPayloads,inputs,oracle,completeClosedCapture:recovered.report.sessionFinished&&untorn&&recovered.report.uncertainActionIds.length===0&&cdp.every(c=>!c.openPrefix&&!c.truncatedTail)&&network.every(n=>n.complete&&!n.truncatedTail),limits:'Validates persisted evidence and controlled proxy inputs. Open prefixes and unacknowledged commands remain explicit. Live internet/TLS/relay latency and Electron/OS scheduling are not deterministically replayed.'};
}
if(import.meta.url===`file://${process.argv[1]}`){
 const arg=k=>{const i=process.argv.indexOf(k);return i<0?undefined:process.argv[i+1]},dir=arg('--dir');assert.ok(dir,'--dir RESULT required');
 const report=validateRecording(dir,{requireFinished:process.argv.includes('--require-finished')});
 const out=arg('--out');if(out)writeFileSync(out,JSON.stringify(report,null,2)+'\n',{flag:'wx',mode:0o600});
 console.log(JSON.stringify(out?{recordingQualityGreen:report.recordingQualityGreen,sessionPassed:report.sessionPassed,completeClosedCapture:report.completeClosedCapture,out:resolve(out)}:report));
}
