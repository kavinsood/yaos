/**
 * Main-thread editor binding (DESIGN §d.2, §d.3). Main holds no CRDT: the worker replica is the only Y.Doc,
 * and each bound editor is a CodeMirror client of it (bodyClient.ts). Per keystroke main does O(change) work:
 * the transaction's ChangeSet is composed into the view's buffer and pushed (coalesced, MAIN_UPDATE_COALESCE_MS)
 * as ChangeSet JSON in pre-change coordinates with only the inserted text; the replica's changes come back as
 * entries applied as CodeMirror transactions outside the undo history.
 *
 * Whole texts cross only at a bind (first open, re-open after a resync: the editor text,
 * plus the merge base when there is one, plus the text Obsidian last saved when the editor is dirty) and when Obsidian pushes text into a bound view (an external reload,
 * a properties edit, an unbound view's quick preview): uploaded as transferred UTF-16 chunks of
 * TEXT_CHUNK_UNITS with a yield between chunks. The worker compares, merges and diffs; main never does.
 *
 * The engine dying stops the runtime (engineHost.ts): views unbind and their edits stay in the editors; the next
 * runtime (the user's restart) binds them as at a first open.
 */

import { ChangeSet, type Text } from "@codemirror/state";
import type { DocId, PathKey, VaultPath } from "../core/types";
import { conflictCopyNotice, conflictName } from "../core/plan/conflictName";
import { pathKey } from "../core/paths/pathKey";
import { kindOfPath } from "../core/types";
import { MAIN_UPDATE_COALESCE_MS } from "../core/limits";
import type { ClockPort, TimerHandle } from "../ports/clock";
import type { Unsubscribe } from "../ports/common";
import type { EditorBinding, EditorViewRef, ViewEvent, WorkspacePort } from "../ports/workspace";
import type { VaultPort } from "../ports/vault";
import type { BindInfo, BodyChanges, BodyEvent, EngineResultValue, EngineToMain, MainToEngine } from "../protocol/messages";
import { encodeUtf16, TEXT_CHUNK_UNITS } from "../protocol/utf16";
import { DocMirror, MAX_RECOVERY_BYTES, ViewClient } from "./bodyClient";

export interface BindingLink {
	/** Post to the engine (the host handles [T] ownership). */
	post(message: MainToEngine): void;
	/** openDoc request; rejects when the engine errors or stops. */
	openDoc(path: VaultPath, viewId: number): Promise<EngineResultValue>;
}

/** Conflict copy writes of held text: tries (a name taken, a disk error) and the wait after a disk error. */
const HELD_COPY_TRIES = 8;
const HELD_COPY_RETRY_MS = 2_000;

export interface BindingDeps {
	readonly workspace: WorkspacePort;
	/** write / stat / readBytes: held text kept by main (keepHeld, settleHeld). */
	readonly vault: { readonly caseInsensitive: boolean } & Partial<Pick<VaultPort, "write" | "stat" | "readBytes">>;
	/** Conflict copy names (as the engine's): the device label and the local time zone. */
	readonly conflictLabel?: () => string;
	readonly tzOffsetMinutes?: () => number;
	readonly clock: ClockPort;
	readonly link: BindingLink;
	readonly notice: (level: "info" | "warn" | "error", code: string, message: string) => void;
	readonly fatal: (message: string) => void;
}

type SlotState = "idle" | "opening" | "attaching" | "bound" | "waiting";

interface BoundDoc {
	readonly docId: DocId;
	mirror: DocMirror | null;
	accountedRecovery: number;
	readonly slots: Set<ViewSlot>;
}

interface ViewSlot {
	readonly viewId: number;
	readonly view: EditorViewRef;
	/** Open generation: bumped by every (re)open and unbind; async steps of an older one stop. */
	seq: number;
	state: SlotState;
	doc: BoundDoc | null;
	binding: EditorBinding | null;
	client: ViewClient | null;
	unintercept: Unsubscribe | null;
	/** The editor text uploaded for the pending bodyAttach (the `bound` changes apply to it), and its upload id. */
	attachDoc: Text | null;
	attachId: number;
	attachPosted: boolean;
	readyPosted: boolean;
	timer: TimerHandle | null;
	/** Monotonic time of this view's latest local edit; -1: none. */
	lastLocalMono: number;
	/** Reload counter; the latest intercepted text not yet `reloaded` (sent again after a re-bind); post order. */
	reload: number;
	reloadText: string | null;
	reloadChain: Promise<void>;
	/** Saves held since a stray retarget (onDocRetarget), until the view binds again, leaves, or the host stops. */
	held: StrayHold | null;
}

/** A stray retarget's hold on one view (onDocRetarget). */
interface StrayHold {
	/** The old doc, and the file the view showed: another doc's (or none's). */
	readonly docId: DocId;
	readonly path: VaultPath;
	/** The old doc's text as main last knew it (its mirror): the next bind's merge base; nothing beyond it is new. */
	readonly carry: Text | null;
	/** The last text kept in a conflict copy (keepHeld). */
	kept: Text | null;
	/** Conflict copy writes, one after another. */
	chain: Promise<void>;
}

