// Low-level diagnostic playback of recorded native input, never arbitrary JS.
// The action replay remains the oracle-bearing, fresh-bench reproduction path.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync,readFileSync,writeFileSync} from 'node:fs';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {connect} from './cdp.mjs';
import {readCdpRecording} from './cdp-record.mjs';

export function assertManagedBenchPort(port,{root=join(homedir(),'yaos-bench'),proc='/proc'}={}){
 assert.ok(Number.isSafeInteger(port)&&port>0&&port<65536,'invalid bench port');root=resolve(root);
 const candidates=[];
 for(const name of readdirSync(join(root,'devices'))){
  if(!/^[a-z0-9][a-z0-9-]*\.json$/.test(name))continue;
  const cfg=JSON.parse(readFileSync(join(root,'devices',name),'utf8')),label=name.slice(0,-5);
  if(cfg.port!==port)continue;
  if(cfg.profile!==join(root,'profiles',label)||cfg.vault!==join(root,'vaults',label))continue;
  candidates.push({...cfg,name:label});
 }
 const live=[];
 for(const pid of readdirSync(proc).filter(p=>/^\d+$/.test(p))){
  let cmd;try{cmd=readFileSync(join(proc,pid,'cmdline'),'utf8').replaceAll('\0',' ').trim();}catch{continue;}
  if(!cmd.startsWith(root+'/apps/')||!/^.*\/apps\/1\.(14\.5|15\.0)\/obsidian /.test(cmd)||cmd.includes(' --type='))continue;
  for(const cfg of candidates)if(cmd.split(' ').includes('--user-data-dir='+cfg.profile)&&cmd.split(' ').includes('--remote-debugging-port='+port))live.push({pid:Number(pid),device:cfg});
 }
 assert.equal(live.length,1,'CDP playback port must belong to exactly one running isolated pinned bench device');return live[0];
}
export const nativeInputMethod=method=>method==='Page.bringToFront'||[
 'Input.dispatchKeyEvent','Input.dispatchMouseEvent','Input.insertText',
 'Input.dispatchTouchEvent','Input.dispatchDragEvent','Input.synthesizeScrollGesture',
 'Input.synthesizePinchGesture','Input.synthesizeTapGesture',
].includes(method);
export function buildCdpReplayPlan(paths){
 assert.ok(Array.isArray(paths)&&paths.length>0,'CDP recording files required');
 const commands=[],connections=[],skipped={setup:0,nonInput:0,workerInput:0};
 for(const path of paths){
  const recording=readCdpRecording(path,{allowTruncatedTail:true,frameTypes:['cdp.command']});
  const meta=recording.records[0].data;
  const outcomes=new Map(),sent=new Set(),dispatches=new Map();
  for(const r of recording.records){if(r.type==='cdp.response')outcomes.set(r.data.id,r.data.responseError?'error':'answered');if(r.type==='cdp.sent'){sent.add(r.data.id);dispatches.set(r.data.id,r.data.beforeSendMonoNs);}}
  for(const r of recording.records)if(r.type==='cdp.timeout'||r.type==='cdp.send.failed')outcomes.set(r.data.id,r.type==='cdp.timeout'?'timeout':'dispatch-error');
  connections.push({path:resolve(path),port:meta.port,connectionId:meta.connectionId,journalId:recording.journalId,truncatedTail:recording.truncatedTail,closed:recording.records.some(r=>r.type==='cdp.closed'),unacknowledgedAllCommands:recording.frames.filter(f=>!outcomes.has(f.message.id)||['timeout','dispatch-error'].includes(outcomes.get(f.message.id))).map(f=>({id:f.message.id,method:f.message.method,outcome:outcomes.get(f.message.id)??'unacknowledged'})),targetId:recording.records.find(r=>r.type==='cdp.connect.open')?.data.targetId??null});
  for(const f of recording.frames){
   if(f.record.type!=='cdp.command')continue;
   const d=f.record.data,m=f.message;
   if(d.context?.phase!=='action'){skipped.setup++;continue;}
   if(!nativeInputMethod(m.method)){skipped.nonInput++;continue;}
   if(m.sessionId){skipped.workerInput++;continue;}
   const outcome=outcomes.get(m.id)??'unacknowledged';
   commands.push({connectionId:meta.connectionId,port:meta.port,journalId:recording.journalId,seq:f.record.seq,monoNs:dispatches.get(m.id)??d.intentMonoNs??f.record.monoNs,journalMonoNs:f.record.monoNs,originalId:m.id,method:m.method,params:m.params??{},context:d.context,outcome,enqueueConfirmed:sent.has(m.id)});
  }
 }
 assert.equal(new Set(connections.map(c=>c.connectionId)).size,connections.length,'duplicate CDP connection recording');
 commands.sort((a,b)=>BigInt(a.monoNs)<BigInt(b.monoNs)?-1:BigInt(a.monoNs)>BigInt(b.monoNs)?1:a.connectionId.localeCompare(b.connectionId)||a.seq-b.seq);
 const start=commands.length?BigInt(commands[0].monoNs):0n;
 for(const c of commands)c.offsetNs=(BigInt(c.monoNs)-start).toString();
 return{schema:1,connections,commands,skipped,incomplete:commands.filter(c=>c.outcome==='unacknowledged'||c.outcome==='timeout'||c.outcome==='dispatch-error').map(c=>({connectionId:c.connectionId,originalId:c.originalId,outcome:c.outcome})),semantics:'native-input-only; recorded absolute dispatch offsets across all devices; live response timing and OS scheduling are not forced'};
}
export async function runCdpInputReplay(plan,{portMap,connectImpl=connect,clock={nowNs:()=>process.hrtime.bigint(),sleep:ms=>new Promise(r=>setTimeout(r,ms))},allowIncomplete=false,maxLagMs=1000,timeoutMs=30000,recordDir,verifyBench=true}={}){
 assert.equal(plan.schema,1);assert.ok(portMap&&typeof portMap==='object','explicit original-to-bench port map required');
 assert.ok(allowIncomplete||plan.incomplete.length===0,'recording has uncertain input outcomes; inspect them and explicitly allow fresh-bench replay');
 for(const port of new Set(plan.connections.map(c=>c.port))){const targets=new Set(plan.connections.filter(c=>c.port===port).map(c=>c.targetId).filter(Boolean));assert.ok(targets.size<=1,'recording crosses an application relaunch; use fresh-bench action replay for lifecycle operations');}
 const clients=new Map(),results=[],inflight=[];
 let origin;
 try{
  for(const command of plan.commands){
   assert.ok(nativeInputMethod(command.method),'unsafe method in CDP input replay');
   let client=clients.get(command.connectionId);
   if(!client){
    const port=Number(portMap[command.port]);assert.ok(Number.isSafeInteger(port)&&port>0&&port<65536,'explicit valid bench port mapping missing');
    const managed=verifyBench?assertManagedBenchPort(port):null;
    client=await connectImpl({port,recordDir});
    if(verifyBench){
     const profile=await client.evaluate(`window.require('electron').remote.process.argv.find(a=>a.startsWith('--user-data-dir='))`);
     assert.ok(typeof profile==='string'&&profile==='--user-data-dir='+managed.device.profile,'CDP playback is restricted to isolated bench profiles');
    }
    clients.set(command.connectionId,client);
   }
   origin??=clock.nowNs();
   const due=origin+BigInt(command.offsetNs);
   // A timer callback can arrive before its monotonic deadline. Recheck before
   // dispatch so playback never advances an input ahead of its recorded offset.
   for(let remaining=due-clock.nowNs();remaining>0n;remaining=due-clock.nowNs()){
    await clock.sleep(Number(remaining)/1e6);
   }
   const lagMs=Number(clock.nowNs()-due)/1e6;assert.ok(lagMs<=maxLagMs,`CDP replay dispatch lag exceeded ${maxLagMs} ms`);
   const result={connectionId:command.connectionId,originalId:command.originalId,method:command.method,offsetNs:command.offsetNs,lagMs,status:'dispatched'};results.push(result);
   const promise=client.send(command.method,command.params,undefined,{timeoutMs}).then(()=>{result.status='answered';},()=>{result.status='failed';});inflight.push(promise);
   // Real CDP send synchronously persists its intent and enqueues the frame
   // before returning its response promise. Bound that whole interval too:
   // checking only before the call misses slow synchronous recording writes.
   result.sendInvocationReturnLagMs=Number(clock.nowNs()-due)/1e6;
   assert.ok(result.sendInvocationReturnLagMs<=maxLagMs,`CDP replay synchronous dispatch bound exceeded ${maxLagMs} ms`);
  }
  await Promise.all(inflight);
  assert.ok(results.every(r=>r.status==='answered'),'a replayed native input failed; inspect the replay journal');
  return{schema:1,commands:results,skipped:plan.skipped,incompleteOriginal:plan.incomplete,passed:true,exactExecutionDeterminism:false};
 }catch(error){error.replayReport={schema:1,commands:results,skipped:plan.skipped,incompleteOriginal:plan.incomplete,passed:false,error:String(error.message??error),exactExecutionDeterminism:false};throw error;}finally{for(const client of clients.values())client.close();}
}

