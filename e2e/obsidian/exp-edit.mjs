import {snapshotHarness} from "./source-snapshot.mjs";
// Experiment: a person actively edits on one device while a second device syncs. Real key events at human speed
// (seeded delays), real clicks, the Node fs oracle. The oracle knows every character typed, so each note's text may
// only ever be  head[0..i] + original + tail[0..j]  (what was typed at its start and at its end, prefixes of it).
// Checked all the time (every ~0.5 s) on both devices, in the editors and on disk (node fs):
//  - every open editor and every note on disk is such a state (never another note's text, never empty, never a
//    state with a character that was not typed yet);
//  - the set of files in both vaults is the original set (a "(conflict ...)" copy or any new file is a violation);
//  - YAOS reports no conflict copy, no brake, and no warn/error notice.
// A mismatch must persist over three reads (0.15 s apart) to count (a non-atomic fs write is seen mid-way).
// At the end the network settles: both disks (and every open editor) hold exactly the expected text.
//
//   node e2e/obsidian/exp-edit.mjs --scenario <name> --orig <dir> [--a ea --b eb] [--seed 1] [--secs 60] [--out dir]
//        [--note <path>] [--list]
// Scenarios: see SCENARIOS below. The plan (notes, text, delays) is a function of the seed: the same arguments replay it.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { device, drive } from "./bench.mjs";
import { readNotes, restoreFiles } from "./restore.mjs";
import { diskDiff } from "./evidence.mjs";
import { saveIndexedDB } from "./indexeddb.mjs";
import { sleep } from "./ui.mjs";
import { writeExpectedText } from "./stopped-oracle.mjs";
import { firstSaveWindows } from "./first-save-trace.mjs";
import { nativeSaveReadWindow } from "./save-read-native-window.mjs";
import { nativeFirstSaveBurst, createFirstSaveOracleGate, assertNativeFirstSaveConfig } from "./first-save-burst.mjs";

