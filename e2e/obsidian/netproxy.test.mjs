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
  const rows=readJournal(journal).records,decisions=rows.filter(r=>r.type==='network.unit.schedule');assert.ok(decisions.length>2);assert.ok(rows.some(r=>r.type==='network.receive'));assert.ok(rows.some(r=>r.type==='network.forward'));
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
   const rows=readJournal(policy.journalFile).records,units=rows.filter(r=>r.type==='network.unit.schedule'),forwards=rows.filter(r=>r.type==='network.forward');
   assert.equal(units.filter(r=>r.data.direction==='up').length,1);assert.equal(units.filter(r=>r.data.direction==='down').length,1);
   assert.equal(forwards.length,4);for(const r of forwards){assert.equal(r.data.delayMs,7);assert.ok(BigInt(r.data.forwardMonoNs)>=BigInt(r.data.receivedMonoNs)+7_000_000n);}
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
  const journalFactory=(path,metadata)=>{const j=createJournal(path,metadata);return{...j,append(type,data){if(type==='network.receive')throw new Error('injected ENOSPC');return j.append(type,data);}};};
  proxy=createBenchProxy({port:0,blockFile:block,journalFactory});await proxy.listen();const client=await tunnel(proxy.server.address().port,echo.address().port),closed=once(client,'close');client.write('must never forward');await closed;
  assert.equal(bytes,0);const ack=JSON.parse(readFileSync(block+'.ack.json'));assert.match(ack.error,/ENOSPC/);assert.equal(ack.sessionId,'fault');
  const rows=readJournal(journal).records;assert.ok(!rows.some(r=>r.type==='network.forward'));
 }finally{await proxy?.close();await new Promise(resolve=>echo.close(resolve));rmSync(dir,{recursive:true,force:true});}
});
