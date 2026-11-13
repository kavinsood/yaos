// The actions of exp-fileops.mjs: each is what a person does in the app (real input), then the model records what the
// harness itself did. An action is data ({ dev, op, ...args }) so a failing session replays from actions.json.
import { existsSync, appendFileSync, writeFileSync, rmSync, renameSync, mkdirSync, readdirSync, statSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import { acceptable, dirOf, isFolderNote, rowOf, sleep, waitFor } from "./fileops.mjs";
import { kill9, relaunch, device } from "./bench.mjs";
import { beginNativeDelete, finishNativeDelete, nativeDeleteRecreation } from "./native-delete.mjs";
import { holdNativeIo } from "./native-delete-scheduling.mjs";

export class HarnessError extends Error {}
const base = (p) => p.split("/").pop().replace(/\.md$/, "");
const join2 = (dir, name) => (dir ? `${dir}/${name}` : name);

/** Pseudo-random markdown text of about n chars (deterministic in `seed`), ending with a newline. */
export function blob(seed, n) {
	let s = seed >>> 0;
	const r = () => ((s = (s * 1103515245 + 12345) % 2 ** 31) / 2 ** 31);
	const words = "alpha bravo charlie delta echo foxtrot golf hotel india juliet kilo lima mike november oscar papa quebec romeo sierra tango uniform victor whiskey xray yankee zulu".split(" ");
	let out = `# blob ${seed}\n\n`;
	while (out.length < n) out += r() < 0.15 ? `- ${words[Math.floor(r() * 26)]} ${words[Math.floor(r() * 26)]} ${seed}\n` : `${Array.from({ length: 8 + Math.floor(r() * 20) }, () => words[Math.floor(r() * 26)]).join(" ")}.\n\n`;
	return `${out.slice(0, n - 1).trimEnd()}\n`;
}

const MOD_SHIFT = 8;

/** Opens a path into the active leaf: an explorer click (a folder note through its folder), or the quick switcher. */
async function open(w, d, a) {
	await d.front();
	if (a.via === "switcher") {
		await d.o.press("o", d.o.MOD);
		await d.o.find(".prompt-input");
		await d.o.insertText(base(a.path));
		const p = await waitFor(() => d.ev(`(() => {
			for (const el of document.querySelectorAll(".prompt .suggestion-item")) {
				// The switcher shows a note as its path without the extension.
				if (el.querySelector(".suggestion-title")?.innerText.trim() !== ${JSON.stringify(a.path.replace(/\.md$/, ""))}) continue;
				const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
			}
			return null;
		})()`), { what: `switcher suggestion ${a.path}` });
		await d.o.clickAt(p.x, p.y);
	} else await d.clickRow(rowOf(a.path), a.newtab ? d.o.MOD : 0);
	await loaded(w, d, a.path, "open");
}

/** The most recent leaf shows `path` with a text the file may have (the load is real: Obsidian reads the file). */
async function loaded(w, d, path, what) {
	const lin = () => w.lineage.get(path) ?? [];
	try {
		await waitFor(async () => { const l = await d.recent(); return l && l.path === path && !l.working && l.text != null && acceptable(l.text, lin()); }, { timeoutMs: 20_000, what: `${what}: ${path} shown` });
	} catch (e) {
		const l = await d.recent();
		w.violate({ kind: "did-not-open", dev: d.name, path, view: l?.path ?? null, editorIsTextOf: l?.text == null ? null : w.whose(l.text), op: what });
	}
}

async function focusEditor(w, d) {
	await focusRoot(w, d);
	if ((await d.recent())?.mode === "preview") {
		await d.o.press("e", d.o.MOD);
		await waitFor(async () => (await d.recent())?.mode === "source", { what: "editing mode before typing" });
		d.editModeSwitches = (d.editModeSwitches ?? 0) + 1;
	}
	const before = await d.recent();
	const centerLink = await editorCenterLink(d);
	// Live Preview follows an ordinary click on a rendered wikilink. An arbitrary
	// scroller centre is therefore a navigation action, not an editor focus action.
	await d.o.palette("Focus on last note");
	await waitFor(() => d.ev(`(() => {
		const l = app.workspace.getMostRecentLeaf(), v = l?.view;
		return l?.id === ${JSON.stringify(before.id)} && v?.file?.path === ${JSON.stringify(before.path)}
			&& v?.getMode?.() === 'source' && v.contentEl.querySelector('.cm-content')?.contains(document.activeElement);
	})()`), { what: "native command focuses the intended editor" });
	w.cover("editor.nativeFocus");
	if (centerLink) w.cover("editor.avoidedCenterLink");
}

async function editorCenterLink(d) {
	return d.ev(`(() => {
		const s = app.workspace.getMostRecentLeaf()?.view.contentEl?.querySelector('.cm-scroller');
		if (!s) return null;
		const b = s.getBoundingClientRect(), x = b.left + Math.min(b.width / 2, 300), y = b.top + b.height / 2;
		const e = document.elementFromPoint(x, y)?.closest('a,.internal-link,.cm-hmd-internal-link');
		return e ? { x, y, html: e.outerHTML } : null;
	})()`);
}

async function onPath(d, path) {
	const l = await d.recent();
	if (!l || l.type !== "markdown" || l.path !== path) throw new HarnessError(`${d.name}: most recent leaf is ${l?.path} (${l?.type}), the action wants ${path}`);
	return l;
}

async function typeText(w, d, a) {
	if (a.input !== undefined && a.input !== "insertText") throw new HarnessError(`unsupported text input mode: ${a.input}`);
	if (a.continueFocused) {
		// Continue the preceding native typing without focus/cursor repair. Those
		// extra round trips let the replica become durable before the worker fault.
		// A single read-only check must prove the native focus, identity and cursor.
		const focusedAtEnd = await d.ev(`(() => {
			const l = app.workspace.getMostRecentLeaf(), v = l?.view, e = v?.editor;
			return document.hasFocus() && window.electron.remote.getCurrentWindow().isFocused()
				&& app.workspace.activeLeaf === l && v?.file?.path === ${JSON.stringify(a.path)}
				&& v?.getMode?.() === 'source' && v.contentEl.querySelector('.cm-content')?.contains(document.activeElement)
				&& e.posToOffset(e.getCursor('from')) === e.getValue().length
				&& e.posToOffset(e.getCursor('to')) === e.getValue().length;
		})()`);
		if (!focusedAtEnd) throw new HarnessError("worker-fault typing must continue in the natively focused intended editor with a collapsed cursor at the end");
		d.nativeFocusChecks = (d.nativeFocusChecks ?? 0) + 1;
		w.cover("editor.continuedNativeFocus");
	} else {
		await d.front();
		await onPath(d, a.path);
		await focusEditor(w, d);
	}
	if (a.awaitBound) await waitFor(() => d.ev(`(() => {
		const r = app.plugins.plugins.yaos?.controller?.runtime;
		if (!r?.engine.isReady) return false;
		const v = app.workspace.getMostRecentLeaf()?.view;
		const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
		return s?.state === "bound" && !s.client.pending;
	})()`), { timeoutMs: 30_000, what: "active editor bound before the next worker-fault window" });
	if (!a.continueFocused) await d.o.press("End", d.o.MOD);
	if (d.relaunchReadyAt !== undefined) {
		const ms = performance.now() - d.relaunchReadyAt;
		w.cover("type.afterRelaunch");
		if (ms < 2000) w.cover("type.within2sOfRelaunchReady");
		if (ms < 700) w.cover("type.within700msOfRelaunchReady");
		appendFileSync(join(w.out, "startup-typing.ndjson"), `${JSON.stringify({ device: d.name, path: a.path, msSinceReady: ms, chars: a.text.length })}\n`);
	}
	if (a.timingProbe) await d.ev(`window.__yt.rec('input.start', {probe:${JSON.stringify(a.timingProbe)},path:${JSON.stringify(a.path)},editorLength:app.workspace.getMostRecentLeaf().view.editor.getValue().length})`);
	if (a.input === "insertText") await d.o.insertText(a.text);
	else await d.o.type(a.text, { delayMs: a.delay ?? 40 });
	if (a.timingProbe) await d.ev(`window.__yt.rec('input.end', {probe:${JSON.stringify(a.timingProbe)},path:${JSON.stringify(a.path)},editorLength:app.workspace.getMostRecentLeaf().view.editor.getValue().length})`);
	w.typed(a.path, a.text, a.how ?? "must");
}

async function waitDisk(d, pred, what) {
	await waitFor(() => pred(d.disk()), { timeoutMs: 15_000, pollMs: 150, what: `${d.name}: ${what}` });
}
const waitPath = (d, p, present = true) => waitDisk(d, (disk) => (present ? disk.has(p) : !disk.has(p)), `${p} ${present ? "exists" : "gone"} on disk`);
const hasDir = (disk, dir) => [...disk.keys()].some((k) => k.startsWith(`${dir}/`));

/** The inline-title or in-place explorer rename: select all, type the name, Enter. */
async function typeName(d, name) {
	await sleep(250);
	await d.o.press("a", d.o.MOD);
	await d.o.type(name, { delayMs: 25 });
	await d.ev(`(() => {
		window.__renameCommitKeys = [];
		if (!window.__renameCommitListener) {
			window.__renameCommitListener = true;
			for (const type of ['keydown', 'keyup']) window.addEventListener(type, e => {
				if (e.key !== 'Enter') return;
				const v=app.workspace.getLeavesOfType('file-explorer')[0]?.view;
				const record = {type,key:e.key,code:e.code,keyCode:e.keyCode,composing:e.isComposing,ctrl:e.ctrlKey,alt:e.altKey,shift:e.shiftKey,target:e.target.className,editable:e.target.isContentEditable,renameScope:app.keymap.windowScopes.get(window)?.scope===v?.fileRenameScope};
				window.__renameCommitKeys.push(record);window.__yt?.rec('input.rename-key',record);
			},true);
		}
	})()`);
	await d.o.press("Enter");
	await d.ev(`window.__yt?.rec('input.rename-after-enter',{active:document.activeElement?.className,editable:document.activeElement?.isContentEditable,text:document.activeElement?.isContentEditable?document.activeElement.textContent:null})`);
}

/** A notice can cover the scrolled title. Observe the actual pointer receiver before typing. */
async function focusInlineTitle(w, d, path) {
	let blockedPolls = 0, noticePolls = 0;
	for (let attempt = 0; attempt < 3; attempt++) {
		const point = await waitFor(async () => {
			const p = await d.ev(`(async () => {
				const leaf = app.workspace.getMostRecentLeaf(), el = leaf?.view.containerEl.querySelector('.inline-title');
				if (leaf?.view.file?.path !== ${JSON.stringify(path)} || !el?.isContentEditable) return null;
				const scroller = leaf.view.containerEl.querySelector('.cm-scroller'), scrollTopBefore = scroller?.scrollTop;
				el.scrollIntoView({ block: 'center' });
				await new Promise(resolve => requestAnimationFrame(() => resolve()));
				const b = el.getBoundingClientRect(), x = b.left + Math.min(b.width / 2, 100), y = b.top + b.height / 2;
				const hit = document.elementFromPoint(x, y);
				if (hit?.closest('.inline-title') !== el) return { blocked: true, notice: !!hit?.closest('.notice'), dismissibleNotice: !!hit?.closest('.notice') && !hit.closest('a,button,.notice-cta'), hit: hit?.className, x, y };
				if (!window.__titleRenameListener) {
					window.__titleRenameListener = true;
					for (const type of ['pointerdown', 'pointerup']) window.addEventListener(type, event => {
						const current = app.workspace.getMostRecentLeaf(), title = current?.view.containerEl.querySelector('.inline-title');
						const record = { path: current?.view.file?.path, title: event.target.closest?.('.inline-title') === title, x: event.clientX, y: event.clientY };
						window.__titleRenamePointer[type] = record;
						window.__yt?.rec('input.title-pointer', { type, ...record });
					}, true);
				}
				window.__titleRenamePointer = {};
				return { x, y, scrollTopBefore };
			})()`);
			if (!p || p.blocked) {
				blockedPolls++; if (p?.notice) noticePolls++;
				appendFileSync(join(w.out, 'title-focus-blocked.ndjson'), `${JSON.stringify({ device: d.name, path, attempt, point: p })}\n`);
				// Native notices pause their timeout while hovered. Dismiss the
				// plain notice body with real input, then acquire the title anew.
				// Never activate a notice button/link or send rename text here.
				if (p?.dismissibleNotice) {
					await d.o.clickAt(p.x, p.y);
					w.cover('rename.title.noticeDismissed');
				}
				return null;
			}
			return p;
		}, { what: `unobstructed native title for ${path}` });
		await d.o.clickAt(point.x, point.y);
		const receipt = await d.ev(`(() => {
			const leaf = app.workspace.getMostRecentLeaf(), title = leaf?.view.containerEl.querySelector('.inline-title');
			return { path: leaf?.view.file?.path, focused: document.activeElement === title, events: window.__titleRenamePointer };
		})()`);
		appendFileSync(join(w.out, 'title-focus.ndjson'), `${JSON.stringify({ device: d.name, path, attempt, point, receipt, blockedPolls, noticePolls })}\n`);
		if (receipt.path === path && receipt.focused && ['pointerdown', 'pointerup'].every(type => receipt.events?.[type]?.title && receipt.events[type].path === path)) {
			w.cover('rename.title.nativePointer');
			if (noticePolls) w.cover('rename.title.noticeBlocked');
			if (attempt) w.cover('rename.title.focusRetry');
			return;
		}
	}
	throw new HarnessError(`${d.name}: native title pointer/focus was not acknowledged for ${path}`);
}

async function rename(w, d, a) {
	const isFolder = !w.model.has(a.path);
	const to = join2(dirOf(a.path), a.newName + (isFolder ? "" : ".md"));
	await d.front();
	if (a.via === "explorer") {
		await d.rightClickRow(a.path);
		await d.menuItem("Rename");
		await waitFor(() => d.ev(`!!document.querySelector("[contenteditable=true].nav-file-title-content, [contenteditable=true].nav-folder-title-content")`), { what: "rename editor in the explorer" });
		await waitFor(() => d.ev(`(() => { const v = app.workspace.getLeavesOfType('file-explorer')[0].view; return app.keymap.windowScopes.get(window)?.scope === v.fileRenameScope; })()`), { what: "native explorer rename owns the keyboard before input" });
		await typeName(d, a.newName);
	} else {
		await onPath(d, a.path);
		if (a.via === "palette") await d.o.palette("Rename file");
		else await focusInlineTitle(w, d, a.path);
		// The palette's "Rename file" focuses the inline title, or opens a "Note title" modal (a textarea) when the title is scrolled out of view; a click on the inline title edits in place.
		await waitFor(() => d.ev(`document.activeElement?.classList.contains("inline-title") || !!document.querySelector(".modal .rename-textarea")`), { what: "title editor focused" });
		await typeName(d, a.newName);
	}
	if (isFolder) await waitDisk(d, (disk) => hasDir(disk, to), `folder ${to} exists on disk`); else await waitPath(d, to, true);
	const moved = w.rename(a.path, to);
	if (isFolder) {
		// folder-notes (syncFolderName) renames the folder's note with the folder.
		const oldNote = `${to}/${base(a.path)}.md`;
		if (w.model.has(oldNote)) {
			const nn = `${to}/${a.newName}.md`;
			await waitPath(d, nn, true);
			w.rename(oldNote, nn);
		}
	}
	if (!isFolder) await waitPath(d, a.path, false);
}

async function pickFolder(d, folder) {
	await d.o.find(".prompt-input");
	await d.o.insertText(folder || "/");
	const p = await waitFor(() => d.ev(`(() => {
		for (const el of document.querySelectorAll(".prompt .suggestion-item")) {
			const t = el.innerText.trim();
			if (t !== ${JSON.stringify(folder || "/")}) continue;
			const b = el.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
		}
		return null;
	})()`), { what: `folder suggestion ${folder || "/"}` });
	await d.o.clickAt(p.x, p.y);
}

async function move(w, d, a) {
	const isFolder = !w.model.has(a.path);
	let to = join2(a.to, a.path.split("/").pop());
	// The native folder picker allocates a numbered name when even an empty
	// directory occupies the destination. Remote file moves can leave such a
	// directory behind. Resolve from pre-input filesystem state, never from
	// the resulting move or note contents.
	if (isFolder && a.via === "menu") {
		const requested = to;
		for (let n = 1; existsSync(join(d.vault, to)); n++) to = `${requested} ${n}`;
	}
	await d.front();
	if (a.via === "drag") await d.dragRow(a.path, a.to, { wheelAfterHover: a.dragWheel ?? 0 });
	else if (a.via === "menu") { await d.rightClickRow(a.path); await d.menuItem(isFolder ? "Move folder to" : "Move file to"); await pickFolder(d, a.to); }
	else { await onPath(d, a.path); await d.o.palette("Move current file to another folder"); await pickFolder(d, a.to); }
	await waitPath(d, isFolder ? [...w.model.keys()].find((k) => k.startsWith(`${a.path}/`)).replace(a.path, to) : to, true);
	w.rename(a.path, to);
}

async function create(w, d, a) {
	await d.front();
	if (a.dir) { await d.rightClickRow(a.dir); await d.menuItem("New note"); } else await d.o.palette("Create new note");
	const created = await waitFor(async () => { const l = await d.recent(); return l?.path && /Untitled/.test(l.path) ? l.path : null; }, { what: "new note open" });
	const final = join2(a.dir, `${a.name}.md`);
	w.lineage.set(created, [{ base: "", tokens: new Set() }]);
	await waitFor(() => d.ev(`document.activeElement?.classList.contains("inline-title")`), { what: "inline title focused (new note)" });
	await typeName(d, a.name);
	await waitPath(d, final, true);
	w.add(final, "");
	w.lineage.set(created, w.lineage.get(final));
}

async function mkdir(w, d, a) {
	await d.front();
	if (a.parent) { await d.rightClickRow(a.parent); await d.menuItem("New folder"); } else await d.o.palette("Files: Create new folder");
	await waitFor(() => d.ev(`!!document.querySelector("[contenteditable=true].nav-folder-title-content")`), { what: "new folder name editor" });
	await typeName(d, a.name);
	await waitDisk(d, () => existsSync(join(d.vault, join2(a.parent, a.name))), "folder exists");
	w.dirs.add(join2(a.parent, a.name));
}

async function del(w, d, a) {
	const isFolder = !w.model.has(a.path);
	const gone = [...w.model.keys()].filter((k) => k === a.path || k.startsWith(`${a.path}/`));
	// The native save and trash share an asynchronous adapter queue. Observe the
	// actual input ordering; never infer a re-creation from resulting disk bytes.
	if (!isFolder) await beginNativeDelete(d, a.path);
	await d.front();
	let release;
	try {
		if (a.nativeQueue) {
			if (isFolder || typeof a.typed?.text !== "string") throw new HarnessError("native queue control requires declared typing into one note");
			release = holdNativeIo(d, w.out);
			// A real sidebar command schedules Obsidian's own layout write.
			// Its private configuration FIFO keeps the native I/O pending;
			// no app API or adapter promise is replaced by the harness.
			await d.o.palette("Toggle left sidebar");
			await waitFor(() => d.ev(`window.__nativeDeleteObservation.events.some(e => e.kind === 'queue.write' && !window.__nativeDeleteObservation.events.some(c => c.kind === 'queue.write.complete' && c.start === e.seq))`), { what: "pending native workspace write before typing and delete" });
			await typeText(w, d, { ...a.typed, path: a.path });
			await d.o.press("s", d.o.MOD);
			await waitFor(() => d.ev("window.__nativeDeleteObservation.events.some(e => e.kind === 'read' && (/\\.save\\b.*app\\.js:/.test(e.stack) || e.stack.includes('app://obsidian.md/app.js:1:2808553')))"), { what: "native save read before queued deletion" });
			w.cover("delete.native-queue-control");
		}
		if (a.via === "menu") { await d.rightClickRow(a.path); await d.menuItem("Delete"); }
		else { await onPath(d, a.path); await d.o.palette("Delete current file"); }
		if (release) await waitFor(() => d.ev("window.__nativeDeleteObservation.events.some(e => e.kind === 'trashLocal')"), { what: "native trash enqueued before releasing filesystem workers" });
	} finally { if (release) await release(); }
	const nativeEvents = isFolder ? [] : await finishNativeDelete(d);
	const expected = w.model.get(a.path);
	const recreated = expected && !expected.par.size && !expected.may.length && nativeDeleteRecreation(nativeEvents, expected.text);
	if (!isFolder) appendFileSync(join(w.out, "native-delete-windows.ndjson"), `${JSON.stringify({ device: d.name, path: a.path, events: nativeEvents, recreated })}\n`);
	// The file in Obsidian's trash is the lasting sign of the delete (the path itself may be re-created at once, which is
	// for the oracle's settle to judge: polling for its absence would miss a short gap).
	// The deleted notes are in Obsidian's trash (.trash), their last text intact.
	const trash = join(d.vault, ".trash");
	const have = () => { const out = new Map(); (function walk(dd) { if (!existsSync(dd)) return; for (const n of readdirSync(dd)) { const p = join(dd, n); if (statSync(p).isDirectory()) walk(p); else out.set(n, [...(out.get(n) ?? []), readFileSync(p, "utf8")]); } })(trash); return out; };
	// sync-contract §3/§4: an edit the deleting device had not seen (typed on a device that was offline) restores the
	// file with that edit: the model keeps the file (its text, token included) and only checks the trash copy exists.
	for (const k of gone) {
		const name = k.split("/").pop();
		try { await waitFor(() => (have().get(name) ?? []).some((t) => acceptable(t, w.lineage.get(k))), { timeoutMs: 8000, what: `${k} in the trash` }); }
		catch { w.violate({ kind: "trash-missing-or-wrong", dev: d.name, path: k, trashHolds: (have().get(name) ?? []).map((t) => ({ len: t.length, isTextOf: w.whose(t) })) }); }
	}
	if (a.expectRestore) w.cover("delete.restore-expected");
	else if (recreated) w.cover("delete.native-save-recreated");
	else w.remove(a.path);
}

async function undoRedo(w, d, a) {
	await d.front();
	const l = await onPath(d, a.path);
	await focusEditor(w, d);
	const before = (await d.recent()).text;
	await d.o.press("z", d.o.MOD | (a.redo ? MOD_SHIFT : 0));
	await sleep(300);
	const after = (await d.recent()).text;
	if (after === before) return;
	// Undo returns to an earlier text of the file (a replace's undo brings back what it replaced): any version it had.
	if (!acceptable(after, w.lineage.get(a.path))) {
		w.violate({ kind: "undo-wrong-text", dev: d.name, path: a.path, beforeLen: before.length, afterLen: after.length, isTextOf: w.whose(after) });
		return;
	}
	w.rebase(a.path, after);
}

async function pasteText(w, d, a) {
	await d.front();
	await onPath(d, a.path);
	const text = blob(a.seed, a.size);
	await d.ev(`navigator.clipboard.writeText(${JSON.stringify(text)})`); // setup: the clipboard holds what a person copied
	await focusEditor(w, d);
	await d.o.press("End", d.o.MOD);
	const before = (await d.recent()).text.length;
	await d.o.c.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "v", code: "KeyV", windowsVirtualKeyCode: 86, modifiers: d.o.MOD, commands: ["paste"] });
	await d.o.c.send("Input.dispatchKeyEvent", { type: "keyUp", key: "v", code: "KeyV", modifiers: d.o.MOD });
	await waitFor(async () => ((await d.recent()).text.length > before), { what: "paste landed in the editor" });
	w.typed(a.path, text, a.how ?? "must");
}

