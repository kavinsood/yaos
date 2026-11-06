// An editor focus action must not follow a rendered wikilink before typing.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {join,resolve,dirname} from 'node:path';
import {ROOT,device} from './bench.mjs';
import {checkStoppedDevices} from './stopped-oracle.mjs';
const[candidate,negative]=process.argv.slice(2);
for(const d of[candidate,negative])assert.ok(resolve(d).startsWith(ROOT+'/results/'));
assert.notEqual(resolve(candidate),resolve(negative));
const json=(d,f)=>JSON.parse(readFileSync(join(d,f),'utf8'));
const hash=p=>createHash('sha256').update(readFileSync(p)).digest('hex');
const bad=json(negative,'result.json'),probe=json(dirname(negative),'edit-3-link-bottom-probe.json');
assert.equal(bad.profile,'edit');assert.equal(bad.seed,3);assert.equal(bad.steps,12);assert.equal(bad.harnessError,null);
assert.equal(bad.violations.length,1);assert.equal(bad.violations[0].kind,'editor-wrong-text');assert.equal(bad.violations[0].path,'déjà-vu/déjà-vu.md');
assert.equal(probe.before.path,'window question week (review).md');assert.ok(probe.before.link.includes('cm-hmd-internal-link'));assert.ok(probe.before.link.includes('déjà-vu'));assert.equal(probe.afterClick.path,'déjà-vu/déjà-vu.md');
assert.deepEqual(probe.events.map(e=>e.type),['pointerdown','pointerup','click']);assert.ok(probe.events.every(e=>e.ctrl===false&&e.meta===false&&e.target.includes('déjà-vu')));
const oldHash=hash(join(negative,'harness/fileops-actions.mjs')),moduleHash=hash(new URL('./fileops-actions.mjs',import.meta.url));
assert.equal(oldHash,json(negative,'harness-snapshot.json').files['fileops-actions.mjs']);assert.notEqual(oldHash,moduleHash);assert.equal(hash(join(candidate,'harness/fileops-actions.mjs')),moduleHash);
const r=json(candidate,'result.json');assert.equal(r.steps,6);assert.equal(r.devices,2);assert.equal(r.harnessError,null);assert.deepEqual(r.violations,[]);
assert.equal(r.coverage['editor.nativeEnd'],2);assert.equal(r.coverage['editor.centerLinkWindow'],2);assert.ok(r.coverage['editor.avoidedCenterLink']>=2);assert.equal(r.coverage['editor.nativeFocus'],5);
const windows=readFileSync(join(candidate,'editor-end-windows.ndjson'),'utf8').trim().split('\n').map(JSON.parse);assert.equal(windows.length,2);assert.equal(new Set(windows.map(w=>w.device)).size,2);
for(const w of windows){assert.equal(w.path,'window question week (review).md');assert.equal(w.currentPath,w.path);assert.ok(w.centerLink.html.includes('déjà-vu'));assert.ok(w.centerLink.html.includes('cm-hmd-internal-link'));}
for(const suffix of['a','b']){const leaves=json(candidate,'leaves-'+suffix+'.json');assert.equal(leaves.length,1);assert.equal(leaves[0].path,'window question week (review).md');assert.equal(leaves[0].working,false);assert.equal(leaves[0].dirty,false);}
for(const t of Object.values(r.trace))assert.equal(t.openDocInGap,0);
const names=['a','b'].map(s=>r.label+'-'+s),postStopDevices=checkStoppedDevices(names,join(candidate,'model.json'),join(candidate,'post-stop-editor-focus.json'));
const hashes=names.map(n=>hash(join(device(n).vault,'.obsidian/plugins/yaos/main.js')));assert.equal(new Set(hashes).size,1);
console.log(JSON.stringify({editorFocusGreen:true,groups:6,centerLinkWindows:2,nativeEditorFocusActions:5,avoidedCenterLinks:r.coverage['editor.avoidedCenterLink'],negativeControlCaught:true,negative:resolve(negative),negativeActionModuleSha256:oldHash,actionModuleSha256:moduleHash,buildSha256:hashes[0],postStopDevices,violations:0}));
