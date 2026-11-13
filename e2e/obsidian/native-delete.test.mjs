import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import test from 'node:test';
import {nativeDeleteRecreation} from './native-delete.mjs';
const expected='Independent original text\n mandatory-input',sha256=createHash('sha256').update(expected).digest('hex');
const rows=()=>[
 {seq:0,kind:'read',sha256,stack:'at v.save (app://obsidian.md/app.js:505:80304)'},
 {seq:1,kind:'trashLocal'},
 {seq:2,kind:'write',sha256,stack:'at v.writeData (app://obsidian.md/app.js:505:80500)\n at async v.save (app://obsidian.md/app.js:505:80304)'},
 {seq:3,kind:'trashLocal.complete',start:1},
 {seq:4,kind:'write.complete',start:2},
];
test('only an exact native read, later queued write and ordered completions establish re-creation',()=>assert.equal(nativeDeleteRecreation(rows(),expected).expectedSha256,sha256));
for(const kind of ['read','trashLocal','trashLocal.complete','write.complete'])test('missing '+kind+' cannot establish re-creation',()=>assert.equal(nativeDeleteRecreation(rows().filter(r=>r.kind!==kind),expected),null));
for(const kind of ['read','write'])test('foreign or missing mandatory text in '+kind+' is rejected',()=>{const r=rows();r.find(e=>e.kind===kind).sha256=createHash('sha256').update('foreign or incomplete input').digest('hex');assert.equal(nativeDeleteRecreation(r,expected),null)});
test('engine-origin write cannot establish a native input',()=>{const r=rows();r[2].stack='at ObsidianVault.write (plugin:yaos:1:20)';assert.equal(nativeDeleteRecreation(r,expected),null)});
test('a save finishing before trash cannot establish re-creation',()=>{const r=rows();r[4].seq=2;assert.equal(nativeDeleteRecreation(r,expected),null)});
test('unchanged normal delete still requires absence',()=>assert.equal(nativeDeleteRecreation(rows().filter(e=>!e.kind.startsWith('write')),expected),null));

test('pinned 1.14.5 transpiled save is authenticated at its actual native resume site',()=>{const r=rows();r[2].stack='at t.modify (app://obsidian.md/app.js:1:1425402)\n at t.<anonymous> (app://obsidian.md/app.js:1:2808857)';assert.equal(nativeDeleteRecreation(r,expected).expectedSha256,sha256)});
test('other native write sites cannot establish a save re-creation',()=>{const r=rows();r[2].stack='at t.modify (app://obsidian.md/app.js:1:1425402)\n at t.<anonymous> (app://obsidian.md/app.js:1:2808858)';assert.equal(nativeDeleteRecreation(r,expected),null)});

test('an already pending pinned native read is authenticated at its actual source site',()=>{const r=rows();r[0].alreadyPending=true;r[0].stack='at t.<anonymous> (app://obsidian.md/app.js:1:2808553)';assert.equal(nativeDeleteRecreation(r,expected).expectedSha256,sha256)});
test('other read sites cannot authenticate an already pending save',()=>{const r=rows();r[0].stack='at t.<anonymous> (app://obsidian.md/app.js:1:2808554)';assert.equal(nativeDeleteRecreation(r,expected),null)});
test('a shared queue rejection cannot authorize a re-creation',()=>{const r=rows().filter(e=>e.kind!=='write.complete');r.push({seq:5,kind:'queue.rejected',error:'native metadata read after deletion'});assert.equal(nativeDeleteRecreation(r,expected),null)});
