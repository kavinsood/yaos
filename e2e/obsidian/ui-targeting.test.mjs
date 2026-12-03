// Protocol/DOM prefilters only. Real Obsidian provides the acceptance evidence.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {clickDomNode} from './ui.mjs';

const box=(left=0,top=0,width=400,height=300)=>({left,top,right:left+width,bottom:top+height,width,height});
const css={display:'block',visibility:'visible',opacity:'1',pointerEvents:'auto',overflowX:'visible',overflowY:'visible',position:'static'};
function protocol({covered=false,matched=true,releaseMatched=matched,detached=false,reload=false,navigationEvents=true,hoverHidden=false,movesAfterHover=false,clipped=false,trusted=true}={}) {
 const calls=[],listeners=new Set(),pageListeners=new Map(),bindings=new Map();let hovered=false,revealed=!hoverHidden;
 const root={tagName:'DIV',className:'workspace-tabs',parentElement:null,clientLeft:0,clientTop:0,clientWidth:400,clientHeight:300,getBoundingClientRect:()=>box(),getAttribute:()=>null,style:{...css,position:'relative'}};
 const header={tagName:'DIV',className:'workspace-tab-header-container',parentElement:root,clientLeft:0,clientTop:0,clientWidth:400,clientHeight:30,getBoundingClientRect:()=>box(0,0,400,revealed?30:0),getAttribute:()=>null,style:{...css},contains:e=>e===target||e===spacer,querySelector:()=>spacer};
 const spacer={tagName:'DIV',className:'workspace-tab-header-spacer',parentElement:header,getBoundingClientRect:()=>box(0,0,400,0),getAttribute:()=>null,style:{...css}};
 const target={tagName:'BUTTON',className:'target',isConnected:true,parentElement:hoverHidden?header:root,clientLeft:0,clientTop:0,clientWidth:20,clientHeight:20,innerText:'private note body',getAttribute:()=>null,contains:e=>e===target,closest:()=>hoverHidden?header:null,getBoundingClientRect:()=>clipped?box(300,10,200,20):hovered&&movesAfterHover?box(20,30,20,20):box(0,10,20,20)};
 const cover={tagName:'DIV',className:'cover',getAttribute:()=>null};
 const window={innerWidth:400,innerHeight:300,addEventListener:(type,listener)=>{const list=pageListeners.get(type)??new Set();list.add(listener);pageListeners.set(type,list)},removeEventListener:(type,listener)=>pageListeners.get(type)?.delete(listener)};
 const document={body:{classList:{contains:()=>hoverHidden}},hasFocus:()=>true,activeElement:target,elementFromPoint:(x,y)=>hoverHidden&&!revealed&&y<15?spacer:covered?cover:target};
 const context={window,document,getComputedStyle:(node,pseudo)=>pseudo?{content:'""',position:'absolute',left:'0px',top:'0px',width:'400px',height:'15px'}:node===target?{...css,opacity:revealed?'1':'0'}:node.style};
 const emit=message=>{for(const listener of listeners)listener(message)};
 return {calls,target,window,
  on(listener){listeners.add(listener);return()=>listeners.delete(listener)},
  async send(method,params={}) {
   calls.push({method,params});
   if(method==='Runtime.evaluate')return {result:{objectId:'actual-node',subtype:'node'}};
   if(method==='Runtime.addBinding'){const binding=payload=>emit({method:'Runtime.bindingCalled',params:{name:params.name,payload,executionContextId:1}});bindings.set(params.name,binding);window[params.name]=binding;}
   if(method==='Page.getFrameTree')return {frameTree:{frame:{id:'main'}}};
   if(method==='Runtime.callFunctionOn')try{return {result:{value:vm.runInNewContext('('+params.functionDeclaration+')',context).call(target)}}}catch(error){return{exceptionDetails:{text:error.message}}}
   if(method==='Input.dispatchMouseEvent'){
    if(params.type==='mouseMoved'){hovered=true;if(hoverHidden&&params.y<15)revealed=true;}
    const type={mousePressed:'pointerdown',mouseReleased:'pointerup'}[params.type];
    if(type){for(const listener of pageListeners.get(type)??[])listener({type,target:(type==='pointerdown'?matched:releaseMatched)?target:cover,isTrusted:trusted});}
    if(type==='pointerdown'&&detached)target.isConnected=false;
    if(type==='pointerup'&&reload){
     for(const key of Object.keys(window).filter(k=>k.startsWith('__yaosPointer')||k.startsWith('pointer-')))delete window[key];
     pageListeners.clear();for(const[name,binding]of bindings)window[name]=binding;
     if(navigationEvents){emit({method:'Runtime.executionContextsCleared',params:{}});emit({method:'Page.frameNavigated',params:{frame:{id:'main',loaderId:'after'}}});emit({method:'Runtime.executionContextCreated',params:{context:{id:2,auxData:{frameId:'main',isDefault:true}}}});}
    }
   }
   return {result:{}};
  },
  async evaluate(expression){assert.ok(!expression.endsWith('?.events'),'receipt must never be read from the renderer after release');return vm.runInNewContext(expression,context)},
 };
}