const arg = (n, d) => { const i = process.argv.indexOf(n); return i >= 0 ? process.argv[i + 1] : d; };
const SCENARIO = arg("--scenario");
const NATIVE_SAVE_READ = process.argv.includes("--native-save-read");
if (NATIVE_SAVE_READ && SCENARIO !== "concurrent") throw new Error("native save-read is legal only for concurrent");
let nativeSaveReadHosts;
const ORIG = arg("--orig");
const NAME_A = arg("--a", "ea");
const NAME_B = arg("--b", "eb");
const SEED = Number(arg("--seed", 1));
const SECS = Number(arg("--secs", 60));
const OUT = arg("--out", null);
if (NATIVE_SAVE_READ && (!OUT || SECS !== 60)) throw new Error("native save-read requires the60-second case and durable output");
if (OUT) snapshotHarness(OUT);
const NOTE = arg("--note", null);
const nativeFirstSaveEnabled = process.argv.includes("--native-first-save-burst");
if (nativeFirstSaveEnabled) assertNativeFirstSaveConfig(SCENARIO, [device(NAME_A).asar, device(NAME_B).asar]);
const firstSaveOracle = createFirstSaveOracleGate();
let seed = SEED;
const rnd = () => ((seed = (seed * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
const pick = (xs) => xs[Math.floor(rnd() * xs.length)];
const t0 = Date.now();
const now = () => Date.now() - t0;

const orig = readNotes(ORIG);
const manifest = JSON.parse(readFileSync(`${ORIG.replace(/\/+$/, "")}.json`, "utf8"));
const folderNotes = new Set(manifest.folderNotes);
const small = (p) => p.endsWith(".md") && orig.get(p).length >= 1500 && orig.get(p).length <= 20000;
const plain = [...orig.keys()].filter((p) => small(p) && !folderNotes.has(p));
const folderOnes = [...orig.keys()].filter((p) => small(p) && folderNotes.has(p));
const hub = manifest.hub;

// ---- the model ----
const model = new Map(); // path -> { head, tail }
const typed = (p) => { if (!model.has(p)) model.set(p, { head: "", tail: "" }); return model.get(p); };
const finalText = (p) => { const m = model.get(p); return m ? m.head + orig.get(p) + m.tail : orig.get(p); };
/** Is `text` head[0..i] + orig + tail[0..j] for some i, j? */
function allowed(p, text) {
	const o = orig.get(p);
	if (o === undefined) return false;
	const m = model.get(p) ?? { head: "", tail: "" };
	for (const k of new Set([text.indexOf(o), text.lastIndexOf(o)])) {
		if (k < 0) continue;
		if (m.head.startsWith(text.slice(0, k)) && m.tail.startsWith(text.slice(k + o.length))) return true;
	}
	return false;
}
const whose = (text) => { for (const [p, t] of orig) if (t === text) return p; return text === "" ? "<empty>" : "<no original>"; };

// ---- the devices ----
const problems = [];
const actions = [];
const act = (a) => actions.push({ t: now(), ...a });
const samples = []; // status and focus samples, for the timeline
const tracerSrc = readFileSync(new URL("./tracer.js", import.meta.url), "utf8");

// The two writers share one X11 keyboard focus. Serialize each focus + input operation, while their human
// think times and the actual sync remain concurrent. A CDP key sent to a background page is not focus proof.
let inputTail = Promise.resolve();
async function input(d, fn) {
	const previous = inputTail;
	let release;
	inputTail = new Promise((resolve) => { release = resolve; });
	await previous;
	try {
		const nativeFocus = "document.hasFocus() && window.electron.remote.getCurrentWindow().isFocused()";
		const hadFocus = await d.ev(nativeFocus);
		await d.o.c.send("Page.bringToFront");
		const deadline = Date.now() + 5000;
		while (!(await d.ev(nativeFocus))) {
			if (Date.now() >= deadline) throw new Error(`${d.name}: window manager did not focus the input window`);
			await sleep(20);
		}
		notes.nativeInputActions++;
		if (!hadFocus) notes.nativeFocusSwitches++;
		return await fn();
	} finally { release(); }
}

class Dev {
	constructor(name, o) { this.name = name; this.o = o; this.vault = device(name).vault; this.tracer = false; this.fn = name === NAME_A; }
	ev(js) { return this.o.ev(js); }
	/** Folder-notes (on a device that has it) hides the folder note: its folder's row opens it. */
	rowOf(path) {
		const parts = path.split("/");
		return this.fn && folderNotes.has(path) ? parts.slice(0, -1).join("/") : path;
	}
	async expandAll() { await this.ev(`(() => { const v = app.workspace.getLeavesOfType("file-explorer")[0].view; for (const it of Object.values(v.fileItems)) if (it.setCollapsed && it.collapsed) it.setCollapsed(false); })()`); }
	async reveal(path) {
		await this.ev(`(async () => {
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
		})()`);
	}
	/** The explorer is a virtual list: a person scrolls (mouse wheel over it) until the row is there. */
	async scrollTo(path) {
		const sel = `.nav-file-title[data-path=${JSON.stringify(path)}], .nav-folder-title[data-path=${JSON.stringify(path)}]`;
		const has = () => this.ev(`(() => {
			const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false;
			const r = e.getBoundingClientRect(), c = document.querySelector(".nav-files-container").getBoundingClientRect();
			const x = r.left + r.width / 2, y = r.top + r.height / 2;
			return r.width > 0 && r.height > 0 && x > Math.max(0, c.left) && x < Math.min(innerWidth, c.right) && y > Math.max(0, c.top) && y < Math.min(innerHeight, c.bottom);
		})()`);
		const box = await this.ev(`(() => { const r = document.querySelector(".nav-files-container").getBoundingClientRect(); return { x: (Math.max(0, r.left) + Math.min(innerWidth, r.right)) / 2, y: (Math.max(0, r.top) + Math.min(innerHeight, r.bottom)) / 2 }; })()`);
		await this.o.c.send("Input.dispatchMouseEvent", { type: "mouseMoved", ...box });
		for (const dir of [1, -1]) {
			for (let i = 0; i < 40 && !(await has()); i++) {
				await this.o.c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: box.x, y: box.y, deltaX: 0, deltaY: dir * 250 });
				await sleep(60);
			}
			if (await has()) return;
		}
	}
	async current() {
		return this.ev(`(() => {
			const v = app.workspace.getMostRecentLeaf()?.view;
			const ok = v?.getViewType?.() === "markdown" && v.editor;
			return { path: ok ? v.file?.path ?? null : null, editor: ok ? v.editor.getValue() : null, focused: !!document.activeElement?.closest?.(".cm-content"), mode: ok ? v.getMode?.() : null };
		})()`);
	}
	/** A click on the note's explorer row. Returns when the editor shows the note's text, or reports did-not-open. */
	async click(path) {
		return input(this, async () => {
			await this.expandAll();
			await this.reveal(this.rowOf(path));
			await this.scrollTo(this.rowOf(path));
			await this.o.clickFile(this.rowOf(path));
		});
	}
	async open(path) {
		act({ dev: this.name, a: "click", path });
		await this.click(path);
		for (let i = 0; i < 50; i++) {
			const s = await this.current();
			if (s.path === path && s.editor !== null && allowed(path, s.editor)) { await this.ensureTracer(); return s; }
			await sleep(100);
		}
		const s = await this.current();
		if (s.path === path) problem({ kind: "editor-wrong-text", dev: this.name, path, editorIsOrigOf: whose(s.editor), len: s.editor?.length });
		else { act({ dev: this.name, a: "did-not-open", path, view: s.path }); notes.didNotOpen++; throw new Error(`native click did not open ${path}; no retry`); }
		return s;
	}
	async ensureTracer() {
		if (OUT && !this.traceBindingInstalled) {
			this.traceFile = join(OUT, `trace-live-${this.name}.ndjson`);
			await this.o.c.send("Runtime.enable");
			await this.o.c.send("Runtime.addBinding", { name: "__yaosTrace" });
			this.o.c.on((m) => {
				if (m.method === "Runtime.bindingCalled" && m.params.name === "__yaosTrace") appendFileSync(this.traceFile, m.params.payload + "\n");
			});
			this.traceBindingInstalled = true;
		}
		const r = await this.ev(tracerSrc);
		this.tracer = r !== "no markdown view open: open a note first";
	}
	async focusEditor() {
		return input(this, () => this.focusEditorNow());
	}
	async focusEditorNow() {
		const s = await this.current();
		if (!s.focused) {
			// A person clicks into the text.
			await this.o.click(".workspace-leaf.mod-active .cm-content");
		}
	}
	async key(name, mods = 0) { await input(this, () => this.o.press(name, mods)); }
	async palette(name) { await input(this, () => this.o.palette(name)); }
	/** Types one character for real (a key event) at the document's start or end; the model takes it first. */
	async typeChar(path, where, ch) {
		return input(this, async () => {
			await this.focusEditorNow();
			typed(path)[where === "start" ? "head" : "tail"] += ch;
			await this.o.type(ch);
		});
	}
	async status() { return this.ev(`JSON.stringify(app.plugins.plugins.yaos?.controller?.status?.() ?? null)`).then((s) => (s ? JSON.parse(s) : null)); }
	diskNotes() { return readNotes(this.vault); }
}

const notes = { didNotOpen: 0, typedChars: 0, nativeInputActions: 0, nativeFocusSwitches: 0, samples: 0, checks: 0, maxLagMs: {}, pauseCrossings: 0 };
let failed = false;
function problem(p) { if (!problems.some((q) => q.kind === p.kind && q.path === p.path && q.dev === p.dev)) { problems.push({ t: now(), ...p }); failed = true; console.log(`  !! ${JSON.stringify(p)}`); } }

// ---- the monitor ----
let A, B, devs;
const seenNotices = new Set();
const baseCopies = new Map(); // device -> conflictCopiesToday before the scenario (the count is per day)
async function checkDisk(d) {
	const disk = d.diskNotes();
	const bad = [];
	for (const [p] of orig) {
		const t = disk.get(p);
		if (t === undefined) bad.push({ kind: "missing", path: p });
		else if (!allowed(p, t)) bad.push({ kind: t === "" ? "emptied" : "disk-wrong", path: p, diskIsOrigOf: whose(t), diskLen: t.length });
	}
	for (const p of disk.keys()) if (!orig.has(p)) bad.push({ kind: p.includes("conflict") ? "conflict-copy" : "new-file", path: p });
	return bad;
}
async function sampleOnce() {
	notes.samples++;
	for (const d of devs) {
		const bad = await checkDisk(d);
		for (const b of bad) {
			// Persistent over three reads, 0.15 s apart (a non-atomic write is visible mid-way).
			let still = true;
			for (let i = 0; i < 3 && still; i++) {
				await sleep(150);
				const t = d.diskNotes().get(b.path);
				still = b.kind === "conflict-copy" || b.kind === "new-file" ? t !== undefined : t === undefined ? b.kind === "missing" : !allowed(b.path, t);
			}
			if (still) problem({ dev: d.name, ...b });
		}
		const eds = await d.ev(`(() => { const out = []; app.workspace.iterateAllLeaves((l) => { const v = l.view; if (v?.getViewType?.() === "markdown" && v.editor && v.file) out.push({ path: v.file.path, text: v.editor.getValue() }); }); return out; })()`);
		for (const e of eds) {
			if (allowed(e.path, e.text)) continue;
			await sleep(150);
			const again = (await d.ev(`(() => { const out = []; app.workspace.iterateAllLeaves((l) => { const v = l.view; if (v?.getViewType?.() === "markdown" && v.editor && v.file) out.push({ path: v.file.path, text: v.editor.getValue() }); }); return out; })()`)).find((x) => x.path === e.path);
			if (again && !allowed(again.path, again.text)) problem({ dev: d.name, kind: "editor-wrong-text", path: e.path, editorIsOrigOf: whose(again.text), len: again.text.length });
		}
		const st = await d.status();
		if (st) {
			if (st.counts.conflictCopiesToday > (baseCopies.get(d.name) ?? 0)) problem({ dev: d.name, kind: "conflict-copy-counted", n: st.counts.conflictCopiesToday - (baseCopies.get(d.name) ?? 0) });
			if (st.brake) problem({ dev: d.name, kind: "brake", brake: st.brake });
			for (const n of st.notices) {
				const key = `${d.name}:${n.code}:${n.atMs}`;
				if (seenNotices.has(key)) continue;
				seenNotices.add(key);
				act({ dev: d.name, a: "notice", code: n.code, level: n.level });
				if (n.level !== "info") problem({ dev: d.name, kind: "notice", code: n.code, level: n.level });
			}
			samples.push({ t: now(), dev: d.name, phase: st.phase, pending: st.counts.pendingDiskOps, outbox: st.counts.outboxFrames, vaultSeq: st.vaultSeq });
		}
	}
	notes.checks++;
}
let stopMonitor = false;
const monitor = async () => { while (!stopMonitor) { try { await (nativeFirstSaveEnabled ? firstSaveOracle(sampleOnce) : sampleOnce()); } catch (e) { console.log(`monitor: ${e}`); } await sleep(300); } };

// ---- typing ----
const WORDS = "model data agent tool memory window loss batch paper idea draft system design sync engine relay vault note editor buffer replica merge token stream queue worker state plan review result failure retry budget latency cache index search query layer head prompt sample policy value task skill harness dataset week goal habit reading list summary question answer insight approach version".split(" ");
let session = 0;
function sentence(n) {
	const ws = Array.from({ length: n }, () => pick(WORDS));
	return `${ws.join(" ")}. `;
}
/** Types for `ms` of wall time (or `chars`), at a human pace; returns the number of characters typed. */
async function typeFor(d, path, where, { ms, chars = Infinity, pauses = false, onChar }) {
	const tag = `Zq${++session}w `;
	let text = tag;
	const end = Date.now() + ms;
	let n = 0;
	let lastKeyAt = 0;
	act({ dev: d.name, a: "type-start", path, where, ms, pauses, tag: tag.trim() });
	const pauseLog = [];
	while (Date.now() < end && n < chars && !failed) {
		if (text.length === 0) text = sentence(4 + Math.floor(rnd() * 8));
		const ch = text[0];
		text = text.slice(1);
		const gap = Date.now() - lastKeyAt;
		await d.typeChar(path, where, ch);
		notes.typedChars++;
		n++;
		if (onChar) await onChar(n, ch);
		// The typing must land: every 15 characters the typing device's editor is on that note and holds what was typed
		// at the position (the last two characters may still be on their way).
		if (n % 15 === 0) {
			const m = typed(path);
			const c = await d.current();
			const mine = where === "start" ? m.head : m.tail;
			const want = mine.slice(0, -2);
			const ok = c.path === path && c.editor !== null && (where === "start" ? c.editor.startsWith(want) : (c.editor.endsWith(want) || c.editor.endsWith(mine)));
			if (!ok) {
				await sleep(400);
				const c2 = await d.current();
				if (!(c2.path === path && c2.editor !== null && (where === "start" ? c2.editor.startsWith(want) : (c2.editor.endsWith(want) || c2.editor.endsWith(mine))))) problem({ dev: d.name, kind: "typed-text-not-in-editor", path, view: c2.path, typedChars: mine.length, editorLen: c2.editor?.length ?? null, focused: c2.focused });
			}
		}
		lastKeyAt = Date.now();
		// Human pace: ~6 chars/s with jitter; sometimes a short think; with `pauses`, longer ones that cross the 2 s
		// debounces (Obsidian's save, YAOS's).
		let delay = 80 + rnd() * 160;
		if (rnd() < 0.04) delay += 400 + rnd() * 800;
		if (pauses && rnd() < 0.05) { delay = 1500 + rnd() * 5000; pauseLog.push(Math.round(delay)); }
		await sleep(delay);
	}
	if (pauseLog.length) { notes.pauseCrossings += pauseLog.filter((x) => x > 2000).length; act({ dev: d.name, a: "pauses", ms: pauseLog }); }
	act({ dev: d.name, a: "type-end", path, chars: n });
	return n;
}
/** Waits until `pred()` or the timeout; polls. */
async function until(pred, timeoutMs, stepMs = 200) {
	const end = Date.now() + timeoutMs;
	while (Date.now() < end && !failed) { if (await pred()) return true; await sleep(stepMs); }
	return await pred();
}

async function startTyping(d, path, where) {
	await d.focusEditor();
	await d.key(where === "start" ? "Home" : "End", d.o.MOD);
}

// ---- scenarios ----
const SCENARIOS = {
	// 1. one writer, the other idle (no note open) / editing another note / only reading the same note
	"solo-idle": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await input(B, () => B.o.closeNotes());
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000 });
	},
	"solo-other": async () => {
		const x = NOTE ?? pick(plain);
		const y = pick(plain.filter((p) => p !== x));
		await A.open(x); await B.open(y);
		await startTyping(A, x, "end");
		const bt = (async () => { await startTyping(B, y, "end"); await typeFor(B, y, "end", { ms: SECS * 1000 }); })();
		await typeFor(A, x, "end", { ms: SECS * 1000 });
		await bt;
	},
	"solo-open": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000 });
	},
	// 2. pauses that cross the save debounce
	"pauses": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000, pauses: true });
	},
	// 2. type, switch note, switch back
	"switchback": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		const end = Date.now() + SECS * 1000;
		while (Date.now() < end && !failed) {
			await startTyping(A, x, "end");
			await typeFor(A, x, "end", { ms: 3000 + rnd() * 6000, chars: 20 + Math.floor(rnd() * 40) });
			await sleep(rnd() * 900);
			const y = pick(plain.filter((p) => p !== x));
			await A.open(y);
			await sleep(300 + rnd() * 2500);
			await A.open(x);
			await sleep(rnd() * 600);
		}
	},
	// 2. typing right after a sync cycle lands (the peer's disk shows the last burst): type again within 0-250 ms
	"postsync": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		const end = Date.now() + SECS * 1000;
		await startTyping(A, x, "end");
		while (Date.now() < end && !failed) {
			await typeFor(A, x, "end", { ms: 10_000, chars: 8 + Math.floor(rnd() * 10) });
			const want = finalText(x);
			const landed = await until(() => B.diskNotes().get(x) === want, 20_000, 40);
			if (!landed) problem({ kind: "burst-never-landed", path: x });
			notes.landings = (notes.landings ?? 0) + 1;
			await sleep(rnd() * 250);
		}
	},
	// 3. folder notes versus plain notes (same typing; --note picks which)
	"folder": async () => {
		const x = NOTE ?? pick(folderOnes);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000, pauses: true });
	},
	// 4. the big note: type at its end, scroll in it, leave and come back
	"big": async () => {
		const x = NOTE ?? hub;
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000 / 2, pauses: true });
		await A.key("Home", A.o.MOD);
		await sleep(500);
		await input(A, async () => {
			const p = await A.ev(`(() => { const s = document.querySelector(".workspace-leaf.mod-active .cm-scroller"); const b = s.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2, deltaY: s.scrollHeight / 2 }; })()`);
			await A.o.c.send("Input.dispatchMouseEvent", { type: "mouseWheel", ...p, deltaX: 0 });
		});
		await sleep(500);
		const y = pick(plain);
		await A.open(y); await sleep(1500); await A.open(x);
		await startTyping(A, x, "end");
		await typeFor(A, x, "end", { ms: SECS * 1000 / 2 });
	},
	// 5. both devices type into one note at once: A at its end, B at its start. Both edits must survive.
	"concurrent": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end"); await startTyping(B, x, "start");
		if (NATIVE_SAVE_READ) {
			const end = Date.now() + SECS * 1000;
			if (!OUT) throw new Error('native save-read scheduling requires durable output');
			await nativeSaveReadWindow({a:A,b:B,path:x,out:OUT,hosts:nativeSaveReadHosts,receipt:r=>act({a:'native-save-read-window',...r}),typed:async(d,path,where,ch)=>{act({a:'native-save-read-key',dev:d.name,path,where,ch});await d.typeChar(path,where,ch);notes.typedChars++;}});
			notes.nativeSaveReadWindows = 1;
			const remaining = end - Date.now();
			if (remaining <= 0) throw new Error('native save-read window exhausted existing finite duration');
			const bt = typeFor(B, x, "start", { ms: remaining });
			await typeFor(A, x, "end", { ms: remaining });
			await bt;
		} else {
			const bt = typeFor(B, x, "start", { ms: SECS * 1000 });
			await typeFor(A, x, "end", { ms: SECS * 1000 });
			await bt;
		}
	},
	// Minimized concurrent-s1: native focus changes save B's first unconfirmed character after its first push.
	"first-save": async () => {
		const choices = NOTE ? [NOTE] : [...plain];
		notes.firstSaveAttempts = 0;
		for (let attempt = 0; attempt < 12 && choices.length && !failed; attempt++) {
			const x = choices.splice(Math.floor(rnd() * choices.length), 1)[0];
			notes.firstSaveAttempts++;
			await A.open(x); await B.open(x);
			await startTyping(A, x, "end"); await startTyping(B, x, "start");
			const bTag = `Zq${(++session).toString(36)}w `, aTag = `Zq${(++session).toString(36)}w `;
			act({ dev: B.name, a: "type-start", path: x, where: "start", tag: bTag.trim() });
			act({ dev: A.name, a: "type-start", path: x, where: "end", tag: aTag.trim() });
			const key = async (d, where, ch) => { await d.typeChar(x, where, ch); notes.typedChars++; };
			const begin = now();
			if (nativeFirstSaveEnabled) {
				const proof = await firstSaveOracle(() => input(B, async () => {
					await B.focusEditorNow();
					const current = await B.current();
					if (current.path !== x || !current.focused) throw new Error("native first-save editor precondition failed");
					return nativeFirstSaveBurst({ c: B.o.c, ev: js => B.ev(js), path: x, chars: bTag.slice(0, 2), mod: B.o.MOD,
						onCharacter: ch => { typed(x).head += ch; notes.typedChars++; } });
				}), sampleOnce);
				act({ a: "first-save-native-save-burst", ...proof });
				// The second B character precedes A's next blur, so it cannot be hidden
				// behind a later save mark. All native key outcomes settled before A focus.
				if (!failed) await key(A, "end", aTag[0]);
			} else {
				await key(B, "start", bTag[0]);
				await key(A, "end", aTag[0]); // native blur saves B's first character
				await key(B, "start", bTag[1]); // continue before another blur can repair the missing initial mark
			}
			act({ a: "first-save-continued", path: x, elapsedMs: now() - begin });
			// Keep B in front while its dirty text settles; every attempt remains under the full oracle.
			await until(() => devs.every(d => d.diskNotes().get(x) === finalText(x)), 5000, 50);
			let aChars = nativeFirstSaveEnabled && failed ? 0 : 1;
			if (!failed) for (const ch of aTag.slice(1) + "a") { await key(A, "end", ch); aChars++; await sleep(100); }
			act({ dev: A.name, a: "type-end", path: x, chars: aChars });
			act({ dev: B.name, a: "type-end", path: x, chars: 2 });
			const hits = devs.flatMap(d => d.traceFile && existsSync(d.traceFile) ? firstSaveWindows(readFileSync(d.traceFile, "utf8").trim().split("\n").filter(Boolean).map(JSON.parse)) : []);
			notes.firstSaveWindows = hits.length;
			if (failed || hits.length) break;
		}
		if (!failed && !notes.firstSaveWindows) problem({ kind: "first-save-window-not-exercised", attempts: notes.firstSaveAttempts });
	},
	// 5b. B types in the editor; A's note is closed and a program edits its file (a whole line at its top, at once)
	"concurrent-ext": async () => {
		const x = NOTE ?? pick(plain);
		await input(A, () => A.o.closeNotes());
		await B.open(x);
		await startTyping(B, x, "end");
		const bt = typeFor(B, x, "end", { ms: SECS * 1000 });
		await sleep(SECS * 300);
		const line = `EXTERNAL EDIT ${SEED}\n`;
		typed(x).head += line;
		act({ dev: A.name, a: "external-write", path: x });
		// A's disk may already hold part of what B typed (it syncs in): the program edits the file as it is now.
		writeFileSync(join(A.vault, x), line + readFileSync(join(A.vault, x), "utf8"));
		await bt;
	},
	// 5c. B goes offline (Pause sync, as a person does), both devices type into the same note (A at its end, B at its
	// start), B resumes: the merge keeps both.
	"offline": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end"); await startTyping(B, x, "start");
		act({ dev: B.name, a: "pause-sync" });
		await B.palette("YAOS: Pause sync");
		await sleep(1500);
		await B.focusEditor(); await startTyping(B, x, "start");
		const bt = typeFor(B, x, "start", { ms: SECS * 500 });
		await typeFor(A, x, "end", { ms: SECS * 500 });
		await bt;
		act({ dev: B.name, a: "resume-sync" });
		await B.palette("YAOS: Resume sync");
	},
	// 5d. B offline with the note closed; a program edits B's file (a line at its top) while A types at its end; B resumes.
	"offline-closed": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x);
		await input(B, () => B.o.closeNotes());
		await B.palette("YAOS: Pause sync");
		await sleep(1500);
		await startTyping(A, x, "end");
		const line = `EXTERNAL EDIT ${SEED}\n`;
		const at = typeFor(A, x, "end", { ms: SECS * 1000 });
		await sleep(SECS * 300);
		typed(x).head += line;
		act({ dev: B.name, a: "external-write", path: x });
		writeFileSync(join(B.vault, x), line + readFileSync(join(B.vault, x), "utf8"));
		await at;
		act({ dev: B.name, a: "resume-sync" });
		await B.palette("YAOS: Resume sync");
	},
	// 6. reading mode, source mode, two panes
	"views": async () => {
		const x = NOTE ?? pick(plain);
		await A.open(x); await B.open(x);
		await startTyping(A, x, "end");
		const end = Date.now() + SECS * 1000;
		let round = 0;
		while (Date.now() < end && !failed) {
			round++;
			await typeFor(A, x, "end", { ms: 4000, chars: 25 });
			if (round % 3 === 1) {
				// Reading mode and back (Cmd/Ctrl+E).
				act({ dev: A.name, a: "toggle-reading" });
				await A.key("e", A.o.MOD); await sleep(1200); await A.key("e", A.o.MOD); await sleep(600);
			} else if (round % 3 === 2) {
				// Split the pane: the same note in two panes; type in the new one, then close it.
				act({ dev: A.name, a: "split" });
				await A.palette("Split right"); await sleep(1500);
				await startTyping(A, x, "end");
				await typeFor(A, x, "end", { ms: 3000, chars: 20 });
				await A.key("w", A.o.MOD); await sleep(1000);
			} else {
				// Source mode (palette: "Toggle Live Preview/Source mode") and back.
				act({ dev: A.name, a: "toggle-source" });
				await A.palette("Toggle Live Preview/Source mode"); await sleep(1200);
				await A.palette("Toggle Live Preview/Source mode"); await sleep(600);
			}
			await A.focusEditor();
			await startTyping(A, x, "end");
		}
	},
};

