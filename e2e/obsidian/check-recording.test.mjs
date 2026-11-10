import assert from 'node:assert/strict';
import {test} from 'node:test';
import {createHash} from 'node:crypto';
import {appendFileSync,mkdtempSync,mkdirSync,readFileSync,readdirSync,rmSync,symlinkSync,writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createJournal} from './journal.mjs';
import {createCdpRecorder,withCdpContext} from './cdp-record.mjs';
import {networkControlHash} from './net-schedule.mjs';
import {validateRecording} from './check-recording.mjs';
const digest=bytes=>createHash('sha256').update(bytes).digest('hex');
function fixture({finished=true,failed=false,networkError,unacknowledged=false,badResponse=false,recorderError=false}={}){
 const dir=mkdtempSync(join(tmpdir(),'yaos-recording-check-')),folder=join(dir,'recordings');mkdirSync(folder,{mode:0o700});
 const write=(p,value)=>writeFileSync(p,typeof value==='string'?value:JSON.stringify(value),{mode:0o600});
 const label='captured',build='a'.repeat(64),action={dev:'a',op:unacknowledged?'restart':'type',path:'note.md',text:'typed'},group={op:'recorded-input',steps:[[action]]};
 const j=createJournal(join(dir,'action-journal.ndjson'),{label,seed:23,vaultSeed:1,version:'1.14.5',devices:['a','b'],buildSha256:build});
 mkdirSync(join(dir,'harness'),{mode:0o700});write(join(dir,'harness/input.mjs'),'export const seed = 23;\n');
 const snapshot={gitHead:'b'.repeat(40),files:{'input.mjs':digest(readFileSync(join(dir,'harness/input.mjs')))}};
 write(join(dir,'harness-snapshot.json'),snapshot);j.append('session.inputs',{snapshot,snapshotSha256:digest(readFileSync(join(dir,'harness-snapshot.json')))});
 j.append('session.ready',{devices:{a:{installedBuildSha256:build},b:{installedBuildSha256:build}}});
 j.append('group.plan',{groupId:0,group});j.append('action.begin',{actionId:'0:0:0',groupId:0,stepId:0,actionIndex:0,action});
 const c=createCdpRecorder({directory:folder,port:9431});
 withCdpContext({phase:'action',actionId:'0:0:0',group:0,step:0,device:'a'},()=>c.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'typed'}}));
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
  if(networkError&&key==='a')n.append(networkError,{reason:'injected invalid evidence'});
  n.append('network.session.end',{replayComplete:true});n.close();paths[key]={proxy,journal:path,config,blocked:false,ack};
 }
 control.append('network.session.end',{idle:false});control.close();write(join(folder,'network-session.json'),{schema:1,label,paths});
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
 const f=fixture({unacknowledged:true});try{const q=validateRecording(f.dir,{requireFinished:true});assert.equal(q.recordingQualityGreen,true);assert.equal(q.cdp[0].unacknowledged[0].outcome,'target-disconnected');assert.deepEqual(q.cdp[0].closures[0].disruptionActionIds,['0:0:0']);assert.equal(q.cdp[0].closures[0].requestedByHarness,false);}finally{f.cleanup();}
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