async function replaceAll(w, d, a) {
	await d.front();
	await onPath(d, a.path);
	await focusEditor(w, d);
	await d.o.press("a", d.o.MOD);
	const text = a.clear ? "" : blob(a.seed, a.size);
	if (a.clear) await d.o.press("Backspace"); else await d.o.insertText(text);
	await waitFor(async () => (await d.recent()).text === text, { what: "replace landed in the editor" });
	w.rebase(a.path, text);
}

async function external(w, d, a) {
	const abs = (p) => join(d.vault, p);
	if (a.watchFolders) {
		const snapshot = await d.ev(`(() => {
			const a = app.vault.adapter;
			return { watchers: Object.keys(a.watchers ?? {}), folders: Object.entries(a.files ?? {}).filter(([, f]) => f.type === 'folder').map(([p]) => p) };
		})()`);
		appendFileSync(join(w.out, "folder-watchers.ndjson"), `${JSON.stringify({ device: d.name, ...a.watchFolders, ...snapshot })}\n`);
	}
	let overlap = false;
	if (a.expectOverlap) {
		const expected = w.model.get(a.path);
		if (!expected || expected.par.size || expected.may.length) throw new HarnessError("external overlap needs an exact modeled editor branch");
		// Observe acknowledgement, never create it through a plugin call. Dirty editor + older disk + confirmed
		// replica is the real overlap window; a save that already completed is an ordinary outside edit instead.
		await waitFor(() => d.ev(`(() => {
			const r = app.plugins.plugins.yaos.controller.runtime, v = app.workspace.getMostRecentLeaf().view;
			const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
			return s?.state === "bound" && !s.client.pending && s.doc?.mirror?.text.toString() === ${JSON.stringify(expected.text)};
		})()`), { what: "editor branch confirmed before overlapping outside edit" });
		const dirty = await d.ev("app.workspace.getMostRecentLeaf().view.dirty === true");
		overlap = dirty && readFileSync(abs(a.path), "utf8") !== expected.text;
		if (!overlap) w.cover("external.already-saved-before-overlap");
	}
	if (a.kind === "append") {
		const before = readFileSync(abs(a.path), "utf8");
		if (!acceptable(before, w.lineage.get(a.path) ?? [])) throw new HarnessError("outside append encountered an unmodeled disk version");
		const disk = before + a.text; // predetermined by this operation; never infer expected bytes from its result
		// Write the exact modeled outside branch. An O_APPEND after reading can append to a newer
		// native save instead, making the operation's actual bytes differ from the predetermined D.
		appendFileSync(join(w.out, "external-writes.ndjson"), `${JSON.stringify({ path: a.path, before, disk, overlap, editor: w.model.get(a.path).text })}\n`);
		writeFileSync(abs(a.path), disk);
		if (overlap) w.expectExternalOverlap(a.path, disk);
		else w.typed(a.path, a.text, a.how ?? "must");
	}
	else if (a.kind === "prepend") {
		// An edit far from the end (another tool's change at the top): a line before the file's first line, whatever is on disk.
		const line = `${a.text}\n`;
		writeFileSync(abs(a.path), line + readFileSync(abs(a.path), "utf8"));
		const e = w.model.get(a.path);
		e.text = line + e.text;
		const lin = w.lineage.get(a.path);
		for (const v of [...lin]) lin.push({ ...v, base: line + v.base, tokens: new Set(v.tokens), linkRenames: v.linkRenames?.slice() });
	}
	else if (a.kind === "overwrite") {
		const before = readFileSync(abs(a.path), "utf8"), disk = blob(a.seed, a.size);
		if (!acceptable(before, w.lineage.get(a.path) ?? [])) throw new HarnessError("outside overwrite encountered an unmodeled disk version");
		// Derive permitted bytes from all three inputs before issuing the outside write.
		if (overlap) w.expectExternalMerge(a.path, before, disk); else w.rebase(a.path, disk);
		appendFileSync(join(w.out, "external-writes.ndjson"), `${JSON.stringify({ path: a.path, before, disk, overlap })}\n`);
		writeFileSync(abs(a.path), disk);
	}
	else if (a.kind === "delete") { rmSync(abs(a.path)); w.remove(a.path); }
	else if (a.kind === "rename") { const to = join2(dirOf(a.path), a.newName + ".md"); renameSync(abs(a.path), abs(to)); w.rename(a.path, to, { links: false }); /* Obsidian sees a delete and a create: no link update */ }
	else if (a.kind === "create") { const t = blob(a.seed, a.size); mkdirSync(join(d.vault, dirOf(a.path)), { recursive: true }); writeFileSync(abs(a.path), t); w.add(a.path, t); }
	else throw new HarnessError(`external: ${a.kind}`);
}

