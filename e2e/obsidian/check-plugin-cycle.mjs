// Coverage validation follows the independent full-vault and editor oracle in exp-fileops.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
const root = process.argv[2];
assert.ok(root, 'RESULT_DIR required');
const r = JSON.parse(readFileSync(join(root, 'result.json'), 'utf8'));
assert.equal(r.harnessError, null);
assert.equal(r.violations.length, 0);
assert.equal(r.steps, 1);
assert.equal(r.coverage['plugin.disabled'], 6);
assert.equal(r.coverage['plugin.enabled'], 6);
assert.ok(r.coverage['plugin.dirty-prefix-window'] >= 4, 'at least four unsaved durable prefixes must straddle actual plugin unload/reload');
const rows = readFileSync(join(root, 'plugin-cycle.ndjson'), 'utf8').trim().split('\n').map(JSON.parse);
assert.equal(rows.length, 6);
const risky = rows.filter(({before:b, after:a}) => b.dirty && a.dirty && b.saved === a.saved && b.saved !== b.editor && a.editor !== b.editor).length;
assert.equal(risky, r.coverage['plugin.dirty-prefix-window']);
console.log(JSON.stringify({obsidianVersion:r.obsidianVersion, pluginCycles:6, riskyWindows:risky, violations:0}, null, 2));
