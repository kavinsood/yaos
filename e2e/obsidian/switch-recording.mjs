// Durable diagnostics for the switch runner. No app calls or oracle decisions live here.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {closeSync,fsyncSync,mkdirSync,openSync,readFileSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {createJournal,readJournal} from './journal.mjs';
import {withCdpContext} from './cdp.mjs';
import {readNotes} from './restore.mjs';
const sha=bytes=>createHash('sha256').update(bytes).digest('hex');
function persist(path,bytes){
 mkdirSync(dirname(path),{recursive:true,mode:0o700});
 const fd=openSync(path,'w',0o600);
 try{writeFileSync(fd,bytes);fsyncSync(fd);}finally{closeSync(fd);}
 const directory=openSync(dirname(path),'r');try{fsyncSync(directory);}finally{closeSync(directory);}
}
const json=(path,value)=>persist(path,JSON.stringify(value,null,2)+'\n');
export function createSwitchRecording({out,metadata,journalFactory=createJournal}){
 const journal=out?journalFactory(join(out,'switch-journal.ndjson'),{kind:'switch',...metadata}):null;
 let current={phase:'switch-setup',substep:'before-connect'},failureContext=null;
 const around=async(substep,details,fn)=>{
  const context={phase:'switch',...details,substep};current=context;
  // No input/evaluation is invoked if the intent cannot be persisted.
  journal?.append('switch.context.begin',context);
  return withCdpContext(context,async()=>{
   try{const value=await fn();journal?.append('switch.context.end',{...context,status:'passed'});return value;}
   catch(error){failureContext={...context};journal?.append('switch.context.end',{...context,status:'failed',error:String(error?.message??error)});throw error;}
  });
 };
 return{around,
  plan:(i,action)=>journal?.append('switch.action.plan',{i,action}),
  end:i=>journal?.append('switch.action.end',{i}),
  traceBindingReady:()=>journal?.append('switch.trace-binding.ready',{name:'__yaosTrace',acknowledged:true}),
  context:()=>({...current,latestFailure:failureContext}),
  finish:status=>journal?.append('session.finish',{status}),
  close:()=>journal?.close(),
 };
}
export function recoverSwitchActions(input){
 const parsed=typeof input==='string'?readJournal(input,{allowTruncatedTail:true}):input;assert.equal(parsed.records[0].data.kind,'switch');
 const actions=[],completed=new Set();
 for(const record of parsed.records){
  if(record.type==='switch.action.plan'){assert.equal(record.data.i,actions.length,'switch action order changed');actions.push(record.data.action);}
  if(record.type==='switch.action.end'){assert.ok(record.data.i<actions.length&&!completed.has(record.data.i),'switch action completion lacks its unique plan');completed.add(record.data.i);}
 }
 return{actions,incompleteActionIndexes:actions.map((_,i)=>i).filter(i=>!completed.has(i)),truncatedTail:parsed.truncatedTail,journalId:parsed.journalId,lastHash:parsed.lastHash};
}
// Persist all Node-fs evidence before callers freeze devices or attempt CDP artifacts.
export function preserveSwitchFailure({out,actions,expected,vaults,result,context,error,events}){
 if(!out)return;
 out=resolve(out);mkdirSync(out,{recursive:true,mode:0o700});
 json(join(out,'actions.json'),actions);
 json(join(out,'result.json'),result);
 json(join(out,'switch-failure-context.json'),{context,error:error?{message:String(error?.message??error),stack:String(error?.stack??'')}:null,cdpArtifacts:'not attempted after failure; affected native apps are frozen for physical capture'});
 json(join(out,'expected-files.json'),[...expected].map(([path,text])=>({path,sha256:sha(text)})));
 if(events)json(join(out,'trace.json'),events);
 const checks={};
 for(const[key,vault]of Object.entries(vaults)){
  assert.match(key,/^[a-z0-9-]+$/);const actual=readNotes(vault),diff=[];
  for(const path of new Set([...expected.keys(),...actual.keys()])){
   assert.ok(path&&!path.startsWith('/')&&path.split('/').every(p=>p&&p!=='.'&&p!=='..'),'unsafe switch note path');
   const before=expected.get(path),after=actual.get(path);if(before===after)continue;
   diff.push({path,kind:after===undefined?'missing':before===undefined?'new-file':after===''?'emptied':'changed',expectedSha256:before===undefined?null:sha(before),actualSha256:after===undefined?null:sha(after),expectedBytes:before===undefined?null:Buffer.byteLength(before),actualBytes:after===undefined?null:Buffer.byteLength(after)});
   if(after!==undefined)persist(join(out,'disk-'+key,path),readFileSync(join(vault,path)));
  }
  checks[key]={vault,expectedFiles:expected.size,actualFiles:actual.size,diff};
 }
 json(join(out,'failure-disk-checks.json'),checks);
}
