// Real local TCP transport checks. No Obsidian substitute and no timing sleeps.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer,createConnection} from 'node:net';
import {once} from 'node:events';
import {mkdtempSync,writeFileSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createBenchProxy} from './netproxy.mjs';
import {readJournal} from './journal.mjs';
import {writeNetworkReplay,networkControlHash} from './net-schedule.mjs';
async function echoServer(){const sockets=new Set(),server=createServer(s=>{sockets.add(s);s.on('error',()=>{});s.on('close',()=>sockets.delete(s));s.on('data',data=>s.write(data));});server.listen(0,'127.0.0.1');await once(server,'listening');return{port:server.address().port,close:async()=>{for(const s of sockets)s.destroy();await new Promise(resolve=>server.close(resolve));}};}
function tunnel(port,target){
 return new Promise((resolve,reject)=>{
  const client=createConnection(port,'127.0.0.1');client.once('error',reject);let head=Buffer.alloc(0);
  const onData=data=>{head=Buffer.concat([head,data]);const end=head.indexOf('\r\n\r\n');if(end>=0){client.off('data',onData);assert.match(head.subarray(0,end).toString(),/200 Connection Established/);assert.equal(head.length,end+4);resolve(client);}};
  client.on('data',onData);client.once('connect',()=>client.write(`CONNECT 127.0.0.1:${target} HTTP/1.1\r\nHost: 127.0.0.1:${target}\r\n\r\n`));
 });
}
async function roundtrip(client,payload){
 const data=new Promise((resolve,reject)=>{let got=Buffer.alloc(0);const onData=chunk=>{got=Buffer.concat([got,chunk]);if(got.length>=payload.length){client.off('data',onData);resolve(got);}};client.on('data',onData);client.once('error',reject);});
 client.write(payload);assert.deepEqual(await data,payload);const closed=once(client,'close');client.end();await closed;
}
const config=(sessionId,journalFile,extra={})=>({schema:1,sessionId,mode:'record',seed:9,delayMs:0,jitterMs:0,quantumBytes:64,journalFile,...extra});
test('CONNECT records durable byte gates and exact bytes; replay consumes the schedule across real sockets',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),control=block+'.control.json',journal=join(dir,'record.ndjson'),policy=config('record',journal);
  writeFileSync(control,JSON.stringify(policy));proxy=createBenchProxy({port:0,blockFile:block});await proxy.listen();const payload=Buffer.from('private payload stays out of the journal '.repeat(20));
  await roundtrip(await tunnel(proxy.server.address().port,echo.port),payload);await proxy.close();proxy=null;
  const rows=readJournal(journal).records,decisions=rows.filter(r=>r.type==='network.unit.schedule');assert.ok(decisions.length>2);assert.ok(rows.some(r=>r.type==='network.receive'));assert.ok(rows.some(r=>r.type==='network.forward.accepted'));
  for(const direction of ['up','down'])assert.deepEqual(decisions.filter(r=>r.data.direction===direction).map(r=>r.data.offset),Array.from({length:Math.ceil(payload.length/64)},(_,i)=>i*64));
  assert.ok(!readFileSync(journal,'utf8').includes('private payload'));
  const plan=join(dir,'replay.json');writeNetworkReplay(journal,plan);const replayJournal=join(dir,'replay.ndjson');writeFileSync(control,JSON.stringify(config('replay',replayJournal,{mode:'replay',replayFile:plan})));
  proxy=createBenchProxy({port:0,blockFile:block});await proxy.listen();await roundtrip(await tunnel(proxy.server.address().port,echo.port),payload);await proxy.close();proxy=null;
  const replay=readJournal(replayJournal).records;assert.ok(!replay.some(r=>r.type==='network.divergence'));assert.equal(replay.at(-1).data.replayComplete,true);
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});
test('cuts reset active sockets, restoration and idle controls are durably acknowledged',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-cut-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),control=block+'.control.json',journal=join(dir,'cut.ndjson'),policy=config('cuts',journal);
  writeFileSync(control,JSON.stringify(policy));proxy=createBenchProxy({port:0,blockFile:block});await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.port),closed=once(client,'close');
  writeFileSync(block,'');proxy.refresh();await closed;rmSync(block);proxy.refresh();
  const idle={...policy,mode:'idle'};writeFileSync(control,JSON.stringify(idle));proxy.refresh();const ack=JSON.parse(readFileSync(block+'.ack.json'));
  assert.equal(ack.sessionId,'cuts');assert.equal(ack.journalFile,journal);assert.equal(ack.configHash,networkControlHash(idle));assert.equal(ack.error,null);
  const rows=readJournal(journal).records;assert.ok(rows.some(r=>r.type==='network.cut'));assert.ok(rows.some(r=>r.type==='network.restore'));assert.equal(rows.at(-1).type,'network.session.end');
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});

