// node e2e/obsidian/check-worker-quit.mjs RESULT_DIR durable|uncommitted
// Native quit/relaunch after a real worker fatal, without the engine restart command.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
const [root, mode, negative] = process.argv.slice(2);
assert.ok(root && ["durable", "uncommitted"].includes(mode), "RESULT_DIR durable|uncommitted required");
if (negative) {
	const old = JSON.parse(readFileSync(join(negative, "result.json"), "utf8"));
	assert.equal(old.harnessError, null);
	assert.ok(old.violations.some((v) => /wrong-text|conflict-copy/.test(v.kind)));
	assert.ok(old.coverage["workerCrash.leftStopped"] >= 1);
}
const result = JSON.parse(readFileSync(join(root, "result.json"), "utf8"));
assert.equal(result.harnessError, null);
assert.equal(result.violations.length, 0);
assert.equal(result.coverage["workerCrash.detected"], 6);
assert.equal(result.coverage["workerCrash.leftStopped"], 6);
assert.equal(result.coverage["engineRestart.replaced"] ?? 0, 0);
assert.equal(result.coverage.restart, 6);
const snapshots = readFileSync(join(root, "worker-crash.ndjson"), "utf8").trim().split("\n").map(JSON.parse);
assert.equal(snapshots.length, 6);
const risky = snapshots.filter((s) => s.state === "bound" && s.pending && s.saved !== s.replica && s.editor !== s.replica && s.replica !== null &&
 (mode === "durable" ? s.durable === s.replica : s.durable !== s.replica && s.recoveryBytes > 0));
assert.ok(risky.length >= 4, `only ${risky.length} faults hit the intended ${mode} window`);
console.log(JSON.stringify({ mode, nativeWorkerFailures: 6, nativeQuitRelaunches: 6, engineRestartCommands: 0, riskyFaults: risky.length, violations: 0 }, null, 2));