/** Select the intended root pane with a native click on non-interactive space. */
async function focusRoot(w, d) {
	await d.front();
	const target = await d.ev(`(() => {
		const leaf = app.workspace.getMostRecentLeaf();
		if (!leaf || app.workspace.isInSidebar(leaf)) return null;
		if (app.workspace.activeLeaf === leaf) return { id: leaf.id, already: true };
		const info = { id: leaf.id, type: leaf.view.getViewType(), mode: leaf.view.getMode?.(), fromSidebar: !!app.workspace.activeLeaf && app.workspace.isInSidebar(app.workspace.activeLeaf) };
		if (info.type === 'markdown' && info.mode === 'source') return { ...info, command: 'Focus on last note' };
		const el = leaf.view.contentEl ?? leaf.view.containerEl, b = el.getBoundingClientRect();
		const safe = '.view-content,.cm-scroller,.cm-editor,.cm-sizer,.markdown-preview-view,.markdown-reading-view,.markdown-source-view,.markdown-preview-sizer,.empty-state,.empty-state-container';
		for (const x of [b.left + 4, b.right - 4, b.left + b.width / 2]) for (const y of [b.top + 4, b.bottom - 4, b.top + b.height / 2]) {
			const top = document.elementFromPoint(x, y);
			if (top && el.contains(top) && top.matches(safe) && !top.closest('a,button,input,textarea,select,[role="button"],.clickable-icon')) {
				return { ...info, x, y };
			}
		}
		return null;
	})()`);
	if (!target) throw new HarnessError("no non-interactive root-pane point to focus");
	if (target.already) return target;
	if (target.command) await d.o.palette(target.command);
	else await d.o.clickAt(target.x, target.y);
	await waitFor(() => d.ev(`app.workspace.activeLeaf?.id === ${JSON.stringify(target.id)} && !app.workspace.isInSidebar(app.workspace.activeLeaf)`), { what: "native input selects the intended root pane" });
	w.cover(target.command ? "view.nativeRootCommandFocus" : "view.nativeRootPointerFocus");
	if (target.fromSidebar) w.cover("view.rootFocusFromSidebar");
	if (target.type === "empty") w.cover("view.emptyRootFocus");
	if (target.mode === "preview") w.cover("view.previewRootFocus");
	return target;
}

