import assert from 'node:assert/strict';
import test from 'node:test';
import {clickDomNode} from './ui.mjs';

function protocol({covered=false,matched=true,releaseMatched=matched,detached=false}={}) {
 const calls=[];let measurements=0;
 return {calls,
  async send(method,params={}) {
   calls.push({method,params});
   if(method==='Runtime.evaluate')return {result:{objectId:'actual-node',subtype:'node'}};
   if(method==='Runtime.callFunctionOn'&&params.functionDeclaration==='function(){return !this.isConnected}')return {result:{value:detached}};
   if(method==='Runtime.callFunctionOn'&&params.functionDeclaration.includes('isConnected')) {
    if(covered)return {exceptionDetails:{text:'DOM click target covered'}};
    return {result:{value:++measurements===1?{x:10,y:20}:{x:30,y:40}}};
   }
   return {result:{}};
  },
  async evaluate(expression) {
   if(expression.endsWith('?.events'))return [{type:'pointerdown',matched},{type:'pointerup',matched:releaseMatched}];
  },
 };
}

test('DOM targeting uses a node handle and fresh geometry after hover',async()=>{
 const c=protocol();await clickDomNode(c,"document.querySelector('button')");
 assert.ok(c.calls.some(x=>x.method==='DOM.scrollIntoViewIfNeeded'&&x.params.objectId==='actual-node'));
 const inputs=c.calls.filter(x=>x.method==='Input.dispatchMouseEvent');
 assert.deepEqual(inputs.map(x=>[x.params.type,x.params.x,x.params.y]),[['mouseMoved',10,20],['mousePressed',30,40],['mouseReleased',30,40]]);
 assert.equal(c.calls.at(-1).method,'Runtime.releaseObject');
});

test('covered DOM nodes fail before pressing the mouse',async()=>{
 const c=protocol({covered:true});await assert.rejects(clickDomNode(c,"document.querySelector('button')"),/covered/);
 assert.equal(c.calls.filter(x=>x.method==='Input.dispatchMouseEvent').length,0);
});

test('a missed native pointer target fails after exactly one attempt',async()=>{
 const c=protocol({matched:false});await assert.rejects(clickDomNode(c,"document.querySelector('button')"),/no retry/);
 assert.equal(c.calls.filter(x=>x.method==='Input.dispatchMouseEvent'&&x.params.type==='mousePressed').length,1);
});

test('invalid canvas-relative targeting is rejected without dispatch',async()=>{
 const c=protocol();await assert.rejects(clickDomNode(c,"document.querySelector('canvas')",{fractionX:2}),/inside/);
 assert.equal(c.calls.length,0);
});

test('a close control may disappear after its correctly targeted press',async()=>{
 const c=protocol({releaseMatched:false,detached:true});
 const result=await clickDomNode(c,"document.querySelector('.close')",{allowDetachOnPress:true});
 assert.equal(result.detachedAfterPress,true);
});

test('close-control opt-in cannot excuse a miss while the node remains attached',async()=>{
 const c=protocol({releaseMatched:false,detached:false});
 await assert.rejects(clickDomNode(c,"document.querySelector('.close')",{allowDetachOnPress:true}),/missed/);
});
