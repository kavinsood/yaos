import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, Text } from "@codemirror/state";
import type { EditorBinding, EditorBindingSpec, ViewEvent } from "../ports/workspace";
import { ObsidianWorkspace, type EditorAdapter, type FileRefLike, type MarkdownViewLike, type WorkspaceLike } from "./obsidianWorkspace";
import { BindingManager } from "./binding";
import { VirtualClock } from "../sim/clock";
import { SimBodyEngine } from "../sim/bodyEngine";
import type { DocId } from "../core/types";

const textOf = (s: string) => Text.of(s.split("\n"));

/** A TFile: one object per file, renamed in place (its path changes, the object stays). */
class FakeFile implements FileRefLike {
	constructor(public path: string) {}
}

/**
 * An Obsidian Editor over a CodeMirror EditorView stand-in. Reading its whole value is the O(N) call the adapter must
 * never make. setState is EditorView.setState: view plugins are destroyed, so a live collab binding gets onReset
 * (collab.ts). dispatch is a local transaction, reported to a live binding (onLocal).
 */
class FakeEditor {
	doc = textOf("");
	listener: { spec: EditorBindingSpec; live: boolean } | null = null;
	getValue(): string {
		throw new Error("getValue() called: O(N) read on main");
	}
	setState(text: string): void {
		this.doc = textOf(text);
		const l = this.listener;
		this.listener = null;
		if (l?.live) {
			l.live = false;
			l.spec.onReset();
		}
	}
	dispatch(changes: ChangeSet): void {
		this.doc = changes.apply(this.doc);
		if (this.listener?.live) this.listener.spec.onLocal(changes);
	}
	replaceAll(text: string): void {
		this.dispatch(ChangeSet.of({ from: 0, to: this.doc.length, insert: textOf(text) }, this.doc.length));
	}
}

/**
 * MarkdownView as Obsidian 1.14.5 runs it (app.js, traced on the real app over CDP):
 *  - TextFileView.save(clear): dirty = false; o = getViewData(); skip when lastSavedData === o or null; clear:
 *    data = lastSavedData = null and this.clear() (the editor emptied: EditorView.setState) BEFORE the write; else
 *    data = lastSavedData = o; then the write;
 *  - FileView.loadFile (leaf.openFile -> setViewState, leaf.working): onUnloadFile(old) = save(true); file = null;
 *    file = next; onLoadFile awaits vault.read(next) (workspace events land meanwhile: `gap`); then
 *    lastSavedData = text, setData -> setViewData(text, true), whose MarkdownEditView.set(text, true) is an
 *    EditorView.setState;
 *  - setViewData(text, false) (an external reload) is a diff transaction (MarkdownEditView.set(text, false));
 *  - close: onUnloadFile (save(true)), file = null, editMode.destroy (EditorView.setState of an empty state).
 */