export interface BindingStats {
	pushes: number;
	rejects: number;
	entries: number;
	bounds: number;
	resyncs: number;
	reloads: number;
	siblingCopies: number;
	saveMarks: number;
	uploads: number;
	uploadUnits: number;
	creditsSent: number;
	/** Conflict copies of held text written by main (keepHeld). */
	heldCopies: number;
}

/** A text to upload: a CodeMirror Text (sliceString) or a string, read one chunk at a time. */
interface TextSource {
	readonly length: number;
	slice(from: number, to: number): string;
}

const ofText = (t: Text): TextSource => ({ length: t.length, slice: (a, b) => t.sliceString(a, b) });
const ofString = (s: string): TextSource => ({ length: s.length, slice: (a, b) => s.slice(a, b) });

export class BindingManager {
	private readonly settleWaiters = new Set<() => void>();
	private readonly opaqueSettlements = new Set<Promise<void>>();
	private readonly slots = new Map<number, ViewSlot>();
	private readonly docs = new Map<DocId, BoundDoc>();
	private recoveryBytes = 0;
	/** Merge base for the next binds of a doc after a resync (until every view of it is bound). */
	private readonly bases = new Map<DocId, Text>();
	private running = false;
	private offWorkspace: Unsubscribe | null = null;
	private nextUpload = 1;
	private nextPush = 1;
	private credit = 0;
	private creditQueued = false;
	readonly stats: BindingStats = { pushes: 0, rejects: 0, entries: 0, bounds: 0, resyncs: 0, reloads: 0, siblingCopies: 0, saveMarks: 0, uploads: 0, uploadUnits: 0, creditsSent: 0, heldCopies: 0 };

	constructor(private readonly deps: BindingDeps) {}

	// --- lifecycle ------------------------------------------------------------

	/** Engine ready: bind every open markdown view. */
	start(): void {
		if (this.running) return;
		this.running = true;
		if (!this.offWorkspace) this.offWorkspace = this.deps.workspace.onViewEvent((e) => this.onViewEvent(e));
		for (const view of this.deps.workspace.listMarkdownViews()) {
			if (!this.slots.has(view.viewId)) this.slots.set(view.viewId, this.newSlot(view));
		}
		for (const slot of this.slots.values()) void this.open(slot);
	}

	/** Plugin unload or the engine stopped (fatal): flush and unbind everything. */
	stop(): void {
		this.flushAll();
		for (const slot of [...this.slots.values()]) {
			const mirror = slot.doc?.mirror;
			const path = slot.view.path;
			// An attaching sibling has not applied this shared mirror yet: retain its previous ancestry instead.
			if (slot.state === "bound" && slot.doc && mirror && path !== null) slot.view.retainReplicaAncestry({ docId: slot.doc.docId, path, text: mirror.text, recovery: mirror.recoveryUpdates() });
			this.unbindSlot(slot);
			void this.settleHeld(slot);
		}
		this.slots.clear();
		this.bases.clear();
		this.offWorkspace?.();
		this.offWorkspace = null;
		this.running = false;
		this.wakeSettlers();
	}

	/** Push every buffer now (hidden/pagehide/freeze, unload). */
	flushAll(): void {
		for (const slot of this.slots.values()) this.flushSlot(slot);
	}

	/** A quit must not checkpoint while an upload/attach or its buffered local edits are still on main. */
	async settle(): Promise<void> {
		while (this.running) {
			this.flushAll();
			const pending = this.opaqueSettlements.size > 0 || [...this.slots.values()].some((s) => s.state === "opening" || s.state === "attaching" || (s.state === "bound" && (s.reloadText !== null || s.client?.pending)));
			if (!pending) return;
			await new Promise<void>((resolve) => this.settleWaiters.add(resolve));
		}
		throw new Error("editor bindings stopped before the quit checkpoint");
	}

	private wakeSettlers(): void {
		for (const resolve of this.settleWaiters) resolve();
		this.settleWaiters.clear();
	}

	// --- queries --------------------------------------------------------------
	/** Confirmed editor ancestry survives a failed worker while its actual loaded view remains alive. */
	hasQuitRecovery(views: readonly EditorViewRef[]): boolean {
		return views.some((view) => {
			const cached = view.replicaAncestry();
			return cached !== null && view.path !== null && this.samePath(cached.path, view.path);
		});
	}

	isBoundPath(path: string): boolean {
		for (const slot of this.slots.values()) {
			if (slot.state !== "idle" && slot.state !== "waiting" && slot.view.path !== null && this.samePath(slot.view.path, path)) return true;
		}
		return false;
	}

