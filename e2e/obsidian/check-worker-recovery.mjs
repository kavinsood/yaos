// Verify the independent oracle AND that the native fault struck a dirty, partly confirmed editor.
// node e2e/obsidian/check-worker-recovery.mjs NEGATIVE_DIR CANDIDATE_DIR
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [negativeDir, candidateDir] = process.argv.slice(2);
if (!negativeDir || !candidateDir) throw new Error("negative and candidate result directories required");
const read = (dir) => JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
const negative = read(negativeDir), candidate = read(candidateDir);
assert.equal(negative.harnessError, null, "negative control must reach the oracle");
assert.ok(negative.violations.some((v) => /wrong-text|wrong|conflict|not-settled/.test(v.kind)), "negative control must catch a data violation");
assert.equal(candidate.harnessError, null);
assert.deepEqual(candidate.violations, []);
assert.equal(candidate.coverage["workerCrash.detected"], 6, "six actual native worker failures detected");
assert.equal(candidate.coverage["engineRestart.replaced"], 6, "six replacements through the command palette");
const snapshots = readFileSync(join(candidateDir, "worker-crash.ndjson"), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse);
const risky = snapshots.filter((s) => s.pending && typeof s.replica === "string" && s.editor.startsWith(s.replica) && s.replica.startsWith(s.saved) && s.saved.length < s.replica.length && s.replica.length < s.editor.length);
assert.ok(risky.length >= 4, `only ${risky.length} faults caught saved < confirmed replica < dirty editor`);
console.log(JSON.stringify({ negativeControlCaught: true, nativeWorkerFailures: 6, replacements: 6, riskyFaults: risky.length, violations: 0 }, null, 2));