const view = {
	async editorend(w, d, a) {
		await d.front();
		await onPath(d, a.path);
		await focusEditor(w, d);
		await d.o.press("End", d.o.MOD);
		await waitFor(() => d.ev(`(() => {
			const e = app.workspace.getMostRecentLeaf()?.view.editor, c = e?.getCursor();
			return !!e && c.line === e.lastLine() && c.ch === e.getLine(c.line).length;
		})()`), { what: "native End reaches the end of the intended editor" });
		await d.ev("new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))");
		const centerLink = await editorCenterLink(d);
		appendFileSync(join(w.out, "editor-end-windows.ndjson"), `${JSON.stringify({ device: d.name, path: a.path, centerLink, currentPath: (await d.recent())?.path })}\n`);
		w.cover("editor.nativeEnd");
		if (centerLink) w.cover("editor.centerLinkWindow");
	},
	async filespane(w, d) {
		await d.front();
		await d.o.click('.workspace-tab-header[aria-label="Files"]');
		await waitFor(() => d.ev(`app.workspace.activeLeaf?.view.getViewType() === 'file-explorer' && app.workspace.isInSidebar(app.workspace.activeLeaf)`), { what: "native Files tab owns the sidebar context" });
		w.cover("view.filesSidebarActive");
	},
	async searchpane(w, d) {
		await d.front();
		await d.o.click('.workspace-tab-header[aria-label="Search"]');
		await waitFor(() => d.ev(`(() => {
			const rect = type => app.workspace.getLeavesOfType(type)[0]?.view.containerEl.getBoundingClientRect();
			const search = rect('search'), files = rect('file-explorer');
			return !!search && search.width > 0 && search.height > 0 && !!files && files.width === 0 && files.height === 0;
		})()`), { what: "native Search tab hides the explorer" });
		w.cover("explorer.hiddenBySearch");
	},
	async newtab(w, d) { await focusRoot(w, d); await d.o.palette("New tab"); },
	async copyPath(w, d, a) {
		await d.front();
		await onPath(d, a.path);
		await focusRoot(w, d);
		await d.o.palette("Copy current file path from vault folder");
		await waitFor(() => d.ev(`[...document.querySelectorAll('.notice')].some(el => { const b = el.getBoundingClientRect(); return b.width > 0 && b.height > 0; })`), { what: "native copy-path notice is visible" });
		w.cover('notice.nativeCopyPath');
	},
	async closetab(w, d) { await focusRoot(w, d); await d.o.press("w", d.o.MOD); },
	async nexttab(w, d) { await focusRoot(w, d); await d.o.palette("Go to next tab"); },
	async split(w, d) {
		await d.front();
		if ((await d.recent())?.mode === "preview") w.cover("split.previewContext");
		if (await d.ev(`!!app.workspace.activeLeaf && app.workspace.isInSidebar(app.workspace.activeLeaf)`)) {
			if (!(await d.ev(`app.commands.commands['workspace:split-vertical'].checkCallback(true)`))) w.cover("split.sidebarDisabled");
		}
		if ((await focusRoot(w, d)).fromSidebar) w.cover("split.nativeNoteFocus");
		const leaves = (await d.leaves()).length;
		await d.o.palette("Split right");
		await waitFor(async () => (await d.leaves()).length === leaves + 1, { what: "native Split right creates one root leaf" });
		w.cover("split.nativeRootLeaf");
	},
	async back(w, d) { await focusRoot(w, d); await d.o.palette("Navigate back"); },
	async forward(w, d) { await focusRoot(w, d); await d.o.palette("Navigate forward"); },
	async togglemode(w, d) {
		await focusRoot(w, d);
		const before = await d.recent();
		await d.o.press("e", d.o.MOD);
		await waitFor(async () => { const after = await d.recent(); return after?.path === before?.path && after?.mode !== before?.mode; }, { what: "native command actually changes the note mode" });
		w.cover("view.modeChanged");
	},
};

