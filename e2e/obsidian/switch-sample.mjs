// Native load boundaries, recorded by tracer.js. This function also runs in the renderer's sampling task.
export function nativePendingLoad(events,leaf){
 let previous=null,pending=null;
 for(const e of events){
  if(e.kind==='trace.session'){previous=null;pending=null;continue}
  if(e.leaf!==leaf)continue;
  if(e.kind==='onUnloadFile'){previous=e.file;pending=null}
  else if(e.kind==='onLoadFile')pending={path:e.file,previousPath:previous,startedAt:e.t};
  else if(e.kind==='setViewData'&&e.clear===true)pending=null;
 }
 return pending;
}
export function isPreviousTextDuringNativeLoad(sample,expected){
 const p=sample.nativePending;
 return !!p&&p.path===sample.path&&typeof p.previousPath==='string'&&p.previousPath!==sample.path&&
  expected.has(p.previousPath)&&sample.editor===expected.get(p.previousPath);
}
