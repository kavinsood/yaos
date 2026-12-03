// Protocol prefilter for the native Files-tab prerequisite. Never starts Obsidian.
import assert from 'node:assert/strict';
import test from 'node:test';
import vm from 'node:vm';
import {Dev} from './fileops.mjs';

function fixture(initiallyVisible) {
 let visible=initiallyVisible,menu=false;const calls=[],listeners=new Map();
 const window={addEventListener:(kind,listener)=>{const list=listeners.get(kind)??[];list.push(listener);listeners.set(kind,list)}};
 const document={querySelector:selector=>selector==='.menu .menu-item'&&menu?{}:null};
 const scope={keys:['ArrowUp','ArrowDown','Enter'].map(key=>({key}))};
 const app={workspace:{getLeavesOfType:type=>type==='file-explorer'?[{view:{containerEl:{getBoundingClientRect:()=>({width:visible?200:0,height:visible?500:0})}}}]:[]},keymap:{windowScopes:new Map([[window,{scope}]])}};
 const dev=Object.create(Dev.prototype);
 dev.front=async()=>{calls.push('front')};
 dev.reveal=async path=>{assert.ok(visible,'hidden explorer row must not be revealed/resolved');calls.push('reveal:'+path)};
 dev.ev=async expression=>vm.runInNewContext(expression,{window,document,app});
 dev.o={
  click:async selector=>{assert.equal(selector,'.workspace-tab-header[aria-label="Files"]');calls.push('Files');visible=true},
  clickNode:async(expression,options={})=>{
   assert.ok(visible,'row targeting requires visible explorer');
   assert.match(expression,/nav-file-title/);assert.match(expression,/merge note.md/);
   calls.push(options.button==='right'?'right-row':'left-row');
   const event={target:{closest:()=>({dataset:{path:'merge note.md'}})}};
   const types=options.button==='right'?['contextmenu']:['pointerdown','pointerup','click'];
   if(options.button==='right')menu=true;
   for(const type of types)for(const listener of listeners.get(type)??[])listener(event);
  },
 };
 return{dev,calls};
}

for(const method of ['clickRow','rightClickRow']){
 test(method+' activates native Files tab before resolving a Search-hidden row',async()=>{
  const{dev,calls}=fixture(false);await dev[method]('merge note.md');
  assert.equal(calls.filter(c=>c==='Files').length,1);
  assert.ok(calls.indexOf('Files')<calls.indexOf('reveal:merge note.md'));
  assert.ok(calls.indexOf('reveal:merge note.md')<calls.indexOf(method==='clickRow'?'left-row':'right-row'));
 });
 test(method+' leaves already visible Files sidebar action sequence unchanged',async()=>{
  const{dev,calls}=fixture(true);await dev[method]('merge note.md');
  assert.deepEqual(calls,['front','reveal:merge note.md',method==='clickRow'?'left-row':'right-row']);
 });
}
