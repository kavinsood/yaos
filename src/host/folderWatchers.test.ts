import { test } from "node:test";
import assert from "node:assert/strict";
import { installFolderWatchers } from "./folderWatchers";

// The recorded 1.14.5 adapter.rename trace reparents files, restarts only the root
// watcher, and leaves child callbacks keyed to buffer/relay and buffer/reading.
function recordedAdapter() {
	const files: Record<string, { type: string }> = Object.fromEntries(["/", "buffer", "buffer/relay", "buffer/reading", "buffer-other"].map((p) => [p, { type: "folder" }]));
	const watchers: Record<string, unknown> = Object.fromEntries(Object.keys(files).map((p) => [p, {}]));
	const starts: string[] = [], stops: string[] = [];
	return {
		files, watchers, starts, stops,
		startWatchPath: async (path: string) => { starts.push(path); watchers[path] = {}; },
		stopWatchPath: (path: string) => { stops.push(path); delete watchers[path]; },
		rename: async (from: string, to: string) => {
			const entries = Object.entries(files).filter(([p]) => p === from || p.startsWith(from + "/"));
			for (const [path, file] of entries) { delete files[path]; files[to + path.slice(from.length)] = file; }
			if (entries.some(([p, f]) => p === from && f.type === "folder")) {
				delete watchers[from]; watchers[to] = {};
			}
		},
	};
}

test("recorded parent-folder move reparents every child watcher, including repeated moves", async () => {
	const a = recordedAdapter(), original = a.rename;
	const dispose = await installFolderWatchers(a, (e) => { throw e; });
	await a.rename("buffer", "skill's tool/buffer");
	assert.deepEqual(Object.keys(a.watchers).sort(), ["/", "buffer-other", "skill's tool/buffer", "skill's tool/buffer/reading", "skill's tool/buffer/relay"].sort());
	await a.rename("skill's tool/buffer", "moved");
	assert.ok(a.watchers["moved/relay"]); assert.ok(a.watchers["moved/reading"]);
	assert.ok(!Object.keys(a.watchers).some((p) => p.startsWith("skill's tool/")));
	await dispose(); assert.equal(a.rename, original); assert.ok(a.watchers["moved/relay"]);
});

test("startup repairs the captured stale watcher map left by a move while disabled", async () => {
	const a = recordedAdapter(); await a.rename("buffer", "skill's tool/buffer");
	assert.ok(a.watchers["buffer/relay"]); assert.ok(!a.watchers["skill's tool/buffer/relay"]);
	const dispose = await installFolderWatchers(a, (e) => { throw e; });
	assert.ok(!a.watchers["buffer/relay"]); assert.ok(!a.watchers["buffer/reading"]);
	assert.ok(a.watchers["skill's tool/buffer/relay"]); assert.ok(a.watchers["skill's tool/buffer/reading"]);
	assert.ok(a.watchers["buffer-other"]); await dispose();
});

test("shared plugin lifecycle restores the original only after the last user leaves", async () => {
	const a = recordedAdapter(), original = a.rename;
	const one = await installFolderWatchers(a, (e) => { throw e; }), wrapped = a.rename;
	const two = await installFolderWatchers(a, (e) => { throw e; });
	assert.equal(a.rename, wrapped); await one(); assert.equal(a.rename, wrapped);
	await a.rename("buffer", "moved"); await two(); assert.equal(a.rename, original);
});

test("a failed child watch rejects the operation and reports failure instead of silent observation loss", async () => {
	const a = recordedAdapter(), errors: unknown[] = [];
	const dispose = await installFolderWatchers(a, (e) => errors.push(e));
	a.startWatchPath = async () => { throw new Error("watch failed"); };
	await assert.rejects(a.rename("buffer", "moved"), /watch failed/);
	assert.equal(errors.length, 1); await dispose();
});
