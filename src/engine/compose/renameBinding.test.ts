import { test } from "node:test";
import assert from "node:assert/strict";
import { VirtualClock } from "../../sim/clock";
import { SimDevice } from "../../sim/device";
import { SimNet } from "../../sim/net";

test("a local rename awaiting publication keeps the same document bound across reconciliation passes", async () => {
	const clock = new VirtualClock();
	clock.onError = (error) => { throw error; };
	const net = new SimNet(clock);
	const a = new SimDevice({ name: "A", clock, net });
	a.vault.userWrite("old.md", "one\ntwo\n");
	void a.start();
	await clock.advance(5_000);
	const view = a.workspace.openFile("old.md");
	assert.ok(view);
	await clock.advance(500);
	a.setOnline(false);
	const before = a.vrt!.stats.retargets;
	assert.ok(a.vault.userRename("old.md", "new.md"));
	await clock.advance(5_000);
	assert.equal(a.vrt!.stats.retargets, before, "an observed own rename is not a stray view");
	assert.equal(a.runtime.bindings.slotState(view.viewId), "bound");
	assert.equal(view.getText(), "one\ntwo\n");
	a.crashApp();
});

test("stray detection follows observed rename ancestry before the synced record moves", async () => {
	const { VaultRuntime } = await import("./vaultRuntime");
	const pathKey = (path: string) => path;
	const synced = { docId: "doc", path: "old.md", pathKey: "old.md" };
	const bound = { docId: "doc", path: "new.md" };
	const calls: unknown[] = [];
	const remote = { docId: "doc", path: "new.md", pathKey: "new.md", state: "live", body: null };
	const runtime = {
		port: { view: () => ({ remote: new Map([["doc", remote]]), remoteByPathKey: new Map([["new.md", "doc"]]) }) },
		engine: { bound: { byId: new Map([["doc", bound]]) } },
		rec: { ctx: { synced: () => synced, store: { synced: new Map([["doc", synced]]) },
			renames: [{ from: "old.md", to: "new.md", atMs: 1 }], local: new Map([["new.md", {}]]), pk: pathKey } },
		strayViews: new Map(), diag: () => {}, retarget: (...args: unknown[]) => calls.push(args),
		sched: { request: () => {} },
	};
	const detect = Reflect.get(VaultRuntime.prototype, "retargetStrayViews") as (this: typeof runtime, passEnd: boolean) => void;
	detect.call(runtime, true);
	detect.call(runtime, true);
	assert.deepEqual(calls, [], "repeated passes must not mistake this doc's own rename for another file");
	// Publication consumed the rename, but the bound doc still retains its old synced disk base.
	runtime.rec.ctx.renames.length = 0;
	detect.call(runtime, true);
	detect.call(runtime, true);
	assert.deepEqual(calls, [], "openDoc still resolves this path to the same doc after publication");
	// A genuinely unrelated destination still reopens after two stable passes.
	bound.path = "other.md";
	detect.call(runtime, true);
	detect.call(runtime, true);
	assert.deepEqual(calls, [["doc", null, true]]);
});
