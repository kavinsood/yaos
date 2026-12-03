import {snapshotHarness} from "./source-snapshot.mjs";
// Experiment: type into a note, then within 2 s (before Obsidian's own debounced save) leave it, by clicking another
// note in the file explorer or by closing the tab with Cmd-W. Real input only. After each round the oracle (the
// originals plus every token typed, read with node fs) must hold:
//  - the typed token is on disk in the note it was typed into, and nowhere else;
//  - no note is emptied, none holds another note's text, no conflict copy or other new file appears;
//  - the editor shows the expected text of the note it is on.
// While typing, the binding must be live: within 1.5 s the YAOS mirror of the note (the replica text main last
// applied) holds the editor's text, token included (a dead binding never gets it). That check reads YAOS's state.
//
//   node e2e/obsidian/exp-dirty-switch.mjs --orig <dir of the known-good files> (--device <bench device> | --vault <dir>
//        [--title garden]) [--rounds 40] [--seed 1] [--close 0.3] [--max-kb 100] [--peer <device>] [--out <dir>]
//   --close: share of rounds that leave with Cmd-W instead of a click; --max-kb: notes typed into are at most this big
//   (any note can be the one switched to); --peer: a paired device that must end up with the same notes; --out:
//   result.json, and on a failure the evidence (evidence.mjs).
import { readFileSync } from "node:fs";
import { obsidian, sleep } from "./ui.mjs";
import { device } from "./bench.mjs";
import { readNotes, restoreFiles, waitSynced } from "./restore.mjs";
import { saveRun, target } from "./evidence.mjs";
import { checkTrace } from "./trace-check.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const ORIG = arg("--orig");
const T = target(arg);
const VAULT = T.vault;
const PEER = arg("--peer", null);
const OUT = arg("--out", null);
if (OUT) snapshotHarness(OUT);
const SEED = Number(arg("--seed", 1));
const ROUNDS = Number(arg("--rounds", 40));
const CLOSE = Number(arg("--close", 0.3));
const MAX_KB = Number(arg("--max-kb", 100));
let seed = SEED;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];

const orig = readNotes(ORIG);
const expected = new Map(orig);
const o = await obsidian(T.title);
// Setup: close every note first. An editor left dirty by an earlier run would save its typed text over the restore.
await o.closeNotes();
await sleep(3000);
for (const line of restoreFiles(ORIG, VAULT)) console.log(line);
console.log(await waitSynced(o.c, { orig: ORIG, vault: VAULT }));

const notes = [...orig.keys()].filter((p) => p.endsWith(".md"));
const typable = notes.filter((p) => Buffer.byteLength(orig.get(p)) <= MAX_KB * 1024);
const expandAll = () => o.ev(`(() => { const v = app.workspace.getLeavesOfType("file-explorer")[0].view; for (const it of Object.values(v.fileItems)) if (it.setCollapsed && it.collapsed) it.setCollapsed(false); })()`);
/** Setup: the explorer renders only some rows (a virtual list); re-open the folders above `path` until its row renders. */
const reveal = (path) => o.ev(`(async () => {
	const p = ${JSON.stringify(path)};
	const v = app.workspace.getLeavesOfType("file-explorer")[0].view;
	const row = () => document.querySelector(\`.nav-file-title[data-path="\${CSS.escape(p)}"], .nav-folder-title[data-path="\${CSS.escape(p)}"]\`);
	const parts = p.split("/");
	for (let i = 1; i < parts.length && !row(); i++) {
		const it = v.fileItems[parts.slice(0, i).join("/")];
		if (!it?.setCollapsed) continue;
		if (!it.collapsed) await it.setCollapsed(true, false);
		await it.setCollapsed(false, false);
	}
	await new Promise((r) => requestAnimationFrame(() => r()));
	return !!row();
})()`);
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
/** The explorer row that opens `path`: its own, or for a folder note (folder-notes hides it) its folder's. */
function rowOf(path) {
	const parts = path.split("/");
	const folder = parts.slice(0, -1).join("/");
	return parts.length > 1 && parts[parts.length - 1] === `${parts[parts.length - 2]}.md` ? folder : path;
}
async function clickNote(path) {
	await expandAll();
	await reveal(rowOf(path));
	await o.clickFile(rowOf(path));
}
async function openNote(path) {
	await clickNote(path);
	for (let i = 0; i < 50; i++) {
		const s = await current();
		if (s.path === path && s.editor === expected.get(path)) return s;
		await sleep(100);
	}
	const s = await current();
	problems.push({ kind: "open-failed", path, view: s.path, editorIsOrigOf: s.editor === null ? null : whose(s.editor) });
	return s;
}

// Setup: the tracer (its trace is part of a failure's evidence), installed once a note is open (it takes the
// prototypes from an open view).
const tracerSrc = readFileSync(new URL("./tracer.js", import.meta.url), "utf8");
let traced = false;
let traceSince = 0;
const actions = [];
for (let round = 0; round < ROUNDS; round++) {
	let s = await current();
	if (!s.path || !typable.includes(s.path) || s.editor !== expected.get(s.path)) s = await openNote(pick(typable));
	const x = s.path;
	if (!x) continue;
	if (!traced) {
		traced = (await o.ev(tracerSrc)) !== "no markdown view open: open a note first";
		// The tracer outlives a run (one page): this run's events are the ones from here on.
		if (traced) traceSince = await o.ev("Math.round(performance.now() - window.__yt.t0)");
	}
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
		await clickNote(y);
	}
	const sinceTyping = Date.now() - typedAt;
	actions.push({ round, typedInto: x, token, leave, to: y, sinceTypingMs: sinceTyping });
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
if (PEER) {
	// The paired device: once the network settles it holds the same notes.
	const pv = device(PEER).vault;
	const differs = () => { const d = readNotes(pv); return [...expected].filter(([p, t]) => d.get(p) !== t).map(([p]) => p).concat([...d.keys()].filter((p) => !expected.has(p))); };
	let diff = differs();
	for (let k = 0; k < 120 && diff.length; k++) { await sleep(500); diff = differs(); }
	if (diff.length) problems.push({ kind: "peer-diverged", peer: PEER, diff });
}
const events = await o.ev(`JSON.stringify((window.__yt?.events ?? []).filter((e) => e.t >= ${traceSince}))`).then(JSON.parse).catch(() => null);
// Load gaps exercised (the attach check needs the expected text at each attach, which typing changes: not run here).
const t = events ? checkTrace(events, () => undefined) : null;
const result = { seed: SEED, rounds: ROUNDS, traced, trace: t && { loads: t.loads, loadsWithAnEventInTheGap: t.gaps, openDocsInTheGap: t.gapOpens, attaches: t.attaches }, problems };
console.log(JSON.stringify(result, null, 1));
await saveRun(OUT, { o, result, actions, events, expected, orig, vault: VAULT });
o.close();
process.exit(problems.length ? 1 : 0);
