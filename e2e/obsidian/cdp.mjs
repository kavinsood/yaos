// Raw Chrome DevTools Protocol client for real Obsidian desktop (started with --remote-debugging-port). No puppeteer,
// no mocks: one WebSocket per page target, flattened sessions for its workers (the YAOS engine runs in a Blob worker).
//
//   node e2e/obsidian/cdp.mjs eval [--title <substr>] '<js expression>'   evaluate in a window (awaits promises)
//   node e2e/obsidian/cdp.mjs console [--title <substr>] --out <file>     record console + exceptions (page + workers)
//   node e2e/obsidian/cdp.mjs targets                                     list targets
// Read at each call: a process may drive several devices (bench.mjs sets the port per device).
import {resolve as resolvePath,sep} from 'node:path';
import {createCdpRecorder} from './cdp-record.mjs';
export {withCdpContext} from './cdp-record.mjs';
const recorderFailures=[];
function noteRecordingFailure(error,fields){if(recorderFailures.some(f=>f.connectionId===fields.connectionId&&f.recordingPath===fields.recordingPath))return;recorderFailures.push({...fields,atUtc:new Date().toISOString(),code:error.code??error.name??'recording-error',reason:/quota/.test(error.message)?'quota':/frame exceeds/.test(error.message)?'frame-limit':'recording-or-protocol-error'});}
export const getCdpRecordingFailures=directory=>recorderFailures.filter(f=>!directory||f.recordingPath?.startsWith(resolvePath(directory)+sep)).map(f=>({...f}));
const envPort = () => Number(process.env.OBSIDIAN_CDP_PORT ?? 9222);

export async function listTargets(port = envPort()) {
	const res = await fetch(`http://127.0.0.1:${port}/json/list`,{signal:AbortSignal.timeout(10000)});
	return res.json();
}

/** Connects to the first page target whose title contains `title` (default: any Obsidian window). */
export async function connect({ title = "", port = envPort(), recordDir = process.env.YAOS_RECORD_DIR } = {}) {
 const recorder=createCdpRecorder({directory:recordDir,port,onFailure:noteRecordingFailure});
 let page,ws;
 try {
  recorder?.append('cdp.discovery.begin');
  const targets=await listTargets(port);
  recorder?.frame('cdp.discovery.result',{result:{targets}});
  page=targets.find(t=>t.type==='page'&&t.title.includes(title)&&t.url.startsWith('app://obsidian.md'));
  if(!page)throw new Error('no matching Obsidian page target');
  recorder?.frame('cdp.connect.begin',{result:{page}});
  ws=new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve,reject)=>{const timer=setTimeout(()=>reject(new Error('CDP WebSocket open timed out')),10000);ws.onopen=()=>{clearTimeout(timer);resolve();};ws.onerror=()=>{clearTimeout(timer);reject(new Error('CDP WebSocket open failed'));};ws.onclose=()=>{clearTimeout(timer);reject(new Error('CDP WebSocket closed before opening'));};});
  recorder?.append('cdp.connect.open',{targetId:page.id});
 }catch(error){try{recorder?.append('cdp.connect.failed',{error:String(error.message??error)});}finally{ws?.close();recorder?.close();}throw error;}
 let nextId=1,failed=false,recordClosed=false;
 const pending=new Map(),listeners=new Set();
 const closeRecorder=()=>{if(!recordClosed){recordClosed=true;recorder?.close();}};
 const rejectAll=error=>{for(const call of pending.values())call.reject(error);pending.clear();};
 const recordingFailed=error=>{if(!failed)noteRecordingFailure(error,{port,connectionId:recorder?.connectionId??null,recordingPath:recorder?.path??null});failed=true;rejectAll(new Error('CDP recording failed; connection stopped'));try{ws.close();}finally{closeRecorder();}};
 ws.onmessage=ev=>{
  const receivedMonoNs=process.hrtime.bigint().toString();
  let msg;
  try{msg=JSON.parse(ev.data);recorder?.frame(msg.id!==undefined?'cdp.response':'cdp.event',msg,{receivedMonoNs});}
  catch(error){recordingFailed(error);return;}
  if(msg.id!==undefined&&pending.has(msg.id)){
   const {resolve,reject}=pending.get(msg.id);pending.delete(msg.id);
   if(msg.error)reject(new Error(`${msg.error.message}${msg.error.data?`: ${msg.error.data}`:''}`));else resolve(msg.result);
   return;
  }
  if(recorder&&msg.method==='Target.attachedToTarget'&&msg.params.targetInfo.type==='worker'){
   const sessionId=msg.params.sessionId;
   void send('Network.enable',{},sessionId).then(
    ()=>{if(!recordClosed)recorder.append('cdp.workerNetwork.enabled',{sessionId});},
    ()=>{if(!recordClosed)recorder.append('cdp.workerNetwork.unavailable',{sessionId,reason:'worker Network domain unavailable or worker detached'});},
   ).catch(error=>recordingFailed(error));
  }
  for(const listener of listeners)listener(msg);
 };
 const closed=new Promise(resolve=>{ws.onclose=event=>{
  try{if(!recordClosed)recorder?.append('cdp.closed',{code:event.code,pendingIds:[...pending.keys()]});}
  catch(error){recordingFailed(error);}
  rejectAll(new Error('CDP connection closed'));closeRecorder();resolve();
 };});
 ws.onerror=()=>{try{recorder?.append('cdp.socket.error');}catch(error){recordingFailed(error);}};
 function send(method,params={},sessionId,{timeoutMs=180_000}={}){
  const intentMonoNs=process.hrtime.bigint().toString();
  if(failed||ws.readyState!==WebSocket.OPEN)return Promise.reject(new Error('CDP connection is not open'));
  const id=nextId++,message=sessionId?{id,method,params,sessionId}:{id,method,params};
  // The durable command record exists before ws.send can produce a side effect.
  let wire;
  try{wire=JSON.stringify(message);recorder?.frame('cdp.command',JSON.parse(wire),{intentMonoNs});}catch(error){recordingFailed(error);return Promise.reject(error);}
  return new Promise((resolve,reject)=>{
   const timer=setTimeout(()=>{
    try{recorder?.append('cdp.timeout',{id,method,sessionId:sessionId??null,timeoutMs});}
    catch(error){recordingFailed(error);return;}
    pending.delete(id);reject(new Error(`CDP ${method}: no answer in ${timeoutMs} ms (renderer gone?)`));
   },timeoutMs);
   pending.set(id,{resolve:value=>{clearTimeout(timer);resolve(value);},reject:error=>{clearTimeout(timer);reject(error);}});
   try{const beforeSendMonoNs=process.hrtime.bigint().toString();ws.send(wire);const afterSendMonoNs=process.hrtime.bigint().toString();recorder?.append('cdp.sent',{id,method,sessionId:sessionId??null,beforeSendMonoNs,afterSendMonoNs});}
   catch(error){pending.get(id)?.reject(error);pending.delete(id);try{recorder?.append('cdp.send.failed',{id,method,error:String(error.message??error)});}catch(writeError){recordingFailed(writeError);}}
  });
 }
 async function evaluate(expression,{sessionId,timeoutMs=60_000}={}){
  const r=await send('Runtime.evaluate',{expression,awaitPromise:true,returnByValue:true,userGesture:true,timeout:timeoutMs},sessionId,{timeoutMs:timeoutMs+30_000});
  if(r.exceptionDetails){const d=r.exceptionDetails;throw new Error(`page exception: ${d.exception?.description??d.text}`);}
  return r.result.value;
 }
 if(recorder){try{await send('Network.enable');}catch(error){recordingFailed(error);throw error;}}
 return{page,send,evaluate,closed,recordingPath:recorder?.path??null,
  on(fn){listeners.add(fn);return()=>listeners.delete(fn);},
  close(){if(ws.readyState===WebSocket.CLOSED)return;try{if(!recordClosed)recorder?.append('cdp.close.request',{pendingIds:[...pending.keys()]});}catch(error){recordingFailed(error);return;}ws.close();},
 };
}