async function reconnectReady(d) {
	await waitFor(async () => { try { await d.connect(); return await d.ev(`!!window.app?.workspace?.layoutReady && !!app.plugins?.plugins?.yaos`); } catch { return false; } }, { timeoutMs: 90_000, pollMs: 500, what: `${d.name} back after reload/restart` });
}

async function reload(w, d, a) {
	await d.front();
	if (a.typed) await typeText(w, d, { path: a.typed.path, text: a.typed.text, how: "may" });
	await d.o.palette("Reload app without saving");
	await sleep(1500);
	await reconnectReady(d);
}

async function restart(w, d, a) {
	if (a.typed) { await d.front(); await typeText(w, d, { path: a.typed.path, text: a.typed.text, delay: a.typed.delay, how: a.how === "kill9" ? "may" : "must" }); }
	if (a.confirmDurable) {
		const before = await waitFor(() => d.ev(`(() => {
			const r = app.plugins.plugins.yaos.controller.runtime, v = app.workspace.getMostRecentLeaf().view;
			const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
			const editor = v.editor.getValue(), durable = s?.doc?.mirror?.durable?.toString();
			return s?.state === "bound" && !s.client.pending && durable === editor ?
			 { path: v.file.path, editor, durable, saved: v.lastSavedData, appUptimeMs: performance.now(), backend: window.require('electron').remote.safeStorage.getSelectedStorageBackend() } : null;
		})()`), { what: "actual durable editor prefix before process kill" });
		appendFileSync(join(w.out, "process-crash.ndjson"), `${JSON.stringify({ device: d.name, ...before })}\n`);
		w.cover("processCrash.durable-prefix");
	}
	if (a.how === "kill9") { await kill9(d.name); w.cover("processCrash.kill9"); }
	else {
		// Exercise Obsidian's user close path, which awaits its saves. CDP Browser.close can terminate Electron
		// while the save read is still waiting for its disk write, so it cannot prove graceful-quit durability.
		await d.front();
		await Promise.race([d.o.click(".titlebar-button.mod-close"), d.o.c.closed]);
		await waitFor(async () => { try { await fetch(`http://127.0.0.1:${d.port}/json/version`); return false; } catch { return true; } }, { timeoutMs: 30_000, what: `${d.name} quit` });
		await sleep(500);
	}
	await relaunch(d.name);
	await reconnectReady(d);
	d.relaunchReadyAt = performance.now();
	if (a.confirmDurable) {
		const status = await waitFor(() => d.ev(`(() => {
			const s = app.plugins.plugins.yaos.controller.status();
			return s?.relay.connected ? { phase: s.phase, keyMissing: s.e2ee?.keyMissing ?? null } : null;
		})()`), { timeoutMs: 60_000, what: "fresh process reconnects with its enrolled key" });
		appendFileSync(join(w.out, "process-recovery.ndjson"), `${JSON.stringify({ device: d.name, ...status })}\n`);
		if (status.phase === "key-missing") w.violate({ kind: "encryption-key-missing-after-process-crash", dev: d.name, reason: status.keyMissing });
	}
}