async function main(){
 const arg=(n,d)=>{const i=process.argv.indexOf(n);return i<0?d:process.argv[i+1];};
 const input=resolve(arg('--recordings','')),out=arg('--out');assert.ok(out,'fresh --out directory required');
 const paths=readdirSync(input).filter(n=>/^cdp-.*\.ndjson$/.test(n)).map(n=>join(input,n));
 const plan=buildCdpReplayPlan(paths);mkdirSync(out,{mode:0o700});
 // Summaries deliberately omit decoded params, which can include note contents.
 writeFileSync(join(out,'plan.json'),JSON.stringify({...plan,commands:plan.commands.map(({params,...c})=>c)},null,2),{mode:0o600});
 if(!process.argv.includes('--execute')){console.log(JSON.stringify({dryRun:true,nativeInputs:plan.commands.length,connections:plan.connections.length,incomplete:plan.incomplete.length,skipped:plan.skipped}));return;}
 const portMap=JSON.parse(readFileSync(arg('--port-map',''),'utf8'));
 let report;try{report=await runCdpInputReplay(plan,{portMap,recordDir:join(out,'recordings'),allowIncomplete:process.argv.includes('--allow-incomplete'),maxLagMs:Number(arg('--max-lag-ms',1000))});}catch(error){report=error.replayReport??{schema:1,passed:false,error:String(error.message??error),exactExecutionDeterminism:false};writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2),{mode:0o600});process.exitCode=1;console.log(JSON.stringify({passed:false,nativeInputs:report.commands?.length??0}));return;}
 writeFileSync(join(out,'result.json'),JSON.stringify(report,null,2),{mode:0o600});console.log(JSON.stringify({passed:true,nativeInputs:report.commands.length,exactExecutionDeterminism:false}));
}
if(import.meta.url===`file://${process.argv[1]}`)await main();
