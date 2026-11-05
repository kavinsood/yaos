/**
 * Bound docs and the disk (DESIGN §d.3), worker side: the merge of an external reload, the check that a save of a
 * bound file wrote text the replica already holds (boundSaved), and bound-merge conflict copies.
 *
 * Main never compares or hashes texts: an intercepted reload is uploaded as it came (transferred UTF-16 chunks,
 * between yields) and merged here. The view holds its saves until `reloaded` (it answers the text Obsidian last
 * loaded), so its old text cannot overwrite the external edit meanwhile.
 */

import { pathKey as defaultPathKey } from "../../core/paths/pathKey";
import { utf8Decode, utf8Encode } from "../../core/codec/lib0";
import { kindOfFile } from "../../core/fileKind";
import { exactFingerprint, markdownContentHash } from "../../core/hash/markdownLf";
import { DEFAULT_MERGE_LIMITS, merge } from "../../core/merge/merge";
import { applyEditsTo, minimalDiff } from "../../core/merge/minimalDiff";
import { conflictCopyNotice, conflictName } from "../../core/plan/conflictName";
import type { ConflictReason, DocId, PathKey, VaultPath } from "../../core/types";
import { LANE, type EngineToMain } from "../../protocol/messages";
import type { ClockPort } from "../../ports/clock";
import type { VaultEvent, VaultStat } from "../../ports/vault";
import { MAX_TEXT_FILE_BYTES } from "../reconcile/localState";
import { makeBase } from "../reconcile/store";
import type { BoundDoc, BoundDocs } from "./boundDocs";
import type { VaultRuntime } from "./vaultRuntime";

/** checkSaved debounce after a vault event on a bound file, and the retry after a read error. */
export const BOUND_SAVED_DEBOUNCE_MS = 50;
export const CHECK_SAVED_RETRY_MS = 1_000;
export const CONFLICT_COPY_RETRY_MS: readonly number[] = [250, 1_000, 2_000, 5_000, 10_000, 30_000];
const CONFLICT_COPY_NAME_TRIES = 12;

export interface BoundDiskDeps {
	readonly bound: BoundDocs;
	post(message: EngineToMain): void;
	runtime(): VaultRuntime | null;
	clock(): ClockPort | null;
	disposed(): boolean;
	/** Observational test hook (RuntimeObserver.conflict, sim coverage). */
	observeConflict?(reason: ConflictReason, where: "bound"): void;
}

export class BoundDisk {
	private readonly pending = new Set<{ readonly path: string; readonly text: string }>();
	private readonly opaqueCopies = new Set<DocId>();
	readonly stats = { reloads: 0, reloadMerges: 0, boundSaved: 0, conflictCopies: 0 };

	constructor(private readonly deps: BoundDiskDeps) {}

	opaqueReady(docId: DocId): boolean { return !this.opaqueCopies.has(docId); }

	/** A native format conversion must leave the character collaboration before its encoded data is applied. */
	detachOpaque(docId: DocId, incoming: string, knownSaved: string | null = null): boolean {
		const b = this.deps.bound.get(docId), rt = this.deps.runtime();
		if (!b || !rt || kindOfFile(b.path, utf8Encode(incoming)) === "markdown") return false;
		if (this.opaqueCopies.has(docId)) return true;
		b.ready.clear();
		const crdt = rt.log.boundText(docId);
		// Preserve edits not included in a known native save before an outside
		// format replacement. Native conversion saves first, so it makes no copy.
		const needsCopy = crdt !== b.diskText && crdt !== knownSaved && !b.candidates.includes(crdt);
		const key = rt.rec.ctx.pk(b.path), local = rt.rec.ctx.local.get(key);
		if (local) rt.rec.ctx.local.set(key, { ...local, kind: "blob", hash: null, fingerprint: null, hashedAtMs: 0 });
		const finish = () => {
			this.opaqueCopies.delete(docId);
			this.deps.post({ t: "docRetarget", docId, change: { t: "opaque" } });
			rt.sched.request({ t: "docs", docIds: [docId], pathKeys: [key] });
		};
		if (needsCopy) {
			this.opaqueCopies.add(docId);
			void this.writeConflictCopy(b.path, docId, crdt, "both-edited").then(ok => { if (ok) finish(); });
		} else finish();
		return true;
	}

	/** Conflict copies that hit a disk error and live only in memory until a retry lands (sim: lost at a crash). */
	pendingConflictCopies(): { readonly path: string; readonly text: string }[] {
		return [...this.pending];
	}

	/** Vault events (any source): a modify / create / rename onto a bound file schedules its save check. */
	onVaultEvents(events: readonly VaultEvent[]): void {
		if (this.deps.bound.size === 0) return;
		const keys = new Set<PathKey>();
		for (const e of events) {
			if (e.t === "modify" || e.t === "create") keys.add(defaultPathKey(e.path));
			else if (e.t === "rename") keys.add(defaultPathKey(e.to));
		}
		for (const b of this.deps.bound.byId.values()) if (keys.has(defaultPathKey(b.path))) this.scheduleCheck(b, BOUND_SAVED_DEBOUNCE_MS);
	}

