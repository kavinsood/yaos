// Crash-safe, append-only bench evidence. Every record is synced before append returns.
import assert from 'node:assert/strict';
import {createHash,randomUUID} from 'node:crypto';
import {closeSync,fdatasyncSync,fsyncSync,mkdirSync,openSync,readFileSync,writeSync} from 'node:fs';
import {dirname,resolve} from 'node:path';

const digest=value=>createHash('sha256').update(value).digest('hex');
const ZERO='0'.repeat(64);
export function createJournal(path,metadata,options={}){
 path=resolve(path);const firstCreated=mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const fd=openSync(path,'wx',0o600);
 // Persist newly created directory links as well as the journal's own filename.
 try{for(let at=dirname(path);;at=dirname(at)){
  const directory=openSync(at,'r');try{fsyncSync(directory);}finally{closeSync(directory);}
  if(!firstCreated||at===dirname(firstCreated)||at===dirname(at))break;
 }}catch(error){closeSync(fd);throw error;}
 const journalId=options.journalId??randomUUID();
 const wall=options.wall??(()=>new Date().toISOString());
 const mono=options.mono??(()=>process.hrtime.bigint().toString());
 let seq=0,prevHash=ZERO,closed=false,failed=false,totalBytes=0;
 const append=(type,data={})=>{
  assert.ok(!closed&&!failed,'journal is closed or a prior write failed');
  assert.ok(typeof type==='string'&&type.length>0,'journal record type required');
  try{
   // Serialize before writing; getters/BigInt/cycles cannot leave half a record.
   const body=JSON.parse(JSON.stringify({schema:1,journalId,seq,atUtc:wall(),monoNs:String(mono()),type,data,prevHash}));
   const record={...body,hash:digest(JSON.stringify(body))};
   const bytes=Buffer.from(JSON.stringify(record)+'\n');
   assert.ok(bytes.length<=(options.maxRecordBytes??Infinity),'journal record byte limit exceeded');
   assert.ok(totalBytes+bytes.length<=(options.maxBytes??Infinity),'journal total byte limit exceeded');
   for(let offset=0;offset<bytes.length;){const n=writeSync(fd,bytes,offset,bytes.length-offset);if(n<=0)throw new Error('journal write made no progress');offset+=n;}
   fdatasyncSync(fd);totalBytes+=bytes.length;seq++;prevHash=record.hash;return record;
  }catch(error){failed=true;throw error;}
 };
 const close=()=>{if(closed)return;closed=true;try{if(!failed)fdatasyncSync(fd);}finally{closeSync(fd);}};
 try{append('session.start',metadata);}catch(error){close();throw error;}
 return{path,journalId,append,close};
}

export function readJournal(path,{allowTruncatedTail=false}={}){
 const bytes=readFileSync(path),last=bytes.lastIndexOf(10),tail=bytes.subarray(last+1);
 if(tail.length&&!allowTruncatedTail)throw new Error('journal has an uncommitted truncated tail');
 const lines=bytes.subarray(0,last+1).toString('utf8').split('\n');lines.pop();
 const records=[];let prev=ZERO,id,mono=-1n;
 for(const [seq,line]of lines.entries()){
  assert.ok(line.length>0,`empty journal record ${seq}`);
  let record;try{record=JSON.parse(line);}catch{throw new Error(`invalid journal JSON at record ${seq}`);}
  const{hash,...body}=record;
  assert.equal(hash,digest(JSON.stringify(body)),`journal hash mismatch at record ${seq}`);
  assert.equal(body.schema,1);assert.equal(body.seq,seq,`journal sequence mismatch at record ${seq}`);
  assert.equal(body.prevHash,prev,`journal chain mismatch at record ${seq}`);
  assert.ok(typeof body.journalId==='string'&&body.journalId.length>0);
  if(seq===0)id=body.journalId;assert.equal(body.journalId,id,'journal identity changed');
  assert.ok(typeof body.type==='string'&&body.type.length>0);assert.ok(/^\d+$/.test(body.monoNs));
  const now=BigInt(body.monoNs);assert.ok(now>=mono,'journal monotonic clock regressed');mono=now;
  assert.ok(typeof body.atUtc==='string'&&!Number.isNaN(Date.parse(body.atUtc)),'invalid journal wall clock');
  records.push(record);prev=hash;
 }
 assert.ok(records.length>0,'journal has no committed header');assert.equal(records[0].type,'session.start');
 return{records,journalId:id,lastHash:prev,truncatedTail:tail.length?{bytes:tail.length,sha256:digest(tail)}:null};
}

