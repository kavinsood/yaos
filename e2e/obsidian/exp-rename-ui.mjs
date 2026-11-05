// Native explorer keyboard-scope control, with no community plugins or sync engine.
// --label NAME --out DIR --asar VERSION --mode immediate|ready [--cycles 12]
import assert from 'node:assert/strict';
import{mkdirSync,readdirSync,rmSync,writeFileSync,readFileSync,existsSync}from'node:fs';
import{join,resolve}from'node:path';
import{ROOT,up,down}from'./bench.mjs';
import{writeVault}from'./gen-vault.mjs';
import{Dev,waitFor,sleep}from'./fileops.mjs';
import{readNotes}from'./restore.mjs';
const arg=(k,f)=>{const i=process.argv.indexOf(k);return i<0?f:process.argv[i+1]};
const label=arg('--label'),out=resolve(arg('--out','')),asar=arg('--asar','1.14.5'),mode=arg('--mode','immediate'),cycles=Number(arg('--cycles','12'));
assert.ok(/^[a-z0-9-]+$/.test(label)&&out.startsWith(ROOT+'/results/'));assert.ok(['immediate','ready'].includes(mode));
assert.ok(!existsSync(out));mkdirSync(out,{recursive:true});
const original=join(ROOT,'originals',label),expected=new Map([['rename input.md','Native rename control\n'],['unrelated.md','Unrelated file stays exact\n']]);
const result={label,asar,mode,vanilla:true,rows:[],violations:[],harnessError:null};let d,path='rename input.md';
try{
 await writeVault(original,1,{plugins:false});
 for(const name of readdirSync(original))if(name!=='.obsidian')rmSync(join(original,name),{recursive:true,force:true});
 for(const[p,text]of expected)writeFileSync(join(original,p),text);
 await up(label,{port:9461,from:original,asar});d=new Dev(label);d.traceFile=join(out,'trace-live.ndjson');d.consoleFile=join(out,'console-live.ndjson');await d.connect();await d.clickRow(path);
 await d.ensureTracer(readFileSync(new URL('./tracer.js',import.meta.url),'utf8'));
 assert.deepEqual(await d.ev('Object.keys(app.plugins.plugins)'),[],'the control has no community plugins');
 await d.ev(`window.__renameUIKeys=[];window.addEventListener('keydown',e=>{if(e.key!=='Enter')return;const v=app.workspace.getLeavesOfType('file-explorer')[0].view,s=app.keymap.windowScopes.get(window)?.scope;window.__renameUIKeys.push({key:e.key,code:e.code,keyCode:e.keyCode,composing:e.isComposing,renameScope:s===v.fileRenameScope,target:e.target.className})},true)`);
 const check=()=>assert.deepEqual([...readNotes(d.vault)].sort(),[...expected].sort(),'the independent two-file corpus remains exact');
 for(let i=0;i<cycles;i++){
  await d.front();check();const point=await d.rowPoint(path);
  await d.mouse('mouseMoved',point.x,point.y);await d.mouse('mousePressed',point.x,point.y,{button:'right'});await d.mouse('mouseReleased',point.x,point.y,{button:'right'});
  await waitFor(()=>d.ev(`!!document.querySelector('.menu .menu-item')`),{what:'native context menu DOM'});
  if(mode==='ready')await waitFor(()=>d.ev(`(()=>{const s=app.keymap.windowScopes.get(window)?.scope;return s?.keys.some(k=>k.key==='ArrowUp')&&s.keys.some(k=>k.key==='Enter')})()`),{what:'native menu owns keyboard scope before selection'});
  await d.menuItem('Rename');await waitFor(()=>d.ev(`!!document.querySelector('[contenteditable=true].nav-file-title-content')`),{what:'native explorer rename field'});
  if(mode==='ready')await waitFor(()=>d.ev(`(()=>{const v=app.workspace.getLeavesOfType('file-explorer')[0].view;return app.keymap.windowScopes.get(window)?.scope===v.fileRenameScope})()`),{what:'native explorer rename owns keyboard scope'});
  await sleep(250);await d.o.press('a',d.o.MOD);const name='rename ui proof '+i,to=name+'.md';await d.o.type(name,{delayMs:25});check();await d.o.press('Enter');
  const committed=await waitFor(()=>existsSync(join(d.vault,to))&&!existsSync(join(d.vault,path)),{timeoutMs:3000,pollMs:20,what:'native Enter commits the rename'}).catch(()=>false);
  const state=await d.ev(`(()=>{const v=app.workspace.getLeavesOfType('file-explorer')[0].view;return{renaming:v.fileBeingRenamed?.path??null,renameScope:app.keymap.windowScopes.get(window)?.scope===v.fileRenameScope,active:document.activeElement?.outerHTML,keys:window.__renameUIKeys}})()`);
  if(committed){expected.set(to,expected.get(path));expected.delete(path);path=to}check();
  result.rows.push({cycle:i,committed,...state});writeFileSync(join(out,'progress.json'),JSON.stringify(result,null,2));
  if(!committed){result.status='native-ui-miss';process.exitCode=1;break}
 }
 result.status??='passed';
}catch(e){result.harnessError=String(e.stack??e);result.status='failed';process.exitCode=1}
finally{
 if(d){await d.shot(join(out,'screenshot.png'));writeFileSync(join(out,'disk.json'),JSON.stringify([...d.disk()]));writeFileSync(join(out,'trace.json'),JSON.stringify(await d.traceEvents()));d.o.close()}
 writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));if(!process.exitCode)await down(label);
}
console.log(JSON.stringify(result,null,2));