	/**
	 * Push the buffers of every view bound at `path` now. True when that view had changes the engine had not
	 * confirmed: a delete planned without them must be replanned (§c.7).
	 */
	flushPath(path: string): boolean {
		let pending = false;
		for (const slot of this.slots.values()) {
			if (!slot.client || slot.view.path === null || !this.samePath(slot.view.path, path)) continue;
			if (slot.client.pending) pending = true;
			this.flushSlot(slot);
		}
		return pending;
	}

	boundDocs(): DocId[] {
		return [...this.docs.keys()];
	}

	/** The replica text main last applied for `docId` (an immutable Text; tests and the simulation). */
	mirrorText(docId: DocId): Text | null {
		return this.docs.get(docId)?.mirror?.text ?? null;
	}

	slotState(viewId: number): SlotState | null {
		return this.slots.get(viewId)?.state ?? null;
	}

	// --- engine -> main -------------------------------------------------------

	/** A body event of `docId` (FIFO per doc). Its weight returns as docCredit once applied. */
	onBody(docId: DocId, event: BodyEvent, weight: number): void {
		this.addCredit(weight);
		const doc = this.docs.get(docId);
		if (!doc) return;
		try {
			this.applyBody(doc, event);
			if (this.docs.get(docId) === doc) {
				const bytes = doc.mirror?.recoveryBytes ?? 0;
				this.recoveryBytes += bytes - doc.accountedRecovery;
				doc.accountedRecovery = bytes;
				if (this.recoveryBytes > MAX_RECOVERY_BYTES) this.deps.fatal("too many edits are waiting to be saved. Your edits remain in the editor.");
				for (const s of doc.slots) {
					if (s.state === "bound" && s.view.path !== null && !s.readyPosted && s.client && !s.client.pending && s.reloadText === null) {
						s.readyPosted = true;
						this.deps.link.post({ t: "bodyReady", docId, viewId: s.viewId });
					}
				}
			}
		} catch {
			// A change set that does not fit (RangeError from ChangeSet.fromJSON / map / apply): out of sync.
			this.resync(doc, doc.mirror?.durable ?? null);
		} finally {
			this.wakeSettlers();
		}
	}

	private applyBody(doc: BoundDoc, event: BodyEvent): void {
		switch (event.t) {
			case "entry": {
				const m = doc.mirror;
				if (!m) return;
				const f = ChangeSet.fromJSON(event.changes);
				if (!m.apply(event.from, event.to, f, event.length)) return this.resync(doc, m.durable);
				m.rememberRecovery(event.to, event.recovery);
				this.stats.entries++;
				for (const s of [...doc.slots]) {
					if (s.state !== "bound" || !s.client) continue;
					if (event.author?.viewId !== s.viewId) s.client.foreign(f);
					else if (!s.client.confirm(event.author.seq)) return this.resync(doc, m.durable);
				}
				return;
			}
			case "bound":
				return this.onBound(doc, event);
			case "reject": {
				const s = this.slots.get(event.viewId);
				if (!s || s.doc !== doc || s.state !== "bound" || !s.client) return;
				if (event.version !== doc.mirror?.version || !s.client.reject(event.seq)) return this.resync(doc, doc.mirror?.durable ?? null);
				this.stats.rejects++;
				this.flushSlot(s);
				return;
			}
			case "durable":
				doc.mirror?.markDurable(event.version);
				return;
			case "reloaded": {
				const s = this.slots.get(event.viewId);
				if (!s || s.doc !== doc || event.reload !== s.reload) return; // a newer reload is on its way
				s.reloadText = null;
				const skipped = s.view.holdSaves(false);
				if (event.save || skipped) void s.view.save().catch(() => undefined);
				return;
			}
		}
	}

	/** `bound`: the view's uploaded text plus `changes` is the replica at `version`; its local edits since go behind. */
	private onBound(doc: BoundDoc, event: Extract<BodyEvent, { t: "bound" }>): void {
		const s = this.slots.get(event.viewId);
		if (!s || s.doc !== doc || s.state !== "attaching" || s.attachId !== event.attach || !s.client || !s.attachDoc) return;
		const c = ChangeSet.fromJSON(event.changes);
		const target = c.apply(s.attachDoc);
		if (target.length !== event.length) return this.resync(doc, null);
		const m = doc.mirror;
		if (!m || m.version !== event.version || m.text.length !== event.length) {
			// The mirror missed entries (no view was attached): this view's result is the replica now.
			doc.mirror = new DocMirror(event.version, target);
			doc.mirror.rememberRecovery(event.version, event.recovery);
			for (const o of [...doc.slots]) if (o !== s && o.state === "bound") this.rebind(o, null);
		}
		s.view.retainReplicaAncestry(null); // the new mirror now has either durable state or its own recovery bytes
		s.attachDoc = null;
		s.state = "bound";
		this.stats.bounds++;
		s.client.bound(c);
		if ([...doc.slots].every((o) => o.state === "bound")) this.bases.delete(doc.docId);
		this.flushSlot(s);
		this.releaseHeld(s, true);
	}

