// File operations and lifecycle on the two-device bench: the library of exp-fileops.mjs.
//
// A World is two paired bench devices (Dev), the notes the harness expects (the model), and the oracle. Every action
// is real input into the real app (mouse, keys, the command palette, drag and drop); the oracle reads each device's
// vault with node fs, never through Obsidian or YAOS. The model is what the harness itself did: the files it created,
// renamed, moved, deleted, typed into, pasted or wrote from outside the app.
//
// The oracle, at every poll and after every action (transient check) and once the network settles (final check):
//  - no file holds text that no version of that file ever had (a note holding another note's text is named: swap),
//  - no unexpected file exists (a conflict copy is named: conflict-copy), no note is empty unless it was emptied,
//  - every open editor holds text its file may have,
//  - and after the settle: both devices hold exactly the model's files and texts, every open editor shows its file's
//    text, no editor is dirty, both statuses read "synced" and all of this held for settleMs.
import { appendFileSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, rmSync, writeFileSync, readdirSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative } from "node:path";
import { homedir } from "node:os";
import { obsidian, sleep } from "./ui.mjs";
import { device, kill9, relaunch, down } from "./bench.mjs";
import { readNotes } from "./restore.mjs";
import { saveIndexedDB } from "./indexeddb.mjs";
import { outsideMergeModel, matchesOutsideMerge } from "./external-merge-model.mjs";

export { sleep };
export const rngOf = (seed) => { let s = seed >>> 0; return () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31); };
export const sha = (s) => createHash("sha1").update(s).digest("hex").slice(0, 10);

/** Polls `fn` until it returns a truthy value (returned), or throws after timeoutMs. */
export async function waitFor(fn, { timeoutMs = 10_000, pollMs = 100, what = "condition" } = {}) {
	const end = Date.now() + timeoutMs;
	for (;;) {
		const v = await fn();
		if (v) return v;
		if (Date.now() > end) throw new Error(`timeout (${timeoutMs} ms): ${what}`);
		await sleep(pollMs);
	}
}

const LEAVES = `(() => {
	const act = app.workspace.getMostRecentLeaf();
	const out = [];
	app.workspace.iterateRootLeaves((l) => {
		const v = l.view;
		const type = v.getViewType?.();
		if (type !== "markdown") { out.push({ id: l.id, type, path: v.file?.path ?? null, recent: l === act }); return; }
		let text = null;
		// Reading mode renders view.previewMode's text; its hidden editor is not what the user sees.
		try { text = v.getMode?.() === "preview" && v.previewMode?.get ? v.previewMode.get() : v.editor ? v.editor.getValue() : (typeof v.data === "string" ? v.data : null); } catch { /* mid-load */ }
		out.push({ id: l.id, type, path: v.file?.path ?? null, mode: v.getMode?.(), dirty: v.dirty === true, text, recent: l === act, working: !!l.working });
	});
	return out;
})()`;