class FakeMarkdownView implements MarkdownViewLike {
	isPlaintext = true;
	editor = new FakeEditor();
	leaf = { working: false };
	dirty = false;
	lastSavedData: string | null = null;
	data: string | null = null;
	mode = "source";
	log: string[] = [];
	siblings: FakeMarkdownView[] = [];
	/** The disk as this view's saves leave it. */
	disk = new Map<string, string>();
	/** What the write awaits (vault.modify: other tasks run meanwhile, the engine's answers among them). */
	writeDelay: () => Promise<void> = () => Promise.resolve();
	/** Recorded 1.15.0 save: clear dirty, await the preceding save, then read the current editor. */
	beforeSaveRead: (() => Promise<void>) | null = null;
	/** A loaded view of `file` with `text` (a fresh view, never loaded: `fresh`). */
	constructor(
		public file: FakeFile | null,
		text = "",
	) {
		if (file) {
			this.editor.doc = textOf(text);
			this.lastSavedData = text;
			this.data = text;
		}
	}
	getViewType(): string {
		return "markdown";
	}
	getMode(): string {
		return this.mode;
	}
	getViewData(): string {
		this.log.push("read-editor");
		return this.editor.doc.toString();
	}
	setViewData(data: string, clear: boolean): void {
		this.log.push(`proto:${clear}:${data}`);
		if (clear) this.editor.setState(data);
		else this.editor.replaceAll(data);
	}
	/** Recorded loadFileInternal control flow; merge output in the captured overlapping append was C + E. */
	async loadFileInternal(file: FakeFile, clear: boolean): Promise<void> {
		const disk = this.disk.get(file.path);
		if (disk === undefined) throw new Error("missing disk fixture");
		await Promise.resolve(); // the real native read yields before examining the dirty editor
		const base = this.lastSavedData;
		this.lastSavedData = disk;
		let incoming = disk;
		if (!clear && base) {
			if (base === disk) return;
			if (this.dirty) {
				const editor = this.getViewData();
				if (editor === disk) return;
				if (editor !== base && this.isPlaintext) incoming = editor + disk.slice(base.length);
			}
		}
		this.data = incoming;
		this.setViewData(incoming, clear);
	}
	clear(): void {
		this.log.push("clear");
		this.editor.setState("");
	}
	/** MarkdownView.onInternalDataChange: quick-preview into the other views of the file, synchronously. */
	onInternalDataChange(): void {
		for (const s of this.siblings) s.setViewData(this.editor.doc.toString(), false);
	}
	async save(clear = false): Promise<void> {
		this.dirty = false;
		if (this.beforeSaveRead) await this.beforeSaveRead();
		const file = this.file;
		if (!file) return;
		const o = this.getViewData();
		if (this.lastSavedData === o || this.lastSavedData === null) return;
		if (clear) {
			this.data = null;
			this.lastSavedData = null;
			this.clear();
		} else {
			this.data = o;
			this.lastSavedData = o;
		}
		await this.writeDelay();
		this.log.push(`write:${o}`);
		this.disk.set(file.path, o);
	}
	/** User typing: a local transaction; the view is dirty (Obsidian's requestSave is debounced). */
	type(text: string): void {
		this.editor.replaceAll(text);
		this.dirty = true;
	}
	async onUnloadFile(): Promise<void> {
		this.log.push("unload");
		await this.save(true);
	}
	async close(): Promise<void> {
		await this.onUnloadFile();
		this.file = null;
		this.editor.setState("");
	}
	/** leaf.openFile(next): `gap` runs while the read of `next` is pending. */
	async openFile(next: FakeFile, text: string, gap?: () => void | Promise<void>): Promise<void> {
		this.leaf.working = true;
		try {
			if (this.file) await this.onUnloadFile();
			this.file = null;
			this.file = next;
			await gap?.();
			this.lastSavedData = text;
			this.data = text;
			this.setViewData(text, true);
		} finally {
			this.leaf.working = false;
		}
	}
}

/** A view whose leaf has not loaded a file yet (lastSavedData null, empty editor), already pointing at `file`. */
function fresh(file: FakeFile): FakeMarkdownView {
	const v = new FakeMarkdownView(null);
	v.file = file;
	return v;
}

class FakeWorkspace implements WorkspaceLike {
	leaves: { view: unknown }[] = [];
	private cbs = new Set<() => unknown>();
	getLeavesOfType(type: string) {
		return type === "markdown" ? this.leaves : [];
	}
	on(_name: string, cb: (x?: unknown) => unknown) {
		this.cbs.add(cb as () => unknown);
		return { cb } as never;
	}
	offref(ref: never): void {
		this.cbs.delete((ref as { cb: () => unknown }).cb);
	}
	fire(): void {
		for (const cb of [...this.cbs]) cb();
	}
	get subscriptions(): number {
		return this.cbs.size;
	}
}

/** collab.ts stand-in: the editor's Text, and an attach that installs a listener and records attach/detach. */
function fakeEditors(log: string[]): EditorAdapter {
	return {
		doc: (editor) => (editor as FakeEditor).doc,
		attach(editor, spec: EditorBindingSpec): EditorBinding {
			const ed = editor as FakeEditor;
			log.push("attach");
			const l = { spec, live: true };
			ed.listener = l;
			return {
				doc: () => ed.doc,
				applyRemote: (c) => {
					if (l.live) ed.doc = c.apply(ed.doc);
				},
				detach: () => {
					if (!l.live) return;
					l.live = false;
					if (ed.listener === l) ed.listener = null;
					log.push("detach");
				},
			};
		},
	};
}

/** later(): queued; the test runs them (a view first seen mid-load is looked at again). */
function laterQueue() {
	const q: (() => void)[] = [];
	return { later: (fn: () => void) => void q.push(fn), run: () => q.splice(0).forEach((fn) => fn()), size: () => q.length };
}