	/**
	 * Hold the saves of a view a stray retarget moved off its doc (§d.2). Its text is the old doc's (all of it in that
	 * doc's replica, except edits not pushed yet, and those typed since), and its file is another doc's (or none's):
	 * a save would write that text over the file. Each save skipped meanwhile keeps its text in a conflict copy
	 * written here, so it never depends on the engine being alive (keepHeld).
	 */
	private holdStray(slot: ViewSlot): void {
		const h = slot.held;
		if (h) slot.view.holdSaves(true, (doc) => this.keepHeld(h, doc));
	}

	/**
	 * End a view's stray hold. `save`: the view is bound to its file's doc again (or its file is no doc's): a skipped
	 * save runs now. Otherwise (it closed or shows another file) the skipped saves are in conflict copies already.
	 */
	private releaseHeld(slot: ViewSlot, save: boolean): void {
		if (!slot.held) return;
		slot.held = null;
		if (slot.view.holdSaves(false) && save) void slot.view.save().catch(() => undefined);
	}

	/**
	 * Keep a held view's text in a conflict copy of the file it showed, written by main through the vault (the engine
	 * may be dead), named like the engine's copies; the engine takes it as a new file. Only text beyond the old doc's
	 * and beyond the last copy: a save repeated without edits writes nothing.
	 */
	private keepHeld(h: StrayHold, doc: Text): void {
		if (h.carry?.eq(doc) || h.kept?.eq(doc)) return;
		h.kept = doc;
		const text = doc.toString();
		h.chain = h.chain.then(() => this.writeCopy(h, text)).catch(() => undefined);
	}

	private async writeCopy(h: StrayHold, text: string): Promise<void> {
		const vault = this.deps.vault;
		if (!vault.write) return;
		const taken = new Set<PathKey>();
		for (let attempt = 0; attempt < HELD_COPY_TRIES; attempt++) {
			const target = conflictName({
				path: h.path, docId: h.docId, deviceLabel: this.deps.conflictLabel?.() ?? "", nowMs: this.deps.clock.now(), tzOffsetMinutes: this.deps.tzOffsetMinutes?.() ?? 0,
				pathKey, isTaken: (k) => taken.has(k),
			});
			const out = await vault.write(target, text, { t: "absent" }).catch((e: unknown) => ({ ok: false as const, reason: "io" as const, message: String(e) }));
			if (out.ok) {
				this.stats.heldCopies++;
				this.deps.notice("warn", "conflict-copy", conflictCopyNotice({ from: h.path, to: target }, 1));
				return;
			}
			if (out.reason === "precondition") taken.add(pathKey(target));
			else await new Promise<void>((resolve) => this.deps.clock.setTimer(HELD_COPY_RETRY_MS, resolve));
		}
		this.deps.notice("error", "conflict-copy-failed", `Could not keep the unsaved text of ${h.path} in a conflict copy; it is still in the editor history.`);
	}

	/**
	 * The host stops with a view held: its hold cannot outlive the plugin, and once released Obsidian's next save
	 * writes the editor over a file that is another doc's. The editor text goes to a conflict copy, then the view
	 * shows its file's disk text (unless the file is gone: then no doc's), then the hold ends without a save.
	 */
	private async settleHeld(slot: ViewSlot): Promise<void> {
		const h = slot.held;
		if (!h) return;
		const doc = slot.view.editorDoc();
		if (doc) this.keepHeld(h, doc);
		await h.chain;
		const path = slot.view.path;
		const vault = this.deps.vault;
		if (path !== null && this.samePath(path, h.path) && vault.stat && vault.readBytes) {
			const bytes = (await vault.stat(path).catch(() => null)) ? await vault.readBytes(path).catch(() => null) : null;
			const text = bytes ? new TextDecoder().decode(bytes) : null;
			if (text !== null && slot.held === h && slot.view.path !== null && this.samePath(slot.view.path, h.path)) slot.view.loadFileText(text);
		}
		if (slot.held === h) this.releaseHeld(slot, false);
	}

