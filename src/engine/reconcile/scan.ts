/**
 * Startup scan, vault-event hints and hash confirmation (DESIGN §f.4, §f.6).
 *
 * - observations: diffed against the local tree; an unchanged, non-racy stat
 *   keeps its hash, anything else becomes `hash = null`. After the last chunk
 *   entries not listed are dropped and every pending entry is read + hashed;
 *   then localComplete = true (it stays true for the session).
 * - events: hints only. An own echo is dropped; anything else marks the path
 *   dirty (hash = null) and scopes the next pass. Deletes are verified by a
 *   re-read: only a "missing" read removes the entry.
 *   A delete or rename (not an echo) also tells the blob queue (diskFreed): a
 *   download whose disk write kept failing may land now.
 */

import type { LocalEntry, PathKey } from "../../core/types";
import { RACY_WINDOW_MS } from "../../core/limits";
import { kindOfFile } from "../../core/fileKind";
import type { VaultEvent, VaultStat } from "../../ports/vault";
import type { LocalObservation } from "../../protocol/messages";
import type { Ctx } from "./context";
import { fromRecord, hashBytes } from "./localState";

const DEFAULT_IO_BYTES = 8 * 1024 * 1024;

export class Scanner {
	/** pathKeys touched by hints since the last pass (scope of the next scoped pass). */
	readonly dirty = new Set<PathKey>();
	private seen: Set<PathKey> | null = null;
	/**
	 * Per pathKey, bumped by every hint (markDirty). A read result is stale for a path hinted while the read was in
	 * flight (§f.6): the host answers a read after the events it saw first (hostRuntime flushes its batch), so a
	 * rename's event can land between the read and its result; writing the result would undo the hint (a renamed
	 * file read as still there, or its source's "missing" taken without the rename that explains it).
	 */
	private readonly hintGen = new Map<PathKey, number>();
	private hintClock = 0;
	private readsInFlight = 0;
	/**
	 * The last observed rename's stamp. Renames are ordered by `atMs` (chains a -> b -> c, the planner's
	 * renamedAway, inference): it must follow event order, which the wall clock does not (a clock set back, sim
	 * blob seed 1370759151: n5 -> r1 after seed1 -> r1 -> r5 sorted first and chained n5 into r5). Strictly
	 * increasing, from the wall clock and floored by the stamps kept across restarts (fileGone `renamedTo`).
	 */
	private lastRenameAt = 0;

	constructor(private readonly ctx: Ctx) {}

	/** Rebuild the in-memory tree from the store (classification is recomputed). */
	load(): void {
		for (const s of this.ctx.store.synced.values()) if (s.renamedTo) this.lastRenameAt = Math.max(this.lastRenameAt, s.renamedTo.atMs);
		for (const r of this.ctx.store.localTree.values()) {
			const c = this.ctx.classify(r.diskPath, r.size, r.kind);
			this.ctx.local.set(r.pathKey, fromRecord(r, c.excluded));
		}
	}

	private pendingEntry(stat: VaultStat, prev: LocalEntry | undefined): LocalEntry {
		const c = this.ctx.classify(stat.path, stat.size);
		return {
			diskPath: stat.path, path: c.path, pathKey: c.pathKey, kind: c.kind, size: stat.size, mtimeMs: stat.mtimeMs,
			hash: null, fingerprint: null, hashedAtMs: 0, excluded: c.excluded, bound: prev?.bound ?? false,
		};
	}

	async observe(chunk: readonly LocalObservation[], complete: boolean): Promise<void> {
		const seen = (this.seen ??= new Set());
		for (const { stat } of chunk) {
			const c = this.ctx.classify(stat.path, stat.size);
			seen.add(c.pathKey);
			const e = this.ctx.local.get(c.pathKey);
			const racy = e !== undefined && e.mtimeMs >= e.hashedAtMs - RACY_WINDOW_MS;
			if (e && !c.excluded && !e.excluded && e.hash !== null && !racy && e.size === stat.size && e.mtimeMs === stat.mtimeMs && e.kind === c.kind) {
				if (e.diskPath !== stat.path) this.ctx.local.set(c.pathKey, { ...e, diskPath: stat.path, path: c.path });
				continue;
			}
			this.ctx.local.set(c.pathKey, this.pendingEntry(stat, e));
		}
		if (!complete) return;
		this.seen = null;
		const gone = [...this.ctx.local.keys()].filter((k) => !seen.has(k));
		for (const k of gone) this.ctx.local.delete(k);
		await this.ctx.commit({}, [], gone);
		await this.hashPending();
		this.ctx.localComplete = true;
	}

	onEvents(events: readonly VaultEvent[]): void {
		let freed = false;
		for (const ev of events) {
			if (this.ctx.echo.match(ev)) continue;
			if (ev.t === "delete" || ev.t === "rename") freed = true;
			switch (ev.t) {
				case "create":
				case "modify":
					this.markDirty(ev.path, ev.stat);
					break;
				case "delete":
					this.markDirty(ev.path, null);
					break;
				case "rename":
					this.lastRenameAt = Math.max(this.ctx.now(), this.lastRenameAt + 1);
					this.ctx.renames.push({ from: ev.from.normalize("NFC"), to: ev.to.normalize("NFC"), atMs: this.lastRenameAt });
					this.markDirty(ev.from, null);
					this.markDirty(ev.to, ev.stat);
					break;
			}
		}
		// The disk may take a download whose write kept failing now (space freed, a blocking file moved away).
		if (freed) this.ctx.deps.blobs?.diskFreed?.();
	}

