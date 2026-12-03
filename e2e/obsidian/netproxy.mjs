// Isolated bench forward proxy. Records injected latency and observed transport timing, never payloads/headers.
// node netproxy.mjs PORT BLOCKFILE [--control FILE] [--journal FILE] [--ack FILE]
// See net-schedule.mjs: byte-offset gates make injected decisions independent of TCP chunk segmentation.
import {createServer,request as httpRequest} from 'node:http';
import {connect} from 'node:net';
import {once} from 'node:events';
import {createHash,randomUUID} from 'node:crypto';
import {existsSync,readFileSync,writeFileSync,renameSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {createJournal} from './journal.mjs';
import {normalizeNetworkControl,networkControlHash,createNetworkSchedule} from './net-schedule.mjs';
const now=()=>process.hrtime.bigint().toString();
const bytesHash=bytes=>createHash('sha256').update(bytes).digest('hex');
const sleep=(ms,signal)=>new Promise((resolve,reject)=>{
 if(signal.aborted){reject(new Error('network connection aborted'));return;}
 const timer=setTimeout(done,ms);function done(){signal.removeEventListener('abort',abort);resolve();}function abort(){clearTimeout(timer);reject(new Error('network connection aborted'));}signal.addEventListener('abort',abort,{once:true});
});
export function createBenchProxy({port,blockFile,controlFile=blockFile+'.control.json',journalFile=blockFile+'.network.ndjson',ackFile=blockFile+'.ack.json',pollMs=50,journalFactory=createJournal,clock={nowNs:()=>process.hrtime.bigint(),sleep}}){
 const proxyRunId=randomUUID(),sockets=new Set(),connections=new Map();
 let control=null,controlText,schedule,journal=null,connectionId=0,invalid=false,closed=false,terminalError=null,observedBlocked=existsSync(blockFile),timer;
 const append=(type,data={})=>{
  if(terminalError)throw new Error('network recorder failed: '+terminalError);
  try{return journal?.append(type,{proxyRunId,sessionId:control?.sessionId,...data});}catch(error){recordingFailure(error);throw error;}
 };
 const emit=(c,type,data={})=>{
  if(c.journal!==journal||c.sessionId!==control?.sessionId)return null;
  try{return append(type,{connection:c.id,...data});}catch(error){recordingFailure(error);return null;}
 };
 const ack=error=>{
  mkdirSync(dirname(ackFile),{recursive:true,mode:0o700});const tmp=ackFile+'.'+proxyRunId+'.tmp';
  writeFileSync(tmp,JSON.stringify({schema:1,sessionId:control?.sessionId??null,configHash:control?networkControlHash(control):null,proxyRunId,mode:control?.mode??null,journalFile:journal?.path??control?.journalFile??null,error:error?String(error):terminalError,atMonoNs:now()})+'\n',{mode:0o600});renameSync(tmp,ackFile);
 };
 const track=s=>{sockets.add(s);s.on('close',()=>sockets.delete(s));s.on('error',()=>s.destroy());return s;};
 function hardDestroy(){for(const c of connections.values()){c.abort.abort();for(const s of c.sockets)s.destroy();}for(const s of sockets)s.destroy();connections.clear();}
 function recordingFailure(error){if(terminalError)return;terminalError=String(error);invalid=true;hardDestroy();try{journal?.close();}catch{}journal=null;try{ack(error);}catch{}}
 const destroy=reason=>{for(const c of connections.values()){c.abort.abort();for(const s of c.sockets)s.destroy();}for(const s of sockets)s.destroy();connections.clear();if(journal)append('network.connections.reset',{reason});};
 const endJournal=reason=>{
  if(!journal)return;
  const remaining=control?.mode==='replay'?schedule.remaining():[];
  if(remaining.length)append('network.divergence',{reason:'unconsumed replay units',count:remaining.length,first:remaining.slice(0,8)});
  append('network.session.end',{reason,replayComplete:remaining.length===0});journal.close();journal=null;
 };
 function applyControl(){
  const text=existsSync(controlFile)?readFileSync(controlFile,'utf8'):'';
  if(text===controlText)return;
  let next,nextSchedule;
  try{
   next=normalizeNetworkControl(text?JSON.parse(text):{schema:1,sessionId:'default',mode:'record',seed:1},{journalFile});
   const plan=next.mode==='replay'?JSON.parse(readFileSync(next.replayFile,'utf8')):undefined;
   nextSchedule=createNetworkSchedule(next,plan);
  }catch(error){
   if(!invalid){append('network.config.error',{message:String(error)});destroy('invalid control');}
   invalid=true;controlText=text;ack(error);return;
  }
  const sessionChanged=!control||next.sessionId!==control.sessionId||next.journalFile!==control.journalFile||next.mode!==control.mode||next.mode==='idle'||invalid;
  if(sessionChanged){destroy('session control changed');endJournal('session control changed');connectionId=0;}
  control=next;schedule=nextSchedule;invalid=false;controlText=text;
  if(next.mode!=='idle'&&!journal){
   // A process restart never overwrites an earlier capture or appends after a potentially torn record.
   const path=existsSync(next.journalFile)?next.journalFile+'.part-'+proxyRunId+'.ndjson':next.journalFile;
   journal=journalFactory(path,{component:'network',sessionId:next.sessionId,proxyRunId,port,requestedJournalFile:next.journalFile});
  }
  append('network.config',{control:next,configHash:networkControlHash(next)});ack();
 }
 const blocked=()=>invalid||control?.mode==='idle'||existsSync(blockFile);
 function failConnection(c,error){
  if(!c.abort.signal.aborted)emit(c,'network.connection.error',{message:String(error)});
  c.abort.abort();for(const s of c.sockets)s.destroy();
 }
 const newConnection=target=>{
  try{
  if(blocked()){append('network.refused',{target,blocked:existsSync(blockFile),invalid,idle:control?.mode==='idle'});return null;}
  const c={id:++connectionId,target,abort:new AbortController(),sockets:[],journal,sessionId:control.sessionId};
  emit(c,'network.connection',{target});if(terminalError)return null;
  try{schedule.connection(c.id,target);}catch(error){emit(c,'network.divergence',{target,message:String(error)});recordingFailure(error);return null;}
  connections.set(c.id,c);return c;
  }catch(error){recordingFailure(error);return null;}
 };
 async function forward(source,target,c,direction,initial){
  let offset=0,cell=-1,cellDelayMs=0;
  const push=async chunk=>{
   const receivedMonoNs=clock.nowNs().toString();emit(c,'network.receive',{direction,offset,bytes:chunk.length,sha256:bytesHash(chunk),receivedMonoNs});
   for(let index=0;index<chunk.length;){
    if(c.abort.signal.aborted||blocked())throw new Error('network blocked/closed before forwarding');
    const quantum=control.quantumBytes,nextCell=Math.floor(offset/quantum);
    if(nextCell!==cell){
     const at=nextCell*quantum;let delayMs;
     try{delayMs=schedule.delay(c.id,c.target,direction,at);}catch(error){emit(c,'network.divergence',{direction,offset:at,message:String(error)});recordingFailure(error);throw error;}
     // Durable decision precedes both waiting and the first affected socket write.
     emit(c,'network.unit.schedule',{direction,offset:at,delayMs,receivedMonoNs,scheduledMonoNs:clock.nowNs().toString()});
     cell=nextCell;cellDelayMs=delayMs;
    }
    // Every observed byte waits for its range's injected latency; later chunks in
    // the same range reuse the recorded decision, rather than bypassing the delay.
    // A large chunk crossing several ranges waits until each range's due time,
    // so latency does not accidentally compound once per range.
    const due=BigInt(receivedMonoNs)+BigInt(cellDelayMs)*1_000_000n;
    // Timers can wake early relative to the monotonic deadline. Never treat
    // a timer callback as proof that the selected latency has elapsed.
    for(let remaining=due-clock.nowNs();remaining>0n;remaining=due-clock.nowNs()){
     await clock.sleep(Number((remaining+999_999n)/1_000_000n),c.abort.signal);
    }
    if(c.abort.signal.aborted||blocked())throw new Error('network blocked/closed while delayed');
    const length=Math.min(chunk.length-index,quantum-offset%quantum),part=chunk.subarray(index,index+length);
    const range={direction,offset,bytes:length,sha256:bytesHash(part),receivedMonoNs,dueMonoNs:due.toString(),delayMs:cellDelayMs,intentMonoNs:clock.nowNs().toString()};
    // This durable intent precedes the socket operation. A crash after it and
    // before an acceptance record is explicitly uncertain, never called sent.
    const intent=emit(c,'network.forward.intent',range);
    if(!intent||c.abort.signal.aborted||terminalError)throw new Error('network recorder failed before socket write');
    const beforeWriteMonoNs=clock.nowNs().toString();let writeReturned;
    try{writeReturned=target.write(part);}catch(error){
     emit(c,'network.forward.rejected',{...range,intentSeq:intent.seq,intentHash:intent.hash,beforeWriteMonoNs,afterWriteMonoNs:clock.nowNs().toString(),message:String(error)});
     throw error;
    }
    const afterWriteMonoNs=clock.nowNs().toString();
    // Both true and false mean accepted into the local writable. False only
    // requests backpressure. These samples bracket enqueue, not peer delivery.
    const accepted=emit(c,'network.forward.accepted',{...range,intentSeq:intent.seq,intentHash:intent.hash,beforeWriteMonoNs,afterWriteMonoNs,backpressured:!writeReturned});
    if(!accepted||c.abort.signal.aborted||terminalError)throw new Error('network recorder failed after socket enqueue; acceptance uncertain');
    if(!writeReturned){
     emit(c,'network.backpressure',{direction,offset,bytes:length});
     await once(target,'drain',{signal:c.abort.signal});
     emit(c,'network.drain',{direction,offset});
    }
    offset+=length;index+=length;
   }
  };
  try{
   if(initial?.length)await push(initial);
   for await(const chunk of source)await push(chunk);
   if(!target.destroyed)target.end();emit(c,'network.direction.end',{direction,bytes:offset});
  }catch(error){failConnection(c,error);}
 }
 const targetOf=(host,p)=>`${host}:${p}`;
 const server=createServer((req,res)=>{
  let url;try{url=new URL(req.url);if(url.protocol!=='http:')throw new Error('HTTP proxy requires http URL');}catch{res.writeHead(400);res.end();return;}
  const c=newConnection(targetOf(url.hostname,Number(url.port)||80));if(!c){req.socket.destroy();return;}
  const up=httpRequest({hostname:url.hostname,port:url.port||80,path:url.pathname+url.search,method:req.method,headers:req.headers,agent:false},response=>{
   res.writeHead(response.statusCode,response.headers);void forward(response,res,c,'down');
  });
  c.sockets.push(req.socket,up);up.on('socket',s=>track(s));up.on('error',error=>failConnection(c,error));
  res.on('close',()=>{emit(c,'network.connection.close');if(connections.get(c.id)===c)connections.delete(c.id);c.abort.abort();up.destroy();});
  void forward(req,up,c,'up');
 });
 server.on('connection',track);
 server.on('connect',(req,client,head)=>{
  let url;try{url=new URL('http://'+req.url);}catch{client.destroy();return;}
  const host=url.hostname.replace(/^\[|\]$/g,''),p=Number(url.port)||443,c=newConnection(targetOf(host,p));if(!c){client.destroy();return;}
  const up=track(connect(p,host));c.sockets.push(client,up);
  client.on('close',()=>{emit(c,'network.connection.close');if(connections.get(c.id)===c)connections.delete(c.id);c.abort.abort();up.destroy();});
  up.on('error',error=>failConnection(c,error));
  up.once('connect',()=>{
   emit(c,'network.connected');client.write('HTTP/1.1 200 Connection Established\r\n\r\n');
   void forward(client,up,c,'up',head);void forward(up,client,c,'down');
  });
 });
 function poll(){
  if(terminalError)return;
  try{
   applyControl();const cut=existsSync(blockFile);
   if(cut!==observedBlocked){append(cut?'network.cut':'network.restore',{observedMonoNs:now()});observedBlocked=cut;if(cut)destroy('blockfile cut');}
  }catch(error){recordingFailure(error);}
 }
 poll();timer=setInterval(poll,pollMs);
 return{server,proxyRunId,refresh:poll,get control(){return control;},get journalPath(){return journal?.path??null;},listen:()=>new Promise((resolve,reject)=>{server.once('error',reject);server.listen(port,'127.0.0.1',()=>{server.off('error',reject);resolve(server.address());});}),close:()=>new Promise(resolve=>{if(closed){resolve();return;}closed=true;clearInterval(timer);destroy('proxy stopped');endJournal('proxy stopped');server.close(()=>resolve());})};
}
if(import.meta.url===`file://${process.argv[1]}`){
 const [port,blockFile]=[Number(process.argv[2]),process.argv[3]],arg=name=>{const i=process.argv.indexOf(name);return i<0?undefined:process.argv[i+1];};
 if(!port||!blockFile){console.error('usage: netproxy.mjs PORT BLOCKFILE [--control FILE] [--journal FILE] [--ack FILE]');process.exit(2);}
 const proxy=createBenchProxy({port,blockFile,controlFile:arg('--control'),journalFile:arg('--journal'),ackFile:arg('--ack')});
 await proxy.listen();for(const signal of ['SIGTERM','SIGINT'])process.on(signal,()=>{void proxy.close().then(()=>process.exit(0));});
}
