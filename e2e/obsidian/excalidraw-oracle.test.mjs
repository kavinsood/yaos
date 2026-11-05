import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import LZString from 'lz-string';
import {checkDrawingText,readDrawingScene} from './excalidraw-oracle.mjs';
const empty=readFileSync(new URL('./fixtures/excalidraw-empty-compressed.md',import.meta.url),'utf8');
const converted=readFileSync(new URL('./fixtures/excalidraw-converted-empty.md',import.meta.url),'utf8');
const token='known drawing text';
const scene=text=>({type:'excalidraw',version:2,elements:[{type:'text',id:'known-test-id',isDeleted:false,text,originalText:text}],files:{}});
const wrap=(value,compressed=false)=>'---\nexcalidraw-plugin: parsed\n---\n```'+(compressed?'compressed-json':'json')+'\n'+(compressed?LZString.compressToBase64(JSON.stringify(value)):JSON.stringify(value))+'\n```\n';
test('independent decoder reads the actual 1.14.5 / Excalidraw 2.29.1 compressed empty scene',()=>{
 assert.deepEqual(readDrawingScene(empty).elements,[]);
 assert.equal(checkDrawingText(empty,{token}),null);
 assert.throws(()=>checkDrawingText(empty,{token,final:true}),'an empty scene cannot satisfy completed typing');
});
test('plain and compressed scenes require all declared text and reject unrelated or duplicated content',()=>{
 for(const compressed of [false,true]){
  assert.equal(checkDrawingText(wrap(scene(token),compressed),{token,final:true}).text,token);
  assert.throws(()=>checkDrawingText(wrap(scene(token.slice(0,-1)),compressed),{token,final:true}));
  assert.throws(()=>checkDrawingText(wrap(scene('another note'),compressed),{token,final:true}));
  const duplicate=scene(token);duplicate.elements.push({...duplicate.elements[0],id:'duplicate'});
  assert.throws(()=>checkDrawingText(wrap(duplicate,compressed),{token,final:true}));
 }
});
test('unreadable packed bytes and multiple scene fences are rejected',()=>{
 assert.throws(()=>readDrawingScene('---\nexcalidraw-plugin: parsed\n---\n```compressed-json\ninvalid!\n```'));
 assert.throws(()=>readDrawingScene(wrap(scene(token))+wrap(scene(token))));
});
test('native conversion may omit an empty file map; attachments and undeclared images still fail',()=>{
 assert.deepEqual(readDrawingScene(converted).elements,[]);
 assert.equal(readDrawingScene(converted).files,undefined);
 const noFiles=scene(token);delete noFiles.files;
 assert.equal(checkDrawingText(wrap(noFiles),{token,final:true}).text,token);
 const attached=scene(token);attached.files={unexpected:{dataURL:'undeclared bytes'}};
 assert.throws(()=>readDrawingScene(wrap(attached)));
 noFiles.elements.push({type:'image',id:'undeclared'});
 assert.throws(()=>readDrawingScene(wrap(noFiles)));
 const malformed=scene(token);malformed.files=null;
 assert.throws(()=>readDrawingScene(wrap(malformed)));
});
