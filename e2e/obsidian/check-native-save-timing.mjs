// Offline validation of actual native save reads AND their resulting content writes.
import assert from 'node:assert/strict';
export function checkNativeSaveTiming(trace){
 const start=trace.find(e=>e.kind==='input.start'&&e.probe===true);
 const end=trace.find(e=>e.kind==='input.end'&&e.probe===true);
 assert.ok(start&&end&&end.t-start.t>4000,'actual continuous typing spans multiple save intervals');
 // TextFileView's constructor binds save before instrumentation. That callback
 // bypasses a later save wrapper, but dynamically calls the intercepted
 // getViewData and vault.modify. Require both observations of the same bytes.
 const saves=(a,b)=>trace.filter(e=>e.kind==='vault.modify'&&e.path===a.path&&e.t>a.t&&e.t<b.t&&
  Number(e.data?.split(':')[0])>a.editorLength&&Number(e.data?.split(':')[0])<b.editorLength&&
  trace.some(r=>r.kind==='getViewData'&&r.file===a.path&&r.dirty===false&&r.data===e.data&&Math.abs(r.t-e.t)<20));
 const partial=saves(start,end);
 assert.ok(partial.length>0,'native partial-editor save must actually write during continuous typing');
 assert.ok(partial[0].t-start.t<3500,'first change starts the native 2s timer');
 const switched=trace.find(e=>e.kind==='input.start'&&e.probe==='survives-switch');
 const switchedEnd=trace.find(e=>e.kind==='input.end'&&e.probe==='survives-switch');
 assert.ok(switched&&switchedEnd,'actual file-switch typing probe exists');
 const inherited=saves(switched,switchedEnd);
 assert.ok(inherited.length>0&&inherited[0].t-switched.t<1800,'old pending timer writes the new note before a fresh 2s timer');
 return {start,end,partialWrites:partial,switched,switchedEnd,inheritedWrite:inherited[0],
  firstWriteAfterInputMs:partial[0].t-start.t,inheritedWriteAfterInputMs:inherited[0].t-switched.t};
}
