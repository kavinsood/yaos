import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import {spawnSync} from 'node:child_process';
import {mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {WebSocketServer} from 'ws';
import {connect,withCdpContext,getCdpRecordingFailures} from './cdp.mjs';
import {createCdpRecorder,readCdpRecording,verifyCdpRecording} from './cdp-record.mjs';
import {buildCdpReplayPlan,runCdpInputReplay} from './cdp-replay.mjs';

const scratch=t=>{const dir=mkdtempSync(join(tmpdir(),'yaos-cdp-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));return dir;};
async function server(t,onCommand){
 let port;const sockets=new Set();
 const http=createServer((req,res)=>{res.setHeader('content-type','application/json');res.end(JSON.stringify([{id:'native-page',type:'page',title:'test',url:'app://obsidian.md/index.html',webSocketDebuggerUrl:`ws://127.0.0.1:${port}/page`}]))});
 const ws=new WebSocketServer({server:http});
 ws.on('connection',socket=>{sockets.add(socket);socket.on('close',()=>sockets.delete(socket));socket.on('message',bytes=>{const m=JSON.parse(bytes);if(m.method==='Network.enable'){socket.send(JSON.stringify({id:m.id,result:{}}));return;}onCommand(m,socket);});});
 http.listen(0,'127.0.0.1');await once(http,'listening');port=http.address().port;
 t.after(async()=>{for(const s of sockets)s.terminate();ws.close();await new Promise(resolve=>http.close(resolve));});return{port};
}

test('CDP logs exact encrypted frames before dispatch, keeps response IDs, events and close',async t=>{
 const dir=scratch(t),received=[];let recording;
 const s=await server(t,(m,socket)=>{
  const parsed=readCdpRecording(recording);assert.ok(parsed.frames.some(f=>f.record.type==='cdp.command'&&f.message.id===m.id),'record must be durable before socket command');
  received.push(m);if(received.length===2){socket.send(JSON.stringify({method:'Network.webSocketFrameReceived',params:{timestamp:123,response:{payloadData:'private response secret'}}}));for(const r of [...received].reverse())socket.send(JSON.stringify({id:r.id,result:{result:{value:r.params.expression}}}));}
 });
 const c=await connect({port:s.port,recordDir:dir});recording=c.recordingPath;
 const [one,two]=await withCdpContext({phase:'action',actionId:'0:0:0'},()=>Promise.all([c.evaluate('private expression one'),c.evaluate('private expression two')]));
 assert.equal(one,'private expression one');assert.equal(two,'private expression two');c.close();await c.closed;
 const verified=verifyCdpRecording(recording);assert.ok(verified.payloadsVerified>0);assert.equal(verified.frames,undefined);
 const parsed=readCdpRecording(recording);assert.ok(parsed.records.some(r=>r.type==='cdp.closed'));assert.equal(parsed.frames.filter(f=>f.record.type==='cdp.command').length,3);
 assert.ok(parsed.frames.some(f=>f.message.method==='Network.webSocketFrameReceived'));
 for(const f of parsed.frames){if(f.record.type==='cdp.command'){const sent=parsed.records.find(r=>r.type==='cdp.sent'&&r.data.id===f.message.id);assert.ok(BigInt(f.record.data.intentMonoNs)<=BigInt(f.record.monoNs));assert.ok(BigInt(f.record.monoNs)<=BigInt(sent.data.beforeSendMonoNs));assert.ok(BigInt(sent.data.beforeSendMonoNs)<=BigInt(sent.data.afterSendMonoNs));assert.ok(BigInt(sent.data.afterSendMonoNs)<=BigInt(sent.monoNs));}if(f.record.type==='cdp.response'||f.record.type==='cdp.event')assert.ok(BigInt(f.record.data.receivedMonoNs)<=BigInt(f.record.monoNs));}
 const text=readFileSync(recording,'utf8');assert.ok(!text.includes('private expression'));assert.ok(!text.includes('private response secret'));
 assert.equal(statSync(join(dir,'cdp-private.key')).mode&0o777,0o600);
 const child=spawnSync(process.execPath,['--input-type=module','-e',`import {readCdpRecording} from ${JSON.stringify(new URL('./cdp-record.mjs',import.meta.url).href)}; const r=readCdpRecording(process.argv[1]); if(r.frames.length<5)process.exit(3);`,recording],{encoding:'utf8'});assert.equal(child.status,0,child.stderr);
 assert.ok(parsed.frames.filter(f=>f.message.method==='Runtime.evaluate').every(f=>f.record.data.context.actionId==='0:0:0'));
});

test('write failure stops dispatch instead of continuing with unrecorded input',async t=>{
 const dir=scratch(t),received=[];const s=await server(t,(m,socket)=>{received.push(m);socket.send(JSON.stringify({id:m.id,result:{}}));});
 const c=await connect({port:s.port,recordDir:dir});
 rmSync(join(dir,'cdp-payloads'),{recursive:true});
 await assert.rejects(c.send('Input.insertText',{text:'not dispatched'}));await c.closed;assert.deepEqual(received,[]);assert.equal(getCdpRecordingFailures(dir).length,1);
});

test('payload authentication detects mutation, and native playback excludes setup, JS and worker commands',t=>{
 const dir=scratch(t),r=createCdpRecorder({directory:dir,port:9441});
 r.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'pairing secret'}});
 withCdpContext({phase:'action',actionId:'1:0:0'},()=>{
  r.frame('cdp.command',{id:2,method:'Runtime.evaluate',params:{expression:'unsafe mutation'}});
  r.frame('cdp.command',{id:3,method:'Input.insertText',sessionId:'worker-old',params:{text:'worker'}});
  r.frame('cdp.command',{id:4,method:'Input.insertText',params:{text:'native note text'}});
  r.frame('cdp.response',{id:4,result:{}});
 });r.close();
 const plan=buildCdpReplayPlan([r.path]);assert.equal(plan.commands.length,1);assert.equal(plan.commands[0].originalId,4);assert.deepEqual(plan.skipped,{setup:1,nonInput:1,workerInput:1});
 const parsed=readCdpRecording(r.path),ref=parsed.frames.find(f=>f.message.id===4&&f.record.type==='cdp.command').record.data.payload;
 const path=join(dir,'cdp-payloads',ref.sha256+'.aes'),bytes=readFileSync(path);bytes[bytes.length-1]^=1;writeFileSync(path,bytes);
 assert.throws(()=>readCdpRecording(r.path),/authenticat|Unsupported state/);
});

test('native replay merges device dispatch offsets and reports unacknowledged inputs',async t=>{
 const dir=scratch(t),a=createCdpRecorder({directory:dir,port:9441}),b=createCdpRecorder({directory:dir,port:9442});
 withCdpContext({phase:'action',actionId:'0:0:0'},()=>{
  a.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'A'}});
  b.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'B'}});
  a.frame('cdp.command',{id:2,method:'Input.insertText',params:{text:'C'}});
  a.frame('cdp.response',{id:1,result:{}});a.frame('cdp.response',{id:2,result:{}});
 });a.close();b.close();
 const plan=buildCdpReplayPlan([b.path,a.path]);assert.deepEqual(plan.commands.map(c=>c.params.text),['A','B','C']);assert.equal(plan.incomplete.length,1);
 let now=0n;const sent=[],closed=[];
 const options={portMap:{9441:9551,9442:9552},clock:{nowNs:()=>now,sleep:async ms=>{now+=BigInt(Math.round(ms*1e6));}},verifyBench:false,connectImpl:async({port})=>({send:async(method,params)=>sent.push({port,method,text:params.text,at:now}),close:()=>closed.push(port)})};
 await assert.rejects(runCdpInputReplay(plan,options),/uncertain input outcomes/);
 const result=await runCdpInputReplay(plan,{...options,allowIncomplete:true});assert.equal(result.passed,true);assert.deepEqual(sent.map(x=>x.port),[9551,9552,9551]);assert.deepEqual(sent.map(x=>x.at.toString()),plan.commands.map(c=>c.offsetNs));assert.equal(closed.length,2);
});