	onDocRetarget(docId: DocId, change: Extract<EngineToMain, { t: "docRetarget" }>["change"]): void {
		const doc = this.docs.get(docId);
		if (!doc) return;
		if (change.t === "opaque") {
			for (const slot of [...doc.slots]) {
				const path = slot.view.path;
				if (path === null) {
					this.unbindSlot(slot);slot.reloadText = null;slot.view.holdSaves(false);
					continue;
				}
				const incoming = slot.reloadText;
				const saveEditor = incoming === null && slot.view.isDirty();
				const keep: StrayHold = { docId, path, carry: null, kept: null, chain: Promise.resolve() };
				// The worker has the confirmed editor branch. Preserve any newer,
				// still-unconfirmed local typing before displaying an outside file.
				if (incoming !== null && slot.client?.pending && slot.view.isDirty()) {
					const text = slot.view.editorDoc();
					if (text) this.keepHeld(keep, text);
				}
				this.unbindSlot(slot, true);
				const sequence = slot.seq;
				slot.reloadText = null;
				slot.state = "waiting";
				const finished = keep.chain.then(() => {
					if (this.running) this.deps.link.post({ t: "closeDoc", docId, viewId: slot.viewId });
					else { slot.view.holdSaves(false);return; }
					if (slot.seq !== sequence || this.slots.get(slot.viewId) !== slot) return;
					if (incoming !== null && slot.view.path !== null && this.samePath(slot.view.path, path)) slot.view.loadFileText(incoming);
					slot.view.holdSaves(false);
					if (saveEditor) void slot.view.save().catch(() => undefined);
				}).catch(() => this.deps.fatal("Could not finish the document format change"));
				this.opaqueSettlements.add(finished);
				const clear = () => { this.opaqueSettlements.delete(finished);this.wakeSettlers(); };
				void finished.then(clear, clear);
			}
			return;
		}
		// resync: the worker dropped events (main fell behind its window); the mirror is behind but consistent.
		if (change.t === "resync") return this.resync(doc, doc.mirror?.text ?? null);
		// Stray (the views show another doc's file): saves held (holdStray) until the view binds that file's doc, and
		// that bind merges against this doc's text: the file's doc keeps its content, the unpushed edits apply on
		// top. Bound with no base, the editor read as an edit replacing the file's text.
		const carry = change.t === "renamed" && change.stray ? doc.mirror?.text ?? null : null;
		for (const slot of [...doc.slots]) {
			// Frozen: the engine dropped the doc's binding first, so the keystrokes unbindSlot pushes now are refused, and
			// the re-open stays unbound ("edits are kept locally"). The editor is then their only copy until Obsidian's
			// 2 s save, and a write by another app inside that window reloads the unbound view over them (sim suite 1
			// seed 1482901505: a revoked device's doc froze 5 ms after a keystroke). Saved now, they are on disk, where
			// the doc's reconcile takes them after the release like any outside edit.
			const unsaved = change.t === "frozen" && slot.view.isDirty();
			this.unbindSlot(slot);
			if (unsaved) void slot.view.save().catch(() => undefined);
			if (change.t === "renamed" && change.stray) {
				slot.held ??= { docId, path: slot.view.path ?? change.path, carry, kept: null, chain: Promise.resolve() };
				this.holdStray(slot);
			}
			void this.open(slot);
		}
	}

	onBindable(path: VaultPath): void {
		this.retryUnbound(path);
	}

	/**
	 * Engine request (viewSaved) and app hide: save each doc of `docIds` now; the engine checks the disk after its vault
	 * events. One view per doc, the one with the newest local edit: Obsidian copies an edit to the file's other views
	 * only after a 10 ms debounce (onInternalDataChange), so right after a keystroke another dirty view still holds
	 * older text, and its save, landing after, would overwrite the keystroke on disk (sim seed 141, suspendKill). The
	 * newest view holds every edit older than that debounce; the others reload from its write.
	 */
	async saveViews(docIds: readonly DocId[]): Promise<DocId[]> {
		const saved: DocId[] = [];
		for (const { docId, view } of this.viewsToSave(docIds)) {
			await view.save().catch(() => undefined);
			saved.push(docId);
		}
		return saved;
	}

	/** The view saveViews saves for each known doc of `docIds`: the one with the newest local edit. */
	viewsToSave(docIds: readonly DocId[]): { readonly docId: DocId; readonly view: EditorViewRef }[] {
		const out: { docId: DocId; view: EditorViewRef }[] = [];
		for (const docId of docIds) {
			const doc = this.docs.get(docId);
			if (!doc) continue;
			let newest: ViewSlot | null = null;
			for (const slot of doc.slots) if (!newest || slot.lastLocalMono > newest.lastLocalMono) newest = slot;
			if (newest) out.push({ docId, view: newest.view });
		}
		return out;
	}

	/** Raw vault events (the host forwards every event here before batching). */
	onVaultEvent(event: { readonly t: string; readonly to?: string }): void {
		// A rename keeps the file's views (Obsidian moves view.file in place); the workspace reports file-changed
		// with the new path, maybe before the engine took the rename (openDoc: not bindable yet, waiting). The
		// engine's `bindable` is keyed by the path openDoc asked for, and the new path may have been live all
		// along: ask again at the new path.
		if (event.t === "rename" && typeof event.to === "string") this.retryUnbound(event.to);
	}

	private addCredit(weight: number): void {
		this.credit += weight;
		if (this.creditQueued) return;
		this.creditQueued = true;
		queueMicrotask(() => {
			this.creditQueued = false;
			const bytes = this.credit;
			this.credit = 0;
			if (bytes <= 0) return;
			this.stats.creditsSent++;
			this.deps.link.post({ t: "docCredit", bytes });
		});
	}

	// --- internals: views -----------------------------------------------------

	private newSlot(view: EditorViewRef): ViewSlot {
		return {
			viewId: view.viewId, view, seq: 0, state: "idle", doc: null, binding: null, client: null, unintercept: null,
			attachDoc: null, attachId: 0, attachPosted: false, readyPosted: false, timer: null, lastLocalMono: -1, reload: 0, reloadText: null, reloadChain: Promise.resolve(),
			held: null,
		};
	}

