/**
 * WorkspacePort over Obsidian's workspace (DESIGN §d.2).
 *
 * Views: every leaf of type "markdown". The adapter diffs the leaf set on layout-change / active-leaf-change /
 * file-open, on every file load into a view (below), and on demand, and emits opened / file-changed / closed. A
 * source<->reading mode switch is reported as file-changed with the same path so the binding (un)binds. Nothing here
 * reads, copies or compares a document: a refresh is O(leaves).
 *
 * The file a view reports (EditorViewRef.path) is the file whose text its editor holds, never just view.file.
 * Obsidian's file switch is not atomic (1.14.5 FileView.loadFile): onUnloadFile(A) (TextFileView.save(true), which
 * empties the editor with clear() before writing a dirty A), then view.file = B, then onLoadFile(B) awaits
 * vault.read(B), and only then setViewData(textB, clear = true) puts B's text into the editor. Workspace events land
 * in that gap (a click in the explorer queues active-leaf-change; reading a big B takes longer than its debounce),
 * with view.file = B and the editor still holding A's text. The adapter tracks the file of the last
 * setViewData(clear = true) (`loaded`): the view reports that file while it is still view.file (the same TFile
 * object, so a rename keeps it), and null otherwise (the gap, after clear(), after a foreign EditorView.setState). A
 * view first seen while its leaf is loading (leaf.working) reports null until that load settles.
 *
 * Interception (OR-2): instance-level wrappers, never prototype patches, installed when the view is first seen and
 * kept until it closes (or the plugin unloads), so no load into it goes unseen.
 * - setViewData: clear=true (Obsidian loading a file into this view) first detaches the binding and reports the
 *   view's file unknown, then lets Obsidian replace the editor content, then reports the file now loaded. Each report
 *   is a synchronous refresh: the binding learns of the detach before the editor changes, and binds the next file
 *   only once its text is in the editor. clear=false (an external reload of the same file) goes to the handler;
 *   "handled" swallows it.
 * - clear (TextFileView.save(true) on a dirty unload, before its write): detaches and reports the file unknown
 *   before Obsidian empties the editor, so the empty editor is never taken as an edit of the file.
 * - getViewData (what TextFileView.save writes): ordinary reads report onSaveRead, and while saves are held answer
 *   view.lastSavedData, which save() compares and skips (Obsidian 1.14.5 TextFileView.save:
 *   `if (this.lastSavedData === o || null === this.lastSavedData) return`). It answers lastSavedData too when the
 *   editor holds another file than view.file: that text is never written over view.file. The 2 s debounced save
 *   calls the prototype save bound at construction, which still reads this.getViewData, so the instance wrapper sees
 *   every save. In 1.15.0 a save may await an earlier write after clearing dirty; continued typing can make dirty
 *   true again before getViewData. Only loadFileInternal's explicitly scoped native reload read bypasses save
 *   marking/holds and reads the real editor, regardless of the dirty bit.
 * - onInternalDataChange: MarkdownView fires workspace "quick-preview" from it, synchronously, and every other view
 *   of the file takes the text through onExternalDataChange -> setData(text, false). The wrapper names the source
 *   view, so a bound sibling's copy is told apart without reading the text.
 */

import type { Text } from "@codemirror/state";
import type { VaultPath } from "../core/types";
import type { Unsubscribe } from "../ports/common";
import type { EditorBinding, EditorBindingSpec, EditorViewRef, EditorReplicaAncestry, ExternalReloadHandler, ViewEvent, WorkspacePort } from "../ports/workspace";
import type { EventRefLike } from "./obsidianApi";

/** A TFile: one object per file, renamed in place. */
export interface FileRefLike {
	readonly path: string;
}

export interface MarkdownViewLike {
	file: FileRefLike | null;
	/** WorkspaceLeaf.working: true while setViewState (and the file load inside it) runs. */
	leaf?: { readonly working?: boolean } | null;
	editor: unknown;
	dirty?: boolean;
	lastSavedData?: string | null;
	/** TextFileView.data: the text last loaded or saved. */
	data?: string | null;
	getViewType(): string;
	getMode(): string;
	getViewData(): string;
	/** TextFileView's native async read/reload boundary (recorded on both supported desktop versions). */
	loadFileInternal(file: FileRefLike, clear: boolean): Promise<void>;
	setViewData(data: string, clear: boolean): void;
	/** MarkdownView.clear: empties the editor (TextFileView.save(true), before writing a dirty file it unloads). */
	clear?(): void;
	onInternalDataChange?(): void;
	save(): Promise<void>;
}

