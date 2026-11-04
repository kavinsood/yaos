/**
 * Reconcile pass scheduler (DESIGN §f.2 scope). One pass at a
 * time; triggers that arrive while a pass runs merge into the next one.
 *
 *  - gated: no pass before the first complete listing, while paused or
 *    stopped (requests are kept and run when the gate opens);
 *  - coalesced: a short debounce merges bursts (fold batches, vault events);
 *  - follow-up: while a pass was productive (actionable > 0 and ok > 0) the
 *    next one runs at once, up to `maxChained`, widened by the paths it vacated;
 *  - backoff: actionable ops with nothing succeeding retry after a growing
 *    delay (a pass that only started blob transfers does not reset it: the
 *    write the transfer's wake runs may fail again); queued blob transfers
 *    retry at the blob queue's next due time;
 *  - periodic: a full pass every `fullIntervalMs`, doubling (up to
 *    `fullIdleMaxMs`) while full passes find nothing to do; a docs request
 *    or a full pass with work resets it.
 */

import type { DocId, PathKey, PlanScope } from "../../core/types";
import type { ClockPort, TimerHandle } from "../../ports/clock";
import type { PassReport } from "../reconcile/reconciler";

export interface PassSchedulerDeps {
	readonly clock: ClockPort;
	run(scope: PlanScope): Promise<PassReport>;
	ready(): boolean;
	/** Milliseconds until the blob queue's next retry is due (null = nothing queued). */
	nextBlobDueInMs(): number | null;
	readonly fullIntervalMs: number;
	/** Cap of the periodic pass's idle backoff (default: no backoff). */
	readonly fullIdleMaxMs?: number;
	readonly debounceMs?: number;
	readonly maxChained?: number;
	onReport?(report: PassReport, scope: PlanScope): void;
	onError?(e: unknown): void;
}

const BACKOFF_BASE_MS = 1_000;
const BACKOFF_MAX_MS = 60_000;

export class PassScheduler {
	private want: { full: boolean; docIds: Set<DocId>; pathKeys: Set<PathKey> } | null = null;
	private running: Promise<void> | null = null;
	private debounce: TimerHandle | null = null;
	private retry: TimerHandle | null = null;
	private periodic: TimerHandle | null = null;
	private failures = 0;
	/** Full passes in a row with nothing actionable (the periodic backoff). */
	private periodicIdle = 0;
	private stopped = false;
	stats = { passes: 0, fullPasses: 0, errors: 0, lastFullAtMs: null as number | null };
	last: PassReport | null = null;

	constructor(private readonly deps: PassSchedulerDeps) {}

	request(scope: PlanScope = { t: "full" }, now = false): void {
		if (this.stopped) return;
		const w = (this.want ??= { full: false, docIds: new Set(), pathKeys: new Set() });
		if (scope.t === "full") w.full = true;
		else {
			for (const d of scope.docIds) w.docIds.add(d);
			for (const k of scope.pathKeys) w.pathKeys.add(k);
			if (this.periodicIdle > 0) {
				this.periodicIdle = 0;
				if (this.periodic !== null) this.armPeriodic();
			}
		}
		this.kick(now ? 0 : this.deps.debounceMs ?? 30);
	}

	/** Re-check the gate (listing complete, resume). */
	poke(): void {
		if (this.want) this.kick(0);
	}

	stop(): void {
		this.stopped = true;
		for (const t of [this.debounce, this.retry, this.periodic]) if (t !== null) this.deps.clock.clearTimer(t);
		this.debounce = this.retry = this.periodic = null;
		this.want = null;
	}

	/** Wait for the running pass (stop path). */
	async drain(): Promise<void> {
		while (this.running) await this.running;
	}

	/** A quit task cannot leave its recovery bases behind a debounce. Runs through the same serialized loop. */
	async flush(scope: PlanScope): Promise<void> {
		this.request(scope, true);
		if (this.debounce !== null) this.deps.clock.clearTimer(this.debounce);
		this.debounce = null;
		this.loop();
		await this.drain();
	}

