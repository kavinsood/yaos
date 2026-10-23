// Experiment: type into a note, then within 2 s (before Obsidian's own debounced save) leave it, by clicking another
// note in the file explorer or by closing the tab with Cmd-W. Real input only. After each round the oracle (the
// originals plus every token typed, read with node fs) must hold:
//  - the typed token is on disk in the note it was typed into, and nowhere else;
//  - no note is emptied, none holds another note's text, no conflict copy or other new file appears;
//  - the editor shows the expected text of the note it is on.
// While typing, the binding must be live: within 1.5 s the YAOS mirror of the note (the replica text main last
// applied) holds the editor's text, token included (a dead binding never gets it). That check reads YAOS's state.
//
//   node e2e/obsidian/exp-dirty-switch.mjs --orig <dir of the known-good files> [--vault ~/Documents/garden]
//        [--rounds 40] [--seed 1] [--close 0.3] [--max-kb 100]
//   --close: share of rounds that leave with Cmd-W instead of a click; --max-kb: notes typed into are at most this big
//   (any note can be the one switched to).
import { homedir } from "node:os";
import { join } from "node:path";
import { obsidian, sleep } from "./ui.mjs";
import { readNotes, restoreFiles, waitSynced } from "./restore.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const ORIG = arg("--orig");
const VAULT = arg("--vault", join(homedir(), "Documents/garden"));
const ROUNDS = Number(arg("--rounds", 40));
const CLOSE = Number(arg("--close", 0.3));
const MAX_KB = Number(arg("--max-kb", 100));
let seed = Number(arg("--seed", 1));
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

const orig = readNotes(ORIG);
const expected = new Map(orig);
const o = await obsidian(arg("--title", "garden"));
for (const line of restoreFiles(ORIG, VAULT)) console.log(line);
console.log(await waitSynced(o.c, { orig: ORIG, vault: VAULT }));

const notes = [...orig.keys()].filter((p) => p.endsWith(".md"));
const typable = notes.filter((p) => Buffer.byteLength(orig.get(p)) <= MAX_KB * 1024);
const expandAll = () => o.ev(`(() => { const v = app.workspace.getLeavesOfType("file-explorer")[0].view; for (const it of Object.values(v.fileItems)) if (it.setCollapsed && it.collapsed) it.setCollapsed(false); })()`);
/** Setup: the explorer renders only rows in view (a virtual list); scroll the row of `path` in, as a person would. */
const reveal = (path) => o.ev(`(() => { const f = app.vault.getAbstractFileByPath(${JSON.stringify(path)}); if (f) app.workspace.getLeavesOfType("file-explorer")[0].view.revealInFolder(f); })()`);
/** The note in the most recent root leaf: its path, editor text, focus, dirty flag. */
const current = () => o.ev(`(() => {
	const v = app.workspace.getMostRecentLeaf()?.view;
	const ok = v?.getViewType?.() === "markdown" && v.editor;
	return { path: ok ? v.file?.path ?? null : null, editor: ok ? v.editor.getValue() : null, dirty: ok ? v.dirty === true : null, focused: !!document.activeElement?.closest?.(".cm-content") };
})()`);
/** YAOS's binding of the most recent leaf's view: its slot state, whether the view is bound, and the doc's mirror. */
const binding = () => o.ev(`(() => {
	const rt = app.plugins.plugins.yaos?.controller?.runtime;
	const view = app.workspace.getMostRecentLeaf()?.view;
	if (!rt || !view) return null;
	for (const s of rt.bindings.slots.values()) {
		if (s.view.view !== view) continue;
		const m = s.doc ? rt.bindings.mirrorText(s.doc.docId) : null;
		return { state: s.state, bound: s.view.isBound, mirror: m ? m.toString() : null, editor: view.editor.getValue() };
	}
	return { state: "no slot" };
})()`);