export interface WorkspaceLike {
	getLeavesOfType(type: string): { view: unknown }[];
	on(name: "layout-change", cb: () => unknown): EventRefLike;
	on(name: "active-leaf-change", cb: (leaf: unknown) => unknown): EventRefLike;
	on(name: "file-open", cb: (file: unknown) => unknown): EventRefLike;
	offref(ref: EventRefLike): void;
}

/** The CodeMirror side (collab.ts in production): the editor's document, and attaching the binding. */
export interface EditorAdapter {
	doc(editor: unknown): Text | null;
	attach(editor: unknown, spec: EditorBindingSpec): EditorBinding | null;
}

/** Runs `fn` later (a timer): a view first seen mid-load is looked at again once its leaf is done. */
export type Later = (fn: () => void) => void;

type Wrapped = "setViewData" | "getViewData" | "clear" | "onInternalDataChange" | "loadFileInternal";

/** The view whose MarkdownView.onInternalDataChange is running (it fires quick-preview into its siblings synchronously). */
let previewFrom: number | null = null;

// The native view survives plugin disable/enable; its JS wrapper and module do not. No persistent file or global
// strong reference: this state dies with the view and is consumed after the next worker acknowledges attachment.
const REPLICA_ANCESTRY = Symbol.for("yaos.editorReplicaAncestry");
interface RetainedAncestry { readonly file: FileRefLike; readonly state: EditorReplicaAncestry }

class ObsidianViewRef implements EditorViewRef {
	private binding: EditorBinding | null = null;
	private spec: EditorBindingSpec | null = null;
	private handler: ExternalReloadHandler | null = null;
	private held = false;
	private reloadReadDepth = 0;
	private skipped = false;
	private onSkipped: ((doc: Text) => void) | null = null;
	/** The file whose text the editor holds, as Obsidian loaded it (setViewData clear=true); null: none or unknown. */
	private loaded: FileRefLike | null = null;
	/** First seen while its leaf was loading: whether that load already put view.file's text in is not known yet. */
	private unsure = false;
	private readonly orig = new Map<Wrapped, { fn: (...a: never[]) => unknown; own: boolean }>();

	constructor(
		readonly viewId: number,
		readonly view: MarkdownViewLike,
		private readonly editors: EditorAdapter,
		/** Report this view's state now (a synchronous refresh). */
		private readonly changed: () => void,
	) {
		// A view that never loaded a file has lastSavedData null (TextFileView sets it just before setData(text, true)).
		if (view.file && typeof view.lastSavedData === "string") {
			if (view.leaf?.working === true) this.unsure = true;
			else this.loaded = view.file;
		}
		this.wrap();
	}

	get path(): VaultPath | null {
		const f = this.view.file;
		return f !== null && f === this.loaded ? f.path : null;
	}

	/** Resolve a first sighting mid-load once the leaf is done; true while still unresolved. */
	settle(): boolean {
		if (!this.unsure) return false;
		if (this.view.leaf?.working === true) return true;
		this.unsure = false;
		this.loaded = this.view.file && typeof this.view.lastSavedData === "string" ? this.view.file : null;
		return false;
	}

	hasEditor(): boolean {
		return this.view.getMode() === "source";
	}

	editorDoc(): Text | null {
		return this.editors.doc(this.view.editor);
	}

	isDirty(): boolean {
		return this.view.dirty === true;
	}

	lastSavedText(): string | null {
		return typeof this.view.lastSavedData === "string" ? this.view.lastSavedData : null;
	}

	replicaAncestry(): EditorReplicaAncestry | null {
		const retained = Reflect.get(this.view, REPLICA_ANCESTRY) as RetainedAncestry | undefined;
		return retained && this.loaded !== null && this.loaded === this.view.file && retained.file === this.loaded ? retained.state : null;
	}

	retainReplicaAncestry(state: EditorReplicaAncestry | null): void {
		if (state === null) { Reflect.deleteProperty(this.view, REPLICA_ANCESTRY); return; }
		if (this.loaded === null || this.loaded !== this.view.file || this.loaded.path !== state.path) throw new Error("cannot retain replica ancestry for an unknown editor file");
		Reflect.set(this.view, REPLICA_ANCESTRY, { file: this.loaded, state });
	}

	bind(spec: EditorBindingSpec, path: VaultPath): EditorBinding {
		// The identity check at the attach: the editor's text becomes `path`'s only when the editor holds that file.
		if (this.path === null || this.path !== path) throw new Error(`the editor does not hold ${path}`);
		this.unbindNow();
		const b = this.editors.attach(this.view.editor, {
			onLocal: (c) => spec.onLocal(c),
			onSaveRead: () => spec.onSaveRead(),
			onReset: () => {
				// Someone replaced the editor state wholesale: its text is no longer known to be the file's.
				if (this.binding !== b) return;
				this.binding = null;
				this.spec = null;
				this.loaded = null;
				spec.onReset();
				this.changed();
			},
		});
		if (!b) throw new Error("editor has no CodeMirror 6 view");
		this.binding = b;
		this.spec = spec;
		const unbind = () => {
			if (this.binding === b) this.unbindNow();
		};
		return { doc: () => b.doc(), applyRemote: (c) => b.applyRemote(c), detach: unbind };
	}

