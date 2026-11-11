import {checkDrawingText} from "./excalidraw-oracle.mjs";
import {concurrentDrawing,ensureDrawingProxy} from "./drawing-concurrency.mjs";
import {snapshotHarness} from "./source-snapshot.mjs";
import {InitialDownloadOracle} from './initial-download-oracle.mjs';
// Real drawing input with an independent semantic oracle for generated scene metadata.
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {ROOT,up,down,createVault,pair} from './bench.mjs';
import {writeVault} from './gen-vault.mjs';
import {readNotes} from './restore.mjs';
import {Dev,waitFor} from './fileops.mjs';
import {saveIndexedDB} from './indexeddb.mjs';
import {freezeDevices} from './freeze.mjs';
import {prepareNetworkRecording,finalizeNetworkRecording} from './recording-session.mjs';
const arg=(k,d)=>{const i=process.argv.indexOf(k);return i<0?d:process.argv[i+1]};
const label=arg('--label'),out=arg('--out'),build=arg('--build'),relay=arg('--relay'),version=arg('--asar','1.14.5');
const concurrent=process.argv.includes('--concurrent');
const convert=process.argv.includes('--convert');
assert.ok(label&&out&&build&&relay&&out.startsWith(ROOT+'/results/'));mkdirSync(out,{recursive:true});
snapshotHarness(out);
const orig=join(ROOT,'originals',label),empty=orig+'-empty',path=arg('--drawing-name','qa drawing.excalidraw.md');
assert.ok(path.endsWith('.md')&&!path.includes('/')&&!path.includes('\\'),'drawing name is a Markdown leaf');
const token='YAOS Excalidraw exact proof 74239';
const scene={type:'excalidraw',version:2,source:'https://excalidraw.com',elements:[],appState:{gridSize:null,viewBackgroundColor:'#ffffff'},files:{}};
const initial='---\nexcalidraw-plugin: parsed\n---\n\n# Excalidraw Data\n\n## Text Elements\n\n%%\n## Drawing\n```json\n'+JSON.stringify(scene,null,2)+'\n```\n%%\n';
const beforeConversion='YAOS Markdown before drawing conversion 8621\n';
const result={version,drawingPath:path,status:'running',drawingEdits:0,peerSceneChecks:0,conversions:0,violations:[],harnessError:null};
const devs={};let expected,network;
const parse=(text,final=false)=>{
 if(convert){assert.ok(text.includes(beforeConversion.trim()),'all pre-conversion Markdown survives');if(text===beforeConversion&&!final)return null;}
 return checkDrawingText(text,{initial,token,final});
};

async function bootstrap(){
 const oracles=Object.fromEntries(Object.keys(devs).map(k=>[k,new InitialDownloadOracle(expected,k==='a'?expected.keys():[],(p,text)=>{if(p===path)parse(text);else assert.equal(text,expected.get(p),'downloaded file is exact: '+p)})]));
 await waitFor(()=>{
  let complete=true;
  for(const[k,d]of Object.entries(devs))if(!oracles[k].observe(d.disk()))complete=false;
  return complete;
 },{timeoutMs:120000,pollMs:150,what:'all expected initial files download before the scenario'});
 writeFileSync(join(out,'initial-download-confirmation.json'),JSON.stringify({devices:Object.fromEntries(Object.entries(oracles).map(([k,o])=>[k,{completeFiles:o.complete.size,seededFiles:k==='a'?expected.size:0}])),expectedFiles:expected.size,violations:0},null,2));
}

