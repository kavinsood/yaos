import assert from 'node:assert/strict';
import {test} from 'node:test';
import {requireBenchInhibitor,assertNoSuspend,activeElapsedMs} from './linux-awake.mjs';
const inhibitor={who:'YAOS-bench',uid:1000,mode:'block',what:'sleep:idle:handle-lid-switch',pid:42};
test('only this user’s complete blocking bench inhibitor is accepted',()=>{
 assert.equal(requireBenchInhibitor([inhibitor],1000),42);
 for(const rows of[[],[{...inhibitor,uid:1001}],[{...inhibitor,mode:'delay'}],[{...inhibitor,what:'sleep'}]])assert.throws(()=>requireBenchInhibitor(rows,1000),/inhibitor is required/);
});
test('a kernel suspend counter advance invalidates the clock',()=>{
 assert.deepEqual(assertNoSuspend({suspendCount:1},{suspendCount:1}),{suspendCount:1});
 assert.throws(()=>assertNoSuspend({suspendCount:1},{suspendCount:2}),/system suspended/);
 assert.throws(()=>assertNoSuspend({suspendCount:1},{suspendCount:0}),/system suspended/);
});
test('active group durations floor monotonic nanoseconds without using wall time',()=>{
 assert.equal(activeElapsedMs(1000000000n,1999999999n),999);
 assert.equal(activeElapsedMs(1000000000n,2000000000n),1000);
 assert.throws(()=>activeElapsedMs(2000000000n,1000000000n));
});