const noSpec: EditorBindingSpec = { onLocal: () => undefined, onReset: () => undefined, onSaveRead: () => undefined };
const fmt = (e: ViewEvent) => (e.t === "closed" ? `closed:${e.viewId}` : `${e.t}:${e.view.viewId}:${e.view.path}${e.t === "file-changed" ? `<-${e.previousPath}` : ""}`);

test("leaf diff emits opened / file-changed (switch, rename, mode switch) / closed with stable ids", async () => {
	const ws = new FakeWorkspace();
	const a = new FakeMarkdownView(new FakeFile("a.md"), "A");
	ws.leaves = [{ view: a }, { view: { getViewType: () => "canvas" } }];
	const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const events: string[] = [];
	const off = w.onViewEvent((e) => events.push(fmt(e)));
	assert.equal(w.listMarkdownViews().length, 1, "existing views are listed, not re-announced");
	const b = new FakeMarkdownView(new FakeFile("b.md"), "B");
	ws.leaves.push({ view: b });
	ws.fire();
	await a.openFile(new FakeFile("c.md"), "C");
	ws.fire();
	(b.file as FakeFile).path = "b2.md"; // a rename: the same TFile, moved in place
	ws.fire();
	b.mode = "preview";
	ws.fire();
	assert.equal(w.listMarkdownViews().find((v) => v.path === "b2.md")?.hasEditor(), false);
	ws.leaves = [{ view: b }];
	ws.fire();
	ws.fire();
	assert.deepEqual(events, [
		"opened:2:b.md",
		"file-changed:1:null<-a.md",
		"file-changed:1:c.md<-null",
		"file-changed:2:b2.md<-b.md",
		"file-changed:2:b2.md<-b2.md",
		"closed:1",
	]);
	off();
	w.dispose();
	assert.equal(ws.subscriptions, 0);
});

test("a file switch reports the next file only once its text is in the editor; in the gap the view reports none and refuses to bind", async () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("a.md"), "text of A");
	ws.leaves = [{ view: v }];
	const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const ref = w.listMarkdownViews()[0];
	assert.ok(ref);
	const seen: string[] = [];
	w.onViewEvent((e) => {
		if (e.t === "file-changed") seen.push(`${e.view.path}: ${e.view.editorDoc()?.toString()}`);
	});
	ref.bind(noSpec, "a.md");
	const b = new FakeFile("b.md");
	await v.openFile(b, "text of B", () => {
		ws.fire(); // active-leaf-change while the read of b.md is pending (traced: reading a 470 kB note takes longer)
		assert.equal(v.file, b);
		assert.equal(v.editor.doc.toString(), "text of A");
		assert.equal(ref.path, null, "view.file is b.md, the editor holds a.md: no file");
		assert.throws(() => ref.bind(noSpec, "b.md"), /does not hold b\.md/);
		assert.throws(() => ref.bind(noSpec, "a.md"), /does not hold a\.md/);
	});
	assert.deepEqual(seen, ["null: text of A", "b.md: text of B"]);
	assert.equal(ref.path, "b.md");
	ref.bind(noSpec, "b.md");
});

test("a view first seen mid-load reports its file only once the load settles; a never-loaded view only after its load", () => {
	const ws = new FakeWorkspace();
	const loading = new FakeMarkdownView(new FakeFile("x.md"), "stale text");
	loading.leaf.working = true; // setViewState running: is the editor's text x.md's yet? Not known.
	const empty = fresh(new FakeFile("y.md"));
	ws.leaves = [{ view: loading }, { view: empty }];
	const q = laterQueue();
	const w = new ObsidianWorkspace(ws, fakeEditors([]), q.later);
	const [r1, r2] = w.listMarkdownViews();
	assert.ok(r1 && r2);
	assert.equal(r1.path, null);
	assert.equal(r2.path, null, "lastSavedData null: no file loaded");
	assert.equal(q.size(), 1, "looked at again later");
	const events: string[] = [];
	w.onViewEvent((e) => events.push(fmt(e)));
	q.run();
	assert.equal(r1.path, null, "still loading");
	loading.leaf.working = false;
	q.run();
	assert.equal(r1.path, "x.md", "the load settled without a load through the wrapper: the editor holds x.md");
	empty.lastSavedData = "y text";
	empty.setViewData("y text", true);
	assert.equal(r2.path, "y.md");
	assert.deepEqual(events, ["file-changed:1:x.md<-null", "file-changed:2:y.md<-null"]);
	assert.equal(q.size(), 0);
});

