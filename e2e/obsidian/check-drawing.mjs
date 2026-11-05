// Independently validate a native drawing regression against a proven corrupting control.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {readDrawingScene} from './excalidraw-oracle.mjs';
const [candidate,negative]=process.argv.slice(2);
assert.ok(candidate&&negative,'usage: check-drawing.mjs CANDIDATE_DIR NEGATIVE_DIR');
const json=(dir,name)=>JSON.parse(readFileSync(join(dir,name),'utf8'));
const tokens=['YAOS Excalidraw exact proof 74239','ALPHA offline drawing 149','BRAVO online drawing 293'];
function branches(dir){
 const rows=json(dir,'validated-drawing-branches.json');
 for(const row of rows)assert.deepEqual(readDrawingScene(row.bytes).elements.map(e=>e.text),row.texts);
 for(const token of tokens)assert.ok(rows.some(row=>row.texts.includes(token)),'a complete independently valid native branch existed for '+token);
 return new Set(rows.map(row=>row.bytes));
}
const old=json(negative,'result.json');
assert.equal(old.status,'failed');assert.equal(old.drawingEdits,1);assert.equal(old.peerSceneChecks,2);
assert.ok(old.violations.some(v=>v.kind==='independent-concurrent-drawing-oracle'));
branches(negative);
assert.ok(['a','b'].some(key=>{try{readDrawingScene(readFileSync(join(negative,'drawing-'+key+'.md'),'utf8'));return false}catch{return true}}),'the control wrote an independently undecodable native file');
const r=json(candidate,'result.json'),valid=branches(candidate);
assert.equal(typeof r.drawingPath,'string','candidate records its actual drawing path');
assert.equal(r.status,'passed');assert.deepEqual(r.violations,[]);assert.equal(r.harnessError,null);
assert.equal(r.drawingEdits,1);assert.equal(r.peerSceneChecks,2);
assert.equal(r.concurrent.offlineWindows,1);assert.equal(r.concurrent.actualDrawingWriters,2);
assert.deepEqual(r.concurrent.requiredTexts,tokens);assert.equal(r.concurrent.violations,0);
assert.ok(r.concurrent.conflictCopies.length>=1,'real concurrent replacements retain the other branch');
const a=new Map(json(candidate,'disk-a.json')),b=new Map(json(candidate,'disk-b.json'));
assert.deepEqual([...a].sort(),[...b].sort(),'the two literal vaults converge exactly');
const texts=[];
for(const path of [r.drawingPath,...r.concurrent.conflictCopies]){
 assert.ok(a.has(path),'every canonical/copy file exists');
 const raw=a.get(path);assert.ok(valid.has(raw),'every result preserves an exact validated whole native branch');
 texts.push(...readDrawingScene(raw).elements.map(e=>e.text));
 if(r.conversions)assert.ok(raw.includes('YAOS Markdown before drawing conversion 8621'),'conversion retains the original Markdown');
}
for(const token of tokens)assert.ok(texts.includes(token),'every complete drawing input survives');
const actions=json(candidate,'concurrent-actions.json');
for(const device of ['a','b'])assert.ok(actions.some(a=>a.op==='type-key'&&a.dev===device),'real key events from both writers');
console.log(JSON.stringify({version:r.version,path:r.drawingPath,conversions:r.conversions,actualDrawingWriters:2,offlineWindows:1,retainedTexts:tokens.length,conflictCopies:r.concurrent.conflictCopies.length,violations:0}));