	private kick(delayMs: number): void {
		if (this.stopped || this.running) return;
		if (this.debounce !== null) {
			if (delayMs > 0) return;
			this.deps.clock.clearTimer(this.debounce);
		}
		this.debounce = this.deps.clock.setTimer(delayMs, () => {
			this.debounce = null;
			this.loop();
		});
	}

	private take(): PlanScope | null {
		const w = this.want;
		if (!w) return null;
		this.want = null;
		if (w.full) return { t: "full" };
		return { t: "docs", docIds: [...w.docIds], pathKeys: [...w.pathKeys] };
	}

	private loop(): void {
		if (this.stopped || this.running) return;
		if (!this.deps.ready() || !this.want) return;
		this.running = this.chain().finally(() => {
			this.running = null;
			if (this.want && this.deps.ready()) this.kick(0);
		});
	}

	private async chain(): Promise<void> {
		const max = this.deps.maxChained ?? 12;
		let chained = 0;
		let scope = this.take();
		while (scope && !this.stopped && this.deps.ready()) {
			let report: PassReport;
			try {
				report = await this.deps.run(scope);
			} catch (e) {
				this.stats.errors++;
				this.deps.onError?.(e);
				this.scheduleRetry();
				return;
			}
			this.stats.passes++;
			if (scope.t === "full") {
				this.stats.fullPasses++;
				this.stats.lastFullAtMs = this.deps.clock.now();
				this.periodicIdle = report.actionable === 0 ? this.periodicIdle + 1 : 0;
				this.armPeriodic();
			}
			this.last = report;
			this.deps.onReport?.(report, scope);
			const productive = report.actionable > 0 && report.ok > 0;
			// Unread files (disk read failed) are only re-planned by a later pass: retry with backoff.
			if ((report.actionable > 0 && report.ok === 0 && report.held < report.actionable) || report.unread > 0) this.scheduleRetry();
			// A pass that only started (or joined) blob transfers proved nothing: its writes are decided by the pass the
			// transfer's end wakes. Resetting here would let a write that fails after every download retry at the base
			// delay, i.e. re-download the blob about once a second forever.
			else if (productive || (report.actionable === 0 && report.transferring === 0)) this.failures = 0;
			this.armBlobRetry();
			if (productive && ++chained < max) {
				// Follow-up pass over everything the last one touched (cheap enough: plans are linear).
				const next = this.take();
				scope = next && next.t === "docs" && scope.t === "full" ? scope : next ?? scope;
				const vacated = report.vacated ?? [];
				if (scope.t === "docs" && vacated.length > 0) scope = { ...scope, pathKeys: [...new Set([...scope.pathKeys, ...vacated])] };
				continue;
			}
			scope = this.take();
			chained = 0;
		}
	}

	private scheduleRetry(): void {
		if (this.stopped || this.retry !== null) return;
		this.failures++;
		// A blob transfer due sooner is what the pass waits on (its own backoff): no later than that.
		const due = this.deps.nextBlobDueInMs();
		const backoff = Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** Math.min(10, this.failures - 1));
		this.armRetry(due === null ? backoff : Math.min(backoff, due + 5));
	}

	private armBlobRetry(): void {
		const due = this.deps.nextBlobDueInMs();
		if (due === null || this.retry !== null || this.stopped) return;
		this.armRetry(due + 5);
	}

	private armRetry(delay: number): void {
		this.retry = this.deps.clock.setTimer(delay, () => {
			this.retry = null;
			this.request({ t: "full" }, true);
		});
	}

	private armPeriodic(): void {
		if (this.stopped) return;
		if (this.periodic !== null) this.deps.clock.clearTimer(this.periodic);
		const base = this.deps.fullIntervalMs;
		const max = Math.max(base, this.deps.fullIdleMaxMs ?? base);
		const delay = Math.min(base * 2 ** Math.min(this.periodicIdle, 10), max);
		this.periodic = this.deps.clock.setTimer(delay, () => {
			this.periodic = null;
			this.request({ t: "full" });
		});
	}
}
