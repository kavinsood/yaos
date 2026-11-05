import {snapshotHarness} from "./source-snapshot.mjs";
// Native boot/edit compatibility and command inventory. This does not prove plugin-specific workflows.
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadavg} from 'node:os';
import {down} from './bench.mjs';
import {Dev,sleep} from './fileops.mjs';
import {EXTRA_PLUGINS} from './plugin-matrix.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const label=arg('--label'),out=arg('--out'),build=arg('--build'),relay=arg('--relay');
assert.ok(label&&out&&build&&relay);
mkdirSync(out,{recursive:true});
snapshotHarness(out);
const rows=[];
for(const version of ['1.14.5','1.15.0'])for(const plugins of [...EXTRA_PLUGINS.map(p=>[p.id]),EXTRA_PLUGINS.map(p=>p.id)]){
 while(loadavg()[0]>=7.5)await sleep(30000);
 const name=label+'-'+version.replaceAll('.','')+'-'+(plugins.length===1?plugins[0]:'all');
 const dir=join(out,name);
 const child=spawnSync(process.execPath,[new URL('./exp-fileops.mjs',import.meta.url).pathname,
  '--label',name,'--out',dir,'--build',build,'--relay',relay,'--asar',version,'--port','9461',
  '--vault-seed','1','--extra-plugins',plugins.join(','),'--replay',new URL('./replays/plugin-matrix-native.json',import.meta.url).pathname],
  {encoding:'utf8',env:{...process.env,OBSIDIAN_APP:join(process.env.HOME,'yaos-bench/apps',version,'obsidian')},timeout:15*60000,maxBuffer:64<<20});
 writeFileSync(join(out,name+'.log'),(child.stdout??'')+'\n'+(child.stderr??''));
 assert.equal(child.status,0,'native plugin compatibility run failed; profiles preserved');
 const result=JSON.parse(readFileSync(join(dir,'result.json'),'utf8'));
 assert.equal(result.harnessError,null);assert.equal(result.violations.length,0);assert.equal(result.steps,4);
 const trace=JSON.parse(readFileSync(join(dir,"trace-a.json"),"utf8"));
 const start=trace.find(e=>e.kind==="input.start"),end=trace.find(e=>e.kind==="input.end");
 assert.ok(start&&end&&end.t-start.t>4000,"actual continuous native typing must span multiple save intervals");
 const partial=trace.filter(e=>e.kind==="save"&&e.file===start.path&&e.t>start.t&&e.t<end.t&&Number(e.editor?.split(":")[0])>start.editorLength&&Number(e.editor?.split(":")[0])<end.editorLength);
 assert.ok(partial.length>0,"native save must occur during continuous typing; first-change timer is not reset per key");
 const switched=trace.find(e=>e.kind==="input.start"&&e.probe==="survives-switch");
 const switchedEnd=trace.find(e=>e.kind==="input.end"&&e.probe==="survives-switch");
 const inheritedSave=trace.find(e=>e.kind==="save"&&e.file===switched?.path&&e.t>switched.t&&e.t<switchedEnd.t&&Number(e.editor?.split(":")[0])>switched.editorLength);
 assert.ok(inheritedSave&&inheritedSave.t-switched.t<1800,"old pending save timer must fire on the newly loaded note before a fresh 2s timer");
 writeFileSync(join(dir,"native-save-timing.json"),JSON.stringify({version,start,end,partialSaves:partial,switched,switchedEnd,inheritedSave},null,2));
 const inventories={};
 for(const key of ['a','b']){
  const d=await new Dev(name+'-'+key).connect();
  try{
   inventories[key]=await d.ev(`({loaded:Object.fromEntries(Object.entries(app.plugins.plugins).map(([id,p])=>[id,p.manifest.version])),commands:app.commands.listCommands().map(({id,name})=>({id,name}))})`);
   for(const id of plugins){
    assert.equal(inventories[key].loaded[id],EXTRA_PLUGINS.find(p=>p.id===id).version);
    assert.ok(inventories[key].commands.some(c=>c.id.startsWith(id+':')),id+' must register actual native commands');
   }
  }finally{d.o.close()}
 }
 writeFileSync(join(dir,'native-plugin-inventory.json'),JSON.stringify(inventories,null,2));
 rows.push({version,plugins,status:'passed',groups:4,violations:0,dir});
 writeFileSync(join(out,'summary.json'),JSON.stringify(rows,null,2));
 await down(name+'-a');await down(name+'-b');
}
assert.equal(rows.length,12);
for(const version of ['1.14.5','1.15.0']){
 while(loadavg()[0]>=7.5)await sleep(30000);
 const name=label+'-workflows-'+version.replaceAll('.','');
 const child=spawnSync(process.execPath,[new URL('./exp-plugin-workflows.mjs',import.meta.url).pathname,
  '--label',name,'--out',join(out,name),'--build',build,'--relay',relay,'--asar',version],
  {encoding:'utf8',env:{...process.env,OBSIDIAN_APP:join(process.env.HOME,'yaos-bench/apps',version,'obsidian')},timeout:20*60000,maxBuffer:64<<20});
 writeFileSync(join(out,name+'.log'),(child.stdout??'')+'\n'+(child.stderr??''));
 assert.equal(child.status,0,'actual plugin workflow failed; profiles preserved');
 const drawing=spawnSync(process.execPath,[new URL('./exp-excalidraw.mjs',import.meta.url).pathname,
  '--label',name+'-drawing','--out',join(out,name+'-drawing'),'--build',build,'--relay',relay,'--asar',version],
  {encoding:'utf8',env:{...process.env,OBSIDIAN_APP:join(process.env.HOME,'yaos-bench/apps',version,'obsidian')},timeout:20*60000,maxBuffer:64<<20});
 writeFileSync(join(out,name+'-drawing.log'),(drawing.stdout??'')+'\n'+(drawing.stderr??''));
 assert.equal(drawing.status,0,'actual drawing workflow failed; profiles preserved');
}
