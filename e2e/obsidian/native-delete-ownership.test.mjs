// Observer lifetime ownership checks only; no app or native writes are performed.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {createHash} from 'node:crypto';
import {beginNativeDelete,finishNativeDelete} from './native-delete.mjs';

function fixture() {
 const view={file:{path:'target.md'},getViewData(){return 'preserved original bytes'}};
 const originalRead=view.getViewData,originalWrite=()=>Promise.resolve(),originalTrash=()=>Promise.resolve();
 const adapter={write:originalWrite,trashLocal:originalTrash,promise:Promise.resolve()};
 let leaves=[{view}];
 const app={workspace:{getLeavesOfType:()=>leaves},vault:{adapter,configDir:'.obsidian'}};
 const window={require:id=>{assert.equal(id,'crypto');return{createHash}}};
 const d={ev:async expression=>vm.runInNewContext(expression,{window,app,performance})};
 return{d,view,adapter,originalRead,originalWrite,originalTrash,removeView:()=>{leaves=[]}};
}

test('a deleted view may relinquish its observer without resurrecting removed lifetime wrappers',async()=>{
 const f=fixture();await beginNativeDelete(f.d,'target.md');
 f.view.getViewData();
 const disposedRead=()=>'';f.view.getViewData=disposedRead;f.removeView();
 const events=await finishNativeDelete(f.d);
 assert.equal(f.view.getViewData,disposedRead);
 assert.equal(f.adapter.write,f.originalWrite);assert.equal(f.adapter.trashLocal,f.originalTrash);
 assert.ok(events.some(e=>e.kind==='read'));
 assert.ok(events.some(e=>e.kind==='observer.view-disposed'&&e.method==='getViewData'));
});

test('replacement on a still-live Markdown view remains a hard observer failure',async()=>{
 const f=fixture();await beginNativeDelete(f.d,'target.md');f.view.getViewData=()=> 'replacement';
 await assert.rejects(finishNativeDelete(f.d),/delete observer changed during input: getViewData/);
});

test('replacement of an adapter observer is never excused by the view being disposed',async()=>{
 const f=fixture();await beginNativeDelete(f.d,'target.md');f.removeView();f.adapter.write=()=>Promise.resolve();
 await assert.rejects(finishNativeDelete(f.d),/delete observer changed during input: write/);
});

test('ordinary observer teardown still restores every owned original exactly',async()=>{
 const f=fixture();await beginNativeDelete(f.d,'target.md');await finishNativeDelete(f.d);
 assert.equal(f.view.getViewData,f.originalRead);assert.equal(f.adapter.write,f.originalWrite);assert.equal(f.adapter.trashLocal,f.originalTrash);
});
