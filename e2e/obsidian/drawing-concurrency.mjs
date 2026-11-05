// Offline concurrent edits of the real drawing view. Whole native branches are
// admitted only after independent scene validation; copies must preserve one
// of those exact observed byte strings. No app API writes participate.
import assert from 'node:assert/strict';
import {mkdirSync,rmSync,writeFileSync} from 'node:fs';
import {spawn} from 'node:child_process';
import {connect as tcp} from 'node:net';
import {join} from 'node:path';
import {ROOT} from './bench.mjs';
import {waitFor,sleep} from './fileops.mjs';
import {readDrawingScene} from './excalidraw-oracle.mjs';

export async function ensureDrawingProxy(port){
 const alive=await new Promise(resolve=>{const s=tcp(port,'127.0.0.1',()=>{s.destroy();resolve(true)});s.on('error',()=>resolve(false))});
 if(alive)return;
 mkdirSync(join(ROOT,'run'),{recursive:true});
 const child=spawn(process.execPath,[new URL('./netproxy.mjs',import.meta.url).pathname,String(port),join(ROOT,'run','block-'+port)],{detached:true,stdio:'ignore'});child.unref();
 await waitFor(()=>new Promise(resolve=>{const s=tcp(port,'127.0.0.1',()=>{s.destroy();resolve(true)});s.on('error',()=>resolve(false))}),{what:'drawing network proxy listens'});
}

