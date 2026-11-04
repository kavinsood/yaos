/**
 * Doc-side runtime (DESIGN §d.1-§d.6): doc listeners and the open-frame
 * timer, frame close -> T_edit, remote row apply (refs resolved), causal-hole
 * / oversize checks with freeze, provisional apply + T_adopt and the
 * adoptable -> pending transition.
 *
 * Unresolved bodyUpdateRef rows (blob store unavailable or missing the
 * object, e2ee-design §10.2) are retried on a per-stream backoff timer
 * (refRetryMs doubling to refRetryMaxMs, reset once every ref resolved; the
 * network coming back runs it at once, retryRefsNow). Each attempt's
 * outcome feeds a per-row BlobFailureStreaks: once the initial attempt and 3
 * retries all failed deterministically (refs.ts) over >= blobQuarantineMinMs,
 * the doc is frozen "blob-corrupt" (§9.3: deterministic body failures freeze
 * the doc). The tail rows stay; releaseQuarantine unfreezes and the count
 * starts over.
 */

import * as Y from "yjs";
import { BLOB_QUARANTINE_RETRIES, FRAME_MAX_UPDATES, MAX_DOC_TEXT_CHARS } from "../../core/limits";
import { streamClass, streamDocId, type ClientFrameId, type StreamName } from "../../core/types";
import type { TimerHandle } from "../../ports/clock";
import type { RelayEvent } from "../../ports/relay";
import { buildAdoptFrame, buildBodyFrames, FrameTooLargeError } from "../body/frames";
import { docTextLength, hasCausalHole, type Handle, type HandleHooks } from "../body/handles";
import { BlobFailureStreaks } from "../blobs/blobStore";
import { resolveRef } from "../body/refs";
import { deltaToChanges } from "../body/textChanges";
import { ORIGIN } from "../body/yjsCounters";
import { gate } from "../ingest/gate";
import type { TailRecord } from "../store/schema";
import { adoptKey, type EngineCtx } from "./context";
import type { BoundTextOrigin } from "./options";

function boundOrigin(origin: unknown): BoundTextOrigin {
	if (origin === ORIGIN.MAIN) return "editor";
	if (origin === ORIGIN.MERGE) return "merge";
	if (origin === ORIGIN.PROVISIONAL) return "provisional";
	return "remote";
}

/** Freeze reason of a causal hole that outlived its re-reads (§d.6); lifted by checkDoc once the hole is gone. */
const CAUSAL_HOLE = "causal-hole";

type Provisional = Extract<RelayEvent, { t: "provisional" }>;
type Dropped = Extract<RelayEvent, { t: "provisionalDropped" }>;

export class DocRuntime {
	private chainP: Promise<void> = Promise.resolve();
	private chained = 0;
	private readonly causal = new Map<StreamName, { attempts: number; timer: TimerHandle | null }>();
	/** Session-start re-reads of streams frozen `causal-hole` (rereadFrozenHoles): starts seen, next start to read on. */
	private readonly holeRereads = new Map<StreamName, { starts: number; next: number }>();
	private readonly refRetry = new Map<StreamName, { delayMs: number; timer: TimerHandle | null }>();
	/** §10.2 deterministic-failure streaks of ref rows, by stream then seq; dropped when the doc freezes. */
	private readonly refStreaks = new Map<StreamName, BlobFailureStreaks>();
	stats = { framesClosed: 0, adopted: 0, adoptToPending: 0, causalReads: 0 };

	constructor(private readonly c: EngineCtx) {}

	hooks(): HandleHooks {
		return {
			resolveRef: (row) => this.resolveRow(row),
			onCreate: (h) => this.attach(h),
			onLoaded: (h) => this.checkRefs(h),
			onEvict: (h) => this.detach(h),
			monotonic: () => this.c.mono(),
		};
	}

	/** Serialize edit-side transactions so T_edit order is local order. */
	chain<T>(fn: () => Promise<T>): Promise<T> {
		this.chained++;
		const run = () => fn().finally(() => void this.chained--);
		const p = this.chainP.then(run, run);
		this.chainP = p.then(() => undefined, () => undefined);
		return p;
	}
	get editIdle(): boolean {
		return this.chained === 0;
	}
	causalPending(stream: StreamName): boolean {
		return this.causal.has(stream);
	}
	/** The delay of `stream`'s armed ref retry; null: none armed, or one running now. */
	refRetryDelay(stream: StreamName): number | null {
		const st = this.refRetry.get(stream);
		return st && st.timer !== null ? st.delayMs : null;
	}