test('DOM targeting retains a node and remeasures after hover',async()=>{
 const c=protocol({movesAfterHover:true});await clickDomNode(c,"document.querySelector('button')");
 assert.ok(c.calls.some(x=>x.method==='DOM.scrollIntoViewIfNeeded'&&x.params.objectId==='actual-node'));
 const inputs=c.calls.filter(x=>x.method==='Input.dispatchMouseEvent');
 assert.deepEqual(inputs.map(x=>[x.params.type,x.params.x,x.params.y]),[['mouseMoved',10,20],['mousePressed',30,40],['mouseReleased',30,40]]);
 assert.equal(c.calls.at(-1).method,'Runtime.releaseObject');
});

test('covered DOM nodes fail before pressing with structural diagnostics',async()=>{
 const c=protocol({covered:true});let caught;
 try{await clickDomNode(c,"document.querySelector('button')",{timeoutMs:40})}catch(error){caught=error}
 assert.match(caught.message,/covered/);assert.equal(caught.domDiagnostics.hit.class,'cover');
 assert.ok(!JSON.stringify(caught.domDiagnostics).includes('private note body'));
 assert.equal(c.calls.filter(x=>x.method==='Input.dispatchMouseEvent'&&x.params.type==='mousePressed').length,0);
});

test('a missed native pointer target fails after exactly one attempt',async()=>{
 const c=protocol({matched:false});await assert.rejects(clickDomNode(c,"document.querySelector('button')"),/no retry/);
 assert.equal(c.calls.filter(x=>x.method==='Input.dispatchMouseEvent'&&x.params.type==='mousePressed').length,1);
});

test('invalid canvas-relative targeting is rejected without dispatch',async()=>{
 const c=protocol();await assert.rejects(clickDomNode(c,"document.querySelector('canvas')",{fractionX:2}),/inside/);assert.equal(c.calls.length,0);
});

test('a close control may disappear after its correctly targeted press',async()=>{
 const c=protocol({releaseMatched:false,detached:true});
 assert.equal((await clickDomNode(c,"document.querySelector('.close')",{allowDetachOnPress:true})).detachedAfterPress,true);
});

test('close-control opt-in cannot excuse a miss while the node remains attached',async()=>{
 await assert.rejects(clickDomNode(protocol({releaseMatched:false}),"document.querySelector('.close')",{allowDetachOnPress:true}),/missed/);
});

test('host-side pointer receipts survive renderer context demolition',async()=>{
 const c=protocol({reload:true});
 const result=await clickDomNode(c,"document.querySelector('.reload')",{navigation:true});
 assert.deepEqual(result.receipts.map(r=>[r.type,r.matched]),[['pointerdown',true],['pointerup',true]]);
 assert.deepEqual(result.navigation,{cleared:true,created:true,navigated:true});
});

test('a reload without correct target acknowledgement still fails',async()=>{
 await assert.rejects(clickDomNode(protocol({reload:true,matched:false}),"document.querySelector('.reload')",{navigation:true}),/missed/);
});

test('pointer acknowledgement without the declared reload effect still fails',async()=>{
 await assert.rejects(clickDomNode(protocol({reload:true,navigationEvents:false}),"document.querySelector('.reload')",{navigation:true,timeoutMs:140}),/navigation effect missing/);
});

test('Minimal hidden tab affordance is hovered before requiring actionability',async()=>{
 const c=protocol({hoverHidden:true});await clickDomNode(c,"document.querySelector('.close')");
 const inputs=c.calls.filter(x=>x.method==='Input.dispatchMouseEvent');
 assert.deepEqual([inputs[0].params.type,inputs[0].params.x,inputs[0].params.y],['mouseMoved',200,7.5]);
 assert.equal(inputs.filter(x=>x.params.type==='mousePressed').length,1);
});

test('a clipped target is clicked inside its visible DOM intersection',async()=>{
 const result=await clickDomNode(protocol({clipped:true}),"document.querySelector('.inline-title')");assert.equal(result.x,350);
});

test('synthetic untrusted pointer acknowledgements cannot satisfy a click',async()=>{
 await assert.rejects(clickDomNode(protocol({trusted:false}),"document.querySelector('button')"),/native pointer acknowledgement/);
});
