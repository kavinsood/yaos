import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {validatePluginBurstInput} from './plugin-native-prefix.mjs';
const original=JSON.parse(readFileSync(new URL('./replays/plugin-dirty.json',import.meta.url)));
test('opt-in accepts exactly the unchanged six native plugin cycles on 1.15',()=>{
 validatePluginBurstInput(original,true,'1.15.0');
 validatePluginBurstInput(null,false,'1.14.5');
 assert.throws(()=>validatePluginBurstInput(original,true,'1.14.5'));
});
test('no extra cycles or fewer probes can replace the fixed six-cycle ancestry proof',()=>{
 for(const count of [5,7]){let groups=structuredClone(original);groups[0].steps=groups[0].steps.slice(0,count+1);if(count===7)groups[0].steps.push(structuredClone(groups[0].steps.at(-1)));assert.throws(()=>validatePluginBurstInput(groups,true,'1.15.0'));}
});
test('prefix/suffix text, device and durable-prefix condition remain declared fixed inputs',()=>{
 for(const mutate of [a=>a.typed.text+='x',a=>a.after.text+='x',a=>a.dev='b',a=>a.confirmPrefix=false,a=>a.fast=false]){
  const groups=structuredClone(original);mutate(groups[0].steps[1][0]);assert.throws(()=>validatePluginBurstInput(groups,true,'1.15.0'));
 }
});