	/**
	 * bodyReload: merge `text` (what Obsidian pushed into the view; null = its upload was dropped, read the file
	 * instead) into the replica, then answer `reloaded` (in order after its entry). Base as in the old main
	 * binding: a text the replica already holds (its last disk text, or a save of one of its views) is not an
	 * edit, so base = text; otherwise the last disk text it absorbed.
	 */
	async reload(docId: DocId, viewId: number, reload: number, text: string | null): Promise<void> {
		const rt = this.deps.runtime();
		const b = this.deps.bound.get(docId);
		if (!rt || !b || !b.attached.has(viewId)) return;
		this.stats.reloads++;
		let incoming = text;
		if (incoming === null) {
			const rd = await rt.rec.ctx.read(b.path, MAX_TEXT_FILE_BYTES).catch(() => null);
			if (this.deps.runtime() !== rt || this.deps.bound.get(docId) !== b || !b.attached.has(viewId)) return;
			incoming = rd?.ok ? utf8Decode(rd.bytes) : null;
		}
		let save = false;
		if (incoming !== null && this.detachOpaque(docId, incoming)) return;
		if (incoming !== null && !rt.log.boundFrozen(docId)) {
			const crdt = rt.log.boundText(docId);
			const base = incoming === b.diskText || b.candidates.includes(incoming) ? incoming : b.diskText;
			const r = merge({ base, disk: incoming, crdt, limits: DEFAULT_MERGE_LIMITS });
			const target = r.kind === "identical" ? crdt : r.text;
			if (target !== crdt) {
				this.stats.reloadMerges++;
				void rt.log.editBound(docId, (y) => applyEditsTo(y, crdt, minimalDiff(crdt, target))).catch(() => undefined);
			}
			b.diskText = incoming; // absorbed: merged into the replica, or kept by the conflict copy below
			save = target !== incoming;
			if (r.kind === "conflict") void this.writeConflictCopy(b.path, docId, r.conflictCopy, r.reason);
		}
		this.deps.bound.queue(b, { t: "reloaded", viewId, reload, save });
	}

	scheduleCheck(b: BoundDoc, delayMs: number): void {
		const clock = this.deps.clock();
		if (!clock) return;
		if (b.check.timer !== null) clock.clearTimer(b.check.timer);
		b.check.timer = clock.setTimer(delayMs, () => {
			b.check.timer = null;
			if (this.deps.bound.get(b.docId) === b) void this.checkSaved(b);
		});
	}

	/** Serialized per doc; a request while one is queued joins it (the queued run reads the disk later). */
	checkSaved(b: BoundDoc): Promise<void> {
		if (b.check.queued) return b.check.chain;
		b.check.queued = true;
		b.check.chain = b.check.chain.then(async () => {
			b.check.queued = false;
			await this.checkSavedNow(b);
		}).catch(() => undefined);
		return b.check.chain;
	}

	/** The runtime is quiescent: commit an actual editor save directly, without restarting projection jobs. */
	async checkpointSaved(rt: VaultRuntime, b: BoundDoc): Promise<void> {
		if (b.frameFailed || !rt.log.bodyDurable(b.docId)) throw new Error(`quit: edits not durable for ${b.path}`);
		const ctx = rt.rec.ctx;
		const s = ctx.synced(b.docId);
		if (!s || s.pathKey !== ctx.pk(b.path)) return;
		const rd = await ctx.read(b.path, MAX_TEXT_FILE_BYTES);
		if (!rd.ok) throw new Error(`quit: cannot verify save for ${b.path}`);
		const after = await ctx.read(b.path, 0);
		if (!after.stat || after.stat.size !== rd.bytes.length || after.stat.mtimeMs !== rd.stat.mtimeMs) throw new Error(`quit: file changed while verifying ${b.path}`);
		const text = utf8Decode(rd.bytes);
		const h = await ctx.log.acquireBody(b.docId, "markdown");
		if (!h) throw new Error(`quit: cannot open saved body ${b.path}`);
		try {
			const current = h.doc.getText("text").toString();
			if (text !== current && text !== b.diskText && !b.candidates.includes(text)) return; // outside edit: no new base
			const hash = await markdownContentHash(ctx.deps.hash, text);
			const fingerprint = await exactFingerprint(ctx.deps.hash, rd.bytes);
			const base = makeBase(b.docId, text, hash);
			const entry = ctx.record({ ...s, contentHash: hash, fingerprint, size: rd.stat.size, mtimeMs: rd.stat.mtimeMs,
				bodyVersion: text === current ? h.version() : null, hasBase: base !== null });
			const local = { ...ctx.localEntry(b.path, rd.stat, "markdown", hash, fingerprint), bound: this.deps.bound.get(b.docId) !== undefined };
			await ctx.commit({ syncedPut: [entry], basePut: base ? [base] : [], baseDrop: base ? [] : [b.docId] }, [local]);
		} finally { h.release(); }
	}