	interceptExternalReload(handler: ExternalReloadHandler): Unsubscribe {
		this.handler = handler;
		return () => {
			if (this.handler === handler) this.handler = null;
		};
	}

	holdSaves(hold: boolean, onSkipped?: (doc: Text) => void): boolean {
		const skipped = this.skipped;
		this.held = hold;
		this.skipped = false;
		this.onSkipped = hold ? onSkipped ?? null : null;
		return !hold && skipped;
	}

	loadFileText(text: string): void {
		const v = this.view;
		v.setViewData(text, true);
		v.lastSavedData = text;
		v.dirty = false;
		if (typeof v.data === "string") v.data = text;
	}

	save(): Promise<void> {
		return this.view.save();
	}

	get isBound(): boolean {
		return this.binding !== null;
	}

	private unbindNow(): void {
		const b = this.binding;
		this.binding = null;
		this.spec = null;
		this.held = false;
		this.skipped = false;
		this.onSkipped = null;
		b?.detach();
	}

	/** The editor is about to lose the loaded file's text: detach, and report the file unknown before it changes. */
	private unload(): void {
		this.unbindNow();
		this.retainReplicaAncestry(null);
		this.loaded = null;
		this.unsure = false;
		this.changed();
	}

	private wrap(): void {
		const v = this.view;
		const keep = (k: Wrapped) => {
			const fn = v[k];
			if (typeof fn === "function") this.orig.set(k, { fn, own: Object.prototype.hasOwnProperty.call(v, k) });
			return fn;
		};
		const setViewData = keep("setViewData") as MarkdownViewLike["setViewData"];
		const getViewData = keep("getViewData") as MarkdownViewLike["getViewData"];
		const clear = keep("clear") as MarkdownViewLike["clear"];
		const onInternalDataChange = keep("onInternalDataChange") as MarkdownViewLike["onInternalDataChange"];
		const loadFileInternal = keep("loadFileInternal") as MarkdownViewLike["loadFileInternal"];
		// The wrappers below need two receivers: Obsidian calls them as view methods (dynamic `this` = the view, which
		// the originals must be re-invoked on), and they act on this workspace binding. Arrow functions would lose the
		// former, so the binding is captured by name.
		// eslint-disable-next-line @typescript-eslint/no-this-alias -- two receivers (view and binding), see above
		const self = this;
		v.loadFileInternal = function (this: MarkdownViewLike, file: FileRefLike, clearing: boolean): Promise<void> {
			if (clearing) return loadFileInternal.call(this, file, clearing);
			// Native loadFileInternal reads D, updates lastSavedData, then premerges B/editor/D when
			// isPlaintext is true. Our worker must receive the original D, not that premerged result.
			// Scope this flag to this one native invocation, across its await. Other callers (including
			// overlapping reads, saves and third-party setViewData) keep the real receiver and behavior.
			const receiver = new Proxy(this, {
				get(target, key) {
					if (key === "isPlaintext" && self.handler && self.loaded === file && target.file === file) return false;
					const value: unknown = Reflect.get(target, key, target);
					if (key === "getViewData" && self.loaded === file && target.file === file && typeof value === "function") {
						const read = value as MarkdownViewLike["getViewData"];
						return () => {
							self.reloadReadDepth++;
							try { return read.call(target); } finally { self.reloadReadDepth--; }
						};
					}
					// Native calls stay on the real view: its identity must never escape as the proxy.
					return typeof value === "function" ? (value.bind(target) as unknown) : value;
				},
			});
			return loadFileInternal.call(receiver, file, clearing);
		};
		v.setViewData = function (this: MarkdownViewLike, data: string, clearing: boolean): void {
			if (!clearing) {
				if (self.handler && self.handler(data, previewFrom !== self.viewId ? previewFrom : null) === "handled") return;
				setViewData.call(this, data, false);
				return;
			}
			// Obsidian loads this.file into the view: until the original returns, the editor holds the previous file.
			self.unload();
			setViewData.call(this, data, true);
			self.loaded = this.file;
			self.changed();
		};
		if (clear) {
			v.clear = function (this: MarkdownViewLike): void {
				self.unload();
				clear.call(this);
			};
		}
		v.getViewData = function (this: MarkdownViewLike): string {
			if (self.reloadReadDepth > 0) return getViewData.call(this);
			// The editor holds another file's text (the load gap): this file's save writes nothing.
			if (self.loaded !== null && self.loaded !== this.file && typeof this.lastSavedData === "string") return this.lastSavedData;
			self.spec?.onSaveRead();
			if (self.held && typeof this.lastSavedData === "string") {
				self.skipped = true;
				const doc = self.editors.doc(this.editor);
				if (doc) self.onSkipped?.(doc);
				return this.lastSavedData;
			}
			return getViewData.call(this);
		};
		if (onInternalDataChange) {
			v.onInternalDataChange = function (this: MarkdownViewLike): void {
				const prev = previewFrom;
				previewFrom = self.viewId;
				try {
					onInternalDataChange.call(this);
				} finally {
					previewFrom = prev;
				}
			};
		}
	}