function arg(name, fallback) {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : fallback;
}

async function main() {
	const cmd = process.argv[2];
	if (cmd === "targets") {
		for (const t of await listTargets()) console.log(t.type, JSON.stringify(t.title), t.url.slice(0, 100));
		return;
	}
	const title = arg("--title", "");
	if (cmd === "eval") {
		const expr = process.argv[process.argv.length - 1];
		const c = await connect({ title });
		try {
			const v = await c.evaluate(expr);
			console.log(typeof v === "string" ? v : JSON.stringify(v, null, 1));
		} finally { c.close(); }
		return;
	}
	if (cmd === "console") {
		const { appendFileSync } = await import("node:fs");
		const out = arg("--out", "/tmp/obsidian-console.log");
		const c = await connect({ title });
		const names = new Map(); // sessionId -> label
		const write = (who, line) => appendFileSync(out, `${new Date().toISOString()} [${who}] ${line}\n`);
		const fmt = (args) => args.map((a) => a.value !== undefined ? (typeof a.value === "string" ? a.value : JSON.stringify(a.value)) : (a.description ?? a.type)).join(" ");
		c.on((msg) => {
			const who = msg.sessionId ? (names.get(msg.sessionId) ?? "worker") : "page";
			if (msg.method === "Runtime.consoleAPICalled") write(who, `${msg.params.type}: ${fmt(msg.params.args)}`);
			else if (msg.method === "Runtime.exceptionThrown") write(who, `EXCEPTION: ${msg.params.exceptionDetails.exception?.description ?? msg.params.exceptionDetails.text}`);
			else if (msg.method === "Target.attachedToTarget") {
				const { sessionId, targetInfo } = msg.params;
				names.set(sessionId, `${targetInfo.type}:${targetInfo.url.slice(0, 40)}`);
				write("cdp", `attached ${targetInfo.type} ${targetInfo.url.slice(0, 80)}`);
				void c.send("Runtime.enable", {}, sessionId).then(() => c.send("Runtime.runIfWaitingForDebugger", {}, sessionId)).catch(() => {});
			} else if (msg.method === "Target.detachedFromTarget") write("cdp", `detached ${names.get(msg.params.sessionId) ?? msg.params.sessionId}`);
		});
		await c.send("Runtime.enable");
		await c.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
		write("cdp", `recording ${c.page.title}`);
		await c.closed;
		write("cdp", "page socket closed");
		return;
	}
	console.error("usage: cdp.mjs targets | eval [--title t] '<js>' | console [--title t] --out <file>");
	process.exit(2);
}

if (import.meta.url === `file://${process.argv[1]}`) await main();
