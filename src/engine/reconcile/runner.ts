/**
 * Plan runner (DESIGN §f.2 "Plan order"). Executes Plan.ops in order:
 *   - docs with an open intent are skipped entirely (intents.ts resolves them first);
 *   - rebinds run first, then every ns op goes to the log in ONE submitNs,
 *     except blob nsCreate / nsSetBlob, which wait for their pushBlob upload;
 *   - live creates (Ctx.liveCreates, DESIGN §d.4): the ns frames are corked from the
 *     submit until the last initial-content merge of those docs is framed, so each
 *     create and its body frames reach the relay in one burst (one group commit);
 *   - a markdown / canvas nsCreate with content first gets a "born empty" synced
 *     record (contentHash = hash of empty content, bodyVersion of the empty body, no base), committed
 *     BEFORE the submit: the initial content is then an ordinary disk-only merge
 *     from base "", and a crash between the create and the initial frames leaves
 *     S ≠ L, so the next pass re-runs the merge instead of waiting forever on
 *     "body-empty" (the planner cannot tell an own unwritten body from another
 *     device's in-flight one);
 *   - disk / content / bookkeeping ops run one by one (per-op gateway exec), except
 *     consecutive diskMaterialize jobs: up to ReconcilerDeps.diskConcurrency of them
 *     run at once when their docs and paths differ (a fresh device's bootstrap is
 *     mostly these, and the host runs their writes concurrently; integration-notes
 *     §7.3); any other job waits for the running ones to end. Blob jobs only claim
 *     their transfer, which runs in the background (BlobTransfer, bounded by its
 *     byte budget), so no attachment holds up the other docs;
 *   - when an op of a doc fails (or is held) the doc's later ops are skipped;
 *   - an "inflight" job (its transfer runs) skips the doc's later ops too, and
 *     neither counts as actionable (RunReport.transferring): the transfer's end
 *     requests the pass that continues the doc;
 *   - a "deferred" job (bound doc awaiting the editor's save) counts as a wait;
 *   - the runtime stopping (ReconcilerDeps.stopping) starts no further job;
 *   - after the run, folders emptied by renames / trashes are removed, deepest first.
 * Unknown exceptions propagate (a crash is a crash; intents + T_synced make it safe).
 */

import type { DocId, NsOp, PlannerOp, VaultPath } from "../../core/types";
import { ancestorsOf } from "../../core/plan/pathRules";
import { EMPTY_CONTENT_HASH, renamedAway } from "../../core/plan/planner";
import { KeyMissingError } from "../keyring/writeGate";
import type { SyncedRecord } from "../store/schema";
import { conflictCopy, fetchBlob, prepareBlob, pushBlob } from "./blobJobs";
import { diskMaterializeCanvas } from "./canvasJob";
import { diskMaterialize, diskRename, diskTrash, rebind, syncedDrop, syncedPut, type Env, type JobOutcome } from "./diskJobs";
import { keepHeld } from "./heldJob";
import { reconcileContent } from "./mergeJob";
import type { LogPort } from "./deps";

export interface RunReport {
	readonly ok: number;
	readonly failed: number;
	readonly held: number;
	/** Jobs that ran but leave their doc waiting (not actionable until something outside changes). */
	readonly deferred: number;
	/** Plan ops waiting on a background blob transfer: the inflight jobs, their deferred ns ops, the docs' later ops. */
	readonly transferring: number;
	readonly skipped: number;
	readonly waits: number;
	readonly needHash: number;
	readonly nsSubmitted: number;
	readonly failedDocs: ReadonlySet<DocId>;
}

export function docsOf(op: PlannerOp): DocId[] {
	switch (op.op) {
		case "prepareBlob": return [op.docId, op.newDocId];
		case "rebind": return [op.fromDocId, op.toDocId];
		case "syncedPut": return [op.entry.docId];
		case "needHash": return [];
		default: return op.docId === null ? [] : [op.docId];
	}
}

export function toNsOp(op: PlannerOp): NsOp | null {
	switch (op.op) {
		case "nsCreate": return { t: "create", docId: op.docId, kind: op.kind, path: op.path, contentHash: op.contentHash, size: op.size };
		case "nsRename": return { t: "rename", docId: op.docId, path: op.path };
		case "nsDelete": return { t: "delete", docId: op.docId, baseBodySeq: op.baseBodySeq };
		case "nsRestore": return { t: "restore", docId: op.docId, path: op.path, againstDeleteSeq: op.againstDeleteSeq };
		case "nsSetBlob": return { t: "setBlob", docId: op.docId, hash: op.hash, size: op.size, baseRev: op.baseRev };
		default: return null;
	}
}

