import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {appendFileSync,chmodSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {homedir,tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal,recoverActionReplay} from './journal.mjs';
import {createCdpRecorder,withCdpContext} from './cdp-record.mjs';
import {networkControlHash} from './net-schedule.mjs';
import {auditNetworkEnqueues,validateRecording} from './check-recording.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture({rapidQuit=false,badRapidContext=false,finished=true,failed=false,networkError,unacknowledged=false,badResponse=false,recorderError=false,enqueue=false,uncertainEnqueue=false,native=false,nativePartial=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'yaos-recording-check-')),folder=join(dir,'recordings');mkdirSync(folder,{mode:0o700});
 const write=(p,value)=>writeFileSync(p,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});
 const label='captured',build='a'.repeat(64),action=rapidQuit?{dev:'a',op:'rapidQuitSequence',how:'quit',bursts:Array.from({length:6},(_,i)=>({path:'note.md',text:` zq${i}xburst`,delay:0}))}:{dev:'a',op:unacknowledged?'restart':'type',path:'note.md',text:'typed'},group={op:'recorded-input',steps:[[action]]};
 const j=createJournal(join(dir,'action-journal.ndjson'),{label,seed:23,vaultSeed:1,version:'1.14.5',devices:['a','b'],buildSha256:build,...(native?{mainNetworkCaptureRequired:true}:{})});
 mkdirSync(join(dir,'harness'),{mode:0o700});write(join(dir,'harness/input.mjs'),'export const seed = 23;\n');
 const snapshot={gitHead:'b'.repeat(40),files:{'input.mjs':digest(readFileSync(join(dir,'harness/input.mjs')))}};
 write(join(dir,'harness-snapshot.json'),snapshot);j.append('session.inputs',{snapshot,snapshotSha256:digest(readFileSync(join(dir,'harness-snapshot.json')))});
 j.append('session.ready',{devices:{a:{name:label+'-a',port:9431,installedBuildSha256:build},b:{name:label+'-b',port:9432,installedBuildSha256:build}}});
 j.append('group.plan',{groupId:0,group});j.append('action.begin',{actionId:'0:0:0',groupId:0,stepId:0,actionIndex:0,action});
 const c=createCdpRecorder({directory:folder,port:9431});
 if(rapidQuit)for(let cycle=0;cycle<6;cycle++){j.append('rapid-quit.cycle.begin',{actionId:'0:0:0',cycle,how:'quit',typed:action.bursts[cycle]});j.append('rapid-quit.cycle.end',{actionId:'0:0:0',cycle,status:'passed',violations:0});}
 withCdpContext({phase:rapidQuit?'rapid-quit-typing':'action',...(rapidQuit?{cycle:5,probe:'rapid-quit-5'}:{}),actionId:badRapidContext?'wrong':'0:0:0',group:0,step:0,device:'a'},()=>c.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'typed'}}));
 if(!unacknowledged)c.frame('cdp.response',{id:badResponse?2:1,result:{}});
 if(!unacknowledged)c.append('cdp.close.request');c.append('cdp.closed',{code:1000,pendingIds:unacknowledged?[1]:[]});
 if(recorderError)c.append('cdp.recorder.error',{code:'recording-quota'});c.close();
 j.append('action.end',{actionId:'0:0:0',status:failed?'failed':'passed',...(failed?{error:'native quit timeout'}:{})});j.append('group.end',{groupId:0,violations:failed?1:0});
 if(finished)j.append('session.finish',{status:failed?'failed':'passed',violations:failed?1:0});j.close();
 const control=createJournal(join(folder,'network-control.ndjson'),{kind:'network-control',label,devices:2,seed:23});const paths={};
 for(const[i,key]of ['a','b'].entries()){
  const path=join(folder,'network-'+key+'.ndjson'),config={schema:1,sessionId:label+'-'+key,mode:'record',seed:23+i,delayMs:10,jitterMs:2,quantumBytes:16384,journalFile:path};
  const proxy=9440+i*10;control.append('network.configure',{device:key,proxy,control:'/metadata-only/block-'+proxy+'.json',config});
  const ack={sessionId:config.sessionId,configHash:networkControlHash(config),error:null};control.append('network.ready',{device:key,ack});
  const n=createJournal(path,{component:'network',sessionId:config.sessionId,requestedJournalFile:path});n.append('network.config',{control:config,configHash:networkControlHash(config)});n.append('network.connection',{connection:1,target:'relay.example:443'});
  if((enqueue||uncertainEnqueue)&&key==='a'){
   const range={connection:1,direction:'up',offset:0,bytes:4,sha256:'e'.repeat(64),receivedMonoNs:'100000000',dueMonoNs:'110000000',intentMonoNs:'111000000',delayMs:10};
   const intent=n.append('network.forward.intent',range);
   if(!uncertainEnqueue)n.append('network.forward.accepted',{...range,intentSeq:intent.seq,intentHash:intent.hash,beforeWriteMonoNs:'112000000',afterWriteMonoNs:'113000000',backpressured:false});
  }
  if(networkError&&key==='a')n.append(networkError,{reason:'injected invalid evidence'});
  n.append('network.session.end',{replayComplete:true});n.close();paths[key]={proxy,journal:path,config,blocked:false,ack};
 }
 control.append('network.session.end',{idle:false});control.close();write(join(folder,'network-session.json'),{schema:1,label,paths});
 if(native){
  const nativeFolder=join(folder,'native-network');mkdirSync(nativeFolder,{mode:0o700});
  for(const[i,key]of ['a','b'].entries()){
   const name=label+'-'+key,path=join(nativeFolder,name+'-launch.api.netlog.json'),profile=join(homedir(),'yaos-bench/profiles',name),route='PROXY 127.0.0.1:'+paths[key].proxy;
   const bootstrapLogPath=path.replace('.api.netlog.json','.boot.netlog.json'),descriptor={schema:2,logPath:path,bootstrapLogPath,captureMode:'default',captureBoundary:'native-bridge-ready-before-setup-actions',mayBePartialAfterCrash:true};
   write(bootstrapLogPath,{constants:{},events:[{time:'9007199254740990',type:0}]});
   write(path,nativePartial&&key==='a'?'{"constants":{},"events":[':{constants:{},events:[{time:'9007199254740995',type:1},{time:'9007199254740993',type:2}]});
   write(path+'.launch.json',{...descriptor,device:name,app:'/bench/pinned/obsidian',args:['--user-data-dir='+profile,'--log-net-log='+bootstrapLogPath]});
   write(path+'.configuration.json',{name,profile,proxy:paths[key].proxy,expected:route,nativeNetLog:descriptor,observed:{schema:1,pid:100+i,electron:'37.1.0',after:{main:route,renderer:route},netLogSwitch:bootstrapLogPath,captureMode:'default',primaryCaptureActive:true,captureBoundary:descriptor.captureBoundary,primaryCaptureStartedAtMs:17.25,primaryCaptureReused:false}});
  }
 }
 write(join(dir,'result.json'),{harnessError:failed?{message:'native quit timeout'}:null,violations:failed?[{kind:'harness-error'}]:[]});
 return{dir,folder,cdp:c.path,cleanup:()=>rmSync(dir,{recursive:true,force:true})};
}
test('complete persisted action/CDP/network inputs validate with explicit app outcome',()=>{
 const f=fixture();try{const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);assert.equal(q.sessionPassed,true);assert.equal(q.completeClosedCapture,true);assert.equal(q.metadata.seed,23);assert.equal(q.network.length,2);assert.equal(q.cdp[0].commands,1);assert.equal(q.verifiedEncryptedPayloads,2);assert.deepEqual(q.cdp[0].unacknowledged,[]);assert.match(q.limits,/not deterministically replayed/);}finally{f.cleanup();}
});
test('valid evidence of a failed product case never becomes a passing session',()=>{
 const f=fixture({failed:true});try{const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);assert.equal(q.sessionPassed,false);assert.equal(q.sessionStatus,'failed');assert.deepEqual(q.actions.failedActionIds,['0:0:0']);}finally{f.cleanup();}
});
test('crash prefixes and torn terminal writes remain explicit, never a finished pass',()=>{
 const f=fixture({finished:false});try{appendFileSync(join(f.dir,'action-journal.ndjson'),'{"partial":');const q=validateRecording(f.dir);assert.ok(q.actions.truncatedTail.bytes>0);assert.equal(q.sessionPassed,false);assert.equal(q.completeClosedCapture,false);assert.throws(()=>validateRecording(f.dir,{requireFinished:true}),/truncated/);}finally{f.cleanup();}
});
test('unacknowledged CDP commands during native disruption retain their uncertainty',()=>{
 const f=fixture({unacknowledged:true});try{const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);assert.equal(q.completeClosedCapture,false);assert.equal(q.cdp[0].unacknowledged[0].outcome,'target-disconnected');assert.deepEqual(q.cdp[0].closures[0].disruptionActionIds,['0:0:0']);assert.equal(q.cdp[0].closures[0].requestedByHarness,false);}finally{f.cleanup();}
});
test('missing evidence, changed harness, and authenticated payload corruption fail closed',()=>{
 for(const fault of ['missing-network','changed-source','bad-payload']){const f=fixture();try{
  if(fault==='missing-network')rmSync(join(f.folder,'network-b.ndjson'));
  if(fault==='changed-source')appendFileSync(join(f.dir,'harness/input.mjs'),'tampered');
  if(fault==='bad-payload'){const p=join(f.folder,'cdp-payloads',readdirSync(join(f.folder,'cdp-payloads'))[0]);appendFileSync(p,'corruption');}
  assert.throws(()=>validateRecording(f.dir,{requireFinished:true}));
 }finally{f.cleanup();}}
});
test('network divergence/configuration failures and CDP recorder errors cannot qualify',()=>{
 for(const options of [{networkError:'network.divergence'},{networkError:'network.config.error'},{recorderError:true},{badResponse:true}]){const f=fixture(options);try{assert.throws(()=>validateRecording(f.dir,{requireFinished:true}));}finally{f.cleanup();}}
});
test('symlinks cannot redirect evidence reads outside the result directory',()=>{
 const f=fixture(),other=fixture();try{rmSync(join(f.dir,'action-journal.ndjson'));symlinkSync(join(other.dir,'action-journal.ndjson'),join(f.dir,'action-journal.ndjson'));assert.throws(()=>validateRecording(f.dir),/symlink/);}finally{f.cleanup();other.cleanup();}
});
test('network byte counts mean local accepted enqueue, and incomplete intents never become closed delivery evidence',()=>{
 for(const uncertain of [false,true]){const f=fixture(uncertain?{uncertainEnqueue:true}:{enqueue:true});try{
  const q=validateRecording(f.dir,{requireFinished:true}),n=q.network[0];assert.equal(q.recordingQualityGreen,true);assert.equal(n.forwardIntents,1);assert.equal(n.acceptedBytes,uncertain?0:4);assert.equal(n.uncertainEnqueues.length,uncertain?1:0);assert.equal(q.completeClosedCapture,!uncertain);assert.match(n.meaning,/local writable enqueue only/);
 }finally{f.cleanup();}}
});
test('enqueue completions must link the exact intent, byte range and monotonic write bracket exactly once',()=>{
 const range={connection:1,direction:'up',offset:0,bytes:4,sha256:'e'.repeat(64),receivedMonoNs:'100000000',dueMonoNs:'110000000',intentMonoNs:'111000000',delayMs:10};
 const intent={seq:2,type:'network.forward.intent',hash:'a'.repeat(64),data:range};
 const accepted={seq:3,type:'network.forward.accepted',hash:'b'.repeat(64),data:{...range,intentSeq:2,intentHash:intent.hash,beforeWriteMonoNs:'112000000',afterWriteMonoNs:'113000000',backpressured:false}};
 const prefix=[{seq:0,type:'session.start',data:{}},{seq:1,type:'network.connection',data:{connection:1}},intent];
 assert.equal(auditNetworkEnqueues([...prefix,accepted],16384).acceptedBytes,4);
 for(const change of [{intentSeq:1},{intentHash:'c'.repeat(64)},{offset:1},{direction:'down'},{bytes:5},{sha256:'d'.repeat(64)},{beforeWriteMonoNs:'109000000'},{afterWriteMonoNs:'111000000'}])assert.throws(()=>auditNetworkEnqueues([...prefix,{...accepted,data:{...accepted.data,...change}}],16384));
 assert.throws(()=>auditNetworkEnqueues([...prefix,accepted,{...accepted,seq:4}],16384),/more than once/);
 const rejection={...accepted,type:'network.forward.rejected',data:{...accepted.data,message:'socket rejected'}};
 assert.equal(auditNetworkEnqueues([...prefix,rejection],16384).rejectedBytes,4);
 assert.equal(auditNetworkEnqueues([...prefix,rejection],16384).acceptedBytes,0);
 assert.throws(()=>auditNetworkEnqueues([...prefix,{seq:3,type:'network.forward',data:range}],16384),/unsupportedForwardTiming/);
});
test('native main-process logs verify launch/profile/proxy coverage with exact large tick ranges',()=>{
 const f=fixture({native:true});try{
  const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.mainNetworkCaptureRequired,true);assert.equal(q.nativeNetwork.length,2);assert.equal(q.completeClosedCapture,true);
  assert.equal(q.nativeNetwork[0].events,2);assert.equal(q.nativeNetwork[0].bootstrap.events,1);assert.equal(q.nativeNetwork[0].primaryCaptureActive,true);assert.equal(q.nativeNetwork[0].captureBoundary,'native-bridge-ready-before-setup-actions');assert.match(q.nativeNetwork[0].bootstrap.limits,/does not prove startup/);assert.equal(q.nativeNetwork[0].captureMode,'default');assert.equal(q.nativeNetwork[0].eventTimeRange.first,'9007199254740993');assert.equal(q.nativeNetwork[0].eventTimeRange.last,'9007199254740995');
 }finally{f.cleanup();}
});
test('native kill/crash prefixes stay partial even when the action session finished successfully',()=>{
 const f=fixture({native:true,nativePartial:true});try{
  const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);assert.equal(q.sessionPassed,true);assert.equal(q.nativeNetwork[0].completeJSON,false);assert.equal(q.nativeNetwork[0].partialOrInvalidJSON,true);assert.equal(q.nativeNetwork[0].events,null);assert.equal(q.completeClosedCapture,false);
 }finally{f.cleanup();}
});
test('native main-process evidence rejects missing files, unsafe capture modes, proxy/path mismatch and public permissions',()=>{
 for(const fault of ['missing-log','missing-launch','missing-configuration','missing-directory','sensitive-mode','path-swap','main-bypass','public-log','missing-bootstrap','public-bootstrap','inactive-api','wrong-boundary']){
  const f=fixture({native:true});try{
   const dir=join(f.folder,'native-network'),file=join(dir,'captured-a-launch.api.netlog.json'),launch=file+'.launch.json',configuration=file+'.configuration.json';
   if(fault==='missing-log')rmSync(file);
   if(fault==='missing-launch')rmSync(launch);
   if(fault==='missing-configuration')rmSync(configuration);
   if(fault==='missing-directory')rmSync(dir,{recursive:true});
   if(fault==='sensitive-mode'){const value=JSON.parse(readFileSync(launch));value.args.push('--net-log-capture-mode=includeSensitive');writeFileSync(launch,JSON.stringify(value));}
   if(fault==='path-swap'){const value=JSON.parse(readFileSync(launch));value.logPath='/outside/native.netlog.json';writeFileSync(launch,JSON.stringify(value));}
   if(fault==='main-bypass'){const value=JSON.parse(readFileSync(configuration));value.observed.after.main='DIRECT';writeFileSync(configuration,JSON.stringify(value));}
   if(fault==='public-log')chmodSync(file,0o644);
   if(fault==='missing-bootstrap')rmSync(file.replace('.api.netlog.json','.boot.netlog.json'));
   if(fault==='public-bootstrap')chmodSync(file.replace('.api.netlog.json','.boot.netlog.json'),0o644);
   if(fault==='inactive-api'){const value=JSON.parse(readFileSync(configuration));value.observed.primaryCaptureActive=false;writeFileSync(configuration,JSON.stringify(value));}
   if(fault==='wrong-boundary'){const value=JSON.parse(readFileSync(configuration));value.observed.captureBoundary='unverified-startup';writeFileSync(configuration,JSON.stringify(value));}
   assert.throws(()=>validateRecording(f.dir,{requireFinished:true}),undefined,fault);
  }finally{f.cleanup();}
 }
});

 test('compound rapid quit journals recover six bursts and retain native disconnection attribution',()=>{
 const f=fixture({rapidQuit:true,unacknowledged:true});try{
  const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);
  assert.deepEqual(q.cdp[0].closures[0].disruptionActionIds,['0:0:0']);
  const recovered=recoverActionReplay(join(f.dir,'action-journal.ndjson'));
  assert.equal(recovered.report.dispatchedActions,1);assert.equal(recovered.replay[0].steps[0][0].bursts.length,6);
 }finally{f.cleanup();}
 const broken=fixture({rapidQuit:true,badRapidContext:true});try{assert.throws(()=>validateRecording(broken.dir,{requireFinished:true}),/durable action dispatch/);}finally{broken.cleanup();}
});
