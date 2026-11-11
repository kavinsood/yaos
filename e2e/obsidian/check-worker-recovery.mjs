// Verify the independent oracle AND that the native fault struck a dirty, partly confirmed editor.
// node e2e/obsidian/check-worker-recovery.mjs NEGATIVE_DIR CANDIDATE_DIR
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const [negativeDir, candidateDir, mode = "durable"] = process.argv.slice(2);
if (!negativeDir || !candidateDir) throw new Error("negative and candidate result directories required");
assert.ok(["durable", "uncommitted"].includes(mode));
const read = (dir) => JSON.parse(readFileSync(join(dir, "result.json"), "utf8"));
const negative = read(negativeDir), candidate = read(candidateDir);
assert.equal(negative.harnessError, null, "negative control must reach the oracle");
assert.ok(negative.violations.some((v) => /wrong-text|conflict-copy/.test(v.kind)), "negative control must catch wrong text or a false conflict");
assert.ok(negative.coverage["workerCrash.detected"] >= 1, "the negative control must actually kill the native worker");
assert.equal(candidate.harnessError, null);
assert.deepEqual(candidate.violations, []);
assert.equal(candidate.coverage["workerCrash.detected"], 6, "six actual native worker failures detected");
assert.equal(candidate.coverage["engineRestart.replaced"], 6, "six replacements through the command palette");
const nativePrefixes = mode === "uncommitted" ? 6 : 0;
assert.equal(candidate.coverage["workerCrash.nativeUncommittedPrefix"] ?? 0, nativePrefixes, "every uncommitted fault must establish its explicit native prefix");
assert.equal(candidate.coverage["editor.continuedNativeFocus"], 6 + nativePrefixes, "each prefix and fault suffix must continue without a focus command saving the prefix");
const riskyIn = (dir) => readFileSync(join(dir, "worker-crash.ndjson"), "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)
	.filter((s) => s.pending && typeof s.replica === "string" && typeof s.saved === "string" && s.editor.startsWith(s.replica) && s.replica.startsWith(s.saved) && s.saved.length < s.replica.length && s.replica.length < s.editor.length
		&& (mode === "durable" ? s.durable === s.replica : typeof s.durable === "string" && s.replica.startsWith(s.durable) && s.durable.length < s.replica.length));
assert.ok(riskyIn(negativeDir).length >= 1, "the negative control must hit the partially confirmed editor");
const risky = riskyIn(candidateDir);
assert.ok(risky.length >= 4, `only ${risky.length} faults caught saved < confirmed replica < dirty editor`);
if (mode === "uncommitted") assert.ok(risky.filter((s) => s.recoveryBytes > 0).length >= 4, "the uncommitted prefix must have actual recovery bytes on main");
console.log(JSON.stringify({ negativeControlCaught: true, mode, nativeWorkerFailures: 6, replacements: 6, riskyFaults: risky.length, violations: 0 }, null, 2));
