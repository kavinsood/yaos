import assert from 'node:assert/strict';
import test from 'node:test';
import {withSetupConnection,settleSetupModals} from './bench.mjs';

test('setup connections close on success and on an original setup exception',async()=>{
 let closes=0;const c={close(){closes++}};
 assert.equal(await withSetupConnection('unit-a',c,async()=>42),42);
 const original=new Error('known setup failure');
 await assert.rejects(withSetupConnection('unit-a',c,async()=>{throw original}),error=>error===original);
 assert.equal(closes,2);
});

test('topmost welcome closes once before the underlying Settings modal',async()=>{
 const modals=[{kind:'settings',id:'1'},{kind:'welcome',id:'2'}],actions=[];
 const c={
  async evaluate(expression){
   assert.doesNotThrow(()=>new Function(expression));
   if(expression.includes('const modals='))return {...modals.at(-1),ready:true};
   const id=expression.match(/data-yaos-setup-modal="(\d+)"/)?.[1];
   return modals.some(m=>m.id===id);
  },
  async send(method){assert.equal(method,'Page.bringToFront')},
 };
 const closed=await settleSetupModals(c,{click:async(_c,expression)=>{
  const modal=modals.pop();assert.ok(expression.includes('data-yaos-setup-modal="'+modal.id+'"'));
  actions.push(modal.kind);
 }});
 assert.deepEqual(closed,['welcome','settings']);assert.deepEqual(actions,['welcome','settings']);
});

test('unknown setup modals fail without sending a native input',async()=>{
 const c={async evaluate(){return{kind:'unknown',id:'1',ready:true}},async send(){throw Error('must not send input')}};
 await assert.rejects(settleSetupModals(c),/unrecognized topmost/);
});
