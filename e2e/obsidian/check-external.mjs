// node e2e/obsidian/check-external.mjs RESULT_DIR
// Exact branches/copies are enforced by World; this additionally requires the intended overlap window to occur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
assert.ok(root, "RESULT_DIR required");
const result = JSON.parse(readFileSync(join(root, "result.json"), "utf8"));
assert.equal(result.harnessError, null);
assert.equal(result.violations.length, 0);
assert.equal(result.steps, 12);
assert.equal(result.coverage["external.overlap-window"], 8, "all eight deliberate overlaps must hit the dirty/confirmed/older-disk window");
assert.equal(result.coverage["external.expected-copy"], 8, "each exact outside branch must be preserved once");
console.log(JSON.stringify({ obsidianVersion: result.obsidianVersion, nonOverlappingEdits: 4, actualOverlapWindows: 8, exactConflictCopies: 8, violations: 0 }, null, 2));