async function runOne(env: Env, op: PlannerOp): Promise<JobOutcome> {
	switch (op.op) {
		case "prepareBlob": return prepareBlob(env, op);
		case "rebind": return rebind(env, op);
		case "diskRename": return diskRename(env, op);
		case "diskMaterialize":
			return env.ctx.remote(op.docId)?.kind === "canvas" ? diskMaterializeCanvas(env, op) : diskMaterialize(env, op);
		case "diskTrash": return diskTrash(env, op);
		case "conflictCopy": return conflictCopy(env, op);
		case "reconcileContent": return reconcileContent(env, op);
		case "pushBlob": return pushBlob(env, op);
		case "fetchBlob": return fetchBlob(env, op);
		case "syncedPut": return syncedPut(env, op);
		case "syncedDrop": return syncedDrop(env, op);
		default: return "ok";
	}
}

/**
 * The write gate refused the plan's ns ops: an observed rename one of them publishes is kept on the doc's synced
 * record (fileGone, renamedTo), as liveMissing keeps one observed before ns was ready. Observed renames live in
 * memory only: an engine restart while the gate stays shut took this one, and with the file edited since its last
 * sync no hash pairs it again, so the renamed file became a new doc and the doc came back at its old path with what
 * the user had deleted in the file (sim suite-1 wipe/revoke/roll seed 112, minimized: key-missing after a revoke).
 */
async function keepObservedRenames(env: Env, ns: readonly NsOp[], ops: readonly PlannerOp[]): Promise<void> {
	const { ctx } = env;
	const keep = new Map<DocId, SyncedRecord>();
	for (const op of ns) {
		if (op.t !== "rename") continue;
		const s = ctx.store.synced.get(op.docId);
		if (!s || s.fileGone) continue;
		const away = renamedAway(ctx.renames, s.pathKey, ctx.pk);
		if (!away || ctx.pk(away.to) !== ctx.pk(op.path)) continue;
		keep.set(s.docId, { ...s, fileGone: true, renamedTo: away });
	}
	// The plan's own marks of a file gone from its record (planner liveMissing `hold`, the frozen branch): a store
	// write that waits for nothing, but it comes after the ns ops the gate refused, so no pass reached it while any
	// other doc had an ns op to send (sim suite-1 wipe/revoke/roll seed 40: a frozen canvas renamed while a note's
	// rename waited on the gate; the rename was lost with the store).
	for (const op of ops) {
		if (op.op !== "syncedPut" || !op.entry.fileGone || keep.has(op.entry.docId)) continue;
		const s = ctx.store.synced.get(op.entry.docId);
		if (!s || s.pathKey !== op.entry.pathKey || s.contentHash !== op.entry.contentHash) continue;
		if (s.fileGone && (op.entry.renamedTo === undefined || s.renamedTo?.to === op.entry.renamedTo.to)) continue;
		keep.set(s.docId, { ...s, fileGone: true, ...(op.entry.renamedTo ? { renamedTo: op.entry.renamedTo } : {}) });
	}
	if (keep.size > 0) await ctx.commit({ syncedPut: [...keep.values()] });
}

/**
 * A content merge the write gate refused (key missing): the file's content stays out of the log and S stays the merge
 * base, so the next pass merges it again. The merge jobs keep it on S with its text (heldJob.ts); a refusal before the
 * job read the file (or of a held publish) leaves at least its hash: rename inference pairs the file by it.
 */
async function keepHeldContent(env: Env, docId: DocId, path: VaultPath): Promise<void> {
	const held = env.ctx.localAt(path)?.hash ?? null;
	if (held !== null) await keepHeld(env, docId, held, null);
}