export class Dev {
	constructor(name) {
		this.name = name;
		const d = device(name);
		Object.assign(this, { port: d.port, vault: d.vault, proxy: d.proxy ?? null });
		this.blockFile = join(homedir(), "yaos-bench", "run", `block-${this.proxy}`);
	}
	async connect() {
		this.o?.close?.();
		this.o = await obsidian("", { port: this.port });
		try {
		const c = this.o.c;
		const session = this.traceSession = (this.traceSession ?? 0) + 1;
		const sources = new Map();
		this.workerSessions = new Map();
		c.on((message) => {
			if (message.method === "Runtime.bindingCalled" && message.params.name === "__yaosTrace" && this.traceFile) {
				const event = JSON.parse(message.params.payload);
				appendFileSync(this.traceFile, `${JSON.stringify({ ...event, session })}\n`);
			}
			if (message.method === "Target.attachedToTarget") {
				const { sessionId, targetInfo } = message.params;
				sources.set(sessionId, `${targetInfo.type}:${targetInfo.url}`);
				if (targetInfo.type === "worker") this.workerSessions.set(sessionId, targetInfo);
				void c.send("Runtime.enable", {}, sessionId).catch(() => {});
			}
			if (message.method === "Target.detachedFromTarget") this.workerSessions.delete(message.params.sessionId);
			if (this.consoleFile && (message.method === "Runtime.consoleAPICalled" || message.method === "Runtime.exceptionThrown")) {
				appendFileSync(this.consoleFile, `${JSON.stringify({ session, source: sources.get(message.sessionId) ?? "page", method: message.method, ...message.params })}\n`);
			}
		});
		await this.o.c.send("Runtime.enable");
		await this.o.c.send("Runtime.addBinding", { name: "__yaosTrace" });
		await this.o.c.send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
		if (this.traceFile) appendFileSync(this.traceFile, `${JSON.stringify({ kind: "trace.session", session: this.traceSession })}\n`);
		return this;
		} catch (error) { this.o.close(); throw error; }
	}
	ev(js) { return this.o.ev(js); }
	async front() {
		const nativeFocus = "document.hasFocus() && window.electron.remote.getCurrentWindow().isFocused()";
		const focused = await this.ev(nativeFocus);
		await this.o.c.send("Page.bringToFront");
		await waitFor(() => this.ev(nativeFocus), { pollMs: 20, what: `${this.name}: native window and document focus before input` });
		this.nativeFocusChecks = (this.nativeFocusChecks ?? 0) + 1;
		if (!focused) this.nativeFocusSwitches = (this.nativeFocusSwitches ?? 0) + 1;
	}
	async leaves() { return this.ev(LEAVES); }
	/** The most recent root leaf, if it is a markdown view with a file. */
	async recent() { return (await this.leaves()).find((l) => l.recent) ?? null; }
	status() { return this.ev(`(document.querySelector(".status-bar")?.innerText ?? "").replace(/\\s+/g, " ")`); }
	/** The vault's notes by plain fs; a file that vanishes mid-walk (a rename in flight) is retried. */
	disk() {
		for (let i = 0; ; i++) {
			try { return readNotes(this.vault); } catch (e) { if (e.code !== "ENOENT" || i > 8) throw e; }
		}
	}
	// --- explorer (a virtual list: setup expands every folder and re-opens the folders above a row until it renders)
	expandAll() { return this.ev(`(() => { const v = app.workspace.getLeavesOfType("file-explorer")[0].view; for (const it of Object.values(v.fileItems)) if (it.setCollapsed && it.collapsed) it.setCollapsed(false); })()`); }
	reveal(path) {
		return this.ev(`(async () => {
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
			// Vanilla Obsidian virtualizes rows outside the explorer viewport. Expanding
			// parents alone cannot materialize a root note below the visible range.
			if (!row()) {
				const scroller = v.containerEl.querySelector('.nav-files-container');
				if (scroller) scroller.scrollTop = scroller.scrollTop + scroller.clientHeight >= scroller.scrollHeight - 1
					? 0 : scroller.scrollTop + scroller.clientHeight * 0.75;
			}
			await new Promise((r) => requestAnimationFrame(() => r()));
			return !!row();
		})()`);
	}
	/** Search may own the sidebar while explorer rows remain in the DOM. */
	async ensureExplorerVisible() {
		const visible = () => this.ev(`(() => {
			const el = app.workspace.getLeavesOfType('file-explorer')[0]?.view.containerEl;
			const b = el?.getBoundingClientRect();
			return !!b && b.width > 0 && b.height > 0;
		})()`);
		// Search can own the sidebar after closing a note. Its hidden explorer
		// still has fileItems, but scrolling those rows cannot make them clickable.
		if (!(await visible())) {
			await this.front();
			await this.o.click('.workspace-tab-header[aria-label="Files"]');
			await waitFor(visible, { what: "native Files tab exposes the explorer" });
		}
	}
	/** The centre of an explorer row, scrolled into view and hit-tested (a row under another element is not clickable). */
	async rowPoint(path) {
		await this.ensureExplorerVisible();
		for (let i = 0; i < 6; i++) {
			await this.expandAll();
			await this.reveal(path);
			const r = await this.ev(`(() => {
				const p = ${JSON.stringify(path)};
				const el = document.querySelector(\`.nav-file-title[data-path="\${CSS.escape(p)}"], .nav-folder-title[data-path="\${CSS.escape(p)}"]\`);
				if (!el) return null;
				el.scrollIntoView({ block: "center" });
				const b = el.getBoundingClientRect();
				const x = b.left + Math.min(b.width / 2, 120), y = b.top + b.height / 2;
				const top = document.elementFromPoint(x, y);
				return top?.closest("[data-path]")?.dataset.path === p ? { x, y } : null;
			})()`);
			if (r) return r;
			await sleep(150);
		}
		throw new Error(`explorer row not clickable: ${path}`);
	}
	async mouse(type, x, y, extra = {}) { return this.o.c.send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1, ...extra }); }
	/**
	 * A click on an explorer row. The page records which row each click really landed on (a sync can re-render the list
	 * between the hit test and the press); a click that lands elsewhere fails immediately, without retrying the action.
	 */
	async clickRow(path, modifiers = 0) {
		await this.front();
		await this.ensureExplorerVisible();
		await this.ev(`(() => {
			if (window.__rowClick?.version === 2) return;
			window.__rowClick = { version: 2, path: null, down: null, up: null };
			const path = (e) => e.target.closest?.("[data-path]")?.dataset.path ?? null;
			window.addEventListener("pointerdown", (e) => { window.__rowClick.down = path(e); }, true);
			window.addEventListener("pointerup", (e) => { window.__rowClick.up = path(e); }, true);
			window.addEventListener("click", (e) => { window.__rowClick.path = path(e); }, true);
		})()`);
		{
			await this.ev(`Object.assign(window.__rowClick, { path: "<none>", down: "<none>", up: "<none>" })`);
			await this.reveal(path);
			await this.o.clickNode(`document.querySelector('.nav-file-title[data-path='+JSON.stringify(${JSON.stringify(path)})+'], .nav-folder-title[data-path='+JSON.stringify(${JSON.stringify(path)})+']')`, { modifiers });
			const landed = await this.ev(`window.__rowClick`);
			// Folder-notes can consume the ordinary click. Both actual pointer targets must still be this row;
			// a rerender moving either press or release to another row remains a harness miss.
			if (landed.path === path || (landed.down === path && landed.up === path)) return;
			this.misclicks = (this.misclicks ?? 0) + 1;
		}
		throw new Error(`explorer click never landed on ${path}`);
	}
	async rightClickRow(path) {
		await this.front();
		await this.ensureExplorerVisible();
		await this.ev(`(() => {
			if (window.__rowContext) return;
			window.__rowContext = { path: null };
			window.addEventListener('contextmenu', e => {
				window.__rowContext.path = e.target.closest?.('[data-path]')?.dataset.path ?? null;
				window.__yt?.rec('input.row-context', {path: window.__rowContext.path});
			}, true);
		})()`);
		let landed = false;
		{
			await this.ev('window.__rowContext.path = null');
			await this.reveal(path);
			await this.o.clickNode(`document.querySelector('.nav-file-title[data-path='+JSON.stringify(${JSON.stringify(path)})+'], .nav-folder-title[data-path='+JSON.stringify(${JSON.stringify(path)})+']')`, { button: "right" });
			await waitFor(() => this.ev(`!!document.querySelector(".menu .menu-item")`), { what: `context menu of ${path}` });
			const actual = await this.ev('window.__rowContext.path');
			if (actual === path) landed = true;
			else this.misclicks = (this.misclicks ?? 0) + 1;
		}
		if (!landed) throw new Error(`explorer context menu never landed on ${path}`);
		// The menu DOM appears before its deferred keyboard scope. Selecting an
		// item in that gap can leave the now-hidden menu above the rename scope.
		await waitFor(() => this.ev(`(() => { const s = app.keymap.windowScopes.get(window)?.scope; return s?.keys.some(k => k.key === 'ArrowUp') && s.keys.some(k => k.key === 'ArrowDown') && s.keys.some(k => k.key === 'Enter'); })()`), { what: `native context menu of ${path} owns the keyboard` });
	}
	async menuItem(label) { await this.o.click(".menu .menu-item", label); }
	/** Acquire the native drag source and destination; explorer coordinates can move between events. */
	async dragRow(path, folderPath, { wheelAfterHover = 0 } = {}) {
		if (!Number.isFinite(wheelAfterHover)) throw new Error("drag wheel delta must be finite");
		await this.front();
		await this.ev(`(() => {
			if (!window.__rowDrag) {
				window.__rowDrag = { events: [] };
				for (const type of ['dragstart', 'dragenter', 'dragover', 'drop']) window.addEventListener(type, e => {
					const event = { type, path: e.target.closest?.('[data-path]')?.dataset.path ?? null,
						x: e.clientX, y: e.clientY, scrollTop: document.querySelector('.nav-files-container')?.scrollTop };
					window.__rowDrag.events.push(event);
					window.__yt?.rec('input.row-drag', event);
				}, true);
			}
			window.__rowDrag.events = [];
		})()`);
		let data = null;
		const off = this.o.c.on((m) => { if (m.method === "Input.dragIntercepted") data = m.params.data; });
		await this.o.c.send("Input.setInterceptDrags", { enabled: true });
		try {
			const a = await this.rowPoint(path);
			await this.mouse("mouseMoved", a.x, a.y);
			await this.mouse("mousePressed", a.x, a.y, { buttons: 1 });
			for (let i = 1; i <= 6 && !data; i++) { await this.mouse("mouseMoved", a.x + i * 3, a.y + i * 3, { buttons: 1 }); await sleep(50); }
			if (!data) throw new Error(`no drag started on ${path}`);
			if (!(await this.ev(`window.__rowDrag.events.find(e => e.type === 'dragstart')?.path === ${JSON.stringify(path)}`))) throw new Error(`drag started on another row: ${path}`);
			let b;
			for (const type of ["dragEnter", "dragOver", "dragOver"]) {
				b = await this.rowPoint(folderPath);
				await this.o.c.send("Input.dispatchDragEvent", { type, x: b.x, y: b.y, data });
				await sleep(60);
				// An explicit replay input exercises a viewport change while dragging.
				if (type === "dragOver" && wheelAfterHover) {
					const before = await this.ev("document.querySelector('.nav-files-container').scrollTop");
					await this.o.c.send("Input.dispatchMouseEvent", { type: "mouseWheel", x: b.x, y: b.y, deltaX: 0, deltaY: wheelAfterHover });
					await waitFor(() => this.ev(`document.querySelector('.nav-files-container').scrollTop !== ${before}`), { what: "native wheel scroll during drag" });
					await this.ev(`window.__yt?.rec('input.drag-wheel', { before: ${before}, after: document.querySelector('.nav-files-container').scrollTop, deltaY: ${wheelAfterHover}, point: ${JSON.stringify(b)}, pathAtOldPoint: document.elementFromPoint(${b.x}, ${b.y})?.closest('[data-path]')?.dataset.path ?? null })`);
					wheelAfterHover = 0;
				}
			}
			// Re-aim before the irreversible drop. Native hover acknowledges which
			// folder's handler owns the drag, beyond a geometry-only hit test.
			let acknowledged = false;
			{
				b = await this.rowPoint(folderPath);
				await this.o.c.send("Input.dispatchDragEvent", { type: "dragOver", x: b.x, y: b.y, data });
				acknowledged = await this.ev(`(() => {
					const v = app.workspace.getLeavesOfType('file-explorer')[0].view, item = v.fileItems[${JSON.stringify(folderPath)}];
					const actual = window.__rowDrag.events.at(-1);
					const pointPath = document.elementFromPoint(${b.x}, ${b.y})?.closest('[data-path]')?.dataset.path;
					const ok = actual?.type === 'dragover' && actual.path === ${JSON.stringify(folderPath)}
						&& pointPath === ${JSON.stringify(folderPath)} && app.dragManager.hoverEl === item?.el && v.lastDropTargetEl === item?.el;
					window.__yt?.rec('input.drag-target', { intended: ${JSON.stringify(folderPath)}, actual: actual?.path, pointPath,
						nativeHover: app.dragManager.hoverEl === item?.el, nativeHandler: v.lastDropTargetEl === item?.el, acknowledged: ok });
					return ok;
				})()`);
			}
			if (!acknowledged) throw new Error(`native drag target never acknowledged ${folderPath}`);
			await this.o.c.send("Input.dispatchDragEvent", { type: "drop", x: b.x, y: b.y, data });
			const drop = await this.ev("window.__rowDrag.events.findLast(e => e.type === 'drop')");
			if (drop?.path !== folderPath) throw new Error(`native drop missed ${folderPath}: ${drop?.path}`);
			await this.mouse("mouseReleased", b.x, b.y, { buttons: 0 });
		} finally {
			off();
			await this.o.c.send("Input.setInterceptDrags", { enabled: false }).catch(() => {});
		}
	}
	// --- the tracer (tracer.js): installed once a note is open; again after a reload
	async ensureTracer(src) {
		if (!src) return;
		if (this.traceFile) {
			await this.ev(`window.__yaosQuitTrace = ${JSON.stringify({path:this.traceFile.replace(/\.ndjson$/, '.quit.ndjson'),session:this.traceSession})}`);
		}
		const patched = await this.ev(`!!window.__yt?.patched`).catch(() => false);
		if (!patched) { await this.ev(src).catch(() => {}); return; }
		await this.ev(`window.__yt.hookYaos?.()`).catch(() => {});
	}
	async traceEvents() {
		if (this.traceFile && existsSync(this.traceFile)) return readFileSync(this.traceFile, "utf8").split("\n").filter(Boolean).map(JSON.parse);
		return this.ev(`JSON.stringify(window.__yt?.events ?? [])`).then(JSON.parse).catch(() => []);
	}
	async shot(file) {
		try { const s = await this.o.c.send("Page.captureScreenshot", { format: "png" }); writeFileSync(file, Buffer.from(s.data, "base64")); } catch (e) { writeFileSync(`${file}.err`, String(e)); }
	}
}