const problems = [];
const whose = (text) => { for (const [p, t] of orig) if (t === text) return p; return text === "" ? "<empty>" : "<no original>"; };
function checkDisk(round) {
	const disk = readNotes(VAULT);
	for (const [p, t] of expected) {
		const d = disk.get(p);
		if (d === t) continue;
		problems.push({ round, kind: d === undefined ? "missing" : d === "" ? "emptied" : "disk-wrong", path: p, diskIsOrigOf: d === undefined ? null : whose(d), diskLen: d?.length, wantLen: t.length });
	}
	for (const p of disk.keys()) if (!expected.has(p)) problems.push({ round, kind: p.includes("conflict") ? "conflict-copy" : "new-file", path: p });
}
async function openNote(path) {
	await expandAll();
	await reveal(path);
	await o.clickFile(path);
	for (let i = 0; i < 50; i++) {
		const s = await current();
		if (s.path === path && s.editor === expected.get(path)) return s;
		await sleep(100);
	}
	const s = await current();
	problems.push({ kind: "open-failed", path, view: s.path, editorIsOrigOf: s.editor === null ? null : whose(s.editor) });
	return s;
}

for (let round = 0; round < ROUNDS; round++) {
	let s = await current();
	if (!s.path || !typable.includes(s.path) || s.editor !== expected.get(s.path)) s = await openNote(pick(typable));
	const x = s.path;
	if (!x) continue;
	// Type at the end of the note, as a person does: Cmd+End, then letters and digits (no Enter: list continuation).
	const token = ` zq${round}x${Math.floor(rnd() * 1e6)}`;
	await o.press("End", o.MOD);
	await o.type(token);
	const typedAt = Date.now();
	expected.set(x, expected.get(x) + token);
	// The binding is live: the mirror takes the keystrokes (pushed, applied by the engine, confirmed back).
	let b = null;
	for (let i = 0; i < 15; i++) {
		b = await binding();
		if (b?.mirror === expected.get(x)) break;
		await sleep(100);
	}
	if (!b || b.state !== "bound" || b.bound !== true || b.mirror !== expected.get(x) || b.editor !== expected.get(x)) {
		problems.push({ round, kind: "binding-not-live", path: x, state: b?.state, bound: b?.bound, mirrorHasToken: b?.mirror?.endsWith(token) ?? null, editorHasToken: b?.editor?.endsWith(token) ?? null });
	}
	await sleep(Math.floor(rnd() * 400));
	const dirty = (await current()).dirty;
	const leave = rnd() < CLOSE ? "close" : "switch";
	let y = null;
	if (leave === "close") await o.press("w", o.MOD);
	else {
		y = pick(notes.filter((p) => p !== x));
		await expandAll();
		await reveal(y);
		await o.clickFile(y);
	}
	const sinceTyping = Date.now() - typedAt;
	// Settle: Obsidian's save, YAOS's sync.
	await sleep(2500);
	const after = await current();
	if (after.path && after.editor !== null && after.editor !== expected.get(after.path)) {
		problems.push({ round, kind: "editor-shows-wrong-text", view: after.path, editorIsOrigOf: whose(after.editor) });
	}
	if (leave === "switch" && after.path !== y) problems.push({ round, kind: "did-not-open", clicked: y, view: after.path });
	const before = problems.length;
	checkDisk(round);
	console.log(`${String(round).padStart(3)} typed into ${x}, ${leave}${y ? ` -> ${y}` : ""} ${sinceTyping} ms after typing (dirty: ${dirty})${problems.length > before ? `  !! ${JSON.stringify(problems.slice(before))}` : ""}`);
	if (problems.length > before) break; // the vault no longer matches: later rounds would only repeat it
}
await sleep(2000);
await waitSynced(o.c, { settleMs: 2000 }).catch((e) => problems.push({ kind: "not-synced", e: String(e) }));
checkDisk("end");
console.log(JSON.stringify({ rounds: ROUNDS, problems }, null, 1));
o.close();
process.exit(problems.length ? 1 : 0);
