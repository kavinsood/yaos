// Exact semantic CDP frames, encrypted at rest. Journals never contain cleartext
// expressions, editor text, pairing keys, screenshots, or evaluated results.
import assert from 'node:assert/strict';
import {AsyncLocalStorage} from 'node:async_hooks';
import {createCipheriv,createDecipheriv,createHash,randomBytes,randomUUID} from 'node:crypto';
import {closeSync,constants,existsSync,fsyncSync,lstatSync,mkdirSync,openSync,readFileSync,readdirSync,statSync,writeFileSync} from 'node:fs';
import {dirname,join,resolve} from 'node:path';
import {createJournal,readJournal} from './journal.mjs';

const context=new AsyncLocalStorage();
export const withCdpContext=(value,fn)=>context.run(value,fn);
export const currentCdpContext=()=>context.getStore()??{phase:'unscoped'};
const hash=bytes=>createHash('sha256').update(bytes).digest('hex');
const stores=new Map();
function privateFile(path){const s=lstatSync(path);assert.ok(s.isFile()&&!s.isSymbolicLink()&&s.nlink===1,'recording must use a regular private file');assert.equal(s.mode&0o077,0,'recording file is not private');if(process.getuid)assert.equal(s.uid,process.getuid(),'recording file has another owner');}
function syncDirectory(path){const fd=openSync(path,'r');try{fsyncSync(fd);}finally{closeSync(fd);}}
function secureWrite(path,bytes){let fd;try{fd=openSync(path,constants.O_WRONLY|constants.O_CREAT|constants.O_EXCL|constants.O_NOFOLLOW,0o600);writeFileSync(fd,bytes);fsyncSync(fd);}finally{if(fd!==undefined)closeSync(fd);}syncDirectory(dirname(path));}
function storeAt(directory,{maxFrameBytes=64*1024*1024,maxBytes=1024*1024*1024,readOnly=false}={}){
 directory=resolve(directory);let cached=stores.get(directory);if(cached){if(readOnly){privateFile(cached.keyPath);assert.equal(hash(readFileSync(cached.keyPath)),cached.keyHash,'CDP recording key changed');}return cached;}
 assert.ok(Number.isSafeInteger(maxFrameBytes)&&maxFrameBytes>0);assert.ok(Number.isSafeInteger(maxBytes)&&maxBytes>0);
 if(readOnly)assert.ok(existsSync(join(directory,'cdp-private.key')),'CDP private key missing; cannot decode recording');
 mkdirSync(directory,{recursive:true,mode:0o700});const dir=lstatSync(directory);assert.ok(dir.isDirectory()&&!dir.isSymbolicLink());assert.equal(dir.mode&0o077,0,'CDP recording directory must be private (0700)');
 const payloadDir=join(directory,'cdp-payloads');mkdirSync(payloadDir,{recursive:true,mode:0o700});
 const keyPath=join(directory,'cdp-private.key');if(!existsSync(keyPath)){try{secureWrite(keyPath,randomBytes(32));}catch(e){if(e.code!=='EEXIST')throw e;}}
 privateFile(keyPath);const key=readFileSync(keyPath);assert.equal(key.length,32,'invalid CDP recording key');
 const decode=ref=>{assert.equal(ref.encoding,'aes-256-gcm','unsupported CDP payload encoding');assert.match(ref.sha256,/^[a-f0-9]{64}$/);const path=join(payloadDir,ref.sha256+'.aes');privateFile(path);const bytes=readFileSync(path);assert.ok(bytes.length>=28&&bytes.length<=maxFrameBytes+28,'invalid CDP encrypted payload size');const decipher=createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));decipher.setAAD(Buffer.from(ref.sha256));decipher.setAuthTag(bytes.subarray(12,28));const plain=Buffer.concat([decipher.update(bytes.subarray(28)),decipher.final()]);assert.equal(hash(plain),ref.sha256,'CDP payload digest mismatch');assert.equal(plain.length,ref.bytes,'CDP payload length mismatch');return JSON.parse(plain);};
 let used=readdirSync(payloadDir).reduce((n,name)=>n+statSync(join(payloadDir,name)).size,0);
 const encode=value=>{const plain=Buffer.from(JSON.stringify(value));assert.ok(plain.length<=maxFrameBytes,'CDP frame exceeds recording limit; command not dispatched');const sha256=hash(plain),path=join(payloadDir,sha256+'.aes'),ref={encoding:'aes-256-gcm',sha256,bytes:plain.length};if(existsSync(path)){decode(ref);return ref;}
  // Bound growth per writer process; shared-directory concurrent writers have
  // separate budgets. The session launcher bounds the number of writers. The app never runs without complete recording.
  assert.ok(used+plain.length+28<=maxBytes,'CDP recording quota reached; command not dispatched');
  const nonce=randomBytes(12),cipher=createCipheriv('aes-256-gcm',key,nonce);cipher.setAAD(Buffer.from(sha256));const ciphertext=Buffer.concat([cipher.update(plain),cipher.final()]);try{secureWrite(path,Buffer.concat([nonce,cipher.getAuthTag(),ciphertext]));used+=plain.length+28;}catch(e){if(e.code!=='EEXIST')throw e;decode(ref);}return ref;
 };
 cached={encode,decode,keyPath,payloadDir,keyHash:hash(key)};stores.set(directory,cached);return cached;
}
export function createCdpRecorder({directory,port,connectionId=randomUUID(),maxBytes=Number(process.env.YAOS_CDP_MAX_BYTES??1024*1024*1024),maxFrameBytes,onFailure}={}){
 if(!directory)return null;
 const store=storeAt(directory,{maxBytes,maxFrameBytes});
 const path=join(resolve(directory),`cdp-${port}-${process.pid}-${connectionId}.ndjson`);
 let journal;try{journal=createJournal(path,{kind:'cdp',schema:1,port,connectionId,pid:process.pid,encryptedPayloads:true},{maxBytes:256*1024*1024});}catch(error){onFailure?.(error,{port,connectionId,recordingPath:path});throw error;}
 const append=(type,data={})=>{try{return journal.append(type,{connectionId,port,context:currentCdpContext(),...data});}catch(error){onFailure?.(error,{port,connectionId,recordingPath:path});throw error;}};
 const frame=(type,message,timing={})=>{
  const frameObservedMonoNs=process.hrtime.bigint().toString();
  const {id,method,sessionId,...payload}=message;
  try{return append(type,{frameObservedMonoNs,...timing,...(type==='cdp.response'?{responseError:!!message.error}:{}),...(id!==undefined?{id}:{}),...(method?{method}:{}),...(sessionId?{sessionId}:{}),payload:store.encode(payload)});}catch(error){onFailure?.(error,{port,connectionId,recordingPath:path});throw error;}
 };
 return{path,connectionId,append,frame,close:journal.close};
}
export function readCdpRecording(path,{allowTruncatedTail=false,frameTypes}={}){
 const parsed=readJournal(path,{allowTruncatedTail});assert.equal(parsed.records[0].data.kind,'cdp','not a CDP recording');
 const store=storeAt(dirname(resolve(path)),{readOnly:true});
 const frames=parsed.records.filter(r=>r.data.payload&&(!frameTypes||frameTypes.includes(r.type))).map(r=>{const{id,method,sessionId,payload}=r.data;return{record:r,message:{...(id!==undefined?{id}:{}),...(method?{method}:{}),...(sessionId?{sessionId}:{}),...store.decode(payload)}};});
 return{...parsed,frames};
}

/** Authenticate all persisted payloads without retaining large decoded poll results. */
export function verifyCdpRecording(path,{allowTruncatedTail=false}={}){
 const parsed=readJournal(path,{allowTruncatedTail});assert.equal(parsed.records[0].data.kind,'cdp','not a CDP recording');
 const store=storeAt(dirname(resolve(path)),{readOnly:true}),seen=new Map();
 for(const record of parsed.records){const ref=record.data.payload;if(!ref)continue;
  if(seen.has(ref.sha256)){assert.equal(ref.bytes,seen.get(ref.sha256),'inconsistent CDP payload reference');continue;}
  store.decode(ref);seen.set(ref.sha256,ref.bytes);
 }
 return{...parsed,payloadsVerified:seen.size};
}