if (arg("--list", null) !== null || !SCENARIO || !SCENARIOS[SCENARIO]) { console.log(`scenarios: ${Object.keys(SCENARIOS).join(" ")}`); process.exit(SCENARIO ? 2 : 0); }

// ---- run ----
async function runNativeEditing() {
const opened = []; let mon;
try {
if (NATIVE_SAVE_READ) for (const name of [NAME_A,NAME_B]) {
 if (device(name).asar !== "1.15.0") throw new Error(`${name}: native save-read requires configured Obsidian1.15.0`);
}
const aConnection = await drive(NAME_A); opened.push(aConnection);
A = new Dev(NAME_A, aConnection);
const bConnection = await drive(NAME_B); opened.push(bConnection);
B = new Dev(NAME_B, bConnection);
devs = [A, B];
if (nativeFirstSaveEnabled) assertNativeFirstSaveConfig(SCENARIO, await Promise.all(devs.map(d => d.ev(`document.title.match(/Obsidian v?([0-9.]+)/)?.[1] ?? null`))));
if (NATIVE_SAVE_READ) {
 const hosts=[];
 for (const d of devs) {
  const configured=device(d.name).asar;
  const live=await d.ev("document.title.match(/Obsidian v?([0-9.]+)/)?.[1] ?? null");
  if (configured !== "1.15.0" || live !== "1.15.0") throw new Error(`${d.name}: native save-read requires configured and actual Obsidian1.15.0`);
  hosts.push({device:d.name,configured,live});
 }
 nativeSaveReadHosts=hosts;
}
// Setup: every note closed, vaults at the originals, both synced.
for (const d of devs) await input(d, () => d.o.closeNotes());
await sleep(2500);
for (const line of restoreFiles(ORIG, A.vault, join(OUT ?? "/tmp", "restore-backup"))) console.log(line);
const settled = async () => {
	const eq = (v) => { const d = readNotes(v); return d.size === orig.size && [...orig].every(([p, t]) => d.get(p) === t); };
	return eq(A.vault) && eq(B.vault);
};
if (!(await until(settled, 120_000, 500))) { console.log("setup: the devices did not settle on the originals"); process.exitCode = 3; return; }
await sleep(3000);
for (const d of devs) {
	const st = await d.status();
	baseCopies.set(d.name, st?.counts.conflictCopiesToday ?? 0);
	for (const n of st?.notices ?? []) seenNotices.add(`${d.name}:${n.code}:${n.atMs}`);
}
console.log(`scenario ${SCENARIO} seed ${SEED} secs ${SECS}`);
mon = monitor();
let scenarioError = null;
try { await SCENARIOS[SCENARIO](); } catch (e) { scenarioError = e; problem({ kind: "harness-error", e: String(e?.stack ?? e).slice(0, 600) }); }
// Settle: the network quiets; both disks (and every open editor) hold exactly the expected text.
const settleStart = Date.now();
const expectDisk = (d) => { const disk = d.diskNotes(); return [...orig.keys()].every((p) => disk.get(p) === finalText(p)) && disk.size === orig.size; };
const expectEditors = async (d) => (await d.ev(`(() => { const out = []; app.workspace.iterateAllLeaves((l) => { const v = l.view; if (v?.getViewType?.() === "markdown" && v.editor && v.file) out.push({ path: v.file.path, text: v.editor.getValue() }); }); return out; })()`)).every((e) => e.text === finalText(e.path));
// The settle phase does not stop on a typed-state problem; a violation already found stays.
const wasFailed = failed;
const ok = await (async () => { failed = false; const r = await until(async () => (await expectDisk(A)) && (await expectDisk(B)) && (await expectEditors(A)) && (await expectEditors(B)), 120_000, 250); failed = wasFailed || failed; return r; })();
notes.settleMs = Date.now() - settleStart;
if (!ok && !wasFailed) {
	for (const d of devs) {
		const disk = d.diskNotes();
		for (const p of orig.keys()) if (disk.get(p) !== finalText(p)) problem({ dev: d.name, kind: "not-converged", path: p, wantLen: finalText(p).length, diskLen: disk.get(p)?.length ?? null, diskIsOrigOf: whose(disk.get(p) ?? "") });
		for (const p of disk.keys()) if (!orig.has(p)) problem({ dev: d.name, kind: "extra-file", path: p });
	}
}
await sleep(1500);
stopMonitor = true; await mon;
const stats = {};
for (const d of devs) stats[d.name] = await d.status().catch(() => null);
const result = { nativeSaveRead: NATIVE_SAVE_READ ? {requested:true,hosts:nativeSaveReadHosts} : undefined, scenario: SCENARIO, seed: SEED, secs: SECS, typedPaths: [...model.keys()], notes, status: Object.fromEntries(Object.entries(stats).map(([k, v]) => [k, v && { phase: v.phase, conflictCopiesToday: v.counts.conflictCopiesToday, notices: v.notices }])), problems };
console.log(JSON.stringify(result));
if (OUT) {
	mkdirSync(OUT, { recursive: true });
	writeFileSync(join(OUT, "result.json"), JSON.stringify(result, null, 1));
	writeExpectedText(join(OUT, "expected-files.json"), new Map([...orig.keys()].map(p=>[p,finalText(p)])));
	writeFileSync(join(OUT, "actions.json"), JSON.stringify({ args: process.argv.slice(2), actions, samples: samples.slice(-400) }, null, 1));
	if (problems.length) {
		for (const d of devs) {
			await saveIndexedDB(d.o.c, join(OUT, `indexeddb-${d.name}.json`));
			const ev = d.traceFile && existsSync(d.traceFile)
				? JSON.stringify(readFileSync(d.traceFile, "utf8").split("\n").filter(Boolean).map(JSON.parse))
				: await d.ev("JSON.stringify(window.__yt?.events ?? [])").catch(() => "[]");
			writeFileSync(join(OUT, `trace-${d.name}.json`), ev);
			const diff = diskDiff(new Map([...orig.keys()].map((p) => [p, finalText(p)])), d.vault, orig);
			writeFileSync(join(OUT, `disk-diff-${d.name}.json`), JSON.stringify(diff, null, 1));
			for (const x of diff) {
				if (x.kind === "missing") continue;
				mkdirSync(dirname(join(OUT, "disk", d.name, x.path)), { recursive: true });
				copyFileSync(join(d.vault, x.path), join(OUT, "disk", d.name, x.path));
			}
			try { const shot = await d.o.c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(join(OUT, `screenshot-${d.name}.png`), Buffer.from(shot.data, "base64")); } catch { /* gone */ }
			writeFileSync(join(OUT, `status-${d.name}.json`), JSON.stringify(stats[d.name], null, 1));
		}
	}
}
process.exitCode = problems.length ? 1 : 0;
} finally {
 // Own transports from acquisition, even if Dev construction, a live guard,
 // setup, the scenario or evidence collection throws. Native apps stay owned
 // by the Bash case. Close first so in-flight monitor CDP reads reject.
 stopMonitor = true;
 const closeErrors = [];
 for (const connection of opened) { try { connection.close(); } catch (error) { closeErrors.push(error); } }
 await Promise.allSettled([mon, ...opened.map(connection => connection.c?.closed)].filter(Boolean));
 if (closeErrors.length) { process.exitCode = process.exitCode || 1; console.error('Editing CDP teardown failed for '+closeErrors.length+' transport(s)'); }
}
}
await runNativeEditing();