test("view queries are O(1): the editor's Text, dirty, lastSavedData; never Editor.getValue()", () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("a.md"), "x".repeat(100_000));
	v.lastSavedData = "saved";
	v.dirty = true;
	ws.leaves = [{ view: v }];
	const ref = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later).listMarkdownViews()[0];
	assert.ok(ref);
	assert.equal(ref.editorDoc(), v.editor.doc, "the same immutable Text, not a copy");
	assert.equal(ref.isDirty(), true);
	assert.equal(ref.lastSavedText(), "saved");
	const b = ref.bind(noSpec, "a.md");
	assert.equal(b.doc(), v.editor.doc);
	assert.deepEqual(v.log, [], "nothing read the editor");
});

test("external reload is intercepted on the instance only; default passes through; the wrappers stay until dispose", () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("a.md"));
	const other = new FakeMarkdownView(new FakeFile("z.md"));
	ws.leaves = [{ view: v }];
	const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const ref = w.listMarkdownViews()[0];
	assert.ok(ref);
	let answer: "handled" | "default" = "handled";
	const seen: [string, number | null][] = [];
	const off = ref.interceptExternalReload((incoming, from) => {
		seen.push([incoming, from]);
		return answer;
	});
	assert.ok(Object.prototype.hasOwnProperty.call(v, "setViewData"), "instance wrapper");
	v.setViewData("external 1", false);
	assert.deepEqual(v.log, [], "handled: Obsidian never applies it");
	answer = "default";
	v.setViewData("external 2", false);
	assert.deepEqual(v.log, ["proto:false:external 2"]);
	other.setViewData("x", false);
	assert.deepEqual(seen, [["external 1", null], ["external 2", null]], "other views are not intercepted; no quick preview: from = null");
	off();
	v.setViewData("external 3", false);
	assert.equal(seen.length, 2, "unintercepted: Obsidian applies it");
	w.dispose();
	for (const k of ["setViewData", "getViewData", "clear", "onInternalDataChange", "loadFileInternal"]) assert.equal(Object.prototype.hasOwnProperty.call(v, k), false, `${k} wrapper removed`);
});

test("recorded native dirty reload delivers original disk bytes before the worker merges", async () => {
	const file = new FakeFile("a.md");
	const native = new FakeMarkdownView(file, "base");
	native.editor.doc = textOf("base editor");
	native.dirty = true;
	native.disk.set(file.path, "base outside");
	await native.loadFileInternal(file, false);
	assert.equal(native.editor.doc.toString(), "base editor outside", "recorded negative: native premerge changed D before setViewData");
	const v = new FakeMarkdownView(file, "base");
	v.editor.doc = textOf("base editor");
	v.dirty = true;
	v.disk.set(file.path, "base outside");
	const ws = new FakeWorkspace();
	ws.leaves = [{ view: v }];
	const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const ref = w.listMarkdownViews()[0]!;
	const seen: string[] = [];
	let saveReads = 0;
	ref.bind({ ...noSpec, onSaveRead: () => saveReads++ }, "a.md");
	ref.interceptExternalReload((text) => { seen.push(text); return "handled"; });
	const pending = v.loadFileInternal(file, false);
	assert.equal(v.isPlaintext, true, "other code never observes a temporary global flag");
	assert.equal(v.getViewData(), "base editor", "ordinary reads still see the real editor");
	assert.equal(saveReads, 1, "an overlapping ordinary read is not mistaken for the awaited native reload");
	await pending;
	assert.equal(saveReads, 1, "the native reload's own read is not marked as a save");
	assert.deepEqual(seen, ["base outside"]);
	assert.equal(v.lastSavedData, "base outside");
	assert.equal(v.editor.doc.toString(), "base editor");
	assert.equal(v.isPlaintext, true);
	w.dispose();
});

