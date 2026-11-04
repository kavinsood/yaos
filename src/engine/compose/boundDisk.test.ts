/** Recorded quit ordering: the disk save completed, but its recovery base still names the earlier text. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { World } from "../reconcile/testkit/world";
import { BoundDocs } from "./boundDocs";
import { BoundDisk } from "./boundDisk";

async function savedOnQuit(diskText = "old new") {
	const w = new World();
	w.vault.userWrite("n.md", "old");
	await w.boot();
	await w.sync();
	const id = w.log.liveByPath("n.md")!;
	w.log.remoteEdit(id, (t) => t.insert(t.length, " new"));
	w.vault.userWrite("n.md", diskText);
	const bound = new BoundDocs({ post: () => undefined, window: () => 1e9, durableNow: () => true });
	bound.add(id, "n.md", 1);
	const b = bound.get(id)!;
	b.diskText = "old";
	const rt = { rec: w.r, log: { bodyDurable: () => true } };
	const disk = new BoundDisk({ bound, runtime: () => rt as never, post: () => undefined, clock: () => w.clock, disposed: () => false });
	return { w, id, b, rt, disk, bound };
}

test("quit checkpoint records the verified save as the recovery base", async () => {
	const { w, id, b, rt, disk } = await savedOnQuit();
	await disk.checkpointSaved(rt as never, b);
	assert.equal(await w.r.ctx.store.loadBase(id), "old new");
	assert.deepEqual(w.synced(id)?.bodyVersion, w.log.view().remote.get(id)?.body?.version);
});

test("a failed frame cannot advance the recovery base past durable text", async () => {
	const { w, id, b, rt, disk } = await savedOnQuit();
	b.frameFailed = true;
	await assert.rejects(disk.checkpointSaved(rt as never, b), /not durable/);
	assert.equal(await w.r.ctx.store.loadBase(id), "old");
});

test("a view detached during closing still checkpoints its verified save", async () => {
	const { w, id, b, rt, disk, bound } = await savedOnQuit();
	bound.remove(id, 1);
	await disk.checkpointSaved(rt as never, b);
	assert.equal(await w.r.ctx.store.loadBase(id), "old new");
	assert.equal(w.r.ctx.local.get(w.r.ctx.pk("n.md"))?.bound, false);
});

test("a verified older save records its disk base without claiming the newer replica was saved", async () => {
	const { w, id, b, rt, disk } = await savedOnQuit("old n");
	b.candidates.push("old n");
	await disk.checkpointSaved(rt as never, b);
	assert.equal(await w.r.ctx.store.loadBase(id), "old n");
	assert.equal(w.synced(id)?.bodyVersion, null);
});

test("quit checkpoint never absorbs an unmerged outside write", async () => {
	const { w, id, b, rt, disk } = await savedOnQuit("outside edit");
	await disk.checkpointSaved(rt as never, b);
	assert.equal(await w.r.ctx.store.loadBase(id), "old");
});