test('a listening idle proxy refuses transport until a fresh acknowledged session owns it',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-idle-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),control=block+'.control.json',oldJournal=join(dir,'old.ndjson');
  writeFileSync(control,JSON.stringify(config('finished',oldJournal,{mode:'idle'})));
  proxy=createBenchProxy({port:0,blockFile:block});await proxy.listen();
  const client=createConnection(proxy.server.address().port,'127.0.0.1');let received=0;
  client.on('data',data=>{received+=data.length;});client.on('error',()=>{});
  await once(client,'connect');const closed=new Promise(resolve=>client.once('close',resolve));
  client.write(`CONNECT 127.0.0.1:${echo.port} HTTP/1.1\r\nHost: 127.0.0.1:${echo.port}\r\n\r\n`);
  await closed;assert.equal(received,0);
  const fresh=config('drawing-fresh',join(dir,'fresh.ndjson'));
  writeFileSync(control,JSON.stringify(fresh));proxy.refresh();
  const ack=JSON.parse(readFileSync(block+'.ack.json'));
  assert.equal(ack.sessionId,fresh.sessionId);assert.equal(ack.configHash,networkControlHash(fresh));assert.equal(ack.error,null);
  await roundtrip(await tunnel(proxy.server.address().port,echo.port),Buffer.from('fresh drawing transport'));
  await proxy.close();proxy=null;
  assert.ok(readJournal(fresh.journalFile).records.some(r=>r.type==='network.forward.accepted'));
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});

test('nonzero injected latency records and replays through real TCP with a virtual clock',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-latency-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'latency.ndjson'),replayedJournal=join(dir,'latency-replayed.ndjson');let mono=0n;
  const clock={nowNs:()=>mono,sleep:async ms=>{mono+=BigInt(ms)*1_000_000n;}};
  const run=async policy=>{
   mono=0n;writeFileSync(block+'.control.json',JSON.stringify(policy));
   proxy=createBenchProxy({port:0,blockFile:block,clock});await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.port);
   // A response boundary ensures the next byte arrives separately within the same
   // offset range. It must reuse the decision and still receive the full latency.
   for(const byte of ['a','b']){const received=once(client,'data');client.write(byte);assert.equal((await received)[0].toString(),byte);}
   const closed=once(client,'close');client.end();await closed;await proxy.close();proxy=null;
   assert.equal(mono,28_000_000n,'four separately observed one-way byte deliveries each wait seven milliseconds');
   const rows=readJournal(policy.journalFile).records,units=rows.filter(r=>r.type==='network.unit.schedule'),forwards=rows.filter(r=>r.type==='network.forward.accepted');
   assert.equal(units.filter(r=>r.data.direction==='up').length,1);assert.equal(units.filter(r=>r.data.direction==='down').length,1);
   assert.equal(forwards.length,4);for(const r of forwards){assert.equal(r.data.delayMs,7);assert.ok(BigInt(r.data.beforeWriteMonoNs)>=BigInt(r.data.receivedMonoNs)+7_000_000n);}
   assert.ok(!rows.some(r=>r.type==='network.divergence'));assert.equal(rows.at(-1).data.replayComplete,true);
   return units.map(r=>({connection:r.data.connection,direction:r.data.direction,offset:r.data.offset,delayMs:r.data.delayMs}));
  };
  const recorded=await run(config('latency',journal,{delayMs:7}));
  const replayFile=join(dir,'latency-plan.json');writeNetworkReplay(journal,replayFile);
  // Different configured latency proves playback uses the recorded units rather
  // than accidentally regenerating the new policy's delay.
  const replayed=await run(config('latency-replayed',replayedJournal,{mode:'replay',replayFile,delayMs:123,jitterMs:11}));
  assert.deepEqual(replayed,recorded);
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});