	/** Mark a path as changed: stat known → pending entry; else the next read decides (missing removes it). */
	markDirty(diskPath: string, stat: VaultStat | null): void {
		const c = this.ctx.classify(diskPath, stat?.size ?? 0);
		this.dirty.add(c.pathKey);
		this.hintClock++;
		if (this.readsInFlight > 0) this.hintGen.set(c.pathKey, this.hintClock);
		const e = this.ctx.local.get(c.pathKey);
		if (stat) this.ctx.local.set(c.pathKey, this.pendingEntry(stat, e));
		else if (e) this.ctx.local.set(c.pathKey, { ...e, hash: null, fingerprint: null, hashedAtMs: 0, diskPath, path: c.path, excluded: c.excluded });
		else this.ctx.local.set(c.pathKey, { diskPath, path: c.path, pathKey: c.pathKey, kind: c.kind, size: 0, mtimeMs: 0, hash: null, fingerprint: null, hashedAtMs: 0, excluded: c.excluded, bound: false });
	}

	/** Entries the last hashPending could not read (I/O error): still hash = null. */
	lastUnread = 0;

	/** Read and hash every non-excluded entry with hash = null (batched by I/O budget), then persist. */
	async hashPending(): Promise<number> {
		let unread = 0;
		const budget = this.ctx.deps.maxDiskIoBytesInFlight ?? DEFAULT_IO_BYTES;
		const pending = [...this.ctx.local.values()].filter((e) => e.hash === null).sort((a, b) => (a.pathKey < b.pathKey ? -1 : 1));
		let done = 0;
		let i = 0;
		while (i < pending.length) {
			const batch: LocalEntry[] = [];
			let bytes = 0;
			while (i < pending.length && (batch.length === 0 || bytes + pending[i]!.size <= budget)) {
				bytes += pending[i]!.size;
				batch.push(pending[i++]!);
			}
			const put: LocalEntry[] = [];
			const drop: PathKey[] = [];
			const toRead = batch.filter((e) => !e.excluded);
			for (const e of batch) if (e.excluded) put.push(e);
			const reqs = toRead.map((e) => ({ area: "vault" as const, path: e.diskPath, maxBytes: this.ctx.classify(e.diskPath, 0).maxBytes }));
			const issuedAt = this.hintClock;
			const hintedSince = (k: PathKey): boolean => (this.hintGen.get(k) ?? 0) > issuedAt;
			this.readsInFlight++;
			try {
				const results = reqs.length > 0 ? await this.ctx.deps.disk.read(reqs) : [];
				for (let j = 0; j < toRead.length; j++) {
					const e = toRead[j]!;
					const r = results[j];
					if (!r) continue;
					if (!r.ok) {
						if (r.reason === "missing") drop.push(e.pathKey);
						else if (r.reason === "too-large") put.push({ ...e, excluded: true, size: r.stat?.size ?? e.size });
						else {
							unread++;
							this.ctx.notice("warn", "read-failed", `could not read ${e.path}`);
						}
						continue;
					}
					const c = this.ctx.classify(r.stat.path, r.stat.size, kindOfFile(r.stat.path, r.bytes));
					if (c.excluded) {
						put.push({ ...e, kind: c.kind, excluded: true, size: r.stat.size, mtimeMs: r.stat.mtimeMs });
						continue;
					}
					const h = await hashBytes(this.ctx.deps.hash, c.kind, r.bytes);
					put.push({ ...e, diskPath: r.stat.path, path: c.path, kind: c.kind, size: r.stat.size, mtimeMs: r.stat.mtimeMs, hash: h.hash, fingerprint: h.fingerprint, hashedAtMs: this.ctx.now(), excluded: false });
					done++;
				}
				// A path hinted since the read went out keeps the entry the hint left (hash null) for the next read.
				const fresh = (k: PathKey): boolean => !hintedSince(k);
				const committing = new Map<PathKey, number>(toRead.map((e) => [e.pathKey, this.hintGen.get(e.pathKey) ?? 0]));
				const putNow = put.filter((e) => fresh(e.pathKey) && !drop.includes(e.pathKey));
				const dropNow = drop.filter(fresh);
				await this.ctx.commit({}, putNow, dropNow);
				// Hinted while the commit ran: it wrote the stale result over the hint; the next read decides.
				for (const e of toRead) if ((this.hintGen.get(e.pathKey) ?? 0) > (committing.get(e.pathKey) ?? 0)) this.markDirty(e.diskPath, null);
			} finally {
				if (--this.readsInFlight === 0) this.hintGen.clear();
			}
		}
		this.lastUnread = unread;
		return done;
	}
}