	/** Engine stop: drop every timer this module owns. */
	dispose(): void {
		for (const s of [...this.causal.keys()]) this.clearCausal(s);
		for (const s of [...this.refRetry.keys()]) this.clearRefRetry(s);
		for (const h of this.c.handles.all()) {
			if (h.timer !== null) this.c.ports.clock.clearTimer(h.timer);
			h.timer = null;
		}
	}

	private attach(h: Handle): void {
		let changed: { changes: ReturnType<typeof deltaToChanges>; length: number; origin: BoundTextOrigin } | null = null;
		if (h.cls === "body") {
			const ytext = h.doc.getText("text");
			ytext.observe((ev, tr) => {
				const opts = this.c.opts;
				if (h.bound === 0 || !opts.onBoundText) return;
				// ev.delta walks the text's items (yjs 13.6.29 src/types/YText.js:655-839): worker-side cost, main gets O(change) JSON.
				changed = { changes: deltaToChanges(ev.delta, ytext.length), length: ytext.length, origin: boundOrigin(tr.origin) };
			});
		}
		h.doc.on("update", (u: Uint8Array, origin: unknown) => {
			// Yjs emits the update after text observers. Send the text delta and its actual CRDT update together,
			// so a main-thread confirmation can never arrive without the bytes needed after a worker crash.
			const text = changed;
			changed = null;
			if (text) this.c.opts.onBoundText?.(h.docId, text.changes, text.length, text.origin, u);
			if (origin === ORIGIN.MERGE) {
				if (h.builder.push(u, this.c.mono())) void this.closeFrame(h);
				else this.armBuilder(h);
			}
		});
	}
	private detach(h: Handle): void {
		if (h.timer !== null) this.c.ports.clock.clearTimer(h.timer);
		h.timer = null;
		this.clearCausal(h.stream);
		this.clearRefRetry(h.stream);
	}

	/** (Re)arm the open-frame close timer from the builder's due time. */
	armBuilder(h: Handle): void {
		const due = h.builder.dueAt(this.c.frameStretch());
		if (h.timer !== null) this.c.ports.clock.clearTimer(h.timer);
		h.timer = null;
		if (due === null) return;
		h.timer = this.c.ports.clock.setTimer(Math.max(0, due - this.c.mono()), () => {
			h.timer = null;
			void this.closeFrame(h);
		});
	}

	/**
	 * Close the open frame: take it now (order), seal + T_edit on the chain. While the write gate is shut
	 * (e2ee-design §9.3) the edits stay in the builder; keyringRuntime closes the frame when the gate opens. Their
	 * durable copy meanwhile is the vault file (Obsidian keeps saving it). Every FRAME_MAX_UPDATES held updates are
	 * merged, so a long shut costs the bytes typed, not one buffer per keystroke.
	 */
	closeFrame(h: Handle): Promise<void> {
		if (h.timer !== null) this.c.ports.clock.clearTimer(h.timer);
		h.timer = null;
		if (this.c.gate() !== null) {
			if (h.builder.count >= FRAME_MAX_UPDATES) h.builder.coalesce();
			return this.chain(async () => undefined);
		}
		const taken = h.builder.take();
		if (!taken) return this.chain(async () => undefined);
		h.pins++;
		const c = this.c;
		const durable = h.bound > 0 ? c.opts.onFrameTaken?.(h.docId) : undefined;
		return this.chain(async () => {
			try {
				const docId = streamDocId(h.stream);
				// A live create's body frames are pending and follow it on the wire; an onboarding create's are held
				// until its fold, and so are the doc's later frames (DESIGN §e.1). An adoptable holds nothing: the peer's
				// frame reached the relay before we saw it, and a re-sent adopted copy that lands after ours leaves
				// peers a causal hole well inside the §d.6 retry window (§d.5).
				const held = c.outbox.heldDependency(h.stream);
				const create = held === null && docId ? c.createDependency(docId) : null;
				const dependsOn = held ?? create?.cfid ?? null;
				const frames = await buildBodyFrames(c.deps, { stream: h.stream, content: taken.content, flags: taken.flags, authorNsSeq: c.ns.coversSeq, dependsOn, sendAfter: create?.live === true, nowMs: c.now() });
				c.addOutbox(await c.repo.tEdit(frames));
				c.ckpt.lastActivity.set(h.stream, c.mono());
				this.stats.framesClosed++;
				durable?.(true);
			} catch (e) {
				durable?.(false);
				if (e instanceof FrameTooLargeError) {
					// The update (and keystrokes typed on top of it) can never be sent: discard them and drop the
					// replica so it reloads from durable state; later frames never depend on unsent structs.
					// The disk file still holds the text (DESIGN §b.6); the host re-binds read-only on onDocFrozen.
					h.builder.take();
					await c.freeze(h.stream, "oversize-local");
					c.handles.drop(h.stream);
				} else c.diag("frame-close-failed", { error: String(e) });
			} finally {
				c.handles.unpin(h);
			}
		});
	}