test("replica ancestry outlives a wrapper disposal on the same native editor, and dies on a file load", () => {
	const file = new FakeFile("a.md"), v = new FakeMarkdownView(file, "base");
	const ws = new FakeWorkspace(); ws.leaves = [{ view: v }];
	const old = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const state = { docId: "doc-a" as DocId, path: "a.md", text: textOf("base prefix"), recovery: [new Uint8Array([1, 2, 3])] };
	old.listMarkdownViews()[0]!.retainReplicaAncestry(state);
	old.dispose();
	v.editor.replaceAll("base prefix after"); // recorded typing while the plugin is absent
	const next = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const ref = next.listMarkdownViews()[0]!;
	assert.equal(ref.replicaAncestry(), state, "native view carries the original immutable Text and opaque journal without copying");
	assert.equal(ref.replicaAncestry()!.text.toString(), "base prefix");
	v.setViewData("newly loaded bytes", true);
	assert.equal(ref.replicaAncestry(), null, "a new load invalidates the old ancestry even at the same path");
	next.dispose();
});

test("a same-path replacement TFile cannot inherit another native file's replica ancestry", () => {
	const v = new FakeMarkdownView(new FakeFile("a.md"), "base");
	const ws = new FakeWorkspace(); ws.leaves = [{ view: v }];
	const old = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	old.listMarkdownViews()[0]!.retainReplicaAncestry({ docId: "doc-a" as DocId, path: "a.md", text: textOf("prefix"), recovery: [] });
	old.dispose();
	v.file = new FakeFile("a.md");
	const next = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	assert.equal(next.listMarkdownViews()[0]!.replicaAncestry(), null);
	next.dispose();
});

test("unbinding during a pending native reload preserves ordinary Obsidian merge behavior", async () => {
	const file = new FakeFile("a.md");
	const v = new FakeMarkdownView(file, "base");
	v.editor.doc = textOf("base editor"); v.dirty = true;
	v.disk.set(file.path, "base outside");
	const ws = new FakeWorkspace(); ws.leaves = [{ view: v }];
	const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const off = w.listMarkdownViews()[0]!.interceptExternalReload(() => "handled");
	const pending = v.loadFileInternal(file, false);
	off();
	await pending;
	assert.equal(v.editor.doc.toString(), "base editor outside");
	w.dispose();
});

test("loading another file into a bound view (clear=true) unbinds before Obsidian replaces the editor text", () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("a.md"), "doc A");
	ws.leaves = [{ view: v }];
	const log: string[] = [];
	const ref = new ObsidianWorkspace(ws, fakeEditors(log), laterQueue().later).listMarkdownViews()[0];
	assert.ok(ref);
	ref.bind(noSpec, "a.md");
	const seen: string[] = [];
	ref.interceptExternalReload((t) => {
		seen.push(t);
		return "handled";
	});
	v.log = log; // one timeline: the adapter's attach/detach and Obsidian's own setViewData
	v.file = new FakeFile("b.md");
	v.setViewData("doc B", true);
	assert.deepEqual(log, ["attach", "detach", "proto:true:doc B"], "detached before doc B replaced doc A");
	assert.deepEqual(seen, [], "clear=true never reaches the reload handler");
});

test("getViewData: a save read (dirty cleared) reports onSaveRead; held saves answer lastSavedData, which save() skips", async () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("a.md"), "disk");
	v.editor.doc = textOf("typed");
	ws.leaves = [{ view: v }];
	const ref = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later).listMarkdownViews()[0];
	assert.ok(ref);
	let reads = 0;
	ref.bind({ ...noSpec, onSaveRead: () => reads++ }, "a.md");
	v.dirty = true;
	v.disk.set("a.md", "outside");
	ref.interceptExternalReload(() => "handled");
	await v.loadFileInternal(v.file!, false);
	assert.equal(reads, 0);
	ref.holdSaves(true);
	await v.save();
	assert.equal(reads, 1);
	assert.equal(v.log.includes("write:typed"), false, "held: the save wrote nothing");
	assert.equal(ref.holdSaves(false), true, "the release reports the skipped save");
	await v.save();
	assert.equal(reads, 2);
	assert.ok(v.log.includes("write:typed"));
});

