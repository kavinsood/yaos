// Native X / Mod+W / palette-close comparison. --vanilla omits every community plugin.
// --label NAME --out DIR --asar VERSION --port 9461 [--build DIR --relay URL]
// A stuck explorer row is recorded, never silently classified as a successful reopen.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,up,down,createVault,pair} from './bench.mjs';
import {writeVault} from './gen-vault.mjs';
import {Dev,World,settle,transientCheck,saveEvidence,waitFor} from './fileops.mjs';
import {readNotes} from './restore.mjs';
const arg=(n,d)=>{const i=process.argv.indexOf(n);return i<0?d:process.argv[i+1]};
const label=arg('--label'),out=arg('--out'),asar=arg('--asar','1.14.5'),port=Number(arg('--port','9461'));
const vanilla=process.argv.includes('--vanilla'),build=arg('--build'),relay=arg('--relay');
assert.ok(label&&out&&(vanilla||(build&&relay)));
assert.ok(/^[a-z0-9-]+$/.test(label)&&out.startsWith(ROOT+'/results/'));
const a=label+'-a',b=label+'-b',orig=join(ROOT,'originals',label),empty=join(ROOT,'originals',label+'-empty');
mkdirSync(out,{recursive:true});
const result={label,obsidianVersion:asar,vanilla,rows:[],violations:[],harnessError:null};
let w;
try {
 await writeVault(orig,1,{plugins:!vanilla});
 const expected=readNotes(orig),paths=['déjà-vu question.md','merge note.md'];
 for(const p of paths)assert.ok(expected.has(p));
 await up(a,{port,from:orig,build:vanilla?undefined:build,asar});
 if(!vanilla){
  await createVault(a,{relay,vaultName:label+'-'+Date.now().toString(36)});
  mkdirSync(empty,{recursive:true});cpSync(join(orig,'.obsidian'),join(empty,'.obsidian'),{recursive:true});
  await up(b,{port:port+1,from:empty,build,asar});await pair(a,b);
 }
 const devs={a:await new Dev(a).connect()};
 if(!vanilla)devs.b=await new Dev(b).connect();
 w=new World({devs,orig:expected,rng:()=>0,out,traceSrc:null,label});
 const trace=readFileSync(new URL('./tracer.js',import.meta.url),'utf8');
 for(const [k,d] of Object.entries(devs)){d.traceFile=join(out,'trace-live-'+k+'.ndjson');await d.ev(trace)}
 const check=async(action)=>{
  w.actions.push(action);
  for(const [k,d]of Object.entries(devs)){
   const disk=d.disk(),leaves=await d.leaves();
   await transientCheck(w,k,{disk,leaves});
   assert.equal(w.violations.length,0,'independent disk/editor oracle failed');
   assert.deepEqual([...disk].sort(),[...expected].sort(),'every original note remains byte exact');
  }
 };
 if(!vanilla)assert.ok(await settle(w));
 const d=devs.a;
 const opened=async(path)=>{const l=await d.recent();return l?.path===path&&!l.working&&l.text===expected.get(path)};
 const open=async(path)=>{await d.clickRow(path);await waitFor(()=>opened(path),{what:'native open '+path});await d.ensureTracer(trace);await check({op:'open',path})};
 for(const mode of ['mod-w','x','palette'])for(let cycle=0;cycle<6;cycle++){
  await open(paths[1]);await open(paths[0]);
  const before=await d.recent();await d.front();
  if(mode==='mod-w')await d.o.press('w',d.o.MOD);
  else if(mode==='palette')await d.o.palette('Close current tab');
  else {
   const selector='.workspace-split.mod-root .workspace-tab-header.mod-active .workspace-tab-header-inner-close-button';
   await d.ev(`window.__tabCloseInput=[]; if(!window.__tabCloseListener){window.__tabCloseListener=true;for(const type of ['pointerdown','pointerup'])window.addEventListener(type,e=>window.__tabCloseInput.push({type,close:!!e.target.closest('.workspace-tab-header-inner-close-button'),x:e.clientX,y:e.clientY}),true)}`);
   for(let attempt=0;attempt<3;attempt++){
    // Minimal can change tab geometry on hover. Let that layout finish, then
    // measure again and verify the actual press/release targets.
    const hover=await d.o.find(selector);
    await d.o.c.send('Input.dispatchMouseEvent',{type:'mouseMoved',x:hover.x,y:hover.y});
    await d.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
    await d.ev('window.__tabCloseInput=[]');
    await d.o.click(selector);
    const input=await d.ev('window.__tabCloseInput');
    writeFileSync(join(out,`x-${cycle}-input-${attempt}.json`),JSON.stringify(input,null,2));
    if(input.length===2&&input.every(e=>e.close))break;
    assert.ok(attempt<2,'X click never landed on the close button');
   }
  }
  await waitFor(async()=>!(await d.leaves()).some(l=>l.id===before.id&&l.path===paths[0]),{what:'actual tab closed'});
  await check({op:'close',via:mode,cycle});
  await d.clickRow(paths[0]);
  const reopened=await waitFor(()=>opened(paths[0]),{timeoutMs:3000,pollMs:50,what:'same explorer row reopens after '+mode}).catch(()=>false);
  await check({op:'same-row-reopen',via:mode,cycle,reopened:!!reopened});
  result.rows.push({mode,cycle,reopened:!!reopened,actualClickMisses:d.misclicks??0});
  if(!reopened){await d.shot(join(out,mode+'-'+cycle+'-stuck.png'));await open(paths[1]);await open(paths[0])}
  if(!vanilla)assert.ok(await settle(w));
  writeFileSync(join(out,'progress.json'),JSON.stringify(result,null,2));
 }
 assert.equal(result.rows.length,18);
 result.stuckRows=result.rows.filter(r=>!r.reopened).length;
} catch(e){result.harnessError=String(e.stack??e);process.exitCode=1}
if(w){result.violations=w.violations;await saveEvidence(w,result,out);for(const d of Object.values(w.devs))d.o.close()}
writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
if(!process.exitCode){await down(a);if(!vanilla)await down(b)}
console.log(JSON.stringify(result,null,2));
