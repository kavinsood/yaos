// Restores a bench vault's notes to known-good originals with plain fs copies (never through Obsidian or YAOS), then
// waits until YAOS reports "synced" and the disk still equals the originals. .obsidian is never touched.
//
//   node e2e/obsidian/restore.mjs --orig <dir of originals> --vault <vault dir> [--title garden] [--settle 3000]
import { copyFileSync, mkdirSync, readFileSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { connect } from "./cdp.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const SKIP = new Set([".obsidian", ".DS_Store", ".trash", ".git"]);

/** Every note of a vault folder (relative path -> utf8 text), without .obsidian and OS litter. */
export function readNotes(root) {
	const out = new Map();
	(function walk(d) {
		for (const n of readdirSync(d)) {
			if (SKIP.has(n)) continue;
			const p = join(d, n);
			if (statSync(p).isDirectory()) walk(p);
			else out.set(relative(root, p), readFileSync(p, "utf8"));
		}
	})(root);
	return out;
}

/**
 * Plain fs: copy every original that differs, delete every note the originals do not have. Each note replaced or
 * deleted is kept first under `backup` (evidence: what was on disk). Returns what changed.
 */
export function restoreFiles(orig, vault, backup = `/tmp/yaos-restore-backups/${new Date().toISOString().replace(/[:.]/g, "-")}`) {
	const want = readNotes(orig);
	const have = readNotes(vault);
	const changed = [];
	const keep = (p) => {
		mkdirSync(dirname(join(backup, p)), { recursive: true });
		copyFileSync(join(vault, p), join(backup, p));
	};
	for (const [p, t] of want) {
		if (have.get(p) === t) continue;
		if (have.has(p)) keep(p);
		mkdirSync(dirname(join(vault, p)), { recursive: true });
		copyFileSync(join(orig, p), join(vault, p));
		changed.push(`restored ${p}`);
	}
	for (const p of have.keys()) {
		if (want.has(p)) continue;
		keep(p);
		rmSync(join(vault, p));
		changed.push(`deleted ${p}`);
	}
	if (changed.length) changed.push(`previous contents kept in ${backup}`);
	return changed;
}

/** Disk vs originals: the list of differences (empty when equal). */
export function diffNotes(orig, vault) {
	const want = readNotes(orig);
	const have = readNotes(vault);
	const bad = [];
	for (const [p, t] of want) if (have.get(p) !== t) bad.push(have.has(p) ? `changed ${p}` : `missing ${p}`);
	for (const p of have.keys()) if (!want.has(p)) bad.push(`extra ${p}`);
	return bad;
}

/** Polls the status bar until it shows "YAOS: synced" for `settleMs` in a row (and the disk equals the originals). */
export async function waitSynced(c, { orig, vault, settleMs = 3000, timeoutMs = 120_000 } = {}) {
	const deadline = Date.now() + timeoutMs;
	let since = 0;
	for (;;) {
		const status = await c.evaluate(`document.querySelector(".status-bar")?.innerText ?? ""`);
		const ok = /YAOS: synced/.test(status) && (!orig || diffNotes(orig, vault).length === 0);
		if (ok) {
			if (!since) since = Date.now();
			if (Date.now() - since >= settleMs) return status;
		} else since = 0;
		if (Date.now() > deadline) throw new Error(`not synced after ${timeoutMs} ms: ${JSON.stringify(status)} ${orig ? diffNotes(orig, vault).join(", ") : ""}`);
		await new Promise((r) => setTimeout(r, 250));
	}
}

if (import.meta.url === `file://${process.argv[1]}`) {
	const orig = arg("--orig");
	const vault = arg("--vault");
	if (!orig || !vault) {
		console.error("usage: restore.mjs --orig <dir> --vault <dir> [--title t] [--settle ms]");
		process.exit(2);
	}
	for (const line of restoreFiles(orig, vault)) console.log(line);
	const c = await connect({ title: arg("--title", "") });
	try {
		console.log(await waitSynced(c, { orig, vault, settleMs: Number(arg("--settle", 3000)) }));
		console.log("vault equals the originals; YAOS synced");
	} finally { c.close(); }
}