// Export only dispatched actions by default. Replaying always starts a fresh bench;
// an unacknowledged action may already have changed the old app and must never be auto-resumed there.
export function recoverActionReplay(input,{includePlanned=false}={}){
 const parsed=typeof input==='string'?readJournal(input,{allowTruncatedTail:true}):input;
 const plans=new Map(),begun=new Map(),ended=new Map(),completedGroups=new Set();
 for(const record of parsed.records){const d=record.data;
  if(record.type==='group.plan'){
   assert.equal(d.groupId,plans.size,'duplicate or out-of-order planned group');
   assert.ok(d.group&&typeof d.group.op==='string'&&Array.isArray(d.group.steps),'invalid planned group');
   assert.ok(d.group.steps.every(step=>Array.isArray(step)&&step.every(a=>a&&typeof a.dev==='string'&&typeof a.op==='string')),'invalid planned action');
   plans.set(d.groupId,d.group);
  }
  if(record.type==='action.begin'){
   const group=plans.get(d.groupId);assert.ok(group,'action has no durable plan');
   assert.ok(Number.isSafeInteger(d.stepId)&&d.stepId>=0&&Number.isSafeInteger(d.actionIndex)&&d.actionIndex>=0,'invalid action coordinates');
   assert.ok(group.steps[d.stepId]?.[d.actionIndex],'action outside durable plan');
   assert.equal(d.actionId,`${d.groupId}:${d.stepId}:${d.actionIndex}`,'unstable action identity');
   assert.ok(!begun.has(d.actionId),'action dispatched twice');
   assert.deepEqual(d.action,group.steps[d.stepId]?.[d.actionIndex],'dispatched action differs from plan');begun.set(d.actionId,d);
  }
  if(record.type==='action.end'){
   assert.ok(begun.has(d.actionId)&&!ended.has(d.actionId),'action completed without a unique dispatch');
   assert.ok(d.status==='passed'||d.status==='failed');ended.set(d.actionId,d);
  }
  if(record.type==='group.end')completedGroups.add(d.groupId);
 }
 const replay=[],notDispatched=[];
 for(const[groupId,group]of plans){const steps=[];
  for(const[stepId,step]of group.steps.entries()){
   const actions=step.filter((a,actionIndex)=>{const id=`${groupId}:${stepId}:${actionIndex}`;if(!begun.has(id))notDispatched.push(id);return includePlanned||begun.has(id);});
   if(actions.length)steps.push(actions);
  }
  if(steps.length)replay.push({...group,steps});
 }
 const uncertain=[...begun.keys()].filter(id=>!ended.has(id));
 const failed=[...ended].filter(([,r])=>r.status==='failed').map(([id])=>id);
 const terminal=parsed.records.findLast(r=>['session.finish','session.error','session.exit'].includes(r.type));
 return{replay,report:{schema:1,journalId:parsed.journalId,metadata:parsed.records[0].data,lastSequence:parsed.records.at(-1).seq,lastHash:parsed.lastHash,truncatedTail:parsed.truncatedTail,plannedGroups:plans.size,completedGroups:completedGroups.size,dispatchedActions:begun.size,completedActions:ended.size,uncertainActionIds:uncertain,failedActionIds:failed,notDispatchedActionIds:notDispatched,includePlanned,sessionFinished:parsed.records.some(r=>r.type==='session.finish'),sessionStatus:terminal?.type==='session.finish'?terminal.data.status:null,terminal:terminal?{type:terminal.type,data:terminal.data}:null,safeToResumeExistingApp:false,replayStartsFresh:true}};
}
