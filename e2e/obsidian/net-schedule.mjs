// Deterministic injected delays, keyed by byte-stream position rather than TCP packet boundaries.
// This controls the bench proxy's added latency, not the public internet, TLS, relay, or OS scheduler.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync} from 'node:fs';
import {resolve} from 'node:path';
import {readJournal} from './journal.mjs';
const hash=value=>createHash('sha256').update(JSON.stringify(value)).digest('hex');
const integer=(value,min,max,name)=>{assert.ok(Number.isSafeInteger(value)&&value>=min&&value<=max,`invalid ${name}`);return value;};
export function normalizeNetworkControl(input,{sessionId='default',journalFile}={}){
 assert.ok(input&&typeof input==='object'&&!Array.isArray(input));
 assert.equal(input.schema??1,1);
 const c={schema:1,sessionId:input.sessionId??sessionId,mode:input.mode??'record',seed:input.seed??1,delayMs:input.delayMs??0,jitterMs:input.jitterMs??0,quantumBytes:input.quantumBytes??16384,journalFile:input.journalFile??journalFile};
 assert.ok(typeof c.sessionId==='string'&&/^[a-zA-Z0-9._-]{1,160}$/.test(c.sessionId),'invalid network sessionId');
 assert.ok(['record','replay','idle'].includes(c.mode),'invalid network mode');
 integer(c.seed,0,0xffffffff,'seed');integer(c.delayMs,0,60_000,'delayMs');integer(c.jitterMs,0,60_000,'jitterMs');integer(c.quantumBytes,1,1048576,'quantumBytes');
 assert.ok(c.delayMs+c.jitterMs<=60_000,'maximum injected delay is 60 seconds');
 if(c.mode!=='idle'){assert.ok(typeof c.journalFile==='string'&&c.journalFile.length>0,'journalFile required');c.journalFile=resolve(c.journalFile);}
 if(c.mode==='replay'){assert.ok(typeof input.replayFile==='string'&&input.replayFile.length>0,'replayFile required');c.replayFile=resolve(input.replayFile);}
 return c;
}
export const networkControlHash=control=>hash(normalizeNetworkControl(control));
export function createNetworkSchedule(control,plan){
 const c=normalizeNetworkControl(control);
 const connections=new Map(),used=new Set(),units=new Map();
 if(c.mode==='replay'){
  assert.equal(plan?.schema,1,'network replay schema');assert.equal(plan.quantumBytes,c.quantumBytes,'network replay quantum differs');
  assert.ok(Array.isArray(plan.connections)&&Array.isArray(plan.units),'network replay arrays required');
  for(const connection of plan.connections){assert.ok(!connections.has(connection.connection),'duplicate replay connection');connections.set(connection.connection,connection.target);}
  for(const unit of plan.units){
   assert.ok(connections.has(unit.connection),'unit references unknown connection');integer(unit.offset,0,Number.MAX_SAFE_INTEGER,'unit offset');assert.equal(unit.offset%c.quantumBytes,0,'unaligned network replay unit');integer(unit.delayMs,0,60_000,'unit delay');assert.ok(['up','down'].includes(unit.direction));
   const key=`${unit.connection}/${unit.direction}/${unit.offset}`;assert.ok(!units.has(key),'duplicate replay unit');units.set(key,unit);
  }
 }
 const connection=(id,target)=>{if(c.mode==='replay')assert.equal(connections.get(id),target,`network replay connection ${id} target/order diverged`);};
 const delay=(id,target,direction,offset)=>{
  assert.ok(['up','down'].includes(direction));integer(offset,0,Number.MAX_SAFE_INTEGER,'offset');assert.equal(offset%c.quantumBytes,0);connection(id,target);
  const key=`${id}/${direction}/${offset}`;
  if(c.mode==='replay'){const unit=units.get(key);assert.ok(unit,`network replay missing unit ${key}`);assert.ok(!used.has(key),`network replay repeated unit ${key}`);used.add(key);return unit.delayMs;}
  const value=createHash('sha256').update(`${c.seed}/${id}/${target}/${direction}/${offset}`).digest().readUInt32BE(0);
  return Math.max(0,c.delayMs+(c.jitterMs?value%(2*c.jitterMs+1)-c.jitterMs:0));
 };
 return{connection,delay,remaining:()=>[...units.keys()].filter(key=>!used.has(key))};
}
export function compileNetworkReplay(input){
 const parsed=typeof input==='string'?readJournal(input,{allowTruncatedTail:true}):null;
 const records=parsed?parsed.records:input;
 assert.ok(Array.isArray(records)&&records.length>0);
 const start=records[0];assert.equal(start.type,'session.start');assert.equal(start.data.component,'network');
 const configs=records.filter(r=>r.type==='network.config');assert.ok(configs.length>0,'network config absent');
 assert.ok(!records.some(r=>r.type==='network.divergence'||r.type==='network.error'),'cannot replay a divergent/failed network capture');
 const quantumBytes=configs[0].data.control.quantumBytes;assert.ok(configs.every(r=>r.data.control.quantumBytes===quantumBytes),'changing the stream quantum is not replayable');
 const connections=records.filter(r=>r.type==='network.connection').map(r=>({connection:r.data.connection,target:r.data.target}));
 const units=records.filter(r=>r.type==='network.unit.schedule').map(r=>({connection:r.data.connection,direction:r.data.direction,offset:r.data.offset,delayMs:r.data.delayMs}));
 const plan={schema:1,sessionId:start.data.sessionId,quantumBytes,connections,units,source:{journalId:start.journalId,lastHash:records.at(-1).hash,complete:records.some(r=>r.type==='network.session.end'),truncatedTail:parsed?.truncatedTail??null},limits:'Replays proxy-injected stream-offset delays only. Live network, TLS bytes, thread scheduling and response timing remain external.'};
 // Validate uniqueness and cross references before producing a plan.
 createNetworkSchedule({schema:1,sessionId:plan.sessionId,mode:'replay',journalFile:'validation-only',replayFile:'validation-only',quantumBytes},plan);
 return plan;
}
export function writeNetworkReplay(journalFile,outputFile){const plan=compileNetworkReplay(journalFile);writeFileSync(outputFile,JSON.stringify(plan,null,2)+'\n',{flag:'wx',mode:0o600});return plan;}
if(import.meta.url===`file://${process.argv[1]}`){const[cmd,input,output]=process.argv.slice(2);assert.equal(cmd,'compile','usage: net-schedule.mjs compile JOURNAL OUTPUT');assert.ok(input&&output);const plan=writeNetworkReplay(input,output);console.log(JSON.stringify({connections:plan.connections.length,units:plan.units.length,output}));}
