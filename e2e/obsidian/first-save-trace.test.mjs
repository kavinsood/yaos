import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstSaveWindows} from './first-save-trace.mjs';
const push={kind:'yaos.post',msg:'bodyPush',docId:'note',viewId:1,view:'n.md',base:0,after:null,t:71};
const save={kind:'yaos.post',msg:'bodySaveMark',docId:'note',viewId:1,version:0,pending:[[0,'Z'],4],t:72};
const continued={kind:'cm.update',view:'leaf:n.md',ue:'input',t:192};
test('the recorded first-push/initial-version save is counted once',()=>{
 assert.equal(firstSaveWindows([push,save,save,continued,continued]).length,1);
 assert.equal(firstSaveWindows([{...push,base:27},{...save,version:27},continued])[0].version,27);
});
test('an acknowledged save, another view, or a save before the push is not the risky window',()=>{
 for(const events of [[save,push],[push,{...save,version:1}],[push,{...save,pending:null}],[push,{...save,pending:[]}],[push,{...save,pending:[4]}],[push,{...save,viewId:2}],[push,{...save,docId:'other'}]])assert.deepEqual(firstSaveWindows([...events,continued]),[]);
});
test('continued native typing must precede an intervening save; remote text is not typing',()=>{
 assert.deepEqual(firstSaveWindows([push,save]),[]);
 assert.deepEqual(firstSaveWindows([push,save,{...save,version:1,pending:null},continued]),[]);
 assert.deepEqual(firstSaveWindows([push,save,{...continued,ue:''}]),[]);
 assert.deepEqual(firstSaveWindows([push,save,{...continued,view:'leaf:other.md'}]),[]);
});