export async function concurrentDrawing({devs,expected,path,baseToken,out,requiredMarkdown=null}){
 const tokens=[baseToken,'ALPHA offline drawing 149','BRAVO online drawing 293'];
 const enabled=new Set([baseToken]),branches=new Map(),actions=[];
 const record=action=>{actions.push(action);writeFileSync(join(out,'concurrent-actions.json'),JSON.stringify(actions,null,2))};
 const retainBranch=text=>{
  if(branches.has(text))return;
  branches.set(text,sceneTexts(text));
  writeFileSync(join(out,'validated-drawing-branches.json'),JSON.stringify([...branches].map(([bytes,texts])=>({bytes,texts})),null,2));
 };
 const originalId=readDrawingScene(devs.a.disk().get(path)).elements[0].id;
 let concurrent=false;
 const ext=path.endsWith('.excalidraw.md')?'.excalidraw.md':'.md',stem=path.slice(0,-ext.length);
 const isCopy=p=>p.startsWith(stem+' (conflict ')&&p.endsWith(')'+ext)&&!p.includes('/');
 function sceneTexts(text,final=false){
  if(requiredMarkdown)assert.ok(text.includes(requiredMarkdown),'pre-conversion Markdown survives every drawing branch');
  const scene=readDrawingScene(text),seen=new Set();
  assert.ok(scene.elements.some(e=>e.id===originalId&&e.text===baseToken&&!e.isDeleted),'original drawing element survives');
  for(const e of scene.elements){
   assert.equal(e.type,'text');assert.equal(e.isDeleted,false);assert.equal(e.originalText,e.text);
   const token=[...enabled].find(t=>e.text!==''&&t.startsWith(e.text));
   assert.ok(token,'drawing holds only declared input');assert.ok(!seen.has(token),'no duplicated element');seen.add(token);
   if(final)assert.equal(e.text,token,'all retained drawing text is complete');
  }
  return scene.elements.map(e=>e.text);
 }
 async function check(){
  try{
   for(const d of Object.values(devs)){
    const disk=d.disk();for(const[p,text]of disk){
     if(p===path){sceneTexts(text);retainBranch(text);}
     else if(isCopy(p)){assert.ok(concurrent,'no copy before actual concurrent edits');assert.ok(branches.has(text),'copy preserves an exact independently validated whole branch');sceneTexts(text);}
     else assert.equal(text,expected.get(p),'unrelated file remains byte exact: '+p);
    }
    for(const p of expected.keys())assert.ok(disk.has(p),'no original file disappears');
   }
  }catch(first){
   // The native adapter's write is not atomic to outside fs readers.
   await sleep(150);
   try{for(const d of Object.values(devs)){
    const disk=d.disk();for(const[p,text]of disk){
     if(p===path){sceneTexts(text);retainBranch(text);}
     else if(isCopy(p)){assert.ok(concurrent&&branches.has(text),'unmodeled conflict-copy branch');sceneTexts(text);}
     else assert.equal(text,expected.get(p),'unrelated file remains byte exact: '+p);
    }
    for(const p of expected.keys())assert.ok(disk.has(p),'no original file disappears');
   }}catch(persistent){persistent.drawingOracle=true;throw persistent}
  }
 }
 async function addText(key,token,y){
  const d=devs[key];enabled.add(token);record({op:'drawing-type',dev:key,text:token});
  await d.front();
  const point=await d.ev(`(()=>{const r=document.querySelector('canvas.interactive').getBoundingClientRect();return{x:r.x+r.width*.25,y:r.y+r.height*${y}}})()`);
  await d.o.clickAt(point.x,point.y);await d.o.press('t');await waitFor(()=>d.ev(`app.workspace.getMostRecentLeaf().view.excalidrawAPI.getAppState().activeTool.type==='text'&&document.querySelector('button[aria-label="Text"]')?.classList.contains('ToolIcon--checked')`),{what:'actual concurrent drawing text tool'});
  await d.ev('new Promise(r=>requestAnimationFrame(()=>requestAnimationFrame(r)))');await d.o.clickAt(point.x,point.y);
  await waitFor(()=>d.ev('document.activeElement?.tagName==="TEXTAREA"'),{what:'actual drawing textarea'});
  for(const char of token){record({op:'type-key',dev:key,char});await d.o.type(char);await check();await sleep(40)}
  assert.equal(await d.ev('document.activeElement?.value'),token);await d.o.press('Escape');await d.o.press('s',d.o.MOD);
  await waitFor(()=>{try{return sceneTexts(d.disk().get(path),true).includes(token)}catch{return false}},{timeoutMs:15000,what:'complete local drawing branch saved'});
  await check();
 }
 await check();
 assert.ok(devs.a.proxy&&devs.b.proxy,'the entire app uses the isolated network proxy');
 record({op:'net',dev:'a',up:false});writeFileSync(devs.a.blockFile,'');
 await waitFor(()=>devs.a.ev(`app.plugins.plugins.yaos.controller.runState().phase==='running'&&app.plugins.plugins.yaos.controller.status()?.relay.connected===false`),{timeoutMs:60000,what:'healthy drawing runtime actually loses its relay connection'});
 await addText('a',tokens[1],.6);
 concurrent=true;await addText('b',tokens[2],.8);
 record({op:'net',dev:'a',up:true});rmSync(devs.a.blockFile,{force:true});
 let stable=0;
 await waitFor(async()=>{
  await check();const a=devs.a.disk(),b=devs.b.disk();
  if(a.size!==b.size||[...a].some(([p,t])=>b.get(p)!==t)||!/YAOS: synced/.test(await devs.a.status())||!/YAOS: synced/.test(await devs.b.status())){stable=0;return false}
  const all=[...a].filter(([p])=>p===path||isCopy(p));const texts=all.flatMap(([,t])=>sceneTexts(t));
  if(!tokens.every(token=>texts.includes(token))){stable=0;return false}
  const canonical=sceneTexts(a.get(path)).sort();
  for(const d of Object.values(devs)){
   const displayed=await d.ev('app.workspace.getMostRecentLeaf().view.excalidrawAPI.getSceneElements().map(e=>e.text).sort()');
   if(JSON.stringify(displayed)!==JSON.stringify(canonical)){stable=0;return false}
  }
  stable ||= Date.now();return Date.now()-stable>=2500;
 },{timeoutMs:120000,pollMs:150,what:'all concurrent drawing intent and native views converge'});
 writeFileSync(join(out,'concurrent-actions.json'),JSON.stringify(actions,null,2));
 writeFileSync(join(out,'validated-drawing-branches.json'),JSON.stringify([...branches].map(([bytes,texts])=>({bytes,texts})),null,2));
 return{offlineWindows:1,actualDrawingWriters:2,requiredTexts:tokens,conflictCopies:[...devs.a.disk().keys()].filter(isCopy),violations:0};
}
