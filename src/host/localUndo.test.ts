import assert from "node:assert/strict";
import { test } from "node:test";
import * as fs from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LocalUndo, installLocalUndo, type NativeFiles } from "./localUndo";

async function bench(run: (root: string, native: NativeFiles) => Promise<void>): Promise<void> {
	const root = await fs.mkdtemp(join(tmpdir(), "yaos-undo-"));
	try { await run(root, fs as unknown as NativeFiles); } finally { await fs.rm(root, { recursive: true, force: true }); }
}

test("native overwrite keeps the exact previous binary bytes and recovers to a new file", () => bench(async (root, native) => {
	const path = join(root, "note.md"), original = new Uint8Array([0, 255, 239, 187, 191, 10, 128]);
	await fs.writeFile(path, original);
	const store = new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 1000);
	const adapter = { fsPromises: native };
	const remove = installLocalUndo(adapter, store, (e) => { throw e; });
	assert.notEqual(adapter.fsPromises, native);
	await adapter.fsPromises.writeFile(path, "replacement");
	const rows = await store.list();
	assert.equal(rows.length, 1);
	assert.equal(rows[0]!.path, "note.md");
	assert.equal(rows[0]!.size, original.length);
	const recovered = await store.recoverCopy(rows[0]!.id);
	assert.deepEqual(new Uint8Array(await fs.readFile(join(root, recovered))), original);
	assert.equal(await fs.readFile(path, "utf8"), "replacement");
	remove.dispose();
	assert.equal(adapter.fsPromises, native);
}));

test("failed preimage fsync prevents the actual overwrite and reports the error", () => bench(async (root, native) => {
	const path = join(root, "note.md");
	await fs.writeFile(path, "keep me");
	const failed = new Proxy(native, { get(target, key) {
		if (key === "open") return async () => { throw new Error("forced fsync failure"); };
		const value: unknown = Reflect.get(target, key);
		return value;
	} });
	const store = new LocalUndo(failed, root, ".obsidian/plugins/yaos", () => 1000);
	const adapter = { fsPromises: native };
	const errors: unknown[] = [];
	installLocalUndo(adapter, store, (e) => errors.push(e));
	await assert.rejects(adapter.fsPromises.writeFile(path, "lost"), /forced fsync failure/);
	assert.equal(await fs.readFile(path, "utf8"), "keep me");
	assert.equal(errors.length, 1);
}));

test("a failure at the native overwrite leaves an already committed recovery after reopen", () => bench(async (root, native) => {
	const path = join(root, "note.md");
	await fs.writeFile(path, "before");
	const failed = new Proxy(native, { get(target, key) {
		if (key === "writeFile") return async (...args: unknown[]) => {
			if (args[0] === path) throw new Error("native write failed");
			return target.writeFile(...args);
		};
		const value: unknown = Reflect.get(target, key);
		return value;
	} });
	const adapter = { fsPromises: failed };
	installLocalUndo(adapter, new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 1000), (e) => { throw e; });
	await assert.rejects(adapter.fsPromises.writeFile(path, "after"), /native write failed/);
	const reopened = new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 2000);
	const rows = await reopened.list();
	assert.equal(rows.length, 1);
	const recovered = await reopened.recoverCopy(rows[0]!.id);
	assert.equal(await fs.readFile(join(root, recovered), "utf8"), "before");
}));

test("bounded retention accounts for interrupted blobs and blocks when no capacity remains", () => bench(async (root, native) => {
	const path = join(root, "note.md"), dir = join(root, ".obsidian/plugins/yaos/undo");
	await fs.writeFile(path, "v0");
	let time = 1000;
	const store = new LocalUndo(native, root, ".obsidian/plugins/yaos", () => time++, { bytes: 100_000, entries: 2 });
	const adapter = { fsPromises: native };
	installLocalUndo(adapter, store, () => undefined);
	for (const text of ["v1", "v2", "v3"]) await adapter.fsPromises.writeFile(path, text);
	const rows = await store.list();
	assert.equal(rows.length, 2);
	const recovered = await store.recoverCopy(rows[0]!.id);
	assert.equal(await fs.readFile(join(root, recovered), "utf8"), "v2");
	await fs.writeFile(join(dir, "interrupted.bin.tmp"), new Uint8Array(100_000));
	await assert.rejects(adapter.fsPromises.writeFile(path, "v4"), /store is full/);
	assert.equal(await fs.readFile(path, "utf8"), "v3");
}));

test("new files, out-of-vault writes and plugin state do not journal recursively", () => bench(async (root, native) => {
	const store = new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 1000);
	const adapter = { fsPromises: native };
	installLocalUndo(adapter, store, (e) => { throw e; });
	await adapter.fsPromises.writeFile(join(root, "new.md"), "new");
	await fs.mkdir(join(root, ".obsidian/plugins/yaos"), { recursive: true });
	const state = join(root, ".obsidian/plugins/yaos/data.json");
	await adapter.fsPromises.writeFile(state, "{}");
	await adapter.fsPromises.writeFile(state, "{\"a\":1}");
	await store.beforeWrite("/outside/vault.md");
	assert.deepEqual(await store.list(), []);
}));

test("overlapping plugin reloads share one journal and keep its hook until the last runtime stops", () => bench(async (root, native) => {
	const path = join(root, "note.md");
	await fs.writeFile(path, "before");
	const adapter = { fsPromises: native };
	const first = installLocalUndo(adapter, new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 1000), (e) => { throw e; });
	const wrapped = adapter.fsPromises;
	const second = installLocalUndo(adapter, new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 2000), (e) => { throw e; });
	assert.equal(second.store, first.store);
	assert.equal(adapter.fsPromises, wrapped);
	first.dispose();
	assert.equal(adapter.fsPromises, wrapped);
	await adapter.fsPromises.writeFile(path, "after");
	assert.equal((await second.store.list()).length, 1);
	second.dispose();
	assert.equal(adapter.fsPromises, native);
}));

test("recovery names fit the native byte limit for long Unicode note names", () => bench(async (root, native) => {
	const path = join(root, `${"🙂".repeat(50)}.md`);
	await fs.writeFile(path, "before");
	const store = new LocalUndo(native, root, ".obsidian/plugins/yaos", () => 1000);
	await store.beforeWrite(path);
	const recovered = await store.recoverCopy((await store.list())[0]!.id);
	assert.ok(Buffer.byteLength(recovered) <= 255);
	assert.equal(await fs.readFile(join(root, recovered), "utf8"), "before");
}));

test("a Linux directory commit error blocks the overwrite even after metadata rename", () => bench(async (root, native) => {
	const path = join(root, "note.md"), dir = join(root, ".obsidian/plugins/yaos/undo");
	await fs.writeFile(path, "before");
	const failed = new Proxy(native, { get(target, key) {
		if (key === "open") return async (p: string, flags: string) => {
			if (p === dir) throw Object.assign(new Error("directory commit denied"), { code: "EPERM" });
			return target.open(p, flags);
		};
		const value: unknown = Reflect.get(target, key);
		return value;
	} });
	const adapter = { fsPromises: native };
	const store = new LocalUndo(failed, root, ".obsidian/plugins/yaos", () => 1000);
	installLocalUndo(adapter, store, () => undefined);
	await assert.rejects(adapter.fsPromises.writeFile(path, "after"), /directory commit denied/);
	assert.equal(await fs.readFile(path, "utf8"), "before");
	assert.equal((await store.list()).length, 1);
}));
