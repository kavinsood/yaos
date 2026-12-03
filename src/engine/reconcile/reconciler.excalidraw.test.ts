import { test } from "node:test";
import assert from "node:assert/strict";
import branches from "./testkit/excalidraw-branches.json";
import { kindOfPath } from "../../core/types";
import { kindOfFile } from "../../core/fileKind";
import { utf8Encode } from "../../core/codec/lib0";
import { World } from "./testkit/world";

// Native 1.14.5 saves from the real offline two-writer regression. Text CRDT
// merging these two replacements used to splice their compressed scene bytes.
for (const path of ["qa drawing.excalidraw.md", "qa drawing.md"]) test(`concurrent drawing saves retain both exact native files as blobs: ${path}`, async () => {
	const [base, local, remote] = branches;
	assert.ok(base && local && remote);
	const w = new World();
	w.vault.userWrite(path, base.bytes);
	await w.boot();
	await w.sync();
	const doc = w.log.liveByPath(path);
	assert.ok(doc);
	assert.equal(w.log.entry(doc)?.kind, "blob");
	w.vault.userWrite(path, local.bytes);
	w.blobs!.put(utf8Encode(remote.bytes));
	w.log.remoteSetBlob(doc, utf8Encode(remote.bytes));
	await w.sync();
	assert.equal(w.vault.text(path), remote.bytes);
	assert.equal(w.conflictCopyEvents.length, 1);
	const copy = w.conflictCopyEvents[0]![1];
	assert.equal(kindOfFile(copy, utf8Encode(w.vault.text(copy)!)), "blob", "a conflict copy remains an opaque drawing");
	assert.equal(w.vault.text(copy), local.bytes);
	assert.equal(w.log.entry(w.log.liveByPath(copy)!)?.kind, "blob");
	await w.crashAndReboot();
	await w.sync();
	assert.equal(w.vault.text(path), remote.bytes);
	assert.equal(w.vault.text(copy), local.bytes);
	assert.equal(w.conflictCopyEvents.length, 1);
});

test("drawing compound extension is case insensitive; ordinary Markdown stays text", () => {
	assert.equal(kindOfPath("notes/Scene.Excalidraw.MD"), "blob");
	assert.equal(kindOfPath("notes/Scene.excalidraw.md.backup.md"), "markdown");
	assert.equal(kindOfPath("notes/a.md"), "markdown");
});

test("converting an existing Markdown note replaces its text identity without a conflict", async () => {
	const path = "Existing note.md", converted = branches[0]!.bytes;
	const w = new World();
	w.vault.userWrite(path, "Original Markdown note\n");
	await w.boot();
	await w.sync();
	const before = w.log.liveByPath(path)!;
	assert.equal(w.log.entry(before)?.kind, "markdown");
	w.vault.userWrite(path, converted);
	await w.sync();
	const after = w.log.liveByPath(path)!;
	assert.notEqual(after, before);
	assert.equal(w.log.entry(after)?.kind, "blob");
	assert.equal(w.vault.text(path), converted);
	assert.equal(w.conflictCopyEvents.length, 0);
	assert.equal(w.vault.paths().length, 1);
	await w.crashAndReboot();
	await w.sync();
	assert.equal(w.vault.text(path), converted);
	assert.equal(w.log.liveByPath(path), after);
});

test("conversion preserves a concurrent peer's old-format edits beside the new drawing", async () => {
	const path = "Existing note.md", converted = branches[0]!.bytes;
	const w = new World();
	w.vault.userWrite(path, "Original Markdown note\n");
	await w.boot();await w.sync();
	const before = w.log.liveByPath(path)!;
	w.log.remoteEdit(before, text => text.insert(text.length, "Remote peer typed here\n"));
	w.vault.userWrite(path, converted);
	await w.sync();
	assert.equal(w.vault.text(path), converted);
	assert.equal(w.log.entry(w.log.liveByPath(path)!)?.kind, "blob");
	const copy = w.vault.paths().find(p => p !== path)!;
	assert.ok(copy.includes("(conflict "));
	assert.equal(w.vault.text(copy), "Original Markdown note\nRemote peer typed here\n");
	assert.equal(w.vault.paths().length, 2);
});

