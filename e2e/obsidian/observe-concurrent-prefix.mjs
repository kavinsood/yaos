// Read-only sampling for short native reconnect windows. Every response is encrypted by CDP recording.
import assert from 'node:assert/strict';
import {existsSync,writeFileSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {connect,withCdpContext} from './cdp.mjs';
import {ROOT} from './bench.mjs';
const [out,basePort]=process.argv.slice(2),port=Number(basePort);
assert.ok(resolve(out).startsWith(ROOT+'/results/'));assert.ok(Number.isInteger(port)&&port>1024);
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),deadline=Date.now()+15*60_000;
while(!existsSync(join(out,'setup-lifecycle.json'))){assert.ok(Date.now()<deadline,'native observer setup deadline');await sleep(100);}
const connections=[];let samples=0;
try {
 for(const p of [port,port+1])connections.push(await connect({port:p,recordDir:join(out,'recordings')}));
 while(!existsSync(join(out,'result.json'))){
  assert.ok(Date.now()<deadline,'native observer run deadline');
  for(const [i,c]of connections.entries())await withCdpContext({phase:'read-only-concurrent-prefix',device:i?'b':'a'},()=>c.evaluate(`app.workspace.getLeavesOfType('markdown').map(l=>({path:l.view.file?.path??null,text:l.view.editor?.getValue()??null}))`));
  samples++;await sleep(30);
 }
}finally{
 for(const c of connections)c.close();for(const c of connections)await c.closed;
}
writeFileSync(join(out,'concurrent-prefix-observer.json'),JSON.stringify({readOnly:true,samples,ports:[port,port+1],recorded:true}));