test('native replay rechecks the monotonic deadline after an early timer wakeup',async()=>{
 let now=0n;const sent=[],sleeps=[];
 const plan={schema:1,connections:[{port:9441,targetId:'one'}],incomplete:[],skipped:{},commands:[
  {connectionId:'one',port:9441,offsetNs:'0',originalId:1,method:'Input.insertText',params:{text:'a'}},
  {connectionId:'one',port:9441,offsetNs:'5000000',originalId:2,method:'Input.insertText',params:{text:'b'}},
 ]};
 const result=await runCdpInputReplay(plan,{portMap:{9441:9551},verifyBench:false,
  clock:{nowNs:()=>now,sleep:async ms=>{sleeps.push(ms);now+=sleeps.length===1?4_000_000n:BigInt(Math.round(ms*1e6));}},
  connectImpl:async()=>({send:async()=>{sent.push(now.toString());},close(){}}),
 });
 assert.equal(result.passed,true);assert.deepEqual(sleeps,[5,1]);
 assert.deepEqual(sent,['0','5000000']);assert.deepEqual(result.commands.map(c=>c.lagMs),[0,0]);
});

test('native replay bounds synchronous send work before the response promise returns',async()=>{
 let now=0n;
 const plan={schema:1,connections:[{port:9441,targetId:'one'}],incomplete:[],skipped:{},commands:[
  {connectionId:'one',port:9441,offsetNs:'0',originalId:1,method:'Input.insertText',params:{text:'a'}},
 ]};
 await assert.rejects(runCdpInputReplay(plan,{portMap:{9441:9551},verifyBench:false,maxLagMs:1,
  clock:{nowNs:()=>now,sleep:async()=>{throw new Error('unexpected sleep');}},
  connectImpl:async()=>({send:()=>{now+=2_000_000n;return Promise.resolve();},close(){}}),
 }),error=>{
  assert.match(error.message,/synchronous dispatch bound exceeded/);
  assert.equal(error.replayReport.passed,false);assert.equal(error.replayReport.commands[0].lagMs,0);
  assert.equal(error.replayReport.commands[0].sendInvocationReturnLagMs,2);return true;
 });
});

