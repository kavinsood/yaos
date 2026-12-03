// Per-session proxy controls live outside the app profiles; evidence lives in the result directory.
import assert from 'node:assert/strict';
import {existsSync,mkdirSync,readFileSync,writeFileSync,renameSync,openSync,fsyncSync,closeSync,rmSync} from 'node:fs';
import {homedir} from 'node:os';
import {spawnSync} from 'node:child_process';
import {join,resolve,dirname} from 'node:path';
import {createJournal} from './journal.mjs';
import {writeNetworkReplay,networkControlHash} from './net-schedule.mjs';

function atomic(file,value){
 const temp=file+'.'+process.pid+'.tmp';
 const fd=openSync(temp,'wx',0o600);
 try{writeFileSync(fd,JSON.stringify(value));fsyncSync(fd);}finally{closeSync(fd);}
 renameSync(temp,file);const directory=openSync(dirname(file),'r');try{fsyncSync(directory);}finally{closeSync(directory);}
}
export function networkPolicies({seed=1,devices=2,plan={}}){
 assert.ok([2,3].includes(devices));assert.ok(Number.isSafeInteger(seed)&&seed>=0&&seed<=0xffffffff);
 assert.ok(!plan.schema||plan.schema===1,'unsupported network plan schema');
 assert.ok(Object.keys(plan).every(k=>['schema','devices','seed','delayMs','jitterMs','quantumBytes'].includes(k)),'unknown network plan option');
 assert.ok(Object.keys(plan.devices??{}).every(k=>['a','b','c'].slice(0,devices).includes(k)),'unknown network device');
 const policies={};
 for(const [i,key]of ['a','b','c'].slice(0,devices).entries()){
  assert.ok(Object.keys(plan.devices?.[key]??{}).every(k=>['seed','delayMs','jitterMs','quantumBytes'].includes(k)),'unknown device network option');
  const p={seed:(seed+i)>>>0,delayMs:0,jitterMs:0,quantumBytes:16384,...plan,...plan.devices?.[key]};
  for(const name of ['seed','delayMs','jitterMs','quantumBytes'])assert.ok(Number.isSafeInteger(p[name])&&p[name]>=0,`invalid network ${name}`);
  assert.ok(p.quantumBytes>0&&p.quantumBytes<=1048576);assert.ok(p.delayMs+p.jitterMs<=60000);
  assert.ok(p.seed<=0xffffffff);
  policies[key]=Object.fromEntries(['seed','delayMs','jitterMs','quantumBytes'].map(k=>[k,p[k]]));
 }
 return policies;
}
export function prepareNetworkRecording({out,label,port,devices=2,seed=1,planFile,replayDir}){
 const root=join(homedir(),'yaos-bench');out=resolve(out);
 assert.ok(out.startsWith(root+'/results/'));assert.match(label,/^[a-z0-9][a-z0-9-]*$/);
 assert.ok(Number.isInteger(port)&&port>1024&&port+29<65536);
 const folder=join(out,'recordings');mkdirSync(folder,{recursive:true,mode:0o700});
 const journal=createJournal(join(folder,'network-control.ndjson'),{kind:'network-control',label,port,devices,seed});
 const policies=networkPolicies({seed,devices,plan:planFile?JSON.parse(readFileSync(planFile,'utf8')):{}});
 const entries={};let closed=false;
 for(const [i,key]of Object.keys(policies).entries()){
  const proxy=port+9+i*10,block=join(root,'run','block-'+proxy),control=block+'.control.json',path=join(folder,'network-'+key+'.ndjson');
  const config={schema:1,sessionId:label+'-'+key,mode:replayDir?'replay':'record',...policies[key],journalFile:path};
  if(replayDir){config.replayFile=join(folder,'network-'+key+'-replay.json');const plan=writeNetworkReplay(join(resolve(replayDir),'network-'+key+'.ndjson'),config.replayFile);config.quantumBytes=plan.quantumBytes;}
  journal.append('network.configure',{device:key,proxy,control,config});atomic(control,config);
  entries[key]={proxy,block,control,path,config};
 }
 const ready=async()=>{
  const deadline=Date.now()+20000;
  for(const [device,e]of Object.entries(entries))for(;;){
   let ack;try{ack=JSON.parse(readFileSync(e.block+'.ack.json','utf8'));}catch{}
   if(ack?.sessionId===e.config.sessionId&&ack.error)throw new Error('network proxy configuration failed: '+ack.error);
   if(ack?.sessionId===e.config.sessionId&&ack.journalFile===e.path&&ack.configHash===networkControlHash(e.config)){
    if(e.proxyRunId)assert.equal(ack.proxyRunId,e.proxyRunId,'network proxy restarted');
    e.proxyRunId=ack.proxyRunId;journal.append('network.ready',{device,ack});break;
   }
   if(Date.now()>deadline)throw new Error('network proxy did not acknowledge recorded session '+device);
   await new Promise(r=>setTimeout(r,25));
  }
 };
 const cut=(device,up,details={})=>{
  const key=typeof device==='string'?device:Object.keys(entries).find(k=>entries[k].proxy===device.proxy),e=entries[key];assert.ok(e,'unknown network device');
  journal.append('network.cut.begin',{device:key,up,...details});
  if(up)rmSync(e.block,{force:true});else{const fd=openSync(e.block,'w',0o600);try{fsyncSync(fd);}finally{closeSync(fd);}}
  journal.append('network.cut.end',{device:key,up});
 };
 const snapshot=()=>{
  const paths=Object.fromEntries(Object.entries(entries).map(([k,e])=>{
   let ack;try{ack=JSON.parse(readFileSync(e.block+'.ack.json','utf8'));}catch(error){ack={error:String(error.message??error)};}
   return[k,{proxy:e.proxy,journal:e.path,blocked:existsSync(e.block),config:e.config,ack}];
  }));
  atomic(join(folder,'network-session.json'),{schema:1,label,policies,paths});
  for(const e of Object.values(entries)){
   const ack=JSON.parse(readFileSync(e.block+'.ack.json','utf8'));
   assert.equal(ack.sessionId,e.config.sessionId,'network recorder changed sessions');
   assert.equal(ack.journalFile,e.path,'network recorder restarted or rotated unexpectedly');
   assert.equal(ack.proxyRunId,e.proxyRunId,'network recorder restarted');
   assert.equal(ack.configHash,networkControlHash(e.config),'network policy changed unexpectedly');
   assert.ok(!ack.error,'network recorder failed: '+ack.error);
  }
  return paths;
 };
 const close=async({idle=false}={})=>{
  if(closed)return;
  if(idle){for(const e of Object.values(entries)){e.config={...e.config,mode:'idle'};atomic(e.control,e.config);}await ready();}
  snapshot();journal.append('network.session.end',{idle});journal.close();closed=true;
 };
 return{ready,cut,snapshot,close,paths:entries};
}