async function net(w, d, a) {
	mkdirSync(join(d.blockFile, ".."), { recursive: true });
	if (w.networkRecording) w.networkRecording.cut(d, a.up !== false, { action: a });
	if (a.up === false) {
		if (!w.networkRecording) writeFileSync(d.blockFile, "");
		await waitFor(async () => !/YAOS: synced/.test(await d.status()), { timeoutMs: 60_000, what: `${d.name} notices the network is gone` }).catch(() => w.cover("net.status-never-changed"));
	} else if (!w.networkRecording) rmSync(d.blockFile, { force: true });
}

async function pluginCycle(w, d, a) {
	await d.front();
	const openSettings = async () => {
		if (a.fast) await d.o.press(",", d.o.MOD); else await d.o.palette("Open settings");
		await d.o.click(".vertical-tab-nav-item", "Community plugins");
	};
	if (a.typed) await typeText(w, d, { ...a.typed, delay: 0, awaitBound: true });
	if (a.confirmPrefix) await waitFor(() => d.ev(`(() => {
		const r = app.plugins.plugins.yaos.controller.runtime, v = app.workspace.getMostRecentLeaf().view;
		const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
		return s?.state === "bound" && !s.client.pending && s.doc?.mirror?.durable?.toString() === v.editor.getValue();
	})()`), { what: "confirmed durable prefix before disabling the plugin" });
	const before = a.after ? await d.ev(`(() => {
		const v = app.workspace.getMostRecentLeaf().view;
		const r = app.plugins.plugins.yaos.controller.runtime, s = [...r.bindings.slots.values()].find(s => s.view.view === v);
		return { saved: v.lastSavedData, editor: v.editor.getValue(), dirty: v.dirty === true, state: s?.state,
		 replica: s?.doc?.mirror?.text.toString() ?? null, durable: s?.doc?.mirror?.durable?.toString() ?? null, pending: s?.client?.pending ?? null };
	})()`) : null;
	await openSettings();
	const toggle = async () => {
		const p = await waitFor(() => d.ev(`(() => { for (const it of document.querySelectorAll(".setting-item.mod-toggle")) { if (!/^YAOS v/.test(it.querySelector(".setting-item-name")?.innerText.trim() ?? "")) continue; const c = it.querySelector(".checkbox-container"); c.scrollIntoView({ block: "center" }); const b = c.getBoundingClientRect(); return { x: b.left + b.width / 2, y: b.top + b.height / 2 }; } return null; })()`), { what: "YAOS in the plugin list" });
		await d.o.clickAt(p.x, p.y);
	};
	await toggle();
	await waitFor(() => d.ev(`!app.plugins.plugins.yaos`), { what: "YAOS disabled" });
	w.cover("plugin.disabled");
	if (a.after) {
		// From a plugin toggle, the first native Escape focuses Settings' search input. The next closes it.
		for (let i = 0; i < 4 && await d.ev('!!document.querySelector(".mod-settings")'); i++) await d.o.press("Escape");
		await waitFor(() => d.ev('!document.querySelector(".mod-settings")'), { what: "settings closed while plugin disabled" });
		await typeText(w, d, { ...a.after, delay: 0 });
		await openSettings();
		const after = await d.ev(`(() => { const v = app.workspace.getMostRecentLeaf().view; return { saved: v.lastSavedData, editor: v.editor.getValue(), dirty: v.dirty === true }; })()`);
		appendFileSync(join(w.out, "plugin-cycle.ndjson"), `${JSON.stringify({ device: d.name, before, after })}\n`);
		if (before.dirty && after.dirty && before.saved === after.saved && before.saved !== before.editor && after.editor !== before.editor) w.cover("plugin.dirty-prefix-window");
		// Reopening native Settings can save E before re-enable. That does not remove the need to retain
		// the prefix's confirmed ancestry: the failing real trace saved E and still falsely conflict-copied it.
		if (before.dirty && before.saved !== before.editor && before.state === "bound" && !before.pending && before.replica === before.editor && before.durable === before.replica && after.editor !== before.editor && after.editor.startsWith(before.editor)) w.cover("plugin.confirmed-prefix-window");
	}
	await sleep(a.offMs ?? 1500);
	await toggle();
	await waitFor(() => d.ev(`!!app.plugins.plugins.yaos?.controller?.runtime`), { timeoutMs: 30_000, what: "YAOS enabled" });
	w.cover("plugin.enabled");
	for (let i = 0; i < 5 && (await d.ev(`!!document.querySelector(".modal-container")`)); i++) {
		await d.o.click(".modal-container .modal-close-button").catch(() => d.o.press("Escape"));
		await sleep(400);
	}
	await waitFor(async () => !(await d.ev(`!!document.querySelector(".modal-container")`)), { what: "settings closed" });
}

