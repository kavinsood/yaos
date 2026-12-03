// What an experiment run leaves behind: result.json always; on a failure (or when asked) the replayable action list
// and the full tracer.js trace; on a failure also a screenshot of the window and the disk diff (every note that
// differs from the oracle, with its bytes on disk copied under disk/). Plus the device options of the experiments.
import { copyFileSync, mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { device } from "./bench.mjs";
import { readNotes } from "./restore.mjs";
import { saveIndexedDB } from "./indexeddb.mjs";
import { writeExpectedText } from "./stopped-oracle.mjs";

/** --device <name>: that bench device's CDP port (set for this process) and vault. Else --vault and --title. */
export function target(arg) {
	const name = arg("--device", null);
	if (!name) return { vault: arg("--vault"), title: arg("--title", "") };
	const d = device(name);
	process.env.OBSIDIAN_CDP_PORT = String(d.port);
	return { vault: d.vault, title: "", device: name };
}

/** The notes whose disk text is not `expected`'s: kind, lengths, and whose original the disk now holds. */
export function diskDiff(expected, vault, orig) {
	const whose = (text) => { for (const [p, t] of orig) if (t === text) return p; return text === "" ? "<empty>" : "<no original>"; };
	const disk = readNotes(vault);
	const out = [];
	for (const [p, t] of expected) {
		const d = disk.get(p);
		if (d !== t) out.push({ path: p, kind: d === undefined ? "missing" : d === "" ? "emptied" : "changed", wantLen: t.length, diskLen: d?.length ?? null, diskIsOrigOf: d === undefined ? null : whose(d) });
	}
	for (const p of disk.keys()) if (!expected.has(p)) out.push({ path: p, kind: "new-file", diskLen: disk.get(p).length });
	return out;
}

/** keepTrace: write the trace and actions of a run without problems too (exp-switch: a run that hit a load gap). */
export async function saveRun(out, { o, result, actions, events, expected, orig, vault, keepTrace = false }) {
	if (!out) return;
	mkdirSync(out, { recursive: true });
	writeFileSync(join(out, "result.json"), JSON.stringify(result, null, 1));
	writeExpectedText(join(out, "expected-files.json"), expected);
	if (keepTrace || result.problems?.length) {
		writeFileSync(join(out, "actions.json"), JSON.stringify(actions, null, 1));
		if (events) writeFileSync(join(out, "trace.json"), JSON.stringify(events));
	}
	if (!result.problems?.length) return;
	await saveIndexedDB(o.c, join(out, "indexeddb.json"));
	const diff = diskDiff(expected, vault, orig);
	writeFileSync(join(out, "disk-diff.json"), JSON.stringify(diff, null, 1));
	for (const d of diff) {
		if (d.kind === "missing") continue;
		mkdirSync(dirname(join(out, "disk", d.path)), { recursive: true });
		copyFileSync(join(vault, d.path), join(out, "disk", d.path));
	}
	try {
		const shot = await o.c.send("Page.captureScreenshot", { format: "png" });
		writeFileSync(join(out, "screenshot.png"), Buffer.from(shot.data, "base64"));
	} catch (e) { writeFileSync(join(out, "screenshot.err"), String(e)); }
}
