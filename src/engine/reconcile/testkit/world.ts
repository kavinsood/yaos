/**
 * Test world for the reconcile job: FakeVault + FakeGateway + FakeStorage +
 * StubLog + FakeBlobs + FakeClock wired into one Reconciler. Vault events are
 * buffered and delivered after the op that caused them (like the real host,
 * which posts events after the diskOps result).
 */

import type { BrakeConfig, BrakeReport, DeviceId, DocId, ObservedRename, PathKey, Seq, SyncedEntry, VaultId, VaultPath } from "../../../core/types";
import { HeldTextMirror } from "../../compose/heldMirror";
import { importSyncedMirror, SyncedMirrorWriter } from "../../compose/syncedMirror";
import { MemSideFiles } from "../../runtime/testHarness";
import { DEFAULT_BRAKE } from "../../../core/plan/brake";
import { refHashPort } from "../../../core/hash/testkit/hashRef";
import type { VaultEvent } from "../../../ports/vault";
import { DB_SCHEMA_VERSION, STORE_SPECS } from "../../store/schema";
import type { ReconcileSettings } from "../context";
import type { OldDocDeletes } from "../oldDeletes";
import type { OwnFoldEvent } from "../deps";
import { Reconciler } from "../reconciler";
import type { DiskSchema } from "../store";
import { FakeBlobs, FakeClock, FakeRandom } from "./fakes";
import { FakeGateway } from "./fakeGateway";
import { FakeStorage } from "./fakeStorage";
import { FakeVault } from "./fakeVault";
import { StubLog } from "./stubLog";

export interface WorldOptions {
	readonly caseInsensitive?: boolean;
	readonly blobs?: boolean;
	/** The blob store's advertised cap (FakeBlobs.maxBlobBytes); default 8 MiB. */
	readonly maxBlobBytes?: number;
	readonly brake?: Partial<BrakeConfig>;
	readonly settings?: Partial<ReconcileSettings>;
	readonly deviceLabel?: string;
	/** §c.12 path-keyed bases from the previous epoch (ReconcilerDeps.pathBase). */
	readonly pathBases?: ReadonlyMap<string, string>;
	/** §c.12 record keys the previous epoch's canvas CRDT held deleted, by path (ReconcilerDeps.pathDeleted). */
	readonly pathDeleted?: ReadonlyMap<string, readonly string[]>;
	/** §c.12 what the previous epoch's docs deleted, by docId (ReconcilerDeps.docDeletes); read when asked, emptied as applied. */
	readonly docDeletes?: Map<string, OldDocDeletes>;
	/** §c.12 the previous epoch's unpublished renames (ReconcilerDeps.epochRenames, MetaPathMove). */
	readonly epochRenames?: readonly ObservedRename[];
	/** Collects what ReconcilerDeps.keepUnrecordedRenames is given. */
	readonly keptRenames?: ObservedRename[];
	/** Queue own fold events for the reconciler to take (ReconcilerDeps.takeOwnFold), as the vault runtime does. */
	readonly deferOwnFold?: boolean;
	/** ReconcilerDeps.diskConcurrency; default 4, the product's on every class but constrained. */
	readonly diskConcurrency?: number;
	/** Recorded startup handoff: an editor has not yet acknowledged attachment and its initial buffered typing. */
	readonly boundReady?: (docId: DocId) => boolean;
}

export const DB = "yaos2-test";
const WORLD_IDENTITY = { vaultId: "v" as VaultId, vaultEpoch: "e", deviceId: "world-device-0001" as DeviceId };

export class World {
	readonly storage = new FakeStorage();
	readonly clock = new FakeClock();
	readonly vault: FakeVault;
	readonly gateway: FakeGateway;
	readonly log = new StubLog();
	readonly blobs: FakeBlobs | null;
	readonly random = new FakeRandom(7);
	readonly pending: VaultEvent[] = [];
	readonly notices: { level: string; code: string; message: string }[] = [];
	readonly brakes: BrakeReport[] = [];
	/** ReconcilerDeps.onConflictCopy calls: [from, to]. */
	readonly conflictCopyEvents: [VaultPath, VaultPath][] = [];
	readonly ownQueue: OwnFoldEvent[] = [];
	/** ReconcilerDeps.onRebind calls: [from, into]. */
	readonly rebinds: [DocId, DocId][] = [];
	private rec: Reconciler | null = null;
	/** The store dir's side files (the synced mirror, held-text files), kept across crashes and wipes. */
	readonly side = new MemSideFiles();
	/** Held-text files, wired to the store at each boot as the vault runtime wires them. */
	heldMirror: HeldTextMirror | null = null;

	constructor(readonly opts: WorldOptions = {}) {
		this.vault = new FakeVault(opts.caseInsensitive ?? false, () => this.clock.now());
		this.vault.onEvent((e) => this.pending.push(e));
		this.gateway = new FakeGateway(this.vault);
		this.blobs = opts.blobs === false ? null : new FakeBlobs(opts.maxBlobBytes);
	}

	get r(): Reconciler {
		if (!this.rec) throw new Error("world not booted");
		return this.rec;
	}