export async function runPlan(env: Env, ops: readonly PlannerOp[]): Promise<RunReport> {
	const { ctx } = env;
	const skip = new Set<DocId>(ctx.intentDocs());
	const failedDocs = new Set<DocId>();
	const transferDocs = new Set<DocId>();
	const vacated: VaultPath[] = [];
	let ok = 0, failed = 0, held = 0, deferred = 0, transferring = 0, skipped = 0, waits = 0, needHash = 0, nsSubmitted = 0;
	const stopping = (): boolean => ctx.deps.stopping?.() === true;
	const blocked = (op: PlannerOp): boolean => {
		const docs = docsOf(op);
		if (!docs.some((d) => skip.has(d))) return false;
		skipped++;
		if (docs.some((d) => transferDocs.has(d)) && !docs.some((d) => failedDocs.has(d))) transferring++;
		return true;
	};
	const note = (op: PlannerOp, res: JobOutcome): void => {
		if (res === "ok") {
			ok++;
			return;
		}
		if (res === "deferred") {
			deferred++;
			return;
		}
		if (res === "inflight") {
			transferring++;
			for (const d of docsOf(op)) {
				// Its blob ns op waits in env.deferred (planned, not submitted): waiting on the transfer as well.
				if (env.deferred.has(d)) transferring++;
				skip.add(d);
				transferDocs.add(d);
			}
			return;
		}
		if (res === "held") held++;
		else failed++;
		for (const d of docsOf(op)) {
			skip.add(d);
			failedDocs.add(d);
		}
	};
	const report = (): RunReport => ({ ok, failed, held, deferred, transferring, skipped, waits, needHash, nsSubmitted, failedDocs });
	env.deferred.clear();

	let i = 0;
	for (; i < ops.length && ops[i]!.op === "rebind"; i++) {
		if (stopping()) return report();
		const op = ops[i]!;
		if (!blocked(op)) note(op, await runOne(env, op));
	}
	const prepared = new Map<DocId, DocId>();
	for (; i < ops.length && ops[i]!.op === "prepareBlob"; i++) {
		if (stopping()) return report();
		const op = ops[i]! as Extract<PlannerOp, { op: "prepareBlob" }>;
		if (blocked(op)) continue;
		const outcome = await prepareBlob(env, op);
		note(op, outcome);
		if (outcome === "ok") prepared.set(op.newDocId, op.docId);
		else if (outcome === "deferred") for (const docId of docsOf(op)) skip.add(docId);
	}

	const ns: NsOp[] = [];
	const born: SyncedRecord[] = [];
	for (; i < ops.length && toNsOp(ops[i]!) !== null; i++) {
		const op = ops[i]!;
		if (blocked(op)) continue;
		const nsOp = toNsOp(op)!;
		if ((nsOp.t === "create" && nsOp.kind === "blob" && !prepared.has(nsOp.docId)) || nsOp.t === "setBlob") {
			env.deferred.set(nsOp.docId, nsOp);
			continue;
		}
		if (nsOp.t === "delete") ctx.noteDestructive("nsDelete");
		if (nsOp.t === "create" && nsOp.kind !== "blob" && nsOp.contentHash !== EMPTY_CONTENT_HASH) {
			const b = bornEmpty(env, nsOp.docId, nsOp.kind, nsOp.path);
			if (b) born.push(b);
		}
		ns.push(nsOp);
	}
	// Keep each replacement pair in its own small submission. A large batch's
	// MAX_NS_OPS_PER_FRAME chunk boundary must never split retirement from create.
	const atomic: NsOp[][] = [], grouped = new Set<NsOp>();
	for (const [replacement, old] of prepared) {
		const create = ns.find(o => o.t === "create" && o.docId === replacement);
		const retire = ns.find(o => (o.t === "delete" || o.t === "rename") && o.docId === old);
		if (!create || !retire) throw new Error("incomplete document replacement");
		atomic.push([retire, create]);grouped.add(retire);grouped.add(create);
	}
	// The gate first: a born-empty record committed for a create submitNs then refuses (key-missing) is S for a doc no
	// ns op names. The pass after reads it as a pruned doc's record at the file's path, which hides the file from
	// rename inference: a frozen doc's renamed file became a delete + a create (sim suite-1 wipe/revoke/roll seed 40).
	if (ns.length > 0) {
		try {
			ctx.log.assertWritable?.();
		} catch (e) {
			if (e instanceof KeyMissingError) await keepObservedRenames(env, ns, ops.slice(i));
			throw e;
		}
	}
	if (born.length > 0) await ctx.commit({ syncedPut: born });
	const live = new Set<DocId>();
	if (ctx.liveCreates) for (const o of ns) if (o.t === "create" && o.kind !== "blob" && o.contentHash !== EMPTY_CONTENT_HASH) live.add(o.docId);
	let lastLive = -1;
	for (let j = i; j < ops.length; j++) {
		const o = ops[j]!;
		if (o.op === "reconcileContent" && live.has(o.docId)) lastLive = j;
	}
	// Released after the last of those merges (or by NS_CORK_MAX_MS if the run throws).
	let uncork = lastLive >= 0 ? ctx.log.corkNs() : null;
	if (ns.length > 0) {
		for (const batch of [...atomic, ns.filter(o => !grouped.has(o))]) {
			if (batch.length > 0) await ctx.log.submitNs(batch, { liveCreates: ctx.liveCreates });
		}
		nsSubmitted += ns.length;
		ok += ns.length;
	}

	// Running diskMaterialize jobs and the doc / path keys each holds. A job's exception is rethrown once the
	// others have ended.
	const width = Math.max(1, ctx.deps.diskConcurrency ?? 1);
	const running = new Map<Promise<void>, readonly string[]>();
	let thrown: { error: unknown } | null = null;
	const settle = async (room: number): Promise<void> => {
		while (running.size > room) await Promise.race(running.keys());
		if (thrown) throw thrown.error;
	};
	const holds = (keys: readonly string[]): boolean => [...running.values()].some((ks) => ks.some((k) => keys.includes(k)));
	try {
		for (; i < ops.length; i++) {
			if (uncork && i > lastLive) {
				uncork();
				uncork = null;
			}
			const op = ops[i]!;
			if (op.op === "needHash") {
				needHash++;
				continue;
			}
			if (op.op === "wait" && op.reason !== "text-hash") {
				waits++;
				continue;
			}
			if (op.op === "diskMaterialize" && width > 1) {
				const keys = [`d:${op.docId}`, `p:${ctx.pk(op.path)}`];
				await settle(holds(keys) ? 0 : width - 1);
				if (blocked(op)) continue;
				if (stopping()) break;
				const job: Promise<void> = runOne(env, op).then(
					(res) => note(op, res),
					(error: unknown) => {
						thrown ??= { error };
					},
				).finally(() => running.delete(job));
				running.set(job, keys);
				continue;
			}
			await settle(0);
			if (op.op === "wait") {
				if (!stopping()) note(op, await loadTextHash(ctx.log, op.docId));
				else waits++;
				continue;
			}
			if (blocked(op)) continue;
			if (toNsOp(op) !== null) throw new Error(`ns op out of order: ${op.op}`);
			if (stopping()) break;
			let res: JobOutcome;
			try {
				res = await runOne(env, op);
			} catch (e) {
				if (e instanceof KeyMissingError && op.op === "reconcileContent" && !op.held) await keepHeldContent(env, op.docId, op.path);
				throw e;
			}
			note(op, res);
			if (res === "ok" && op.op === "diskRename") vacated.push(op.from);
			if (res === "ok" && op.op === "diskTrash") vacated.push(op.path);
		}
		await settle(0);
	} finally {
		// An exception elsewhere still waits for the running jobs: none outlives the run.
		while (running.size > 0) await Promise.race(running.keys());
	}
	uncork?.();
	env.deferred.clear();
	await removeEmptied(env, vacated);
	return report();
}

