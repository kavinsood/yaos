// Shape only the private bench's workspace configuration I/O. A FIFO keeps
// Obsidian's real layout write pending while native keyboard input queues a
// save and a delete. No note, adapter promise or application method is changed.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync,writeFileSync,renameSync,unlinkSync,openSync,closeSync,constants,appendFileSync,lstatSync} from 'node:fs';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {device,ROOT} from './bench.mjs';
export function holdNativeIo(d,out) {
 const config=device(d.name);assert.equal(config.vault,join(ROOT,'vaults',d.name));
 const path=join(config.vault,'.obsidian/workspace.json'),parked=path+'.native-delete-parked',fifo=path+'.native-delete-fifo';
 assert(lstatSync(path).isFile());const before=readFileSync(path);
 renameSync(path,parked);
 const made=spawnSync('mkfifo',['--mode=600',path],{encoding:'utf8'});
 if(made.status!==0){renameSync(parked,path);throw new Error(made.stderr)}
 const receipt={device:d.name,path,parked,fifo,beforeSha256:createHash('sha256').update(before).digest('hex'),heldAt:Date.now()};
 appendFileSync(join(out,'native-delete-scheduling.ndjson'),JSON.stringify({kind:'hold',...receipt})+'\n');
 let released=false;
 return async()=>{
  if(released)return;released=true;
  // Restore the real config before opening the read side, so native reconcile
  // sees a regular config file. The writer keeps its already-open FIFO inode.
  renameSync(path,fifo);renameSync(parked,path);
  const fd=openSync(fifo,constants.O_RDONLY|constants.O_NONBLOCK);
  const chunks=[];let total=0;const deadline=Date.now()+10000;
  try{
   for(;;){
    const buf=Buffer.alloc(65536);let n;
    try{n=(await import('node:fs')).readSync(fd,buf,0,buf.length,null)}catch(e){if(e.code!=='EAGAIN')throw e;n=-1}
    if(n>0){chunks.push(buf.subarray(0,n));total+=n;assert(total<10_000_000)}
    else if(n===0&&total)break;
    if(Date.now()>deadline)throw new Error('native layout writer did not finish FIFO');
    if(n<=0)await new Promise(resolve=>setTimeout(resolve,5));
   }
   const emitted=Buffer.concat(chunks);JSON.parse(emitted.toString('utf8'));
   writeFileSync(path,emitted);
   appendFileSync(join(out,'native-delete-scheduling.ndjson'),JSON.stringify({kind:'release',...receipt,releasedAt:Date.now(),nativeConfigBytes:emitted.length,nativeConfigSha256:createHash('sha256').update(emitted).digest('hex')})+'\n');
  }finally{closeSync(fd);unlinkSync(fifo)}
 };
}