	/** Re-open every unbound (waiting/idle) slot whose view is at `path`. */
	private retryUnbound(path: string): void {
		if (!this.running) return;
		for (const slot of this.slots.values()) {
			if ((slot.state === "waiting" || slot.state === "idle") && slot.view.path !== null && this.samePath(slot.view.path, path)) void this.open(slot);
		}
	}

	private samePath(a: string, b: string): boolean {
		if (a === b) return true;
		if (!this.deps.vault.caseInsensitive) return a.normalize("NFC") === b.normalize("NFC");
		return a.normalize("NFC").toLowerCase() === b.normalize("NFC").toLowerCase();
	}

	private onViewEvent(e: ViewEvent): void {
		switch (e.t) {
			case "opened": {
				const existing = this.slots.get(e.view.viewId);
				if (existing) {
					this.releaseHeld(existing, false);
					this.unbindSlot(existing);
				}
				const slot = this.newSlot(e.view);
				this.slots.set(slot.viewId, slot);
				void this.open(slot);
				return;
			}
			case "file-changed": {
				let slot = this.slots.get(e.view.viewId);
				if (!slot) {
					slot = this.newSlot(e.view);
					this.slots.set(slot.viewId, slot);
				} else if (e.previousPath !== null && e.view.path !== null && !this.samePath(e.previousPath, e.view.path)) {
					// A rename moved the view's file in place: the editor holds the same text, so a stray hold stays
					// (unbinding ended the view's, holdStray puts it back) and a pending reload still applies.
					this.unbindSlot(slot);
					this.holdStray(slot);
				} else {
					// Another file (or none yet, or a mode switch): its skipped saves of the old file are in conflict copies.
					this.releaseHeld(slot, false);
					this.unbindSlot(slot);
					slot.reloadText = null;
				}
				void this.open(slot);
				return;
			}
			case "closed": {
				const slot = this.slots.get(e.viewId);
				if (!slot) return;
				this.releaseHeld(slot, false); // its close save (skipped) is in a conflict copy
				this.unbindSlot(slot);
				this.slots.delete(e.viewId);
				return;
			}
		}
	}

	private open(slot: ViewSlot): Promise<void> {
		return this.openNow(slot).finally(() => this.wakeSettlers());
	}

	private async openNow(slot: ViewSlot): Promise<void> {
		const view = slot.view;
		const path = view.path;
		const seq = ++slot.seq;
		if (!this.running || path === null || kindOfPath(path) !== "markdown" || !view.hasEditor()) {
			slot.state = "idle";
			return;
		}
		slot.state = "opening";
		// Intercepting from here drops a bound sibling's quick preview while this view waits for openDoc (see
		// onExternalReload); everything else still reaches the editor as Obsidian applies it.
		this.intercept(slot);
		let res: EngineResultValue;
		try {
			res = await this.deps.link.openDoc(path, slot.viewId);
		} catch {
			if (seq === slot.seq) this.idle(slot, "idle");
			return;
		}
		const stale = seq !== slot.seq || this.slots.get(slot.viewId) !== slot || view.path === null || !this.samePath(view.path, path);
		if (stale) {
			if (res.t === "bind") this.deps.link.post({ t: "closeDoc", docId: res.bind.docId, viewId: slot.viewId });
			if (seq === slot.seq && this.slots.get(slot.viewId) === slot) void this.open(slot);
			return;
		}
		if (res.t !== "bind") {
			// No doc's file (untracked, excluded): the view's saves may write it. Otherwise (oversize, a frozen doc
			// below) the file is a doc's: a held view stays held.
			if (res.t === "notBindable" && (res.reason === "untracked" || res.reason === "excluded")) this.releaseHeld(slot, true);
			this.idle(slot, "waiting");
			return;
		}
		const info = res.bind;
		if (info.frozen) {
			// WorkspacePort has no read-only bind; a frozen doc stays unbound with a notice.
			this.deps.link.post({ t: "closeDoc", docId: info.docId, viewId: slot.viewId });
			this.idle(slot, "waiting");
			this.deps.notice("warn", "doc-frozen", "This note is frozen by sync; edits are kept locally until it is released.");
			return;
		}
		await this.attach(slot, info, seq, path);
	}

