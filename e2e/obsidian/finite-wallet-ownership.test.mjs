import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import fs from 'node:fs';
import {createRequire} from 'node:module';

const require=createRequire(import.meta.url);
// Exercise the production helper itself. Never launch a wallet, contact D-Bus,
// inspect the test host's /proc, or append to a real process-ownership receipt.
const shell=fs.readFileSync(new URL('./finite-wallet.sh',import.meta.url),'utf8');
const source=shell.match(/finite_wallet_record_services\(\) \{[\s\S]*?<<'NODE'\n([\s\S]*?)\nNODE\n\}/)?.[1];
assert.ok(source,'production wallet ownership helper must expose its Node heredoc');

function exercise(fault){
 const uid=1000,root='/home/test/yaos-bench',prefix='finite-unit';
 const out=root+'/results/unit',base=root+'/keyrings/'+prefix,receipt=out+'/service-processes.tsv';
 const env={ROOT:root,XDG_CONFIG_HOME:base+'/config',XDG_DATA_HOME:base+'/data',XDG_RUNTIME_DIR:base+'/runtime',XDG_CACHE_HOME:base+'/cache',DBUS_SESSION_BUS_ADDRESS:'unix:path=/tmp/privatebus'};
 const owners=[{service:'org.kde.kwalletd6',pid:123,isolated:true},{service:'org.kde.ksecretd',pid:124,isolated:true},{service:'org.freedesktop.secrets',pid:124,isolated:true}];
 if(fault==='missing-service')owners.pop();
 if(fault==='unverified-owner')owners[1].isolated=false;
 if(fault==='invalid-pid')owners[1].pid=0;
 const calls=[],statReads=new Map();
 function stat(file){
  const isFile=file.endsWith('.json')||file.endsWith('.tsv');
  let mode=isFile?0o600:[base+'/config',base+'/data'].includes(file)?0o755:0o700;
  if(fault==='public-parent'&&file===base)mode=0o755;
  if(fault==='public-runtime'&&file===base+'/runtime')mode=0o755;
  if(fault==='writable-child'&&file===base+'/data')mode=0o775;
  if(fault==='public-proof'&&file===out+'/wallet-preflight.json')mode=0o644;
  return {uid:fault==='uid'&&file==='/proc/124'?99:uid,mode,isDirectory:()=>!isFile,isFile:()=>isFile,isSymbolicLink:()=>fault==='receipt-symlink'&&file===receipt};
 }
 const mock={
  lstatSync:stat,statSync:stat,realpathSync:p=>p,constants:fs.constants,
  readlinkSync(p){assert.match(p,/^\/proc\/(123|124)\/exe$/);return fault==='executable'&&p.includes('/124/')?'/usr/bin/other':p.includes('/123/')?'/usr/bin/kwalletd6':'/usr/bin/ksecretd';},
  existsSync(file){assert.equal(file,receipt);return true;},
  readFileSync(file){
   if(file===out+'/wallet-preflight.json')return JSON.stringify({mode:'unlock',passed:false,services:owners});
   if(file.endsWith('/stat')){
    assert.match(file,/^\/proc\/(123|124)\/stat$/);
    const reads=(statReads.get(file)??0)+1;statReads.set(file,reads);
    // A spaced comm tests real /proc parsing, independent of the expected tick.
    const tick=fault==='pid-reuse'&&reads===2?'88':'77';
    return '123 (wallet daemon) S '+Array(18).fill('0').join(' ')+' '+tick+' 0';
   }
   assert.match(file,/^\/proc\/(123|124)\/environ$/);
   return Buffer.from(Object.entries(env).filter(([k])=>k!=='ROOT').map(([k,v])=>k+'='+(fault==='private-bus'&&k==='DBUS_SESSION_BUS_ADDRESS'?'unix:path=/wrong':fault==='private-xdg'&&k==='XDG_DATA_HOME'?'/home/test/desktop-wallet':v)).join('\0'));
  },
  openSync(file,flags,mode){assert.equal(file,receipt);assert.equal(mode,0o600);assert.ok(flags&fs.constants.O_APPEND);assert.ok(flags&fs.constants.O_NOFOLLOW);calls.push(['open']);return 3;},
  writeFileSync(fd,text){assert.equal(fd,3);calls.push(['write',text]);},
  fsyncSync(fd){assert.equal(fd,3);calls.push(['sync']);},
  closeSync(fd){assert.equal(fd,3);calls.push(['close']);},
 };
 let error;
 try{vm.runInNewContext(source,{require:id=>id==='node:fs'?mock:require(id),process:{argv:['node','-',out,prefix],getuid:()=>uid,env}},{timeout:1000});}catch(e){error=e;}
 return {calls,error};
}

test('production helper deduplicates verified daemon owners in one durable append despite unlock failure',()=>{
 const {calls,error}=exercise();assert.ifError(error);
 // config/data are 0755, protected by the run's exact 0700 parent.
 assert.deepEqual(calls,[['open'],['write','123\t77\tfinite-unit-services-wallet\n124\t77\tfinite-unit-services-wallet\n'],['sync'],['close']]);
});
for(const fault of ['uid','executable','private-bus','private-xdg','pid-reuse','receipt-symlink','missing-service','unverified-owner','invalid-pid','public-parent','public-runtime','writable-child','public-proof']){
 test('production helper refuses '+fault+' without opening or writing ownership receipt',()=>{
  const {calls,error}=exercise(fault);assert.ok(error,'invalid private ownership must fail');assert.deepEqual(calls,[]);
 });
}
