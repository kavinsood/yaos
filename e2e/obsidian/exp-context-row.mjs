// Native regression for explorer scrolling between the row hit test and right click.
// A stale coordinate must never authorize a menu operation on another file.
import assert from 'node:assert/strict';
import {mkdirSync,readdirSync,rmSync,writeFileSync,readFileSync,existsSync} from 'node:fs';
import {join,resolve} from 'node:path';
import {ROOT,up,down} from './bench.mjs';
import {writeVault} from './gen-vault.mjs';
import {Dev,World,waitFor} from './fileops.mjs';
import {OPS} from './fileops-actions.mjs';
import {readNotes} from './restore.mjs';
import {writeExpectedText,checkStoppedDevices} from './stopped-oracle.mjs';
const arg=(k,f)=>{const i=process.argv.indexOf(k);return i<0?f:process.argv[i+1]};
const label=arg('--label'),out=resolve(arg('--out','')),asar=arg('--asar','1.14.5');
assert.ok(/^[a-z0-9-]+$/.test(label)&&out.startsWith(ROOT+'/results/'));
assert.ok(!existsSync(out));mkdirSync(out,{recursive:true});
const original=join(ROOT,'originals',label),expected=new Map(Array.from({length:100},(_,i)=>[`row ${String(i).padStart(3,'0')} résumé.md`,`Independent body ${i}\n`]));
let d;const result={native:true,vanilla:true,asar,rows:[],violations:0};
try {
 await writeVault(original,1,{plugins:false});
 for(const n of readdirSync(original))if(n!=='.obsidian')rmSync(join(original,n),{recursive:true,force:true});
 for(const[p,t]of expected)writeFileSync(join(original,p),t);
 await up(label,{port:9461,from:original,asar});d=new Dev(label);d.traceFile=join(out,'trace-live.ndjson');d.consoleFile=join(out,'console-live.ndjson');await d.connect();await d.ensureTracer(readFileSync(new URL('./tracer.js',import.meta.url),'utf8'));
 assert.deepEqual(await d.ev('Object.keys(app.plugins.plugins)'),[]);
 await d.ev(`window.__contextTargets=[];window.addEventListener('contextmenu',e=>window.__contextTargets.push(e.target.closest('[data-path]')?.dataset.path??null),true)`);
 const rowPoint=d.rowPoint.bind(d);
 async function stalePoint(path){
  const p=await rowPoint(path);
  const delta=await d.ev(`(()=>{const el=document.elementFromPoint(${p.x},${p.y})?.closest('.nav-files-container');return el&&el.scrollTop>500?-180:180})()`);
  await d.o.c.send('Input.dispatchMouseEvent',{type:'mouseWheel',x:p.x,y:p.y,deltaX:0,deltaY:delta});
  await waitFor(()=>d.ev(`document.elementFromPoint(${p.x},${p.y})?.closest('[data-path]')?.dataset.path!==${JSON.stringify(path)}`),{what:'native wheel invalidates measured row coordinate'});
  return p;
 }
 const target='row 050 résumé.md',p=await stalePoint(target);
 await d.mouse('mouseMoved',p.x,p.y);await d.mouse('mousePressed',p.x,p.y,{button:'right'});await d.mouse('mouseReleased',p.x,p.y,{button:'right'});
 await waitFor(()=>d.ev('window.__contextTargets.length>0'),{what:'negative native context event'});
 result.negativeTarget=await d.ev('window.__contextTargets.at(-1)');assert.notEqual(result.negativeTarget,target);assert.ok(result.negativeTarget);result.negativeControlCaught=true;
 await d.o.press('Escape');await waitFor(()=>d.ev('!document.querySelector(".menu .menu-item")'),{what:'dismiss negative control menu'});
 assert.deepEqual([...readNotes(d.vault)].sort(),[...expected].sort());
 const w=new World({devs:{a:d},orig:expected,out,label});let path=target;
 for(let i=0;i<8;i++){
  let inject=true;
  d.rowPoint=async p=>{if(inject){inject=false;return stalePoint(p)}return rowPoint(p)};
  const before=d.misclicks??0,newName=`verified row ${i} résumé`;
  await OPS.rename(w,d,{op:'rename',path,newName,via:'explorer'});
  assert.equal(d.misclicks,before+1,'the stale context menu was dismissed before mutation');
  assert.deepEqual([...readNotes(d.vault)].sort(),[...w.model].map(([p,e])=>[p,e.text]).sort());
  path=newName+'.md';result.rows.push({cycle:i,wrongMenuDismissed:true,intendedRenameCommitted:true,files:w.model.size});
 }
 writeExpectedText(join(out,'expected-files.json'),new Map([...w.model].map(([p,e])=>[p,e.text])));
 writeFileSync(join(out,'trace.json'),JSON.stringify(await d.traceEvents()));d.o.close();await down(label);
 result.postStopDevices=checkStoppedDevices([label],join(out,'expected-files.json'),join(out,'post-stop.json'));result.passed=true;
} catch(e){result.passed=false;result.error=String(e.stack??e);process.exitCode=1;if(d)await d.shot(join(out,'failure.png')).catch(()=>{});}
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));console.log(JSON.stringify(result));