	dispose(): void {
		this.unbindNow();
		this.handler = null;
		const v: Partial<Record<Wrapped, unknown>> = this.view;
		for (const [k, o] of this.orig) {
			if (o.own) v[k] = o.fn;
			else delete v[k];
		}
		this.orig.clear();
	}
}

interface Known {
	ref: ObsidianViewRef;
	path: string | null;
	mode: string;
}

function isMarkdownView(v: unknown): v is MarkdownViewLike {
	const x = v as Partial<MarkdownViewLike> | null;
	return !!x && typeof x.getViewType === "function" && x.getViewType() === "markdown" && typeof x.setViewData === "function" && typeof x.getViewData === "function" && typeof x.loadFileInternal === "function" && !!x.editor;
}

export class ObsidianWorkspace implements WorkspacePort {
	private readonly ids = new WeakMap<object, number>();
	private nextId = 1;
	private known = new Map<number, Known>();
	private readonly listeners = new Set<(e: ViewEvent) => void>();
	private refs: EventRefLike[];
	private refreshing = false;
	private again = false;
	private recheck = false;

	/** Watches the workspace from construction (plugin load), so every later load into a view is seen. */
	constructor(
		private readonly ws: WorkspaceLike,
		private readonly editors: EditorAdapter,
		private readonly later: Later,
	) {
		const r = () => this.refresh();
		this.refs = [ws.on("layout-change", r), ws.on("active-leaf-change", r), ws.on("file-open", r)];
		this.refresh();
	}

	listMarkdownViews(): readonly EditorViewRef[] {
		this.refresh();
		return [...this.known.values()].map((k) => k.ref);
	}

	onViewEvent(listener: (event: ViewEvent) => void): Unsubscribe {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/** Diff the markdown leaves against what we know and emit the differences (to whoever listens). */
	refresh(): void {
		if (this.refreshing) {
			this.again = true;
			return;
		}
		this.refreshing = true;
		try {
			do {
				this.again = false;
				this.diff();
			} while (this.again);
		} finally {
			this.refreshing = false;
		}
	}

	private diff(): void {
		const seen = new Set<number>();
		const events: ViewEvent[] = [];
		let unsure = false;
		for (const leaf of this.ws.getLeavesOfType("markdown")) {
			const v = leaf.view;
			if (!isMarkdownView(v)) continue;
			let id = this.ids.get(v);
			if (id === undefined) {
				id = this.nextId++;
				this.ids.set(v, id);
			}
			seen.add(id);
			let k = this.known.get(id);
			if (!k) {
				const ref = new ObsidianViewRef(id, v, this.editors, () => this.refresh());
				if (ref.settle()) unsure = true;
				this.known.set(id, (k = { ref, path: ref.path, mode: v.getMode() }));
				events.push({ t: "opened", view: ref });
				continue;
			}
			if (k.ref.settle()) unsure = true;
			const path = k.ref.path;
			const mode = v.getMode();
			if (k.path !== path || k.mode !== mode) {
				const previousPath = k.path;
				k.path = path;
				k.mode = mode;
				events.push({ t: "file-changed", view: k.ref, previousPath });
			}
		}
		for (const [id, k] of [...this.known]) {
			if (seen.has(id)) continue;
			this.known.delete(id);
			k.ref.dispose();
			events.push({ t: "closed", viewId: id });
		}
		if (unsure && !this.recheck) {
			this.recheck = true;
			this.later(() => {
				this.recheck = false;
				this.refresh();
			});
		}
		for (const e of events) for (const l of [...this.listeners]) l(e);
	}

	dispose(): void {
		for (const ref of this.refs) this.ws.offref(ref);
		this.refs = [];
		for (const k of this.known.values()) k.ref.dispose();
		this.known.clear();
		this.listeners.clear();
	}
}