	/** Open a Reconciler over the current storage, resume intents, deliver the full listing. */
	async boot(): Promise<Reconciler> {
		const db = await this.storage.open<DiskSchema>(DB, DB_SCHEMA_VERSION, STORE_SPECS);
		const rec = await Reconciler.open({
			db, log: this.log, disk: this.gateway, clock: this.clock, random: this.random, hash: refHashPort, blobs: this.blobs,
			settings: { excludePatterns: [], syncAttachments: true, maxAttachmentBytes: 8 * 1024 * 1024, trashMode: "obsidian-trash", ...this.opts.settings },
			deviceLabel: this.opts.deviceLabel ?? "laptop",
			brake: { ...DEFAULT_BRAKE, ...this.opts.brake },
			notice: (level, code, message) => this.notices.push({ level, code, message }),
			onBrake: (report) => this.brakes.push(report),
			onConflictCopy: (from, to) => this.conflictCopyEvents.push([from, to]),
			onRebind: (from, into) => this.rebinds.push([from, into]),
			pathBase: this.opts.pathBases ? (key) => this.opts.pathBases!.get(key) ?? null : undefined,
			pathBaseKeys: this.opts.pathBases ? new Set([...this.opts.pathBases.keys()] as PathKey[]) : undefined,
			...(this.opts.docDeletes ? {
				docDeletes: (d: DocId) => this.opts.docDeletes!.get(d) ?? null,
				docDeletesApplied: async (d: DocId) => void this.opts.docDeletes!.delete(d),
			} : {}),
			...(this.opts.pathDeleted ? { pathDeleted: (key: PathKey) => (this.opts.pathDeleted!.has(key) ? new Set(this.opts.pathDeleted!.get(key)) : null) } : {}),
			...(this.opts.epochRenames ? { epochRenames: () => this.opts.epochRenames! } : {}),
			...(this.opts.keptRenames ? { keepUnrecordedRenames: async (r: readonly ObservedRename[]) => void this.opts.keptRenames!.push(...r) } : {}),
			...(this.opts.deferOwnFold ? { takeOwnFold: () => this.ownQueue.splice(0) } : {}),
			diskConcurrency: this.opts.diskConcurrency ?? 4,
			...(this.opts.boundReady ? { boundReady: this.opts.boundReady } : {}),
		});
		this.log.onOwnFold = this.opts.deferOwnFold ? async (events) => void this.ownQueue.push(...events) : (events) => rec.applyOwnFold(events);
		this.rec = rec;
		const held = new HeldTextMirror({ side: this.side, hash: refHashPort, identity: () => WORLD_IDENTITY });
		this.heldMirror = held;
		rec.ctx.store.onHeld = (put, gone) => held.onHeld(put, gone);
		await held.sync(rec.ctx.store);
		this.pending.length = 0; // the listing below covers everything that happened before boot
		await rec.start();
		const list = await this.vault.list();
		await rec.onObservations(list.map((stat) => ({ stat })), true);
		return rec;
	}

	/** Deliver buffered vault events to the reconciler. */
	flushEvents(): number {
		const events = this.pending.splice(0);
		if (events.length > 0) this.r.onVaultEvents(events);
		return events.length;
	}

	/**
	 * Deliver events, let time pass (racy window, blob backoffs over), reconcile until quiet, deliver the echoes;
	 * then, while the passes started blob transfers, let them settle and reconcile again (their docs are woken).
	 */
	async sync(maxPasses = 12): Promise<{ passes: number; quiet: boolean }> {
		this.flushEvents();
		this.clock.advance(5_000);
		this.blobs?.retry();
		let res = await this.r.runUntilQuiet(maxPasses);
		let passes = res.passes;
		this.flushEvents();
		for (let round = 0; this.blobs && round < maxPasses && (await this.blobs.settle()) > 0; round++) {
			this.flushEvents();
			res = await this.r.runUntilQuiet(maxPasses);
			passes += res.passes;
			this.flushEvents();
		}
		return { passes, quiet: res.quiet };
	}

	/** Process death: storage handles die, the log loses replicas, buffered events are lost; then boot again. */
	async crashAndReboot(): Promise<Reconciler> {
		this.storage.crash();
		this.log.crash();
		this.blobs?.crash();
		this.storage.beforeCommit = null;
		this.storage.afterCommit = null;
		this.gateway.clearCrash();
		this.gateway.beforeOp = null;
		this.gateway.beforeRead = null;
		this.clock.onYield = null;
		this.rec = null;
		this.pending.length = 0;
		this.ownQueue.length = 0;
		this.clock.advance(5_000);
		return this.boot();
	}

	/**
	 * IndexedDB lost, side-file mirrors kept (DESIGN §i.5): the synced mirror is written to `side` (the held-text files
	 * are there already, heldMirror), the DB is deleted, the process dies, recovery imports the mirror into a fresh DB
	 * as the vault runtime does, and the engine boots on it. The log's committed state stays (the relay).
	 */
	async wipeAndRebootFromMirror(): Promise<Reconciler> {
		const store = this.r.ctx.store;
		const writer = new SyncedMirrorWriter({
			side: this.side, hash: refHashPort, clock: this.clock, identity: () => WORLD_IDENTITY, entries: () => store.synced.values(), nsCoversSeq: () => 0 as Seq,
		});
		writer.markDirty();
		await writer.flush();
		await this.heldMirror?.idle();
		const pk = this.r.ctx.pk;
		this.storage.crash();
		await this.storage.deleteDatabase(DB);
		const db = await this.storage.open<DiskSchema>(DB, DB_SCHEMA_VERSION, STORE_SPECS);
		await importSyncedMirror({ db, side: this.side, hash: refHashPort, identity: WORLD_IDENTITY, pathKey: pk, nowMs: this.clock.now() });
		db.close();
		return this.crashAndReboot();
	}

	synced(docId: DocId): SyncedEntry | undefined {
		return this.r.ctx.synced(docId);
	}

	syncedByPath(path: string): SyncedEntry | undefined {
		return [...this.r.ctx.store.synced.values()].find((s) => s.path === path);
	}

	/** Paths of conflict copies on disk. */
	conflictCopies(): string[] {
		return this.vault.paths().filter((p) => p.includes("(conflict "));
	}

	intents(): number {
		return this.r.ctx.store.intents.size;
	}
}