for (const held of [false, true]) test(`recorded queued native save: re-dirtied editor ${held ? "is held without writing" : "still reports its save mark"}`, async () => {
	const ws = new FakeWorkspace(), v = new FakeMarkdownView(new FakeFile("a.md"), "disk");
	ws.leaves = [{ view: v }];
	const workspace = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
	const ref = workspace.listMarkdownViews()[0]!;
	const reads: boolean[] = [];
	ref.bind({ ...noSpec, onSaveRead: () => reads.push(v.dirty) }, "a.md");
	let release!: () => void;
	const waiting = new Promise<void>(resolve => { release = resolve; });
	v.beforeSaveRead = () => waiting;
	ref.holdSaves(held);
	v.type("first");
	const pending = v.save();
	assert.equal(v.dirty, false);
	v.type("newer while the prior save is pending");
	release();
	await pending;
	assert.equal(v.disk.has("a.md"), !held, "a queued held save must not write newer text");
	assert.deepEqual(reads, [true], "the actual save read can have dirty=true");
	if (held) assert.equal(ref.holdSaves(false), true);
	else assert.equal(v.disk.get("a.md"), "newer while the prior save is pending");
	workspace.dispose();
});

test("native dirty reload reads the editor while held without marking or skipping a save", async () => {
	const file = new FakeFile("a.md"), v = new FakeMarkdownView(file, "base"), ws = new FakeWorkspace();
	v.type("base editor"); v.disk.set(file.path, "base outside"); ws.leaves = [{ view: v }];
	const workspace = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later), ref = workspace.listMarkdownViews()[0]!;
	let reads = 0; const incoming: string[] = [];
	ref.bind({ ...noSpec, onSaveRead: () => reads++ }, "a.md");
	ref.interceptExternalReload(text => { incoming.push(text); return "handled"; });
	ref.holdSaves(true);
	await v.loadFileInternal(file, false);
	assert.deepEqual(incoming, ["base outside"]);
	assert.equal(v.editor.doc.toString(), "base editor");
	assert.equal(reads, 0);
	assert.equal(ref.holdSaves(false), false, "a native reload read skipped no save");
	workspace.dispose();
});

test("onInternalDataChange names its view as the source of the quick preview its siblings receive", () => {
	const ws = new FakeWorkspace();
	const f = new FakeFile("a.md");
	const v1 = new FakeMarkdownView(f, "a");
	const v2 = new FakeMarkdownView(f, "a");
	v1.siblings = [v2];
	ws.leaves = [{ view: v1 }, { view: v2 }];
	const [r1, r2] = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later).listMarkdownViews();
	assert.ok(r1 && r2);
	r1.bind(noSpec, "a.md");
	const seen: (number | null)[] = [];
	r2.interceptExternalReload((_t, from) => {
		seen.push(from);
		return "handled";
	});
	v1.editor.doc = textOf("edited");
	v1.onInternalDataChange();
	v2.setViewData("reload", false);
	assert.deepEqual(seen, [r1.viewId, null]);
});

test("held saves across Obsidian's close and file switch: onUnloadFile's save writes nothing and hands its editor text to onSkipped", async () => {
	for (const leave of ["close", "switch"] as const) {
		const ws = new FakeWorkspace();
		const v = new FakeMarkdownView(new FakeFile("z.md"), "z body\n");
		v.editor.doc = textOf("x body\n");
		ws.leaves = [{ view: v }];
		const w = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later);
		const ref = w.listMarkdownViews()[0];
		assert.ok(ref);
		const skipped: string[] = [];
		const keep = (doc: Text) => skipped.push(doc.toString());
		assert.equal(ref.holdSaves(true, keep), false);
		v.type("x body\nunsaved");
		await v.save(); // the 2 s debounced save while held
		assert.deepEqual(skipped, ["x body\nunsaved"]);
		ref.bind(noSpec, "z.md"); // a bind ends the hold and its callback
		v.type("x body\nunsaved\nbound");
		await v.save();
		assert.deepEqual(skipped, ["x body\nunsaved"]);
		assert.ok(v.log.includes("write:x body\nunsaved\nbound"), "unheld: written");
		ref.holdSaves(true, keep);
		v.type("typed\nx body\nunsaved");
		if (leave === "close") {
			await v.close();
			ws.leaves = [];
		} else await v.openFile(new FakeFile("other.md"), "other");
		ws.fire();
		assert.equal(v.log.filter((l) => l.startsWith("write:")).length, 1, `${leave}: onUnloadFile's save wrote nothing`);
		assert.deepEqual(skipped, ["x body\nunsaved", "typed\nx body\nunsaved"], `${leave}: the editor at that save, before Obsidian cleared it`);
		ref.holdSaves(false);
	}
});