// Called by the supervisor only after native shutdown, before checksums/backups.
export async function finalizeNetworkRecording(out){
 out=resolve(out);assert.ok(out.startsWith(join(homedir(),'yaos-bench/results/')));
 const file=join(out,'recordings/network-session.json');
 const session=JSON.parse(readFileSync(file,'utf8'));
 assert.match(session.label,/^[a-z0-9][a-z0-9-]*$/);
 for(const [key,e]of Object.entries(session.paths)){
  assert.ok(['a','b','c'].includes(key));
  const profile=join(homedir(),'yaos-bench/profiles',session.label+'-'+key);
  assert.equal(spawnSync('pgrep',['-f','--','--user-data-dir='+profile+'( |$)']).status,1,'stop native apps before finalizing network evidence');
  const block=join(homedir(),'yaos-bench/run','block-'+e.proxy),control=block+'.control.json';
  const current=JSON.parse(readFileSync(control,'utf8'));
  assert.equal(current.sessionId,e.config.sessionId,'proxy belongs to a different session');
  assert.equal(current.journalFile,e.journal);
  const before=JSON.parse(readFileSync(block+'.ack.json','utf8'));
  assert.equal(before.proxyRunId,e.ack.proxyRunId,'proxy restarted before finalization');
  assert.equal(before.sessionId,current.sessionId);assert.equal(before.journalFile,e.journal);
  assert.equal(before.configHash,networkControlHash(current));assert.ok(!before.error,'proxy recording failed before finalization');
  const idle={...current,mode:'idle'};atomic(control,idle);
  const deadline=Date.now()+20000;
  for(;;){
   let ack;try{ack=JSON.parse(readFileSync(block+'.ack.json','utf8'));}catch{}
   if(ack?.error)throw new Error('network finalization failed: '+ack.error);
   if(ack?.sessionId===idle.sessionId&&ack.configHash===networkControlHash(idle))break;
   assert.ok(Date.now()<deadline,'proxy did not acknowledge network evidence finalization');
   await new Promise(r=>setTimeout(r,25));
  }
 }
 atomic(join(out,'recordings/network-finalized.json'),{schema:1,label:session.label,devices:Object.keys(session.paths),atUtc:new Date().toISOString()});
}
if(import.meta.url===`file://${process.argv[1]}`){assert.equal(process.argv[2],'finalize');await finalizeNetworkRecording(process.argv[3]);}
