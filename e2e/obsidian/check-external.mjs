// node e2e/obsidian/check-external.mjs RESULT_DIR
// Exact branches/copies are enforced by World; this additionally requires the intended overlap window to occur.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const root = process.argv[2];
assert.ok(root, "RESULT_DIR required");
const negative = process.argv[3];
if (negative) {
 const old = JSON.parse(readFileSync(join(negative, "result.json"), "utf8"));
 assert.equal(old.harnessError, null, "control must reach an actual integrity failure");
 const bad = old.violations.find(v => v.kind === "conflict-copy");
 assert.ok(bad, "control must reproduce the changed outside branch");
 const expected = JSON.parse(readFileSync(join(negative, "expected-copies.json"), "utf8"))[0];
 const write = JSON.parse(readFileSync(join(negative, "external-writes.ndjson"), "utf8").trim().split("\n")[0]);
 assert.equal(write.overlap, true);
 assert.equal(write.disk, expected.disk, "control's expected D must be recorded before the actual outside write");
 const actual = readFileSync(join(negative, "disk", bad.dev, bad.path), "utf8");
 assert.notEqual(actual, write.disk, "control must catch the modified copy, not a missing file or setup error");
}
const result = JSON.parse(readFileSync(join(root, "result.json"), "utf8"));
assert.equal(result.harnessError, null);
assert.equal(result.violations.length, 0);
assert.equal(result.steps, 12);
assert.equal(result.coverage["external.overlap-window"], 8, "all eight deliberate overlaps must hit the dirty/confirmed/older-disk window");
assert.equal(result.coverage["external.expected-copy"], 8, "each exact outside branch must be preserved once");
console.log(JSON.stringify({ obsidianVersion: result.obsidianVersion, nonOverlappingEdits: 4, actualOverlapWindows: 8, exactConflictCopies: 8, violations: 0 }, null, 2));