	/**
	 * Install the binding (local edits buffer from here on), upload the editor text (plus the merge base after a
	 * resync / restart, plus the text Obsidian last saved when the editor has unsaved edits), then bodyAttach. Only
	 * while the editor holds `path` (the file openDoc bound): view.bind refuses otherwise, and an upload stops once
	 * the view reports another file (or none), so the doc never takes another file's text.
	 */
	private async attach(slot: ViewSlot, info: BindInfo, seq: number, path: VaultPath): Promise<void> {
		const view = slot.view;
		let doc = this.docs.get(info.docId);
		if (!doc) this.docs.set(info.docId, (doc = { docId: info.docId, mirror: null, accountedRecovery: 0, slots: new Set() }));
		const client = new ViewClient({
			push: (pushSeq, base, after, changes) => {
				this.stats.pushes++;
				this.deps.link.post({ t: "bodyPush", docId: info.docId, viewId: slot.viewId, seq: pushSeq, base, after, changes: changes.toJSON() as BodyChanges });
			},
			apply: (changes) => slot.binding?.applyRemote(changes),
		}, () => this.nextPush++);
		let binding: EditorBinding;
		try {
			binding = view.bind({ onLocal: (c) => this.onLocal(slot, c), onReset: () => this.onReset(slot), onSaveRead: () => this.onSaveRead(slot) }, path);
		} catch {
			this.deps.link.post({ t: "closeDoc", docId: info.docId, viewId: slot.viewId });
			if (doc.slots.size === 0) this.dropDoc(doc);
			this.idle(slot, "idle");
			return;
		}
		this.holdStray(slot); // a bind ends a hold: held until `bound`
		Object.assign(slot, { binding, client, doc, state: "attaching", attachPosted: false, readyPosted: false });
		doc.slots.add(slot);
		const editor = binding.doc();
		slot.attachDoc = editor;
		const previous = view.replicaAncestry();
		const restartBase = previous?.docId === info.docId && this.samePath(previous.path, path) ? previous.text : null;
		const base = this.bases.get(info.docId) ?? slot.held?.carry ?? restartBase;
		// Every bind of a dirty view says what is on disk: after an engine restart the engine has no disk text for
		// the doc, and taking this editor's unsaved text for it would turn a sibling view's (older) disk text into
		// an edit that reverts this one (sim seed 62).
		const saved = view.isDirty() ? view.lastSavedText() : null;
		const alive = () => slot.seq === seq && slot.client === client && view.path !== null && this.samePath(view.path, path);
		const editorId = await this.upload(ofText(editor), alive);
		const baseId = base && editorId !== null ? await this.upload(ofText(base), alive) : null;
		const savedId = saved !== null && editorId !== null ? await this.upload(ofString(saved), alive) : null;
		if (!alive() || editorId === null || (base !== null && baseId === null) || (saved !== null && savedId === null)) return;
		slot.attachId = editorId;
		slot.attachPosted = true;
		// Transfer copies: the original journal survives another worker failure during attachment.
		const recovery = restartBase !== null ? previous!.recovery.map((bytes) => bytes.slice()) : [];
		this.deps.link.post({ t: "bodyAttach", docId: info.docId, viewId: slot.viewId, editor: editorId, base: baseId, saved: savedId, recovery });
		if (slot.reloadText !== null) this.sendReload(slot, slot.reloadText);
	}

	/** Upload a text as transferred UTF-16 chunks, yielding between chunks. Null when `alive` turned false. */
	private async upload(src: TextSource, alive: () => boolean): Promise<number | null> {
		const id = this.nextUpload++;
		this.stats.uploads++;
		for (let at = 0; ; ) {
			const end = Math.min(src.length, at + TEXT_CHUNK_UNITS);
			const last = end >= src.length;
			this.stats.uploadUnits += end - at;
			this.deps.link.post({ t: "textChunk", uploadId: id, bytes: encodeUtf16(src.slice(at, end)), last });
			if (last) return id;
			at = end;
			await new Promise<void>((resolve) => this.deps.clock.setTimer(0, resolve));
			if (!alive()) return null;
		}
	}

	// --- internals: editor events ---------------------------------------------

	/** A local transaction: O(change). Pushed after MAIN_UPDATE_COALESCE_MS (one timer per view). */
	private onLocal(slot: ViewSlot, changes: ChangeSet): void {
		const client = slot.client;
		if (!client) return;
		slot.lastLocalMono = this.deps.clock.monotonic();
		client.local(changes);
		if (slot.state === "bound" && slot.timer === null) {
			slot.timer = this.deps.clock.setTimer(MAIN_UPDATE_COALESCE_MS, () => {
				slot.timer = null;
				this.flushSlot(slot);
			});
		}
	}

	private flushSlot(slot: ViewSlot): void {
		if (slot.timer !== null) {
			this.deps.clock.clearTimer(slot.timer);
			slot.timer = null;
		}
		const m = slot.doc?.mirror;
		if (slot.state === "bound" && slot.client && m) slot.client.flush(m.version);
	}

	/**
	 * Obsidian is about to write this editor (save): push what is buffered, then tell the engine which text that is
	 * (the mirror's version plus the unconfirmed local changes on it), so a later read of that file text counts as absorbed.
	 */
	private onSaveRead(slot: ViewSlot): void {
		const m = slot.doc?.mirror;
		if (slot.state !== "bound" || !slot.client || !slot.doc || !m) return;
		this.flushSlot(slot);
		this.stats.saveMarks++;
		const pending = slot.client.unconfirmed();
		this.deps.link.post({ t: "bodySaveMark", docId: slot.doc.docId, viewId: slot.viewId, version: m.version, pending: pending ? (pending.toJSON() as BodyChanges) : null });
	}