test("loadFileText: the view shows the text as its file's, clean, as onLoadFile leaves it", () => {
	const ws = new FakeWorkspace();
	const v = new FakeMarkdownView(new FakeFile("z.md"), "x body");
	v.type("x body");
	ws.leaves = [{ view: v }];
	const ref = new ObsidianWorkspace(ws, fakeEditors([]), laterQueue().later).listMarkdownViews()[0];
	assert.ok(ref);
	ref.loadFileText("z body\n");
	assert.equal(v.editor.doc.toString(), "z body\n");
	assert.equal(v.lastSavedData, "z body\n");
	assert.equal(v.data, "z body\n");
	assert.equal(v.dirty, false);
	assert.ok(v.log.includes("proto:true:z body\n"));
	assert.equal(ref.path, "z.md");
});

// --- BindingManager over this adapter, on Obsidian's real switch ordering ------------------------------------------

function boundWorld(files: Record<string, string>, open: string) {
	const clock = new VirtualClock();
	const ws = new FakeWorkspace();
	const tf = new Map(Object.keys(files).map((p) => [p, new FakeFile(p)]));
	const v = new FakeMarkdownView(tf.get(open) as FakeFile, files[open]);
	ws.leaves = [{ view: v }];
	const engine = new SimBodyEngine(clock);
	for (const [p, t] of Object.entries(files)) engine.add(p, t);
	const vault = { caseInsensitive: false };
	const bm = new BindingManager({ workspace: new ObsidianWorkspace(ws, fakeEditors([]), (fn) => void clock.setTimer(50, fn)), vault, clock, link: engine.link, fatal: (message) => { throw new Error(message); }, notice: () => undefined });
	engine.bm = bm;
	bm.start();
	v.writeDelay = () => clock.advance(50);
	return { clock, ws, v, engine, bm, file: (p: string) => tf.get(p) as FakeFile };
}

test("binding over this adapter: a switch whose workspace event lands before the read (engine answers fast) binds the next note to its own text", async () => {
	// Real Obsidian 1.14.5, traced: alfred/gemini.md (470 kB) was written with the previous note's text this way.
	const a = "previous note\n";
	const b = "big note, slow to read\n".repeat(50);
	const { clock, ws, v, engine, bm, file } = boundWorld({ "a.md": a, "b.md": b }, "a.md");
	await clock.advance(50);
	assert.equal(bm.slotState(1), "bound");
	await v.openFile(file("b.md"), b, async () => {
		ws.fire(); // active-leaf-change: the explorer click's, while vault.read(b.md) is pending
		await clock.advance(50); // openDoc(b.md) answers before the read does
	});
	ws.fire();
	await clock.advance(200);
	assert.equal(bm.slotState(1), "bound");
	assert.equal(engine.text("b.md"), b, "b.md's doc keeps b.md's text");
	assert.equal(engine.text("a.md"), a);
	assert.equal(bm.mirrorText(engine.docs.get("b.md")?.docId as never)?.toString(), b);
	// Bound for real (no dead binding): typing reaches b.md's doc.
	v.type(`${b}typed\n`);
	await clock.advance(200);
	assert.equal(engine.text("b.md"), `${b}typed\n`);
	assert.equal(engine.text("a.md"), a);
});

test("binding over this adapter: after a switch the view is bound for real: interception is back (a reload merges) and keystrokes push", async () => {
	const { clock, ws, v, engine, bm, file } = boundWorld({ "a.md": "a\n", "b.md": "b\n" }, "a.md");
	await clock.advance(50);
	await v.openFile(file("b.md"), "b\n");
	ws.fire();
	await clock.advance(200);
	assert.equal(bm.slotState(1), "bound");
	v.setViewData("external\nb\n", false); // loadFileInternal after another app wrote b.md
	await clock.advance(200);
	assert.equal(engine.count("bodyReload"), 1, "intercepted and merged in the worker, not applied as a keystroke");
	assert.equal(engine.text("b.md"), "external\nb\n");
	const pushes = engine.count("bodyPush");
	v.type("external\nb\nmine\n");
	await clock.advance(200);
	assert.ok(engine.count("bodyPush") > pushes, "a keystroke is pushed");
	assert.equal(engine.text("b.md"), "external\nb\nmine\n");
	assert.equal(engine.text("a.md"), "a\n");
});