	/**
	 * Report a save of a bound file as boundSaved (the engine's new synced base). Disk-verified: read (stat before),
	 * stat after, unchanged in between; and only a text the replica has absorbed (its last disk text, a text a save
	 * of its views read, or its current text) is reported and becomes the reload base. Anything else on disk is an
	 * external write whose reload is still pending: reporting it here would make unmerged text the engine's base.
	 */
	private async checkSavedNow(b: BoundDoc): Promise<void> {
		const rt = this.deps.runtime();
		if (!rt || this.deps.bound.get(b.docId) !== b) return;
		const path = b.path;
		const ctx = rt.rec.ctx;
		const rd = await ctx.read(path, MAX_TEXT_FILE_BYTES).catch(() => null);
		if (!rd || (!rd.ok && rd.reason === "io")) return this.scheduleCheck(b, CHECK_SAVED_RETRY_MS);
		if (!rd.ok) return;
		// maxBytes 0: a stat (a non-empty file answers too-large with its stat).
		const after = await ctx.read(path, 0).catch(() => null);
		const stat: VaultStat | null = after?.stat ?? null;
		// Changed while reading: the write's own vault event schedules another check.
		if (!stat || stat.size !== rd.bytes.byteLength || stat.mtimeMs !== rd.stat.mtimeMs) return;
		if (this.deps.runtime() !== rt || this.deps.bound.get(b.docId) !== b || b.path !== path) return;
		const text = utf8Decode(rd.bytes);
		const absorbed = text === b.diskText || b.candidates.includes(text) || text === rt.log.boundText(b.docId);
		if (!absorbed) return;
		b.diskText = text;
		if (text === b.lastReported) return;
		b.lastReported = text;
		this.stats.boundSaved++;
		rt.boundSaved(b.docId, path, stat);
	}

	/**
	 * The copy text exists only in memory once the merge has replaced it in the replica, so an I/O failure is
	 * retried (backoff, capped) while the engine runs. Gives up on a non-transient refusal or when every
	 * candidate name is taken.
	 */
	async writeConflictCopy(path: VaultPath, docId: DocId, text: string, reason: ConflictReason = "both-edited"): Promise<boolean> {
		let attempt = 0;
		const pending = { path, text };
		try {
			for (;;) {
				const rt = this.deps.runtime();
				const r = rt ? await this.tryConflictCopy(rt, path, docId, text, reason) : "io";
				if (r === "ok") return true;
				if (r === "give-up") break;
				if (attempt === 0) {
					this.pending.add(pending);
					this.notice("warn", "conflict-copy-retrying", `Could not write a conflict copy for ${path} (disk error); retrying.`);
				}
				const delay = CONFLICT_COPY_RETRY_MS[Math.min(attempt, CONFLICT_COPY_RETRY_MS.length - 1)] ?? 30_000;
				attempt++;
				const clock = this.deps.clock();
				if (!clock) break;
				await new Promise<void>((resolve) => clock.setTimer(delay, resolve));
				if (this.deps.disposed()) break;
			}
		} finally {
			this.pending.delete(pending);
		}
		this.notice("error", "conflict-copy-failed", `Could not write a conflict copy for ${path}; the other version is kept in the editor history only.`);
		return false;
	}

	/** Names come from core conflictName (DESIGN §f.7); a name another writer took meanwhile is skipped. */
	private async tryConflictCopy(rt: VaultRuntime, path: VaultPath, docId: DocId, text: string, reason: ConflictReason): Promise<"ok" | "io" | "give-up"> {
		const ctx = rt.rec.ctx;
		const view = ctx.log.view();
		const nowMs = ctx.now();
		const taken = new Set<PathKey>();
		for (let n = 1; n <= CONFLICT_COPY_NAME_TRIES; n++) {
			const target = conflictName({
				path, docId, deviceLabel: ctx.deps.deviceLabel, nowMs, tzOffsetMinutes: ctx.deps.tzOffsetMinutes?.() ?? 0,
				pathKey: ctx.pk, isTaken: (k) => taken.has(k) || ctx.local.has(k) || view.remoteByPathKey.has(k),
			});
			const res = await ctx.exec({ t: "write", area: "vault", path: target, data: { t: "text", text }, precondition: { t: "absent" }, docId: null, purpose: "conflict-copy" }, LANE.openNote).catch(() => null);
			if (!res || res.t !== "write") return "io";
			const out = res.outcome;
			if (out.ok) {
				this.stats.conflictCopies++;
				this.deps.observeConflict?.(reason, "bound");
				this.notice("warn", "conflict-copy", conflictCopyNotice({ from: path, to: target }, 1));
				return "ok";
			}
			if (out.reason === "io") return "io";
			if (out.reason !== "precondition") return "give-up"; // invalid path / parent is a file: not transient
			this.deps.observeConflict?.("path-taken", "bound");
			taken.add(ctx.pk(target));
		}
		return "give-up";
	}

	private notice(level: "info" | "warn" | "error", code: string, message: string): void {
		this.deps.post({ t: "notice", level, code, message });
	}
}