test('recording frame and storage quotas fail closed',t=>{
 const dir=scratch(t),r=createCdpRecorder({directory:dir,port:9441,maxBytes:50,maxFrameBytes:32});
 assert.throws(()=>r.frame('cdp.command',{id:1,method:'Input.insertText',params:{text:'x'.repeat(100)}}),/frame exceeds/);
 assert.throws(()=>r.frame('cdp.command',{id:2,method:'Input.insertText',params:{text:'1234567890'}}),/quota/);
 r.close();assert.deepEqual(readdirSync(join(dir,'cdp-payloads')),[]);
});

test('command timeout and connection loss remain explicit uncertain outcomes',async t=>{
 const dir=scratch(t),arrived=[];let notify;
 const arrivedPromise=new Promise(r=>{notify=r;});
 const s=await server(t,(m,socket)=>{arrived.push(m);notify();});
 const c=await connect({port:s.port,recordDir:dir});
 t.mock.timers.enable({apis:['setTimeout']});
 const pending=withCdpContext({phase:'action',actionId:'0:0:0'},()=>c.send('Input.insertText',{text:'may already be typed'},undefined,{timeoutMs:25}));
 const failure=assert.rejects(pending,/no answer/);await arrivedPromise;t.mock.timers.tick(25);await failure;t.mock.timers.reset();
 c.close();await c.closed;
 const plan=buildCdpReplayPlan([c.recordingPath]);assert.equal(plan.incomplete[0].outcome,'timeout');assert.equal(plan.commands[0].enqueueConfirmed,true);assert.equal(arrived.length,1);
});

test('bench target guard refuses owner paths, mismatched ports and ambiguous live devices',async t=>{
 const {assertManagedBenchPort}=await import('./cdp-replay.mjs');
 const dir=scratch(t),root=join(dir,'bench'),proc=join(dir,'proc');
 const {mkdirSync}=await import('node:fs');mkdirSync(join(root,'devices'),{recursive:true});mkdirSync(join(proc,'100'),{recursive:true});
 const profile=join(root,'profiles/unit-a'),vault=join(root,'vaults/unit-a');
 writeFileSync(join(root,'devices/unit-a.json'),JSON.stringify({port:9441,profile,vault}));
 const cmd=p=>`${root}/apps/1.14.5/obsidian --user-data-dir=${p} --remote-debugging-port=9441\0`;
 writeFileSync(join(proc,'100/cmdline'),cmd(profile));assert.equal(assertManagedBenchPort(9441,{root,proc}).device.name,'unit-a');
 assert.throws(()=>assertManagedBenchPort(9222,{root,proc}),/exactly one/);
 writeFileSync(join(proc,'100/cmdline'),cmd(join(dir,'owner')));assert.throws(()=>assertManagedBenchPort(9441,{root,proc}),/exactly one/);
 writeFileSync(join(proc,'100/cmdline'),cmd(profile));mkdirSync(join(proc,'101'));writeFileSync(join(proc,'101/cmdline'),cmd(profile));assert.throws(()=>assertManagedBenchPort(9441,{root,proc}),/exactly one/);
});

test('low-level input playback refuses application relaunch boundaries',async()=>{
 const plan={schema:1,incomplete:[],commands:[],connections:[{port:9441,targetId:'before'},{port:9441,targetId:'after'}]};
 await assert.rejects(runCdpInputReplay(plan,{portMap:{9441:9551},verifyBench:false}),/application relaunch/);
});

test('disconnect before acknowledgement preserves pending input IDs',async t=>{
 const dir=scratch(t),s=await server(t,(m,socket)=>socket.close());
 const c=await connect({port:s.port,recordDir:dir});
 await assert.rejects(withCdpContext({phase:'action',actionId:'0:0:0'},()=>c.send('Input.insertText',{text:'delivery uncertain'})),/connection closed/);
 await c.closed;const recording=readCdpRecording(c.recordingPath);const closed=recording.records.find(r=>r.type==='cdp.closed');assert.equal(closed.data.pendingIds.length,1);
 const plan=buildCdpReplayPlan([c.recordingPath]);assert.equal(plan.incomplete.length,1);assert.equal(plan.incomplete[0].outcome,'unacknowledged');
 rmSync(join(dir,'cdp-private.key'));assert.throws(()=>readCdpRecording(c.recordingPath),/ENOENT|key missing/);
});