test("binding over this adapter: a dirty switch or close (save(true) empties the editor before its write) never empties the note", async () => {
	for (const leave of ["switch", "close", "switch-gap"] as const) {
		const { clock, ws, v, engine, bm, file } = boundWorld({ "a.md": "a body\n", "b.md": "b body\n" }, "a.md");
		await clock.advance(50);
		assert.equal(bm.slotState(1), "bound");
		v.type("a body\ntyped\n"); // within Obsidian's 2 s save debounce: the unload's save(true) writes it
		if (leave === "close") {
			await v.close();
			ws.leaves = [];
			ws.fire();
		} else {
			await v.openFile(file("b.md"), "b body\n", leave === "switch-gap" ? async () => {
				ws.fire();
				await clock.advance(50);
			} : undefined);
			ws.fire();
		}
		await clock.advance(500);
		assert.equal(v.disk.get("a.md"), "a body\ntyped\n", `${leave}: the typed text is written to a.md`);
		assert.equal(engine.text("a.md"), "a body\ntyped\n", `${leave}: a.md's doc is not emptied`);
		assert.equal(engine.text("b.md"), "b body\n", `${leave}: b.md untouched`);
		if (leave !== "close") assert.equal(bm.slotState(1), "bound", leave);
	}
});

test("binding over this adapter: a foreign EditorView.setState leaves the view unbound, its text never taken as an edit", async () => {
	const { clock, v, engine, bm } = boundWorld({ "a.md": "a body\n" }, "a.md");
	await clock.advance(50);
	assert.equal(bm.slotState(1), "bound");
	v.editor.setState(""); // another plugin replaced the editor state
	await clock.advance(500);
	assert.equal(engine.text("a.md"), "a body\n", "not emptied");
	assert.equal(bm.slotState(1), "idle");
});

test("binding over this adapter: a stray view closed (or switched) while its saves are held writes nothing over z.md and main keeps its text in a conflict copy", async () => {
	for (const [leave, phase] of [["close", "opening"], ["close", "attaching"], ["switch", "attaching"]] as const) {
		const clock = new VirtualClock();
		const ws = new FakeWorkspace();
		const v = new FakeMarkdownView(new FakeFile("x.md"), "x body\n");
		ws.leaves = [{ view: v }];
		const engine = new SimBodyEngine(clock);
		const x = engine.add("x.md", "x body\n");
		engine.add("z.md", "z body\n");
		const files = new Map<string, string>([["z.md", "z body\n"]]);
		const vault = {
			caseInsensitive: false,
			write: async (path: string, data: string | Uint8Array, pre: { t: string }) => {
				if (pre.t === "absent" && files.has(path)) return { ok: false as const, reason: "precondition" as const, message: "exists", current: null };
				files.set(path, typeof data === "string" ? data : new TextDecoder().decode(data));
				return { ok: true as const } as never;
			},
		};
		const bm = new BindingManager({ workspace: new ObsidianWorkspace(ws, fakeEditors([]), (fn) => void clock.setTimer(50, fn)), vault, clock, link: engine.link, fatal: (message) => { throw new Error(message); }, notice: () => undefined });
		engine.bm = bm;
		bm.start();
		await clock.advance(50);
		assert.equal(bm.slotState(1), "bound");
		(v.file as FakeFile).path = "z.md"; // Obsidian moved view.file with a rename; the doc stayed at x.md
		engine.delay = () => 400;
		bm.onDocRetarget(x, { t: "renamed", path: "z.md" as never, stray: true });
		for (let i = 0; i < 100 && bm.slotState(1) !== phase; i++) await clock.advance(50);
		assert.equal(bm.slotState(1), phase, `${leave} ${phase}`);
		v.type("x body\nunsaved");
		if (leave === "close") {
			await v.close();
			ws.leaves = [];
		} else await v.openFile(new FakeFile("other.md"), "other");
		ws.fire(); // layout-change / file-open: closed or file-changed
		await clock.advance(5_000);
		assert.equal(v.log.some((l) => l.startsWith("write:")), false, `${leave} ${phase}: nothing written over z.md`);
		assert.deepEqual([...files].filter(([p]) => p.includes("(conflict")), [["z (conflict 2026-01-01 0000).md", "x body\nunsaved"]], `${leave} ${phase}: main kept it`);
		assert.equal(files.get("z.md"), "z body\n");
	}
});
