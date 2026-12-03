// Opt-in scheduling for the existing six native plugin-unload ancestry probes.
import assert from 'node:assert/strict';
import {waitFor} from './fileops.mjs';
import {queuedNativeTextBurst} from './watcher-native-burst.mjs';
export function validatePluginBurstInput(groups,enabled,version){
 if(!enabled)return;
 assert.equal(version,'1.15.0','plugin native burst requires Obsidian 1.15.0');
 assert.equal(groups?.length,1);assert.equal(groups[0].op,'dirty-plugin-lifecycle');
 const steps=groups[0].steps;assert.equal(steps.length,7);
 assert.deepEqual(steps[0],[{dev:'a',op:'open',path:'buffer/relay/training version.md',via:'explorer'}]);
 for(let i=0;i<6;i++){
  assert.equal(steps[i+1].length,1);
  const a=steps[i+1][0];
  assert.equal(a.op,'plugin');assert.equal(a.dev,'a');assert.equal(a.fast,true);assert.equal(a.offMs,0);assert.equal(a.confirmPrefix,true);
  assert.deepEqual(a.typed,{path:'buffer/relay/training version.md',text:' zq-plugin-prefix-'+i});
  assert.deepEqual(a.after,{path:'buffer/relay/training version.md',text:' zq-plugin-after-'+i});
 }
}
export async function pluginNativePrefix(w,d,a,{focus}){
 assert.equal(w.pluginNativeBurst,true);assert.equal(a.awaitBound,true);assert.equal(a.delay,0);
 // Wait only before native input, so the whole declared prefix can become
 // durable while the native save timer still has unsaved editor text to write.
 await waitFor(()=>d.ev(`(() => {
  const v=app.workspace.getMostRecentLeaf()?.view,r=app.plugins.plugins.yaos?.controller?.runtime;
  const s=r&&[...r.bindings.slots.values()].find(s=>s.view.view===v);
  const text=v?.editor?.getValue();
  return v?.file?.path===${JSON.stringify(a.path)} && v.dirty!==true && v.lastSavedData===text
   && s?.state==='bound' && !s.client.pending && s.doc?.mirror?.durable?.toString()===text;
 })()`),{timeoutMs:30000,what:'clean confirmed base before native plugin prefix'});
 return queuedNativeTextBurst(w,d,a,{focus,enabled:true,operation:'plugin.typed.prefix'});
}