	/** Apply rows to one replica in one REMOTE transaction; unresolved refs are kept for retry. The caller pins `h`. */
	async applyToHandle(h: Handle, rows: readonly TailRecord[], extra: Uint8Array | null = null): Promise<void> {
		const updates: Uint8Array[] = extra && extra.length > 0 ? [extra] : [];
		for (const row of rows) {
			if (row.kind === "bodyUpdate" || row.kind === "canvasUpdate") {
				if (row.content.length > 0) updates.push(row.content);
			} else if (row.kind === "bodyUpdateRef") {
				const u = await this.resolveRow(row);
				if (u) updates.push(u);
				else if (!h.unresolvedRows.some((r) => r.seq === row.seq)) {
					h.unresolvedRefs++;
					h.unresolvedRows.push(row);
				}
			}
		}
		if (updates.length === 0) return;
		let bytes = 0;
		h.doc.transact(() => {
			for (const u of updates) {
				Y.applyUpdate(h.doc, u, ORIGIN.REMOTE);
				bytes += u.length;
			}
		}, ORIGIN.REMOTE);
		this.c.handles.grow(h, bytes);
	}

	private async retryHandleRefs(h: Handle): Promise<void> {
		if (h.unresolvedRows.length === 0) return;
		const rows = h.unresolvedRows.splice(0);
		h.unresolvedRefs = 0;
		h.pins++; // across the ref resolution's awaits
		try {
			await this.applyToHandle(h, rows);
			this.checkDoc(h);
		} finally {
			this.c.handles.unpin(h); // and the rows grew the replica: the budget is enforced
		}
	}

	/** One resolution attempt of a ref row; its outcome counts towards the §10.2 quarantine of the doc. */
	private async resolveRow(row: TailRecord): Promise<Uint8Array | null> {
		const r = await resolveRef(this.c.deps, row.stream, row.content);
		let streaks = this.refStreaks.get(row.stream);
		if (r.ok) {
			streaks?.clear(String(row.seq));
			return r.bytes;
		}
		if (!r.deterministic && !streaks) return null;
		if (!streaks) this.refStreaks.set(row.stream, (streaks = new BlobFailureStreaks(BLOB_QUARANTINE_RETRIES, this.c.tuning.blobQuarantineMinMs)));
		if (r.deterministic) this.c.diag("ref-blob-corrupt", { cls: streamClass(row.stream) });
		if (streaks.note(String(row.seq), r.deterministic, this.c.mono())) void this.quarantineRefs(row.stream);
		return null;
	}

	private async quarantineRefs(stream: StreamName): Promise<void> {
		this.refStreaks.delete(stream);
		this.clearRefRetry(stream);
		await this.c.freeze(stream, "blob-corrupt");
		this.clearRefRetry(stream); // re-armed by a checkDoc that ran before the freeze landed
	}