test('recorder write failure closes all transport before forwarding and persists a terminal acknowledgement',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-recorder-fault-'));let bytes=0;
 const echo=createServer(socket=>socket.on('data',data=>{bytes+=data.length;}));echo.listen(0,'127.0.0.1');await once(echo,'listening');let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'fault.ndjson');writeFileSync(block+'.control.json',JSON.stringify(config('fault',journal)));
  const {createJournal}=await import('./journal.mjs');
  const journalFactory=(path,metadata)=>{const j=createJournal(path,metadata);return{...j,append(type,data){if(type==='network.forward.intent')throw new Error('injected ENOSPC');return j.append(type,data);}};};
  proxy=createBenchProxy({port:0,blockFile:block,journalFactory});await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.address().port),closed=once(client,'close');client.write('must never forward');await closed;
  assert.equal(bytes,0);const ack=JSON.parse(readFileSync(block+'.ack.json'));assert.match(ack.error,/ENOSPC/);assert.equal(ack.sessionId,'fault');
  const rows=readJournal(journal).records;assert.ok(!rows.some(r=>r.type.startsWith('network.forward.')));
 }finally{await proxy?.close();await new Promise(resolve=>echo.close(resolve));rmSync(dir,{recursive:true,force:true});}
});

test('accepted timestamps bracket enqueue after the durable intent barrier',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-enqueue-time-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'enqueue.ndjson');let mono=0n;
  const clock={nowNs:()=>mono,sleep:async ms=>{mono+=BigInt(ms)*1_000_000n;}};
  const {createJournal}=await import('./journal.mjs');
  const journalFactory=(path,metadata)=>{
   const j=createJournal(path,metadata);
   return{...j,append(type,data){const record=j.append(type,data);if(type==='network.forward.intent')mono+=5_000_000n;return record;}};
  };
  writeFileSync(block+'.control.json',JSON.stringify(config('enqueue',journal)));
  proxy=createBenchProxy({port:0,blockFile:block,clock,journalFactory});await proxy.listen();await roundtrip(await tunnel(proxy.server.address().port,echo.port),Buffer.from('queued bytes'));
  await proxy.close();proxy=null;
  const rows=readJournal(journal).records,accepted=rows.filter(r=>r.type==='network.forward.accepted');assert.equal(accepted.length,2);
  for(const r of accepted){
   const intent=rows[r.data.intentSeq];assert.equal(intent.type,'network.forward.intent');assert.equal(intent.hash,r.data.intentHash);
   assert.ok(BigInt(r.data.beforeWriteMonoNs)>=BigInt(intent.data.intentMonoNs)+5_000_000n,'enqueue samples must exclude durability-barrier overhead');
   assert.ok(BigInt(r.data.afterWriteMonoNs)>=BigInt(r.data.beforeWriteMonoNs));assert.equal(typeof r.data.backpressured,'boolean');
  }
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});

