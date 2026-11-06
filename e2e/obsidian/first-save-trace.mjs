// Recorded native blur ordering: the first push advances the worker before a save of its attachment version.
export function firstSaveWindows(events) {
 const first = new Map(), pending = new Map(), found = new Map();
 for (const e of events) {
  if (e.kind === 'cm.update' && e.ue?.startsWith('input')) {
   for (const [key, window] of pending) if (typeof e.view === 'string' && e.view.endsWith(':' + window.path)) {
    found.set(key, {...window,continuedAt:e.t});pending.delete(key);
   }
  }
  if (e.kind !== 'yaos.post') continue;
  const key = e.docId + '/' + e.viewId;
  if (e.msg === 'bodyPush' && !first.has(key) && e.after === null && Number.isSafeInteger(e.base)) first.set(key, e);
  const push = first.get(key);
  const changed = Array.isArray(e.pending) && e.pending.some(c => Array.isArray(c) && (c[0] > 0 || c.slice(1).some(s => typeof s === 'string' && s.length > 0)));
  if (e.msg === 'bodySaveMark') pending.delete(key);
  if (e.msg === 'bodySaveMark' && push && e.version === push.base && changed && e.t >= push.t && !found.has(key)) {
   pending.set(key, {docId:e.docId,viewId:e.viewId,path:push.view,version:e.version,pushAt:push.t,saveAt:e.t});
  }
 }
 return [...found.values()];
}
