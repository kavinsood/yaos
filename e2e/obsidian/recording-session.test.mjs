import test from 'node:test';
import assert from 'node:assert/strict';
import {networkPolicies} from './recording-session.mjs';
test('explicit per-device seeded shaping config survives unchanged',()=>{
 const p=networkPolicies({seed:9,devices:3,plan:{schema:1,delayMs:12,jitterMs:4,devices:{b:{seed:75,delayMs:30}}}});
 assert.deepEqual(p,{a:{seed:9,delayMs:12,jitterMs:4,quantumBytes:16384},b:{seed:75,delayMs:30,jitterMs:4,quantumBytes:16384},c:{seed:11,delayMs:12,jitterMs:4,quantumBytes:16384}});
 assert.deepEqual(networkPolicies({devices:2}).a,{seed:1,delayMs:0,jitterMs:0,quantumBytes:16384});
});
test('invalid shaping budgets and unknown schemas fail before side effects',()=>{
 for(const plan of [{schema:2},{delayMs:-1},{jitterMs:Infinity},{quantumBytes:0},{quantumBytes:2**30},{delayMs:60000,jitterMs:1}])assert.throws(()=>networkPolicies({plan}));
});
