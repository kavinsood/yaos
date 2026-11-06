import {test} from 'node:test';
import assert from 'node:assert/strict';
import {firstSaveWindows} from './first-save-trace.mjs';
const push={kind:'yaos.post',msg:'bodyPush',docId:'note',viewId:1,base:0,after:null,t:71};
const save={kind:'yaos.post',msg:'bodySaveMark',docId:'note',viewId:1,version:0,pending:[[0,'Z'],4],t:72};
test('the recorded first-push/initial-version save is counted once',()=>{
 assert.equal(firstSaveWindows([push,save,save]).length,1);
 assert.equal(firstSaveWindows([{...push,base:27},{...save,version:27}])[0].version,27);
});
test('an acknowledged save, another view, or a save before the push is not the risky window',()=>{
 for(const events of [[save,push],[push,{...save,version:1}],[push,{...save,pending:null}],[push,{...save,pending:[]}],[push,{...save,pending:[4]}],[push,{...save,viewId:2}],[push,{...save,docId:'other'}]])assert.deepEqual(firstSaveWindows(events),[]);
});