test("conversion cannot retire the old identity until replacement bytes are uploaded", async () => {
	const w = new World(), path = "Existing note.md", converted = branches[0]!.bytes;
	w.vault.userWrite(path, "Old note\n");await w.boot();await w.sync();
	const before = w.log.liveByPath(path)!;
	w.vault.userWrite(path, converted);w.flushEvents();
	await w.r.runUntilQuiet();
	assert.equal(w.log.liveByPath(path), before, "old identity stays live during upload");
	assert.equal(w.syncedByPath(path)?.docId, before);
	const submissions: string[][] = [], submit = w.log.submitNs.bind(w.log);
	w.log.submitNs = async (ops, opts) => { submissions.push(ops.map(o => o.t));return submit(ops, opts); };
	await w.blobs!.settle();
	w.vault.userWrite("Unrelated.md", "# Unrelated\n");
	await w.sync();
	assert.ok(submissions.some(ops => ops.length === 2 && ops[0] === "delete" && ops[1] === "create"), "retire and replacement publish together without unrelated ops that could force a chunk boundary");
	assert.equal(w.vault.text(path), converted);
});

test("an unfinished editor handoff holds every replacement namespace operation", async () => {
	let ready = true;
	const w = new World({ boundReady: () => ready }), path = "Existing note.md";
	w.vault.userWrite(path, "Old note\n");await w.boot();await w.sync();
	const before = w.log.liveByPath(path)!;
	ready = false;w.vault.userWrite(path, branches[0]!.bytes);
	await w.sync();
	assert.equal(w.log.liveByPath(path), before);
	assert.equal(w.log.entry(before)?.state, "live");
	ready = true;await w.sync();
	assert.notEqual(w.log.liveByPath(path), before);
	assert.equal(w.vault.text(path), branches[0]!.bytes);
});

test("a peer retains the existing note until the converted replacement can overwrite it", async () => {
	const w = new World(), path = "Existing note.md", converted = branches[0]!.bytes;
	w.vault.userWrite(path, "Old note\r\n");await w.boot();await w.sync();
	const before = w.log.liveByPath(path)!;
	w.blobs!.put(utf8Encode(converted));
	w.log.remoteDelete(before);w.log.remoteCreate(path, utf8Encode(converted));
	await w.r.runUntilQuiet();
	assert.equal(w.vault.text(path), "Old note\r\n", "download never starts by trashing the old note");
	assert.equal(w.gateway.executed.some(op => op.t === "trash"), false);
	await w.sync();
	assert.equal(w.vault.text(path), converted);
	assert.equal(w.vault.paths().length, 1);
	assert.equal(w.conflictCopyEvents.length, 0);
});

test("a peer's concurrent plaintext edits remain an editable Markdown conflict branch", async () => {
	const w = new World(), path = "Existing note.md", converted = branches[0]!.bytes;
	w.vault.userWrite(path, "Old note\n");await w.boot();await w.sync();
	const before = w.log.liveByPath(path)!;
	w.vault.userWrite(path, "Old note\nLocal concurrent typing\n");
	w.blobs!.put(utf8Encode(converted));
	w.log.remoteDelete(before);w.log.remoteCreate(path, utf8Encode(converted));
	await w.sync();
	assert.equal(w.vault.text(path), converted);
	const copy = w.vault.paths().find(p => p !== path)!;
	assert.equal(w.vault.text(copy), "Old note\nLocal concurrent typing\n");
	assert.equal(w.log.entry(w.log.liveByPath(copy)!)?.kind, "markdown");
	assert.equal(w.vault.paths().length, 2);
});