async function check(final=false){
 try{
 for(const d of Object.values(devs)){
  const disk=d.disk();assert.equal(disk.size,expected.size,'no extra or missing file');
  for(const[p,t]of expected){assert.ok(disk.has(p));if(p===path)parse(disk.get(p),final);else assert.equal(disk.get(p),t,'unrelated note stays byte exact: '+p)}
  for(const l of await d.leaves())if(l.type==='markdown'&&l.path&&l.text!==null&&!l.working){if(l.path===path)parse(l.text,final);else assert.equal(l.text,expected.get(l.path),'unrelated editor identity stays correct');}
 }
 }catch(e){result.violations.push({kind:'independent-drawing-oracle',message:String(e.message??e)});throw e}
}
async function settle(final=false){let since=0;await waitFor(async()=>{
 await check(final);
 const a=devs.a.disk(),b=devs.b.disk();if([...a].some(([p,t])=>b.get(p)!==t)||!/YAOS: synced/.test(await devs.a.status())||!/YAOS: synced/.test(await devs.b.status())){since=0;return false}
 since ||= Date.now();return Date.now()-since>=2500;
},{timeoutMs:120000,pollMs:150,what:'exact drawing bytes and all unrelated notes converge'})}
try{
 await writeVault(orig,1,{extraPlugins:['obsidian-excalidraw-plugin']});
 writeFileSync(join(orig,path),convert?beforeConversion:initial);
 writeFileSync(join(orig,'.obsidian/plugins/obsidian-excalidraw-plugin/data.json'),JSON.stringify({compress:true,onceOffCompressFlagReset:true,autosaveIntervalDesktop:2000}));
 expected=readNotes(orig);
 if(concurrent){
  await ensureDrawingProxy(9470);await ensureDrawingProxy(9480);
  network=prepareNetworkRecording({out,label,port:9461});
  await network.ready();
 }
 await up(label+'-a',{port:9461,from:orig,build,asar:version,proxy:concurrent?9470:null});await createVault(label+'-a',{relay,vaultName:label+'-'+Date.now().toString(36)});
 mkdirSync(empty,{recursive:true});cpSync(join(orig,'.obsidian'),join(empty,'.obsidian'),{recursive:true});
 await up(label+'-b',{port:9462,from:empty,build,asar:version,proxy:concurrent?9480:null});await pair(label+'-a',label+'-b');
 for(const k of ['a','b'])devs[k]=await new Dev(label+'-'+k).connect();
 await bootstrap();
 await settle();
 for(const d of Object.values(devs)){
  await d.clickRow('buffer/relay/training version.md');
  await waitFor(async()=> (await d.recent())?.path==='buffer/relay/training version.md',{what:'native markdown view before tracing'});
  d.traceFile=join(out,'trace-live-'+(d===devs.a?'a':'b')+'.ndjson');
  await d.ensureTracer(readFileSync(new URL('./tracer.js',import.meta.url),'utf8'));await check();
 }
 if(convert){
  const a=devs.a;await a.clickRow(path);await waitFor(async()=>{const l=await a.recent();return l?.path===path&&l.text===beforeConversion},{what:'existing synced Markdown view before conversion'});
  writeFileSync(join(out,'conversion-actions.json'),JSON.stringify([{op:'palette',device:'a',command:'Excalidraw: Convert markdown note to Excalidraw Drawing',at:new Date().toISOString()}],null,2));
  await a.front();await a.o.palette('Excalidraw: Convert markdown note to Excalidraw Drawing');
  await waitFor(async()=>{await check();return a.ev(`app.workspace.getMostRecentLeaf()?.view.file?.path===${JSON.stringify(path)}&&!!app.workspace.getMostRecentLeaf().view.excalidrawAPI`)},{timeoutMs:60000,what:'real conversion command opens the drawing view'});
  await settle();result.conversions++;
  for(const[k,d]of Object.entries(devs)){assert.notEqual(d.disk().get(path),beforeConversion,'conversion reached each literal file');writeFileSync(join(out,'conversion-'+k+'.md'),d.disk().get(path));}
 }
 for(const d of Object.values(devs)){
  await d.clickRow(path);
  await waitFor(()=>d.ev(`(()=>{const v=app.workspace.getMostRecentLeaf()?.view;return v?.file?.path===${JSON.stringify(path)}&&!!v.excalidrawAPI&&v.containerEl.querySelector('canvas.interactive')?.getBoundingClientRect().width>0})()`),{timeoutMs:60000,what:'actual native drawing view and interactive canvas load'});
  assert.deepEqual(await d.ev('app.workspace.getMostRecentLeaf().view.excalidrawAPI.getSceneElements()'),[]);
  await check();
 }
 const a=devs.a;await a.front();
 const point=await a.ev(`(()=>{const el=app.workspace.getMostRecentLeaf().view.containerEl.querySelector('.excalidraw canvas.interactive'),r=el?.getBoundingClientRect();return r?{x:r.left+r.width*.45,y:r.top+r.height*.45}:null})()`);
 assert.ok(point,'actual drawing canvas is visible');
 await a.o.clickAt(point.x,point.y);await a.o.press('t');
 await waitFor(()=>a.ev(`app.workspace.getMostRecentLeaf().view.excalidrawAPI.getAppState().activeTool.type==='text'&&document.querySelector('button[aria-label="Text"]')?.classList.contains('ToolIcon--checked')`),{what:'native text tool and its visible control become active'});
 await a.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');
 await a.o.clickAt(point.x,point.y);
 await waitFor(()=>a.ev('document.activeElement?.tagName==="TEXTAREA"'),{what:'native drawing text editor receives focus'});
 await a.o.type(token,{delayMs:40});
 assert.equal(await a.ev('document.activeElement?.value'),token,'native drawing editor received every declared character');
 await check();await a.o.press('Escape');await check();await a.o.press('s',a.o.MOD);
 await waitFor(()=>{try{return parse(a.disk().get(path),true)}catch{return false}},{timeoutMs:15000,what:'actual native save contains the predetermined drawing text'});
 result.drawingEdits++;
 // B may still hold its previous bytes until the remote write arrives; the final
 // semantic assertion starts only after both literal files match the new scene.
 await waitFor(()=>devs.b.disk().get(path)===a.disk().get(path),{timeoutMs:120000,what:'peer receives the exact drawing bytes'});
 await settle(true);
 for(const d of Object.values(devs)){
  const actual=await waitFor(()=>d.ev(`(()=>{let v;app.workspace.iterateRootLeaves(l=>{if(l.view.file?.path===${JSON.stringify(path)})v=l.view});const es=v?.excalidrawAPI?.getSceneElements();return es?.length===1&&es[0].text===${JSON.stringify(token)}?es:null})()`),{timeoutMs:30000,what:'actual peer drawing scene shows the exact text'});
  assert.equal(actual[0].text,token);result.peerSceneChecks++;
 }
 if(concurrent)result.concurrent=await concurrentDrawing({devs,expected,path,baseToken:token,out,requiredMarkdown:convert?beforeConversion.trim():null});
 result.status='passed';
}catch(e){result.status='failed';result.harnessError=String(e.stack??e);if(e.drawingOracle)result.violations.push({kind:'independent-concurrent-drawing-oracle',message:String(e.message??e)});process.exitCode=1}
finally{
 for(const[k,d]of Object.entries(devs)){await d.shot(join(out,'screenshot-'+k+'.png'));writeFileSync(join(out,'drawing-'+k+'.md'),d.disk().get(path)??'');writeFileSync(join(out,'disk-'+k+'.json'),JSON.stringify([...d.disk()]));writeFileSync(join(out,'trace-'+k+'.json'),JSON.stringify(await d.traceEvents()));if(result.status==='failed')await saveIndexedDB(d.o.c,join(out,'indexeddb-'+k+'.json'));d.o.close()}
 writeFileSync(join(out,'result.json'),JSON.stringify(result,null,2));
 if(network){network.snapshot();await network.close()}
 if(result.status==='passed'){await down(label+'-a');await down(label+'-b');if(network)await finalizeNetworkRecording(out)}
 else if(process.platform==='linux'&&Object.keys(devs).length){try{freezeDevices(Object.values(devs).map(d=>d.name),join(out,'frozen-processes.json'))}catch(error){writeFileSync(join(out,'freeze-error.json'),JSON.stringify({error:String(error)}))}}
}
console.log(JSON.stringify(result,null,2));