	/** Unresolved refs on an unfrozen doc: keep the retry timer armed; none left: reset the backoff. No store: no timer (one found later restarts the runtime). */
	private checkRefs(h: Handle): void {
		if (h.unresolvedRows.length === 0) {
			this.clearRefRetry(h.stream);
			return;
		}
		if (this.c.repo.stream(h.stream)?.frozen || !this.c.deps.blob) return;
		const st = this.refRetry.get(h.stream);
		if (st && st.timer !== null) return;
		const delayMs = st ? Math.min(st.delayMs * 2, this.c.tuning.refRetryMaxMs) : this.c.tuning.refRetryMs;
		const next = { delayMs, timer: null as TimerHandle | null };
		this.refRetry.set(h.stream, next);
		next.timer = this.c.ports.clock.setTimer(delayMs, () => void this.refRetryFire(h.stream, next));
	}
	/**
	 * The network came back: every armed ref retry runs now instead of at its backoff time. The delay is kept, so a
	 * retry that fails again re-arms at the next doubling (checkRefs), not from the base.
	 */
	retryRefsNow(): void {
		for (const [stream, st] of [...this.refRetry]) {
			if (st.timer === null) continue; // running now
			this.c.ports.clock.clearTimer(st.timer);
			void this.refRetryFire(stream, st);
		}
	}
	private clearRefRetry(stream: StreamName): void {
		const st = this.refRetry.get(stream);
		if (!st) return;
		if (st.timer !== null) this.c.ports.clock.clearTimer(st.timer);
		this.refRetry.delete(stream);
	}
	private async refRetryFire(stream: StreamName, st: { delayMs: number; timer: TimerHandle | null }): Promise<void> {
		if (this.refRetry.get(stream) !== st) return;
		st.timer = null;
		const h = this.c.handles.peek(stream);
		if (!h || this.c.repo.stream(stream)?.frozen) {
			this.clearRefRetry(stream);
			return;
		}
		await this.retryHandleRefs(h);
		if (h.unresolvedRows.length === 0 && this.c.handles.peek(stream) === h) this.clearRefRetry(stream);
	}

	/**
	 * Stage 3 (DESIGN §d.6): oversize -> freeze; causal hole on a caught-up stream -> re-read timer. A doc frozen
	 * `causal-hole` whose hole is gone (the missing row came: a resend, a catch-up, a re-read) thaws.
	 */
	checkDoc(h: Handle): void {
		const rec = this.c.repo.stream(h.stream);
		if (!rec) return;
		if (rec.frozen) {
			if (rec.frozenReason === CAUSAL_HOLE && rec.quarantinedRows === 0 && !hasCausalHole(h.doc)) void this.thaw(h);
			return;
		}
		if (docTextLength(h) > MAX_DOC_TEXT_CHARS) {
			void this.c.freeze(h.stream, "oversize-remote");
			return;
		}
		this.checkRefs(h);
		if (hasCausalHole(h.doc)) {
			if (!rec.stale) this.armCausal(h.stream);
		} else this.clearCausal(h.stream);
	}

	private armCausal(stream: StreamName): void {
		if (this.causal.has(stream)) return;
		const st = { attempts: 0, timer: null as TimerHandle | null };
		this.causal.set(stream, st);
		st.timer = this.c.ports.clock.setTimer(this.c.tuning.causalRetryMs, () => void this.causalRetry(stream));
		this.c.diag("causal-hole", { cls: streamClass(stream) });
	}
	clearCausal(stream: StreamName): void {
		const st = this.causal.get(stream);
		if (!st) return;
		if (st.timer !== null) this.c.ports.clock.clearTimer(st.timer);
		this.causal.delete(stream);
	}
	private async causalRetry(stream: StreamName): Promise<void> {
		const st = this.causal.get(stream);
		if (!st) return;
		st.timer = null;
		const h = this.c.handles.peek(stream);
		const rec = this.c.repo.stream(stream);
		if (!h || !rec || rec.frozen || !hasCausalHole(h.doc)) {
			this.clearCausal(stream);
			return;
		}
		const again = (): void => {
			if (this.causal.get(stream) === st) st.timer = this.c.ports.clock.setTimer(this.c.tuning.causalRetryMs, () => void this.causalRetry(stream));
		};
		// No session: no read can run, so the attempt does not count (offline must not use up the retries).
		if (!this.c.session) return again();
		if (st.attempts >= this.c.tuning.causalRetries) {
			this.clearCausal(stream);
			await this.c.freeze(stream, CAUSAL_HOLE);
			return;
		}
		st.attempts++;
		this.stats.causalReads++;
		await this.c.sess.runRead(stream, rec.snapshotCoversSeq);
		again();
	}

	private async thaw(h: Handle): Promise<void> {
		if (!(await this.c.thaw(h.stream, CAUSAL_HOLE))) return;
		this.holeRereads.delete(h.stream);
		// The other stage-3 checks were skipped while it was frozen; an eviction meanwhile leaves them to its next load.
		if (this.c.handles.peek(h.stream) === h) this.checkDoc(h);
	}

