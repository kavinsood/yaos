import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {outsideMergeModel,matchesOutsideMerge} from './external-merge-model.mjs';
import {World,acceptable,finalOk} from './fileops.mjs';
const f=JSON.parse(readFileSync(new URL('./fixtures/external-clean-prefix.json',import.meta.url),'utf8'));
test('recorded real overwrite permits its clean first paragraph and retains every new typed character',()=>{
 const model=outsideMergeModel(f.base,f.disk,f.editor);
 assert.equal(model.conflict,true);assert.equal(matchesOutsideMerge(model,f.actual),true);
 assert.equal(matchesOutsideMerge(model,f.editor),false,'the clean disk prefix must be applied');
 assert.ok(f.actual.endsWith(f.token));
 for(const text of [f.actual.slice(0,-1),f.actual.replace(f.token,''),f.actual+f.token,f.disk,'other note'+f.actual.slice(10),f.actual.slice(0,30)+f.actual.slice(40)])assert.equal(matchesOutsideMerge(model,text),false);
});
test('reference derives the clean prefix before a conflicting terminal hunk without reading app output',()=>{
 for(const base of ['left\n\nright\n','left\n\nright']){
  const editor=base+' typed',disk='outside\n\nbranch\n',model=outsideMergeModel(base,disk,editor);
  assert.equal(matchesOutsideMerge(model,'outside\n\n'+base.split('\n\n')[1]+' typed'),true);
  assert.equal(matchesOutsideMerge(model,editor),false);assert.equal(matchesOutsideMerge(model,disk),false);
 }
});
test('overlapping appends and a replacement without shared lines retain exactly the editor branch',()=>{
 const base='base\n',editor=base+' typed';
 for(const disk of [base+' outside','replacement\n']){
  const model=outsideMergeModel(base,disk,editor);assert.equal(model.conflict,true);
  assert.equal(matchesOutsideMerge(model,editor),true);assert.equal(matchesOutsideMerge(model,editor+' outside'),false);
 }
 assert.equal(outsideMergeModel(base,editor,editor).conflict,false);
 assert.equal(outsideMergeModel(base,base,editor).conflict,false);
});
test('unsupported edits and a terminal line shared with the replacement fail closed',()=>{
 assert.throws(()=>outsideMergeModel('base','disk','changed'));
 assert.throws(()=>outsideMergeModel('base','disk','base\nmore'));
 assert.throws(()=>outsideMergeModel('head\ntail','outside\nextra\ntail','head\ntail typed'));
});
test('repeated blank alignments remain compact and never permit a truncated typing token',()=>{
 const base='head\n'+'\n'.repeat(1000)+'tail\n',editor=base+' unique-input',disk='outside\n\nreplacement\n';
 const model=outsideMergeModel(base,disk,editor);assert.ok(model.anchors.length<=1000);
 for(const [b,d]of model.anchors){const text=disk.slice(0,d)+editor.slice(b);assert.equal(matchesOutsideMerge(model,text),true);assert.equal(matchesOutsideMerge(model,text.slice(0,-1)),false);}
});
test('World accepts only predicted convergent alternatives and still requires the exact whole outside copy',()=>{
 const out=mkdtempSync(join(tmpdir(),'yaos-external-model-'));
 try{
  const w=new World({devs:{},orig:new Map([['note.md',f.base]]),rng:()=>0,out,label:'reference'});
  w.typed('note.md',f.token);w.expectExternalMerge('note.md',f.base,f.disk);
  assert.equal(finalOk(w.model.get('note.md'),f.actual),true);
  assert.throws(()=>w.typed('note.md',' premature'));
  assert.equal(acceptable(f.actual,w.lineage.get('note.md')),true);
  assert.equal(finalOk(w.model.get('note.md'),f.actual.slice(0,-1)),false);
  assert.throws(()=>w.collapse('note.md',f.actual.slice(0,-1)));
  w.adoptExpectedCopies(new Map([['note (conflict test).md',f.disk.slice(0,-1)]]));assert.equal(w.expectedCopies[0].copyPath,null);
  w.adoptExpectedCopies(new Map([['note (conflict test).md',f.disk]]));assert.equal(w.expectedCopies[0].copyPath,'note (conflict test).md');
  w.collapse('note.md',f.actual);assert.equal(w.model.get('note.md').merge,null);assert.equal(w.model.get('note.md').text,f.actual);
  w.typed('note.md',' next');assert.equal(finalOk(w.model.get('note.md'),f.actual+' next'),true);
 }finally{rmSync(out,{recursive:true,force:true});}
});

test('the documented distance overflow with no unique anchors keeps the whole editor, while an in-budget prefix remains mandatory',()=>{
 for(const n of [2000,2800]){
  const base='head\n'+'\n'.repeat(n)+'tail\n',editor=base+' unique-input',disk='outside\n\nreplacement\n';
  const model=outsideMergeModel(base,disk,editor);assert.ok(model.boundedDiff.minimumEditDistance>2000);assert.equal(model.boundedDiff.uniqueAnchors,0);
  assert.equal(matchesOutsideMerge(model,editor),true);assert.equal(matchesOutsideMerge(model,editor.slice(0,-1)),false);assert.equal(matchesOutsideMerge(model,'outside\n\ntail\n unique-input'),false);
 }
 const base='head\n\ntail\n',model=outsideMergeModel(base,'outside\n\nreplacement\n',base+' typed');
 assert.equal(model.boundedDiff,undefined);assert.equal(matchesOutsideMerge(model,base+' typed'),false);
});
