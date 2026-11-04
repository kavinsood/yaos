// Validates the old build's user-close failure and a candidate's actual quit checkpoints, beyond a green exit code.
// node e2e/obsidian/check-relaunch.mjs <old failure dir> <candidate dir>
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const json = (dir, name) => JSON.parse(readFileSync(join(dir, name), "utf8"));
const [oldDir, fixedDir] = process.argv.slice(2);
const old = json(oldDir, "result.json");
assert.equal(old.harnessError, null, "the old build must fail the oracle, not the harness");
assert.ok(old.violations.some((v) => v.kind === "conflict-copy"), "the negative control must reproduce the quit conflict");
assert.ok(json(oldDir, "disk-diff-a.json").some((d) => d.kind === "extra" && /conflict/.test(d.path)), "the conflict must exist on disk");

const fixed = json(fixedDir, "result.json");
assert.equal(fixed.harnessError, null);
assert.deepEqual(fixed.violations, [], "every delivered character must survive, with no conflict copy");
assert.equal(fixed.coverage.restart, 6, "all six quits must complete");
assert.ok(fixed.coverage["type.within700msOfRelaunchReady"] >= 4, "the early-typing window must actually be exercised");
const events = readFileSync(join(fixedDir, "trace-live-a.ndjson"), "utf8").split("\n").filter(Boolean).map(JSON.parse);
const checkpoints = events.filter((e) => e.kind === "yaos.request" && e.msg === "prepareQuit");
assert.ok(checkpoints.length >= 6, "all six user closes must execute the quit task");
for (const q of checkpoints) {
	assert.ok(events.some((e) => e.kind === "yaos.res" && e.session === q.session && e.id === q.id && e.req === "prepareQuit" && e.res === "ok"), `session ${q.session}: window exited before the checkpoint answered`);
}
console.log(JSON.stringify({ negativeControlCaught: true, restarts: fixed.coverage.restart, earlyTyping: fixed.coverage["type.within700msOfRelaunchReady"], completedCheckpoints: checkpoints.length, violations: 0 }, null, 2));
