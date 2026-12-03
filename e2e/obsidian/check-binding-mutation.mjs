// Validates the old build's negative control from actual exp-switch artifacts.
// A generic harness failure does not prove the binding bug was exercised.
// node e2e/obsidian/check-binding-mutation.mjs <summary.json> [expected runs, default 3]
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

const rows = JSON.parse(readFileSync(process.argv[2], "utf8"));
assert.equal(rows.length, Number(process.argv[3] ?? 3), "every requested mutation run must have a result");
for (const r of rows) {
	assert.ok(r.kinds.includes("attach-wrong-text"), `seed ${r.seed}: no wrong-file attach captured`);
	assert.ok(r.loadsWithAnEventInTheGap > 0 && r.openDocsInTheGap > 0, `seed ${r.seed}: load gap not exercised`);
	const diff = JSON.parse(readFileSync(join(r.dir, "disk-diff.json"), "utf8"));
	assert.ok(diff.some((d) => d.kind === "emptied" || (d.diskIsOrigOf && d.diskIsOrigOf !== d.path && !d.diskIsOrigOf.startsWith("<"))), `seed ${r.seed}: no physical empty/swap observed`);
}
console.log(JSON.stringify({
	mutationCaught: true, runs: rows.length,
	loads: rows.reduce((n, r) => n + r.loads, 0),
	gaps: rows.reduce((n, r) => n + r.loadsWithAnEventInTheGap, 0),
	prematureOpens: rows.reduce((n, r) => n + r.openDocsInTheGap, 0),
	seeds: rows.map((r) => ({ seed: r.seed, gaps: r.loadsWithAnEventInTheGap, prematureOpens: r.openDocsInTheGap })),
}, null, 2));
