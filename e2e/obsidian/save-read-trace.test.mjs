import test from 'node:test';
import assert from 'node:assert/strict';
import {nativeSaveWrites} from './save-read-trace.mjs';
const mark={kind:'yaos.post',msg:'bodySaveMark',view:'a.md',editor:'4:"text"',version:2};
const read={t:1,kind:'getViewData',file:'a.md',data:'4:"text"',dirty:true};
const modify={t:2,kind:'vault.modify',path:'a.md',data:read.data,stack:'at.writeData app.js:505:80500)'};
const write={t:3,kind:'adapter.write',path:'a.md',data:read.data};
test('recorded re-dirtied native save needs its own matching mark and actual write',()=>{
 assert.deepEqual(nativeSaveWrites([mark,read,modify,write]),[{path:'a.md',data:read.data,readAt:1,writeAt:3,dirty:true,marked:true,version:2}]);
 assert.equal(nativeSaveWrites([read,modify,write])[0].marked,false);
 assert.deepEqual(nativeSaveWrites([mark,read,modify]),[]);
});
test('stale marks, reload reads and engine writes cannot supply coverage',()=>{
 assert.equal(nativeSaveWrites([mark,{...read,data:'5:"texts"'},{...modify,data:'5:"texts"'},{...write,data:'5:"texts"'}])[0].marked,false);
 assert.equal(nativeSaveWrites([mark,read,read,modify,write])[0].marked,false);
 assert.deepEqual(nativeSaveWrites([mark,read,{...modify,stack:'native.write yaos:62:100)'},write]),[]);
 assert.deepEqual(nativeSaveWrites([mark,read,{...modify,path:'b.md'},{...write,path:'b.md'}]),[]);
});
test('recorded anonymous 1.14 native write remains covered without inventing dirty exposure',()=>{
 const result=nativeSaveWrites([mark,{...read,dirty:false},{...modify,stack:'t.<anonymous> app.js:1:2808857) < Object.next app.js:1:254293)'},write]);
 assert.equal(result.length,1);assert.equal(result[0].dirty,false);assert.equal(result[0].marked,true);
});