test('failure recording acceptance preserves a durable uncertain intent and stops later writes',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-postwrite-fault-'));let bytes=0;const sockets=new Set();
 const echo=createServer(socket=>{sockets.add(socket);socket.on('error',()=>{});socket.on('data',data=>{bytes+=data.length;});socket.on('close',()=>sockets.delete(socket));});echo.listen(0,'127.0.0.1');await once(echo,'listening');let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'uncertain.ndjson');writeFileSync(block+'.control.json',JSON.stringify(config('uncertain',journal)));
  const {createJournal}=await import('./journal.mjs');
  const journalFactory=(path,metadata)=>{const j=createJournal(path,metadata);return{...j,append(type,data){if(type==='network.forward.accepted')throw new Error('injected postwrite ENOSPC');return j.append(type,data);}};};
  proxy=createBenchProxy({port:0,blockFile:block,journalFactory});await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.address().port),closed=once(client,'close');client.write(Buffer.alloc(256,88));await closed;
  const ack=JSON.parse(readFileSync(block+'.ack.json'));assert.match(ack.error,/postwrite ENOSPC/);
  const rows=readJournal(journal).records,intents=rows.filter(r=>r.type==='network.forward.intent');assert.equal(intents.length,1);assert.equal(intents[0].data.bytes,64);
  assert.ok(!rows.some(r=>r.type==='network.forward.accepted'||r.type==='network.forward.rejected'),'without a completion the durable intent remains uncertain');
  // The first write may already be in the kernel. The test must not claim zero
  // delivery; it proves that the later three ranges were never attempted.
  assert.ok(bytes<=64);assert.ok(!rows.some(r=>r.type==='network.forward.intent'&&r.data.offset>=64));
 }finally{await proxy?.close();for(const socket of sockets)socket.destroy();await new Promise(resolve=>echo.close(resolve));rmSync(dir,{recursive:true,force:true});}
});

test('a synchronous socket write rejection has a completion distinct from acceptance',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-write-rejected-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'rejected.ndjson'),payload='trigger-write-throw';writeFileSync(block+'.control.json',JSON.stringify(config('rejected',journal)));
  proxy=createBenchProxy({port:0,blockFile:block});
  proxy.server.on('connect',(_req,client)=>{
   const write=client.write;
   client.write=function(bytes,...args){if(Buffer.isBuffer(bytes)&&bytes.toString()===payload)throw new Error('injected synchronous socket rejection');return write.call(this,bytes,...args);};
  });
  await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.port),closed=once(client,'close');client.write(payload);await closed;
  await proxy.close();proxy=null;
  const rows=readJournal(journal).records,rejected=rows.filter(r=>r.type==='network.forward.rejected');assert.equal(rejected.length,1);const r=rejected[0];
  assert.equal(r.data.direction,'down');assert.match(r.data.message,/synchronous socket rejection/);assert.equal(rows[r.data.intentSeq].hash,r.data.intentHash);
  assert.ok(BigInt(r.data.afterWriteMonoNs)>=BigInt(r.data.beforeWriteMonoNs));assert.ok(!rows.some(e=>e.type==='network.forward.accepted'&&e.data.intentHash===r.data.intentHash));
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});
test('an early timer wake is rechecked against the monotonic deadline before intent or enqueue',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'yaos-proxy-early-timer-')),echo=await echoServer();let proxy;
 try{
  const block=join(dir,'block'),journal=join(dir,'early.ndjson');let mono=0n,sleeps=0;
  const clock={nowNs:()=>mono,sleep:async ms=>{sleeps++;mono+=sleeps===1?BigInt(ms)*1_000_000n-500_000n:BigInt(ms)*1_000_000n;}};
  writeFileSync(block+'.control.json',JSON.stringify(config('early',journal,{delayMs:7})));
  proxy=createBenchProxy({port:0,blockFile:block,clock});await proxy.listen();await roundtrip(await tunnel(proxy.server.address().port,echo.port),Buffer.from('deadline proof'));
  await proxy.close();proxy=null;
  const rows=readJournal(journal).records;assert.ok(sleeps>=3,'the first early wake must cause another wait');
  for(const r of rows.filter(x=>x.type==='network.forward.intent'||x.type==='network.forward.accepted')){
   assert.ok(BigInt(r.data.intentMonoNs)>=BigInt(r.data.dueMonoNs));
   if(r.type==='network.forward.accepted')assert.ok(BigInt(r.data.beforeWriteMonoNs)>=BigInt(r.data.dueMonoNs));
  }
 }finally{await proxy?.close();await echo.close();rmSync(dir,{recursive:true,force:true});}
});