/**
 * wait "text-hash": load the doc's replica and take its textHash while the handle is pinned, so the next plan reads
 * it (planner collapse). The hash is digested before the release: with the residency budget full of handles that
 * cannot be evicted (bound, pinned, unframed), the release evicts the replica at once, and a warm after it found
 * nothing to hash, so every pass waited on the same "text-hash" and never decided (sim randomized-tuning seeds 86,
 * 163). view() keeps the hash after the eviction while the body version is the one hashed (ComposedLog.knownHash).
 * "ok" once the hash is known: the pass is productive and a follow-up pass runs; "fail" when it cannot be had (no
 * body stream, a canvas that does not project).
 */
export async function loadTextHash(log: LogPort, docId: DocId): Promise<JobOutcome> {
	const r = log.view().remote.get(docId);
	if (!r || r.kind === "blob") return "fail";
	const h = await log.acquireBody(docId, r.kind);
	if (!h) return "fail";
	try {
		await log.warmTextHashes();
	} finally {
		h.release();
	}
	return log.view().textHash.has(docId) ? "ok" : "fail";
}

/** S for a markdown / canvas doc about to be created: the empty body, stat of the local file. */
function bornEmpty(env: Env, docId: DocId, kind: "markdown" | "canvas", path: VaultPath): SyncedRecord | null {
	const { ctx } = env;
	if (ctx.synced(docId)) return null;
	const l = ctx.localAt(path);
	if (!l || l.fingerprint === null) return null;
	return ctx.record({
		docId, path, pathKey: ctx.pk(path), kind, contentHash: EMPTY_CONTENT_HASH, fingerprint: l.fingerprint, size: l.size,
		mtimeMs: l.mtimeMs, bodyVersion: { remoteSeq: 0, localOrder: 0 }, blobRev: 0, nsTouchSeq: 0, hasBase: false,
	});
}

/** Remove folders left empty by renames / trashes (the host never removes non-empty ones). */
async function removeEmptied(env: Env, vacated: readonly VaultPath[]): Promise<void> {
	const { ctx } = env;
	if (vacated.length === 0) return;
	const folders = new Set<string>();
	for (const p of vacated) for (const a of ancestorsOf(p)) folders.add(a);
	const occupied = new Set<string>();
	for (const l of ctx.local.values()) for (const a of ancestorsOf(l.path)) occupied.add(ctx.pk(a));
	const order = [...folders].filter((f) => !occupied.has(ctx.pk(f))).sort((a, b) => b.split("/").length - a.split("/").length || (a < b ? -1 : 1));
	for (const f of order) await ctx.exec({ t: "removeEmptyFolder", path: f });
}