// ---------------------------------------------------------------- model and oracle

const isFolderNote = (p) => { const x = p.split("/"); return x.length > 1 && x[x.length - 1] === `${x[x.length - 2]}.md`; };
export { isFolderNote };
export const rowOf = (path) => (isFolderNote(path) ? path.split("/").slice(0, -1).join("/") : path);
const base = (p) => p.split("/").pop().replace(/\.md$/, "");
export const dirOf = (p) => p.split("/").slice(0, -1).join("/");

/**
 * Could `t` be a version of a file with these lineage entries ({ base, tokens }): an entry's base text followed by any
 * of its typed tokens in any order. The last token can be partial; a concurrent
 * token can also arrive as a prefix before another device's complete token.
 */
// Link updates are optional for historical transient versions. Materializing
// every subset copies a large note exponentially. Keep the ordered choices
// instead, and match only the candidate's link targets. A choice applies to all
// occurrences together, including targets that converged in an earlier rename.
function renamedPrefix(t, entry) {
	if (!entry.linkRenames?.length) return t.startsWith(entry.base) ? entry.base.length : -1;
	const wanted = new Map();
	const links = /\[\[([^|\]#]*)(\]\]|\||#)/g;
	let before = 0, pos = 0;
	for (const match of entry.base.matchAll(links)) {
		const literal = entry.base.slice(before, match.index + 2);
		if (!t.startsWith(literal, pos)) return -1;
		pos += literal.length;
		const target = /^([^|\]#]*)(\]\]|\||#)/.exec(t.slice(pos));
		if (!target || target[2] !== match[2]) return -1;
		if (wanted.has(match[1]) && wanted.get(match[1]) !== target[1]) return -1;
		wanted.set(match[1], target[1]);
		pos += target[0].length;
		before = match.index + match[0].length;
	}
	const tail = entry.base.slice(before);
	if (!t.startsWith(tail, pos)) return -1;
	pos += tail.length;
	const names = [...wanted.keys()], targets = [...wanted.values()], ops = entry.linkRenames;
	// Reachability is a pruning condition, not permission: the search below
	// still requires one consistent set of whole-note rewrite decisions.
	const reachable = targets.map(target => {
		const sets = Array(ops.length + 1); sets[ops.length] = new Set([target]);
		for (let i = ops.length - 1; i >= 0; i--) {
			sets[i] = new Set(sets[i + 1]);
			if (sets[i].has(ops[i][1])) sets[i].add(ops[i][0]);
		}
		return sets;
	});
	const failed = new Set();
	function matches(current, i) {
		if (current.every((name, k) => name === targets[k])) return true;
		if (i === ops.length || current.some((name, k) => !reachable[k][i].has(name))) return false;
		const key = JSON.stringify([i, current]);
		if (failed.has(key)) return false;
		if (matches(current, i + 1)) return true;
		const [from, to] = ops[i];
		if (current.includes(from) && matches(current.map(name => name === from ? to : name), i + 1)) return true;
		failed.add(key); return false;
	}
	return matches(names, 0) ? pos : -1;
}

export function acceptable(t, lineage) {
	for (const e of lineage) {
		if (e.merge && matchesOutsideMerge(e.merge, t)) return true;
		if (t === e.base) return true;
		const end = renamedPrefix(t, e);
		if (end < 0) continue;
		const tokens = [...e.tokens], failed = new Set();
		function matches(pos, left) {
			if (pos === t.length) return true;
			const key = `${pos}:${left.join(",")}`;
			if (failed.has(key)) return false;
			for (const i of left) {
				const token = tokens[i], rest = t.slice(pos);
				if (token.startsWith(rest)) return true;
				const next = left.filter(j => j !== i);
				if (t.startsWith(token, pos) && matches(pos + token.length, next)) return true;
				// Reconnect can deliver a remote prefix ahead of a local token.
				// Each input is consumed once; arbitrary edits/interleaving remain invalid.
				if (e.concurrentTokens?.has(token)) {
					for (let n = 1; n < token.length && t[pos + n - 1] === token[n - 1]; n++) {
						if (matches(pos + n, next)) return true;
					}
				}
			}
			failed.add(key); return false;
		}
		if (matches(end, tokens.map((_, i) => i))) return true;
	}
	return false;
}

/** The final text: `text`, with each `par` token somewhere (once), optionally followed by a prefix of the `may` tokens. */
export function finalOk(e, t) {
	if (e.merge) return !e.par.size && !e.may.length && matchesOutsideMerge(e.merge, t);
	let rest = t;
	for (const k of e.par) {
		const i = rest.indexOf(k);
		if (i < 0) return false;
		rest = rest.slice(0, i) + rest.slice(i + k.length);
	}
	if (rest === e.text) return true;
	// A "may" token is typed when the app dies or reloads: the keys CDP delivered last may not have been processed, so
	// the text can end in a prefix of the token being typed.
	let acc = e.text;
	for (const k of e.may) {
		if (rest.startsWith(acc) && k.startsWith(rest.slice(acc.length))) return true;
		acc += k;
		if (rest === acc) return true;
	}
	return false;
}

export class World {
	constructor({ devs, orig, rng, out, traceSrc, label }) {
		this.devs = devs; // { a: Dev, b: Dev }
		this.rng = rng;
		this.out = out;
		this.traceSrc = traceSrc;
		for (const dev of Object.values(devs)) Object.assign(dev, { nativeFocusChecks: 0, nativeFocusSwitches: 0, editModeSwitches: 0 });
		if (traceSrc) {
			mkdirSync(out, { recursive: true });
			for (const [k, dev] of Object.entries(devs)) {
				dev.traceFile = join(out, `trace-live-${k}.ndjson`);
				writeFileSync(dev.traceFile, `${JSON.stringify({ kind: "trace.session", session: dev.traceSession })}\n`);
				dev.consoleFile = join(out, `console-live-${k}.ndjson`);
				writeFileSync(dev.consoleFile, "", { mode: 0o600 });
			}
		}
		this.label = label;
		this.model = new Map(); // path -> { text, par: Set, may: [] }
		this.lineage = new Map(); // path -> [{ base, tokens: Set }] (shared by reference across a rename)
		this.dirs = new Set();
		this.actions = [];
		this.violations = [];
		this.cov = {};
		this.n = 0;
		this.trashed = []; // { path, text } deleted by a device
		this.expectedCopies = []; // exact whole-disk branches of deliberate overlapping external edits
		for (const [p, t] of orig) this.add(p, t);
	}
	cover(k, n = 1) { this.cov[k] = (this.cov[k] ?? 0) + n; }
	add(p, text) {
		this.model.set(p, { text, par: new Set(), may: [] });
		this.lineage.set(p, [{ base: text, tokens: new Set() }]);
		for (let d = dirOf(p); d; d = dirOf(d)) this.dirs.add(d);
	}
	/** A typed token: appended at the end of the note's text. `how`: "must" (survives), "par" (typed concurrently), "may" (may be lost). */
	typed(p, token, how = "must") {
		const e = this.model.get(p);
		if (e.merge) throw new Error("outside merge must converge before the next typing group");
		const lin = this.lineage.get(p);
		// New input extends the current branch, never every historical rewrite
		// alternative. Freeze that family's token choices before adding input.
		if (lin.at(-1).linkRenames?.length) lin.push({ base: e.text, tokens: new Set([...e.par, ...e.may]), concurrentTokens: new Set(e.par) });
		lin[lin.length - 1].tokens.add(token);
		if (how === "par") (lin.at(-1).concurrentTokens ??= new Set()).add(token);
		if (how === "must") {
			if (e.par.size || e.may.length) e.par.add(token); // order is unknown, but survival is still mandatory
			else e.text += token;
		} else if (how === "par") e.par.add(token); else e.may.push(token);
	}
	/** A new base text for a path (paste at end, replace, external write): one new lineage version. */
	rebase(p, text) {
		const e = this.model.get(p);
		e.text = text; e.par = new Set(); e.may = []; e.merge = null;
		this.lineage.get(p).push({ base: text, tokens: new Set() });
	}
	/** Overlapping appends retain the whole editor branch and exact outside copy. */
	expectExternalOverlap(path, disk) {
		const e = this.model.get(path);
		if (!e || e.par.size || e.may.length) throw new Error("overlap requires an exact modeled editor branch");
		this.lineage.get(path).push({ base: disk, tokens: new Set() }); // the external writer put this at p temporarily
		// Subsequent typing extends the retained editor branch, not the outside branch saved to its copy.
		this.lineage.get(path).push({ base: e.text, tokens: new Set() });
		this.expectedCopies.push({ path, disk, copyPath: null });
		this.cover("external.overlap-window");
	}
	/** Whole-file overwrites may also have clean prefix hunks (DESIGN f.3). */
	expectExternalMerge(path, base, disk) {
		const e = this.model.get(path);
		if (!e || e.par.size || e.may.length || e.merge) throw new Error("outside merge requires an exact editor branch");
		const merge = outsideMergeModel(base, disk, e.text);
		appendFileSync(join(this.out, "external-merge-windows.ndjson"), `${JSON.stringify({ path, ...merge })}\n`);
		if (!merge.conflict) { this.rebase(path, merge.exact); return; }
		this.expectExternalOverlap(path, disk);
		e.merge = merge;
		this.lineage.get(path).push({ base: e.text, tokens: new Set(), merge });
	}
	/** Learn only the generated copy NAME. Its folder, original name, and every byte are predetermined. */
	adoptExpectedCopies(disk) {
		for (const [path, text] of disk) {
			if (this.model.has(path)) continue;
			const expected = this.expectedCopies.find((e) => e.copyPath === null &&
				path.startsWith(`${e.path.slice(0, -3)} (conflict `) && path.endsWith(").md") &&
				dirOf(path) === dirOf(e.path) && text === e.disk);
			if (!expected) continue;
			expected.copyPath = path;
			this.add(path, expected.disk);
			this.cover("external.expected-copy");
		}
	}
	rename(from, to, { links = true } = {}) {
		const moved = [...this.model.keys()].filter((p) => p === from || p.startsWith(`${from}/`));
		for (const p of moved) {
			const np = to + p.slice(from.length);
			this.model.set(np, this.model.get(p)); this.model.delete(p);
			this.lineage.set(np, this.lineage.get(p)); // the old path keeps its lineage too: a peer may still hold it
		}
		for (const d of [...this.dirs]) if (d === from || d.startsWith(`${from}/`)) { this.dirs.delete(d); this.dirs.add(to + d.slice(from.length)); }
		for (let d = dirOf(to); d; d = dirOf(d)) this.dirs.add(d);
		const pairs = moved.map((p) => [p, to + p.slice(from.length)]);
		// alwaysUpdateLinks: Obsidian rewrites [[old]] (also [[old|alias]], [[old#heading]]) in every note when a note's name changes.
		for (const [p, np] of pairs) if (links && p.endsWith(".md") && base(p) !== base(np)) this.updateLinks(base(p), base(np));
		return pairs;
	}
	updateLinks(oldName, newName) {
		const rewrite = (text) => {
			for (const end of ["]]", "|", "#"]) text = text.split(`[[${oldName}${end}`).join(`[[${newName}${end}`);
			return text;
		};
		for (const [p, e] of this.model) {
			// An offline writer may hold newer typing than the device doing the
			// native link rewrite. Preserve that exact rewrite of earlier bases,
			// including their existing token choices, for transient checks only.
			const lineage = this.lineage.get(p);
			for (const entry of lineage) {
				if (entry.merge) continue;
				const reachable = new Set([...entry.base.matchAll(/\[\[([^|\]#]*)(?:\]\]|\||#)/g)].map(m => m[1]));
				for (const [from, to] of entry.linkRenames ?? []) if (reachable.has(from)) reachable.add(to);
				if (reachable.has(oldName)) (entry.linkRenames ??= []).push([oldName, newName]);
			}
			const t = rewrite(e.text);
			if (t === e.text) continue;
			e.text = t;
			this.lineage.get(p).push({ base: t, tokens: new Set() });
			this.cover("links-updated");
		}
	}
	remove(p) {
		for (const q of [...this.model.keys()]) if (q === p || q.startsWith(`${p}/`)) { this.trashed.push({ path: q, text: this.model.get(q).text }); this.model.delete(q); }
		for (const d of [...this.dirs]) if (d === p || d.startsWith(`${p}/`)) this.dirs.delete(d);
	}
	/** Settled: collapse every open choice (par, may) into the text the devices agreed on. */
	collapse(p, text) {
		const e = this.model.get(p);
		if (!e || (!e.par.size && !e.may.length && !e.merge)) return;
		if (!finalOk(e, text)) throw new Error("cannot collapse an unmodeled result");
		if (e.merge) {
			appendFileSync(join(this.out, "external-merge-resolutions.ndjson"), `${JSON.stringify({ path: p, text, cleanPrefixApplied: text !== e.text })}\n`);
			if (text !== e.text) this.cover("external.clean-prefix-merge");
			if (e.merge.boundedDiff) this.cover("external.bounded-whole-editor");
		}
		e.text = text; e.par = new Set(); e.may = []; e.merge = null;
		this.lineage.get(p).push({ base: text, tokens: new Set() });
	}
	whose(text) {
		for (const [p, lin] of this.lineage) if (text !== "" && lin.some((e) => renamedPrefix(text, e) === text.length)) return p;
		return text === "" ? "<empty>" : "<no version of any note>";
	}
	violate(v) {
		const key = JSON.stringify([v.kind, v.dev, v.path]);
		if (this.violations.some((x) => x.key === key)) return;
		this.violations.push({ key, at: this.actions.length, ...v });
		console.log(`!! VIOLATION ${JSON.stringify(v).slice(0, 600)}`);
	}
}

/** One poll of a device: disk, open editors, status. */
async function observe(dev) {
	const [leaves, status] = await Promise.all([dev.leaves().catch(() => null), dev.status().catch(() => "")]);
	return { disk: dev.disk(), leaves, status };
}

/** Transient check: nothing on disk or in an editor is something no version of the file ever was. Violations are confirmed by a re-read. */
export async function transientCheck(w, devKey, obs) {
	const dev = w.devs[devKey];
	w.adoptExpectedCopies(obs.disk);
	const bad = [];
	for (const [p, t] of obs.disk) {
		const lin = w.lineage.get(p);
		if (!lin) { bad.push({ kind: /conflict/i.test(p) ? "conflict-copy" : "unexpected-file", path: p, len: t.length }); continue; }
		if (!acceptable(t, lin)) bad.push({ kind: t === "" ? "emptied" : "disk-wrong-text", path: p, len: t.length, isTextOf: w.whose(t) });
	}
	for (const l of obs.leaves ?? []) {
		if (l.type !== "markdown" || !l.path || l.text == null) continue;
		const lin = w.lineage.get(l.path);
		if (lin && !l.working && !acceptable(l.text, lin)) bad.push({ kind: "editor-wrong-text", path: l.path, leaf: l.id, len: l.text.length, isTextOf: w.whose(l.text) });
	}
	for (const b of bad) {
		// A device may be mid-write (Obsidian truncates, then writes): confirm with a re-read, and report that.
		await sleep(150);
		const again = b.kind === "editor-wrong-text" ? null : (() => { try { return readFileSync(join(dev.vault, b.path), "utf8"); } catch { return undefined; } })();
		if (b.kind === "unexpected-file" || b.kind === "conflict-copy") {
			if (again === undefined) continue;
			// A newly created expected copy can be sampled before its native write completes.
			// Only the same predetermined full branch authorizes it on confirmation.
			w.adoptExpectedCopies(new Map([[b.path, again]]));
			if (w.model.has(b.path) && acceptable(again, w.lineage.get(b.path))) continue;
			b.len = again.length;
		}
		else if (b.kind === "editor-wrong-text") {
			const l2 = (await dev.leaves().catch(() => [])).find((x) => x.id === b.leaf);
			if (!l2 || l2.path !== b.path || l2.working || acceptable(l2.text ?? "", w.lineage.get(b.path) ?? [])) continue;
		} else if (again === undefined || acceptable(again, w.lineage.get(b.path))) continue;
		else { b.len = again.length; b.isTextOf = w.whose(again); b.kind = again === "" ? "emptied" : "disk-wrong-text"; b.firstSeenLen = obs.disk.get(b.path)?.length; }
		w.violate({ ...b, dev: devKey, phase: "transient" });
	}
	return bad.length;
}

/** Final check of one device against the model: the differences (empty when equal). */
function finalDiff(w, devKey, obs) {
	const diffs = [];
	for (const [p, e] of w.model) {
		const t = obs.disk.get(p);
		if (t === undefined) diffs.push({ kind: "missing", path: p });
		else if (!finalOk(e, t)) diffs.push({ kind: t === "" ? "emptied" : "wrong-text", path: p, len: t.length, wantLen: e.text.length, isTextOf: w.whose(t) });
	}
	for (const p of obs.disk.keys()) if (!w.model.has(p)) diffs.push({ kind: /conflict/i.test(p) ? "conflict-copy" : "extra-file", path: p });
	for (const l of obs.leaves ?? []) {
		if (l.type !== "markdown" || !l.path) continue;
		const e = w.model.get(l.path);
		if (!e) continue;
		if (l.text != null && !finalOk(e, l.text)) diffs.push({ kind: "editor-text", path: l.path, leaf: l.id, len: l.text.length, wantLen: e.text.length, isTextOf: w.whose(l.text) });
		if (l.dirty) diffs.push({ kind: "editor-dirty", path: l.path, leaf: l.id });
	}
	return diffs;
}

/**
 * Waits for the network to settle by state: every device reads "YAOS: synced", holds exactly the model's files and texts,
 * every editor shows its file and none is dirty, all for settleMs in a row. Every poll runs the transient check.
 * Returns true; or records a violation (with the last diff) and returns false.
 */
export async function settle(w, { timeoutMs = 120_000, settleMs = 2500, pollMs = 300 } = {}) {
	const t0 = Date.now();
	let since = 0;
	let last = null;
	const keys = Object.keys(w.devs);
	for (;;) {
		const obs = {};
		for (const k of keys) { obs[k] = await observe(w.devs[k]); await transientCheck(w, k, obs[k]); }
		if (w.violations.length) return false;
		const diffs = keys.flatMap((k) => finalDiff(w, k, obs[k]).map((d) => ({ dev: k, ...d })));
		for (const copy of w.expectedCopies) if (copy.copyPath === null) diffs.push({ kind: "expected-conflict-copy-missing", path: copy.path });
		// The devices agree with each other on every open choice: the first device's text is the truth for the others.
		const okStatus = keys.every((k) => /YAOS: synced/.test(obs[k].status));
		last = { diffs, status: Object.fromEntries(keys.map((k) => [k, obs[k].status])) };
		if (!diffs.length && okStatus) {
			if (!since) since = Date.now();
			if (Date.now() - since >= settleMs) {
				// An open choice (par, may) is settled by what the devices agree on; if they disagree, the sync has not converged.
				const differ = [...w.model].filter(([p, e]) => (e.par.size || e.may.length || e.merge) && keys.some((k) => obs[k].disk.get(p) !== obs.a.disk.get(p))).map(([p]) => p);
				if (!differ.length) {
					for (const [p, e] of w.model) if (e.par.size || e.may.length || e.merge) w.collapse(p, obs.a.disk.get(p));
					w.expectedCopies = [];
					return true;
				}
				last.differ = differ.map((p) => ({ path: p, lens: keys.map((k) => obs[k].disk.get(p)?.length) }));
				since = 0;
			}
		} else since = 0;
		if (Date.now() - t0 > timeoutMs) {
			w.violate(last.differ ? { kind: "devices-differ", afterMs: timeoutMs, ...last } : { kind: "not-settled", afterMs: timeoutMs, ...last });
			return false;
		}
		await sleep(pollMs);
	}
}

/** Saves what a failure needs: result, actions, per device the trace, screenshot, disk diff and the differing files. */
export async function saveEvidence(w, result, dir) {
	mkdirSync(dir, { recursive: true });
	writeFileSync(join(dir, "result.json"), JSON.stringify(result, null, 1));
	writeFileSync(join(dir, "actions.json"), JSON.stringify(w.actions, null, 1));
	writeFileSync(join(dir, "expected-copies.json"), JSON.stringify(w.expectedCopies, null, 1));
	writeFileSync(join(dir, "pending-external-merges.json"), JSON.stringify([...w.model].filter(([, e]) => e.merge).map(([path, e]) => ({ path, merge: e.merge })), null, 1));
	writeFileSync(join(dir, "model.json"), JSON.stringify([...w.model].map(([p, e]) => ({ path: p, len: e.text.length, sha256: createHash("sha256").update(e.text).digest("hex"), par: [...e.par], may: e.may })), null, 1));
	for (const [k, dev] of Object.entries(w.devs)) {
		if (w.violations.length || result.harnessError) await saveIndexedDB(dev.o.c, join(dir, `indexeddb-${k}.json`));
		writeFileSync(join(dir, `trace-${k}.json`), JSON.stringify(await dev.traceEvents()));
		await dev.shot(join(dir, `screenshot-${k}.png`));
		const disk = dev.disk();
		const diff = [];
		for (const [p, e] of w.model) { const t = disk.get(p); if (t === undefined) diff.push({ path: p, kind: "missing" }); else if (!finalOk(e, t)) diff.push({ path: p, kind: t === "" ? "emptied" : "changed", len: t.length, wantLen: e.text.length, isTextOf: w.whose(t) }); }
		for (const p of disk.keys()) if (!w.model.has(p)) diff.push({ path: p, kind: "extra", len: disk.get(p).length });
		writeFileSync(join(dir, `disk-diff-${k}.json`), JSON.stringify(diff, null, 1));
		for (const d of diff) if (d.kind !== "missing") { mkdirSync(dirname(join(dir, "disk", k, d.path)), { recursive: true }); copyFileSync(join(dev.vault, d.path), join(dir, "disk", k, d.path)); }
		writeFileSync(join(dir, `leaves-${k}.json`), JSON.stringify((await dev.leaves().catch(() => [])).map((l) => ({ ...l, text: l.text == null ? null : { len: l.text.length, sha: sha(l.text) } })), null, 1));
	}
}
