import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {nativePendingLoad} from './switch-sample.mjs';
import {classifySwitchSample} from './switch-observation.mjs';
const f=JSON.parse(readFileSync(new URL('./fixtures/native-final-sample.json',import.meta.url),'utf8'));
const expected=new Map([[f.previousPath,f.previousText],[f.path,'the target note']]);
const before=f.events.filter(e=>e.t<=f.sample.t);
const sample={...f.sample,editor:f.previousText,nativePending:nativePendingLoad(before,f.leaf)};
test('captured 150ms sample was the exact previous note six milliseconds before native load',()=>{
 assert.equal(f.sample.at,150);assert.equal(f.nativeLoadCompletesAfterMs,6);
 assert.equal(classifySwitchSample(sample,expected),'native-pending');
 assert.equal(classifySwitchSample({...sample,at:60},expected),'native-pending');
});
test('the same previous text after setViewData remains a violation',()=>{
 assert.equal(nativePendingLoad(f.events,f.leaf),null);
 assert.equal(classifySwitchSample({...sample,nativePending:null},expected),'wrong');
 assert.equal(classifySwitchSample({...sample,nativePending:null,editor:'the target note'},expected),'exact');
});
test('pending load never permits unrelated, empty, truncated, or wrong-path text',()=>{
 for(const editor of ['',f.previousText.slice(0,-1),'unrelated note'])assert.equal(classifySwitchSample({...sample,editor},expected),'wrong');
 assert.equal(classifySwitchSample({...sample,nativePending:{...sample.nativePending,path:'another.md'}},expected),'wrong');
});