async function engineRestart(w, d) {
	// Observe identity only; the actual restart is the user's command, never a plugin method call.
	await d.ev("window.__yaosObservedRuntime = app.plugins.plugins.yaos.controller.runtime; true");
	await d.front();
	await d.o.palette("YAOS: Restart sync engine");
	await waitFor(() => d.ev(`(() => { const r = app.plugins.plugins.yaos?.controller?.runtime; return !!r && r !== window.__yaosObservedRuntime && r.engine.isReady; })()`), { timeoutMs: 90_000, what: "replacement sync engine ready" });
	await waitFor(() => d.ev(`(() => {
		const r = app.plugins.plugins.yaos.controller.runtime;
		const v = app.workspace.getMostRecentLeaf()?.view;
		const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
		return s?.state === "bound" && !s.client.pending;
	})()`), { timeoutMs: 30_000, what: "replacement engine has acknowledged the surviving editor" });
	await d.ev('delete window.__yaosObservedRuntime; window.__yt?.rec("trace.session", { reason: "engine-restart" })');
	w.cover("engineRestart.replaced");
}

async function workerCrash(w, d, a) {
	const worker = await waitFor(async () => {
		for (const sessionId of d.workerSessions.keys()) {
			const name = await d.o.c.evaluate("self.name", { sessionId }).catch(() => null);
			if (name === "yaos-engine") return sessionId;
		}
		return null;
	}, { what: "YAOS's named native worker target" });
	if (a.prefix) {
		// The preceding step retains its full oracle checks. Establish a fresh
		// native prefix here, after tracer/oracle/worker-discovery round trips,
		// so those observers cannot consume the uncommitted fault window.
		await typeText(w, d, { ...a.prefix, how: "must", delay: 0, continueFocused: true });
		await waitFor(() => d.ev(`(() => {
			const r = app.plugins.plugins.yaos.controller.runtime;
			const v = app.workspace.getMostRecentLeaf().view;
			const slot = [...r.bindings.slots.values()].find(s => s.view.view === v);
			const replica = slot?.doc?.mirror?.text.toString(), durable = slot?.doc?.mirror?.durable?.toString();
			return slot?.state === 'bound' && !slot.client.pending && replica === v.editor.getValue()
				&& typeof durable === 'string' && replica.startsWith(durable) && durable.length < replica.length
				&& slot.doc.mirror.recoveryBytes > 0;
		})()`), { timeoutMs: 1000, pollMs: 1, what: "native fault prefix acknowledged with actual uncommitted recovery bytes" });
		w.cover("workerCrash.nativeUncommittedPrefix");
	}
	if (a.typed) await typeText(w, d, { ...a.typed, how: "must", delay: 0, continueFocused: true });
	const before = await d.ev(`(() => {
		const r = app.plugins.plugins.yaos.controller.runtime;
		const v = app.workspace.getMostRecentLeaf().view;
		const s = [...r.bindings.slots.values()].find(s => s.view.view === v);
		return { path: v.file.path, state: s?.state, editor: v.editor.getValue(), saved: v.lastSavedData, replica: s?.doc?.mirror?.text.toString() ?? null, durable: s?.doc?.mirror?.durable?.toString() ?? null, recoveryBytes: s?.doc?.mirror?.recoveryBytes ?? 0, pending: s?.client?.pending ?? null };
	})()`);
	appendFileSync(join(w.out, "worker-crash.ndjson"), `${JSON.stringify({ device: d.name, ...before })}\n`);
	// Fault injection into the actual native worker: an uncaught task error exercises Worker.onerror and the
	// production fatal-stop path. No YAOS method, simulated carrier, editor mutation, or fake is involved.
	await d.o.c.evaluate('setTimeout(() => { throw new Error("YAOS bench worker fault"); }, 0)', { sessionId: worker });
	await waitFor(() => d.ev("app.plugins.plugins.yaos.controller.runtime.engine.isStopped"), { timeoutMs: 30_000, what: "native worker failure detected" });
	w.cover("workerCrash.detected");
	if (before.pending) w.cover("workerCrash.pending");
	if (before.replica !== null && before.saved !== before.replica && before.editor !== before.replica) w.cover("workerCrash.savedAndEditorStraddleReplica");
	if (a.after) await typeText(w, d, { ...a.after, how: "must", delay: 0 });
	if (a.recover === false) w.cover("workerCrash.leftStopped");
	else await engineRestart(w, d);
}

export const OPS = { open, type: typeText, rename, move, create, mkdir, delete: del, undo: undoRedo, paste: pasteText, replace: replaceAll, external, reload, restart, net, plugin: pluginCycle, engineRestart, workerCrash, ...view };