	/**
	 * EditorView.setState replaced the editor state outside Obsidian's file load: the binding is void and the editor's
	 * text is no longer known to be the file's (an empty state, another file's). Binding it again would take that text
	 * as an edit of the doc (emptying it). Unbound until Obsidian loads a file into the view (file-changed).
	 */
	private onReset(slot: ViewSlot): void {
		if (slot.doc) this.unbindSlot(slot);
	}

	/**
	 * Obsidian pushes text into a bound view without a transaction. A quick-preview copy from a sibling bound to
	 * the same doc is dropped: the replica already carries that view's edits to this one as entries. Anything
	 * else is uploaded and merged in the worker; the view holds its saves until `reloaded`, so its stale text
	 * cannot overwrite the incoming text meanwhile.
	 */
	private intercept(slot: ViewSlot): void {
		slot.unintercept?.();
		slot.unintercept = slot.view.interceptExternalReload((incoming, from) => this.onExternalReload(slot, incoming, from));
	}

	/** Not bound and not about to be: Obsidian applies whatever it loads into the view. */
	private idle(slot: ViewSlot, state: "idle" | "waiting"): void {
		slot.unintercept?.();
		slot.unintercept = null;
		slot.state = state;
	}

	/**
	 * Content Obsidian puts into the view without a transaction. A quick preview from a sibling view of the same
	 * file that is attaching or bound is dropped: that view's bind upload and pushes deliver its edits to the
	 * replica, which sends them here as entries. Applying the copy as well would add them twice (this editor's own
	 * upload or reload would carry them too, merged as new text). While this view is still opening, the sibling's
	 * doc is compared by path. Anything else, while attaching or bound, is merged in the worker (bodyReload).
	 */
	private onExternalReload(slot: ViewSlot, incoming: string, from: number | null): "handled" | "default" {
		if (from !== null) {
			const src = this.slots.get(from);
			const live = src !== undefined && src !== slot && (src.state === "attaching" || src.state === "bound");
			const same = live && (slot.state === "opening" ? src.view.path !== null && slot.view.path !== null && this.samePath(src.view.path, slot.view.path) : src.doc === slot.doc);
			if (same && slot.state !== "idle" && slot.state !== "waiting") {
				this.stats.siblingCopies++;
				return "handled";
			}
		}
		if (slot.state !== "attaching" && slot.state !== "bound") return "default";
		this.stats.reloads++;
		slot.view.holdSaves(true);
		slot.reloadText = incoming;
		if (slot.attachPosted) this.sendReload(slot, incoming);
		return "handled";
	}

	private sendReload(slot: ViewSlot, text: string): void {
		const doc = slot.doc;
		const client = slot.client;
		if (!doc || !client) return;
		const reload = ++slot.reload;
		const alive = () => slot.client === client;
		slot.reloadChain = slot.reloadChain.then(async () => {
			const id = await this.upload(ofString(text), alive);
			if (id !== null && alive()) this.deps.link.post({ t: "bodyReload", docId: doc.docId, viewId: slot.viewId, reload, text: id });
		});
	}

	// --- internals: unbind / resync -------------------------------------------

	private unbindSlot(slot: ViewSlot, deferClose = false): void {
		const doc = slot.doc;
		if (doc) this.flushSlot(slot); // pushed before closeDoc: the engine applies it first
		if (slot.timer !== null) this.deps.clock.clearTimer(slot.timer);
		slot.timer = null;
		slot.seq++;
		slot.binding?.detach();
		slot.unintercept?.();
		Object.assign(slot, { binding: null, client: null, unintercept: null, doc: null, attachDoc: null, attachPosted: false, readyPosted: false, state: "idle" });
		this.wakeSettlers();
		if (!doc) return;
		doc.slots.delete(slot);
		if (this.running && !deferClose) this.deps.link.post({ t: "closeDoc", docId: doc.docId, viewId: slot.viewId });
		if (doc.slots.size === 0) this.dropDoc(doc);
	}

	private dropDoc(doc: BoundDoc): void {
		this.recoveryBytes -= doc.accountedRecovery;
		this.docs.delete(doc.docId);
	}

	/** Re-open one view (its binding is void or out of sync); `base` = merge base for its bind. */
	private rebind(slot: ViewSlot, base: Text | null): void {
		const doc = slot.doc;
		if (!doc) return;
		this.stats.resyncs++;
		if (base && !this.bases.has(doc.docId)) this.bases.set(doc.docId, base);
		this.unbindSlot(slot);
		void this.open(slot);
	}

	/** Main is out of sync with the replica for `doc`: every view re-binds, merging against `base`. */
	private resync(doc: BoundDoc, base: Text | null): void {
		if (base) this.bases.set(doc.docId, base);
		for (const slot of [...doc.slots]) this.rebind(slot, null);
	}
}
