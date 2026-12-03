// Match recorded native editor reads to their subsequent native vault/adapter write.
// The signature is the tracer's length+prefix; concurrent's independently modeled
// append/prepend stream gives each state a different length. It is not a file oracle.
export function nativeSaveWrites(events) {
 const marks=new Map(),reads=new Map(),writes=[];
 for(const e of events){
  if(e.kind==='yaos.post'&&e.msg==='bodySaveMark')marks.set(e.view,e);
  if(e.kind==='getViewData'){
   const mark=marks.get(e.file);marks.delete(e.file);
   reads.set(e.file,{read:e,mark:mark?.editor===e.data?mark:null,modify:null});
  }
  const entry=reads.get(e.path);
  if(!entry||e.data!==entry.read.data)continue;
  if(e.kind==='vault.modify'){
   // 1.15 names writeData; 1.14's compiled native methods are anonymous.
   const native=/\.writeData app\.js:/.test(e.stack??'')||(/\.<anonymous> app\.js:/.test(e.stack??'')&&!/yaos:/.test(e.stack??''));
   if(native)entry.modify=e;
  }
  if(e.kind==='adapter.write'&&entry.modify){
   writes.push({path:e.path,data:e.data,readAt:entry.read.t,writeAt:e.t,dirty:entry.read.dirty===true,marked:entry.mark!==null,version:entry.mark?.version});
   reads.delete(e.path);
  }
 }
 return writes;
}
