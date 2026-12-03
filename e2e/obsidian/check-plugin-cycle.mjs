// Coverage validation follows the independent full-vault and editor oracle in exp-fileops.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
assert.ok(root, 'RESULT_DIR required');
const riskyRows = rows => rows.filter(({before:b,after:a}) => b.dirty && b.saved !== b.editor && b.state === 'bound' && !b.pending && b.replica === b.editor && b.durable === b.replica && a.editor !== b.editor && a.editor.startsWith(b.editor));
const snapshots = dir => readFileSync(join(dir,'plugin-cycle.ndjson'),'utf8').trim().split('\n').map(JSON.parse);
const negative=process.argv[3];
if(negative){
 const old=JSON.parse(readFileSync(join(negative,'result.json'),'utf8'));
 assert.equal(old.harnessError,null);assert.ok(old.violations.some(v=>/conflict-copy|wrong-text/.test(v.kind)));
 assert.ok(riskyRows(snapshots(negative)).length>=1,'control must confirm the prefix before the actual module unload');
}
const r = JSON.parse(readFileSync(join(root, 'result.json'), 'utf8'));
assert.equal(r.harnessError, null);
assert.equal(r.violations.length, 0);
assert.equal(r.steps, 1);
assert.equal(r.coverage['plugin.disabled'], 6);
assert.equal(r.coverage['plugin.enabled'], 6);
assert.ok(r.coverage['plugin.confirmed-prefix-window'] >= 4, 'at least four unsaved durable prefixes before unload must be extended while the module is absent');
const rows = readFileSync(join(root, 'plugin-cycle.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
assert.equal(rows.length, 6);
const risky = riskyRows(rows).length;
assert.equal(risky, r.coverage['plugin.confirmed-prefix-window']);
console.log(JSON.stringify({obsidianVersion:r.obsidianVersion, pluginCycles:6, riskyWindows:risky, violations:0}, null, 2));
