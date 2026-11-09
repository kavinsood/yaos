import { test } from "node:test";
import assert from "node:assert/strict";
import type { DocId, VaultPath } from "../../core/types";
import { BoundDocs } from "./boundDocs";
import { openDoc } from "./runtimeOps";
import type { VaultRuntime } from "./vaultRuntime";

// Native release soak s2 (2026-11-09): worker recovery opens two panes of the
// same note. View 2 uploaded before view 1's asynchronous replica pin finished;
// boundText threw, leaving view 2 attaching and native quit waiting forever.
test("sibling openDoc replies wait for the shared replica pin", async () => {
	const docId = "same-note" as DocId;
	const path = "note.md" as VaultPath;
	const bound = new BoundDocs({ post: () => undefined, window: () => 1e6, durableNow: () => false });
	let finishPin!: () => void;
	const pin = new Promise<void>((resolve) => { finishPin = resolve; });
	let pins = 0;
	let pinned = false;
	const entry = { docId, kind: "markdown", state: "live", body: null };
	const rt = {
		engine: { bound },
		rec: { ctx: {
			classify: () => ({ excluded: false, kind: "markdown", pathKey: path }),
			pk: (p: string) => p, synced: () => undefined,
			local: new Map(), store: { synced: new Map() },
		} },
		port: { view: () => ({ remote: new Map([[docId, entry]]), remoteByPathKey: new Map([[path, docId]]) }) },
		log: { bind: async () => { pins++; await pin; pinned = true; } },
	} as unknown as VaultRuntime;
	const answered: number[] = [];
	const open = (id: number) => openDoc(rt, path, id).then((result) => {
		answered.push(id);
		assert.ok(pinned, "a bind reply permits bodyAttach, which requires the pinned replica");
		assert.equal(result.t, "bind");
	});
	const first = open(1);
	const second = open(2);
	// Observe an incorrectly early reply without real timers or fake Obsidian.
	await Promise.resolve();
	const early = [...answered];
	finishPin();
	const results = await Promise.allSettled([first, second]);
	assert.deepEqual(early, [], "no pane may attach while the shared pin is loading");
	assert.deepEqual(results.map((r) => r.status), ["fulfilled", "fulfilled"]);
	assert.equal(pins, 1, "one replica pin per document, not per pane");
	assert.deepEqual([...bound.get(docId)!.views], [1, 2]);
});