	/**
	 * A cold doc frozen `causal-hole` that just got rows (or a re-read): load it so checkDoc can see whether the hole
	 * is gone. Only these docs are loaded; the budget evicts the handle again once it is clean.
	 */
	needsHoleCheck(stream: StreamName): boolean {
		const rec = this.c.repo.stream(stream);
		return rec?.frozen === 1 && rec.frozenReason === CAUSAL_HOLE && rec.quarantinedRows === 0;
	}

	/**
	 * Session start (DESIGN §d.6): re-read each stream frozen `causal-hole` from its snapshot, as the pre-freeze
	 * re-reads did, on session starts 1, 2, 4, 8, ... since this engine first saw it frozen. Event-driven, no timer:
	 * a row this device holds no copy of comes back here, and afterStored's checkDoc thaws the doc if the hole is gone.
	 */
	rereadFrozenHoles(): void {
		const live = new Set<StreamName>();
		for (const r of this.c.repo.streams()) {
			if (!this.needsHoleCheck(r.stream)) continue;
			live.add(r.stream);
			const st = this.holeRereads.get(r.stream) ?? { starts: 0, next: 1 };
			this.holeRereads.set(r.stream, st);
			st.starts++;
			if (st.starts < st.next) continue;
			st.next *= 2;
			this.stats.causalReads++;
			void this.c.sess.runRead(r.stream, r.snapshotCoversSeq).catch((e: unknown) => this.c.diag("causal-reread-failed", { error: String(e) }));
		}
		for (const s of [...this.holeRereads.keys()]) if (!live.has(s)) this.holeRereads.delete(s);
	}

	/** Another device's provisional on a bound doc: apply, then T_adopt (DESIGN §d.5). */
	async onProvisional(ev: Provisional): Promise<void> {
		const c = this.c;
		if (c.opts.provisionalBroadcast === false || ev.deviceId === c.self) return;
		const h = c.handles.peek(ev.stream);
		if (!h || h.bound === 0 || c.repo.stream(ev.stream)?.frozen) return;
		const key = adoptKey(ev.deviceId, ev.clientFrameId);
		if (c.adoptMap.has(key)) return;
		const g = await gate(c.gateCtx, { t: "provisional", stream: ev.stream, deviceId: ev.deviceId, clientFrameId: ev.clientFrameId, payload: ev.payload });
		if (!g.ok || g.t !== "body") return; // refs / failures: wait for the committed row
		// Unbound (and evicted) during the gate: the committed row comes as for any doc that is not bound.
		if (c.handles.peek(ev.stream) !== h || h.bound === 0) return;
		h.pins++;
		let adopted = false;
		try {
			await this.chain(async () => {
				if (c.adoptMap.has(key)) return;
				Y.applyUpdate(h.doc, g.update, ORIGIN.PROVISIONAL);
				c.handles.grow(h, g.update.length);
				const now = c.now();
				const f = await buildAdoptFrame(c.deps, ev.stream, g.inner.kind, g.inner.authorNsSeq, g.inner.flags, g.update,
					{ deviceId: ev.deviceId, clientFrameId: ev.clientFrameId, receivedAtMs: now }, now);
				c.addOutbox(await c.repo.tEdit([f], false));
				this.stats.adopted++;
				adopted = true;
			});
			this.checkDoc(h); // still pinned: the unpin below may evict it
		} finally {
			c.handles.unpin(h);
		}
		if (adopted) c.noteBodyChange([ev.stream]);
	}

	onProvisionalDropped(ev: Dropped): Promise<void> {
		const own = this.c.adoptMap.get(adoptKey(ev.deviceId, ev.clientFrameId));
		return own ? this.adoptToPending(own, "dropped") : Promise.resolve();
	}

	/** Dropped / 60 s without commit: the adopted copy is sent as our own frame. */
	async adoptToPending(cfid: ClientFrameId, why: string): Promise<void> {
		this.c.unregisterAdopt(cfid);
		const rec = this.c.outbox.get(cfid);
		if (!rec || rec.state !== "adoptable") return;
		this.c.applyOutboxResult(await this.c.repo.tOutbox([{ t: "state", clientFrameId: cfid, state: "pending" }]));
		this.stats.adoptToPending++;
		this.c.diag("adopt-pending", { why });
	}
}
