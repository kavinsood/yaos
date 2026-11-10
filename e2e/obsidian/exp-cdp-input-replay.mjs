// Real Electron diagnostic proof: record native typing, replay it on a fresh isolated vault,
// and compare the actual editor plus Node-fs contents. No engine method drives the scenario.
import assert from 'node:assert/strict';
import {mkdirSync,writeFileSync,readFileSync,existsSync,readdirSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {up,down,device,ROOT} from './bench.mjs';
import {obsidian} from './ui.mjs';
import {withCdpContext} from './cdp.mjs';
import {buildCdpReplayPlan,runCdpInputReplay} from './cdp-replay.mjs';
import {waitFor} from './fileops.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1];};
const out=resolve(arg('--out','')),build=resolve(arg('--build','')),label=arg('--label'),version=arg('--asar','1.14.5'),port=Number(arg('--port','9511'));
assert.ok(out.startsWith(ROOT+'/results/'));assert.match(label,/^[a-z0-9][a-z0-9-]*$/);assert.ok(!existsSync(out),'fresh output required');
mkdirSync(out,{recursive:true,mode:0o700});
const original='Native replay fixture.\n',suffix=' native replay verified';
const source=join(out,'fixture');mkdirSync(join(source,'.obsidian'),{recursive:true});writeFileSync(join(source,'record.md'),original);writeFileSync(join(source,'.obsidian/app.json'),JSON.stringify({alwaysUpdateLinks:true}));
async function prepared(name){
 assert.ok(!existsSync(join(ROOT,'devices',name+'.json')),'fresh bench device required');
 delete process.env.YAOS_RECORD_DIR;
 await up(name,{port,from:source,build,asar:version,passwordStore:'basic'});
 const o=await obsidian('',{port});await o.click('.nav-file-title[data-path="record.md"]');
 await waitFor(()=>o.ev(`app.workspace.getMostRecentLeaf()?.view.file?.path==='record.md' && app.workspace.getMostRecentLeaf()?.view.editor?.getValue()===${JSON.stringify(original)}`),{what:'native fixture loaded'});
 await o.click('.cm-content');await o.press('End',o.MOD);
 o.close();await o.c.closed;return device(name);
}
const readEditor=o=>o.ev('app.workspace.getMostRecentLeaf().view.editor.getValue()');
const first=label+'-record';await prepared(first);
const recordings=join(out,'recordings');process.env.YAOS_RECORD_DIR=recordings;
let o=await obsidian('',{port});
await withCdpContext({phase:'action',actionId:'native-input-smoke',device:'a'},async()=>{await o.c.send('Page.bringToFront');await o.type(suffix);});
await waitFor(async()=>await readEditor(o)===original+suffix,{what:'recorded native typing visible'});
await waitFor(()=>readFileSync(join(device(first).vault,'record.md'),'utf8')===original+suffix,{what:'recorded native typing saved'});
o.close();await o.c.closed;await down(first);delete process.env.YAOS_RECORD_DIR;
const paths=readdirSync(recordings).filter(p=>/^cdp-.*\.ndjson$/.test(p)).map(p=>join(recordings,p));
const plan=buildCdpReplayPlan(paths);assert.ok(plan.commands.length>=suffix.length*2);assert.equal(plan.incomplete.length,0);
const second=label+'-replay';await prepared(second);
const report=await runCdpInputReplay(plan,{portMap:{[port]:port},recordDir:join(out,'playback-recordings'),maxLagMs:1000});
o=await obsidian('',{port});
await waitFor(async()=>await readEditor(o)===original+suffix,{what:'replayed native typing visible'});
await waitFor(()=>readFileSync(join(device(second).vault,'record.md'),'utf8')===original+suffix,{what:'replayed native typing saved'});
o.close();await o.c.closed;await down(second);
for(const name of [first,second])assert.equal(readFileSync(join(device(name).vault,'record.md'),'utf8'),original+suffix);
writeFileSync(join(out,'confirmation.json'),JSON.stringify({version,nativeInputReplayGreen:true,nativeCommands:plan.commands.length,acknowledgedCommands:report.commands.length,postStopModels:2,violations:0,exactExecutionDeterminism:false},null,2));
console.log(JSON.stringify({version,nativeInputReplayGreen:true,nativeCommands:plan.commands.length,postStopModels:2,violations:0}));
