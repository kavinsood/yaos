// Bench box fleet: three named boxes (dev, soak-1, soak-2), each a Durable Object that owns one container.
// The box's disk is its home, so it must survive the container: every start restores the box's latest filesystem
// snapshot, and a running box is snapshotted every SNAPSHOT_EVERY_MS, or within a minute of `touch ~/.snapshot-now`
// on the box. A cron every minute starts a stopped box and renews its inactivity timeout, so boxes never sleep.
// Status is in /home/bench/.box-state.json on the box (last snapshot, what this start restored from).
import { DurableObject } from "cloudflare:workers";

type Instance = "standard-3" | "standard-4";
interface Snapshot { id: string; size: number; name?: string }
interface ExecProcess { output(): Promise<{ stdout: ArrayBuffer; stderr: ArrayBuffer; exitCode: number }> }
interface BoxContainer {
	readonly running: boolean;
	readonly images: Record<string, string>;
	start(options: {
		image?: string;
		containerSnapshot?: Snapshot;
		instance: Instance;
		enableInternet: boolean;
		env?: Record<string, string>;
	}): void;
	exec(cmd: string[], options?: { stdin?: ReadableStream }): Promise<ExecProcess>;
	snapshotContainer(options: { name?: string }): Promise<Snapshot>;
	setInactivityTimeout(ms: number): Promise<void>;
	destroy(reason?: string): Promise<void>;
}
// The boxes are reached through the Worker's own exports: wrangler rejects a container on a Durable Object that also
// has an env binding naming its Worker.
type Env = Record<string, never>;
interface Exports { DevBox: DurableObjectNamespace<DevBox>; SoakBox: DurableObjectNamespace<SoakBox> }

const BOXES: Record<string, Instance> = { dev: "standard-4", "soak-1": "standard-3", "soak-2": "standard-3" };
const SNAPSHOT_EVERY_MS = 10 * 60_000;
// Far longer than the cron period: a box only stops if the cron stops for this long.
const INACTIVITY_TIMEOUT_MS = 6 * 3600_000;
// A start takes a few seconds; snapshotting before the entrypoint has run would capture nothing new.
const SETTLE_AFTER_START_MS = 2 * 60_000;
const HISTORY = 6;
const STATE_FILE = "/home/bench/.box-state.json";
const REQUEST_FILE = "/home/bench/.snapshot-now";

interface State {
	box: string;
	snapshot: Snapshot | null;
	snapshotAt: number | null;
	history: Array<Snapshot & { at: number }>;
	startedAt: number | null;
	startedFrom: string | null;
	lastError: string | null;
}

class Box extends DurableObject<Env> {
	// A snapshot can outlast the minute between ticks.
	private snapshotting = false;

	private get container(): BoxContainer {
		const c = (this.ctx as unknown as { container?: BoxContainer }).container;
		if (!c) throw new Error("no container bound to this Durable Object");
		return c;
	}

	constructor(ctx: DurableObjectState, env: Env) {
		super(ctx, env);
		// The timeout is per Durable Object instance: a restarted one starts without it.
		const c = (ctx as unknown as { container?: BoxContainer }).container;
		if (c?.running) void ctx.blockConcurrencyWhile(() => c.setInactivityTimeout(INACTIVITY_TIMEOUT_MS));
	}

	private async state(box: string): Promise<State> {
		return (await this.ctx.storage.get<State>("state")) ?? {
			box, snapshot: null, snapshotAt: null, history: [], startedAt: null, startedFrom: null, lastError: null,
		};
	}

	private async sh(script: string, stdin?: string): Promise<string> {
		const p = await this.container.exec(["sh", "-c", script], stdin === undefined ? undefined : { stdin: new Blob([stdin]).stream() });
		const out = await p.output();
		const text = new TextDecoder().decode(out.stdout);
		if (out.exitCode !== 0) throw new Error(`exit ${out.exitCode}: ${script}: ${new TextDecoder().decode(out.stderr)}`);
		return text;
	}

	private async publish(s: State): Promise<void> {
		await this.ctx.storage.put("state", s);
		if (this.container.running) await this.sh(`cat > ${STATE_FILE}.tmp && mv ${STATE_FILE}.tmp ${STATE_FILE}`, JSON.stringify(s, null, 1)).catch(() => {});
	}

	/** Runs once a minute: start the box if it is stopped, keep it awake, snapshot it when due or asked. */
	async tick(box: string): Promise<State> {
		const instance = BOXES[box];
		if (!instance) throw new Error(`unknown box ${box}`);
		const c = this.container;
		const s = await this.state(box);
		if (!c.running) {
			// Restore the latest snapshot; a box with none starts from the image.
			const from = s.snapshot;
			c.start({
				...(from ? { containerSnapshot: from } : { image: c.images.base }),
				instance,
				enableInternet: true,
				env: { BOX_NAME: box },
			});
			await c.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
			s.startedAt = Date.now();
			s.startedFrom = from ? `${from.name ?? ""} ${from.id}` : "image";
			await this.ctx.storage.put("state", s);
			return s;
		}
		await c.setInactivityTimeout(INACTIVITY_TIMEOUT_MS);
		const now = Date.now();
		if (s.startedAt !== null && now - s.startedAt < SETTLE_AFTER_START_MS) return s;
		const requested = (await this.sh(`test -e ${REQUEST_FILE} && echo yes || true`)).trim() === "yes";
		const due = s.snapshotAt === null || now - s.snapshotAt >= SNAPSHOT_EVERY_MS;
		if ((requested || due) && !this.snapshotting) {
			this.snapshotting = true;
			try { await this.snapshot(s, box, requested); } finally { this.snapshotting = false; }
		}
		return s;
	}

	private async snapshot(s: State, box: string, requested: boolean): Promise<void> {
		try {
			// Clear the request first: a snapshot holding it would snapshot again right after its own restore.
			if (requested) await this.sh(`rm -f ${REQUEST_FILE}`);
			await this.sh("sync");
			const at = Date.now();
			const snap = await this.container.snapshotContainer({ name: `${box}-${new Date(at).toISOString()}${requested ? "-asked" : ""}` });
			s.snapshot = { id: snap.id, size: snap.size, name: snap.name };
			s.snapshotAt = at;
			s.history = [{ ...s.snapshot, at }, ...s.history].slice(0, HISTORY);
			s.lastError = null;
		} catch (e) {
			s.lastError = `${new Date().toISOString()} ${String(e)}`;
			if (requested) await this.sh(`touch ${REQUEST_FILE}`).catch(() => {});
		}
		await this.publish(s);
	}
}
export class DevBox extends Box {}
export class SoakBox extends Box {}

function stub(ctx: ExecutionContext, box: string) {
	const x = (ctx as unknown as { exports: Exports }).exports;
	const ns = box === "dev" ? x.DevBox : x.SoakBox;
	return ns.get(ns.idFromName(box));
}

export default {
	// workers.dev on this account is behind Access; the boxes are reached over `cf containers ssh` only.
	async fetch(): Promise<Response> {
		return new Response("not found", { status: 404 });
	},
	async scheduled(_: ScheduledController, _env: Env, ctx: ExecutionContext): Promise<void> {
		ctx.waitUntil(Promise.allSettled(Object.keys(BOXES).map((b) => stub(ctx, b).tick(b))));
	},
};
