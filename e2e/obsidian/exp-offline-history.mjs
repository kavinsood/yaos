// Actual old-view/offline branch vs >512 confirmed remote versions. Real input and fs oracle run in exp-fileops.
import assert from 'node:assert/strict';import{mkdirSync,readFileSync,writeFileSync}from'node:fs';
import{spawnSync}from'node:child_process';import{join}from'node:path';import{down}from'./bench.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const label=arg('--label'),build=arg('--build'),relay=arg('--relay'),out=arg('--out'),asar=arg('--asar','1.14.5'),port=arg('--port','9461');
assert.ok(label&&build&&relay&&out);mkdirSync(out,{recursive:true});
const path='buffer/relay/training version.md',steps=[
 [{dev:'a',op:'open',path,via:'explorer'}],[{dev:'b',op:'open',path,via:'explorer'}],
 [{dev:'a',op:'net',up:false}],[{dev:'a',op:'type',path,text:' zqHlocalx',how:'par',delay:0,awaitBound:true}],
 ...Array.from({length:601},(_,i)=>[{dev:'b',op:'type',path,text:' zqH'+String(i).padStart(4,'0')+'x',how:'par',delay:0,awaitBound:true}]),
 [{dev:'a',op:'net',up:true}],
];
writeFileSync(join(out,'replay.json'),JSON.stringify([{op:'offline-past-512-versions',steps}],null,2));
const child=spawnSync(process.execPath,[new URL('./exp-fileops.mjs',import.meta.url).pathname,'--label',label,'--build',build,'--relay',relay,'--out',join(out,'case'),'--asar',asar,'--port',port,'--profile','net','--vault-seed','1','--replay',join(out,'replay.json')],{encoding:'utf8',timeout:30*60000,maxBuffer:64<<20});
writeFileSync(join(out,'case.log'),(child.stdout??'')+'\n'+(child.stderr??''));
try{
 assert.equal(child.status,0,'actual offline/history run failed; devices preserved');
 const r=JSON.parse(readFileSync(join(out,'case/result.json'),'utf8'));
 assert.equal(r.harnessError,null);assert.equal(r.violations.length,0);assert.equal(r.steps,1);
 assert.equal(r.coverage['net.status-never-changed']??0,0,'the actual network interruption must change native sync status');
 const trace=JSON.parse(readFileSync(join(out,'case/trace-b.json'),'utf8'));
 const pushes=trace.filter(e=>e.kind==='yaos.post'&&e.msg==='bodyPush'&&e.view===path);
 assert.ok(pushes.length>=601,'all 601 remote edits must reach real confirmed pushes');
 assert.equal(new Set(pushes.map(e=>e.docId)).size,1,'versions must refer to one actual document');
 const span=Math.max(...pushes.map(e=>e.base))-Math.min(...pushes.map(e=>e.base));
 assert.ok(span>=600,'must actually exceed the 512-version replica history');
 writeFileSync(join(out,'confirmation.json'),JSON.stringify({obsidianVersion:asar,offlinePeerEdits:1,remoteConfirmedPushes:pushes.length,observedVersionSpan:span,violations:0},null,2));
 await down(label+'-a');await down(label+'-b');
}catch(e){writeFileSync(join(out,'validation-error.txt'),String(e.stack??e));process.exitCode=1}
