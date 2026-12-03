/**
 * A save mark names the text its editor held (DESIGN §d.3): the file Obsidian then writes holds exactly that text,
 * which the replica has or will have, so reading it is not an edit. The replica moves on while its entries are on
 * their way to the editor, so the mark's version is often older than the replica's, and the editor's unconfirmed
 * changes sit on that older text: the mark must still resolve. Found by the real-app run (exp-edit big, offline): a
 * device with the note open while another types into it, or both typing at once, or one back from offline; a mark
 * that did not resolve left the save to read as a disk edit, merged against the older base as a conflict copy of
 * text the replica had.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import * as Y from "yjs";
import type { DocId, VaultPath } from "../../core/types";
import type { BodyChanges, MainToEngine } from "../../protocol/messages";
import { BoundBody } from "./boundBody";
import { BoundDocs, RECENT_TEXTS } from "./boundDocs";
import { encodeUtf16 } from "../../protocol/utf16";

const DOC = "doc1" as DocId;
const mark = (version: number, pending: BodyChanges | null): Extract<MainToEngine, { t: "bodySaveMark" }> => ({ t: "bodySaveMark", docId: DOC, viewId: 1, version, pending });

/** The changes that turn `a` into `b`: the common head and tail kept, the middle replaced (ChangeSet JSON). */
function changesBetween(a: string, b: string): BodyChanges {
	let p = 0;
	while (p < a.length && p < b.length && a[p] === b[p]) p++;
	let s = 0;
	while (s < a.length - p && s < b.length - p && a[a.length - 1 - s] === b[b.length - 1 - s]) s++;
	const out: (number | [number, ...string[]])[] = [];
	if (p > 0) out.push(p);
	if (a.length - p - s > 0 || b.length - p - s > 0) out.push([a.length - p - s, ...(b.length - p - s > 0 ? [b.slice(p, b.length - s)] : [])] as [number, ...string[]]);
	if (s > 0) out.push(s);
	return out as BodyChanges;
}

function world(initial = "") {
	let text = initial;
	const bound = new BoundDocs({ post: () => undefined, window: () => 1e9, durableNow: () => false });
	bound.add(DOC, "n.md" as VaultPath, 1);
	const b = bound.get(DOC)!;
	b.attached.add(1);
	const body = new BoundBody({
		bound, disk: { detachOpaque: () => false } as never, diag: () => undefined,
		runtime: () => ({
			rec: { ctx: { synced: () => undefined } },
			log: { boundText: () => text, boundFrozen: () => false, bodyDurable: () => false, boundRecovery: () => null },
		}) as never,
	});
	/** The replica changes to `next` (a remote entry). */
	const change = (next: string): void => {
		const changes = changesBetween(text, next);
		text = next;
		bound.onText(DOC, changes, next.length, "remote", () => text);
	};
	const attach = async (): Promise<void> => {
		bound.get(DOC)!.attached.delete(1);
		body.textChunk({ t: "textChunk", uploadId: 1, bytes: encodeUtf16(text), last: true });
		body.textChunk({ t: "textChunk", uploadId: 2, bytes: encodeUtf16(text), last: true });
		await body.attach({ t: "bodyAttach", docId: DOC, viewId: 1, editor: 1, base: null, saved: 2, recovery: [] });
		assert.ok(bound.get(DOC)!.attached.has(1), "the real attachment path must complete");
	};
	return { b, body, change, attach, bound };
}

// Real concurrent-s1 trace: first push advances version 0 before the blur-triggered save mark arrives.
test("the first attached version resolves a save mark after local and remote typing", async () => {
	const { b, body, change, attach } = world("note");
	await attach();
	change("Znote");
	change("ZnoteA");
	body.saveMark(mark(0, [[0, "Z"], 4]));
	assert.deepEqual(b.candidates, ["Znote"]);
	body.saveMark(mark(0, null));
	assert.deepEqual(b.candidates, ["Znote", "note"]);
});

test("a reopened document retains its nonzero attachment version for the first save", async () => {
	const { body, change, attach, bound } = world("note");
	await attach();
	change("Znote");
	bound.drop(DOC);
	bound.add(DOC, "n.md" as VaultPath, 1);
	const reopened = bound.get(DOC)!;
	assert.equal(reopened.version, 1);
	await attach();
	change("rZnote");
	body.saveMark(mark(1, [[0, "r"], 5]));
	assert.deepEqual(reopened.candidates, ["rZnote"]);
});

test("a save mark of an older version with nothing pending records that version's text", () => {
	const { b, body, change } = world();
	change("a");
	change("ab");
	change("abc");
	assert.equal(b.version, 3);
	body.saveMark(mark(2, null)); // the editor held "ab"; the replica is at "abc"
	assert.deepEqual(b.candidates, ["ab"]);
	body.saveMark(mark(3, null));
	assert.deepEqual(b.candidates, ["ab", "abc"]);
});

test("a save mark with pending changes records that version's text with them applied, a text the replica never held", () => {
	const { b, body, change } = world();
	change("a");
	change("xa"); // another device typed at the start, which the editor has not applied yet
	body.saveMark(mark(1, [1, [0, "b"]])); // the editor held "a" and typed "b" after it
	assert.deepEqual(b.candidates, ["ab"]);
});

test("a save mark far behind a burst of remote changes still resolves", () => {
	const { b, body, change } = world();
	change("start "); // version 1
	for (let i = 0; i < 300; i++) change(`${"z".repeat(i + 1)}start `); // version i + 2
	body.saveMark(mark(2, null));
	assert.deepEqual(b.candidates, ["zstart "]);
	body.saveMark(mark(150, [155, [0, "!"]])); // "z" x 149 + "start "
	assert.deepEqual(b.candidates, ["zstart ", `${"z".repeat(149)}start !`]);
});

test("a save mark that does not resolve records nothing", () => {
	const { b, body, change } = world();
	for (let i = 0; i <= RECENT_TEXTS + 1; i++) change("x".repeat(i + 1));
	body.saveMark(mark(1, null)); // older than the kept texts
	body.saveMark(mark(b.version, [3, [0, "y"]])); // pending changes for another length
	body.saveMark(mark(b.version + 5, null)); // a version the replica never had
	assert.deepEqual(b.candidates, []);
});

/** Recorded real-app startup ordering: disk saved on quit, replica persisted, but T_synced still has an older base.
 * The next editor loads that saved text and becomes dirty before the worker attaches it. */
async function attachAfterQuit(storedBase: string | null, replica: string, editor: string, saved: string, carriedBase: string | null = null) {
	const doc = new Y.Doc();
	const text = doc.getText("text");
	text.insert(0, replica);
	const copies: string[] = [];
	const errors: string[] = [];
	const bound = new BoundDocs({ post: () => undefined, window: () => 1e9, durableNow: () => false });
	bound.add(DOC, "n.md" as VaultPath, 1);
	const runtime = {
		rec: { ctx: { synced: () => ({ hasBase: storedBase !== null }), store: { loadBase: () => Promise.resolve(storedBase) } } },
		log: {
			boundText: () => text.toString(), boundFrozen: () => false, bodyDurable: () => false, boundRecovery: () => null,
			editBound: (_docId: DocId, edit: (t: Y.Text) => void) => {
				const before = text.toString();
				edit(text);
				const after = text.toString();
				if (before !== after) bound.onText(DOC, changesBetween(before, after), after.length, "merge", () => after);
				return Promise.resolve();
			},
		},
	};
	const body = new BoundBody({
		bound, runtime: () => runtime as never, diag: (s) => errors.push(s),
		disk: { detachOpaque: () => false, writeConflictCopy: (_path: VaultPath, _docId: DocId, value: string) => { copies.push(value); return Promise.resolve(true); } } as never,
	});
	const upload = (id: number, value: string) => body.textChunk({ t: "textChunk", uploadId: id, bytes: encodeUtf16(value), last: true });
	upload(1, editor);
	upload(2, saved);
	if (carriedBase !== null) upload(3, carriedBase);
	try {
		await body.attach({ t: "bodyAttach", docId: DOC, viewId: 1, editor: 1, base: carriedBase === null ? null : 3, saved: 2, recovery: [] });
		assert.deepEqual(errors, []);
		assert.ok(bound.get(DOC)?.attached.has(1));
		return { text: text.toString(), copies };
	} finally { doc.destroy(); }
}

test("rapid relaunch: a dirty editor loaded the current replica, so an older synced base cannot conflict with its new typing", async () => {
	const saved = "note\n previous typing";
	const editor = `${saved} new typing`;
	assert.deepEqual(await attachAfterQuit("note\n", saved, editor, saved), { text: editor, copies: [] });
});

test("rapid relaunch: a loaded current replica is a base even when no synced base survived", async () => {
	const saved = "note\n previous typing";
	const editor = `${saved} new typing`;
	assert.deepEqual(await attachAfterQuit(null, saved, editor, saved), { text: editor, copies: [] });
});

test("rapid relaunch: startup typing rebases over typing recovered from the previous quit", async () => {
	const base = "note\n";
	const replica = `${base}remote typing`;
	const editor = `${base}local typing`;
	assert.deepEqual(await attachAfterQuit(base, replica, editor, base), { text: `${replica}local typing`, copies: [] });
});

test("overlapping outside edits still preserve the complete dirty editor in a conflict copy", async () => {
	const base = "note\noriginal";
	const saved = "note\noutside edit";
	const replica = "note\nremote edit";
	const editor = `${saved} startup typing`;
	assert.deepEqual(await attachAfterQuit(base, replica, editor, saved), { text: replica, copies: [editor] });
});

test("startup deletion does not delete an insertion recovered from the previous session", async () => {
	const base = "note\nold";
	assert.deepEqual(await attachAfterQuit(base, `${base} recovered`, "note\n", base), { text: "note\n recovered", copies: [] });
});

test("non-overlapping outside edits merge before startup typing is rebased", async () => {
	const base = "first\nsecond\nthird\n";
	const saved = "outside\nsecond\nthird\n";
	const replica = "first\nsecond\nremote\n";
	assert.deepEqual(await attachAfterQuit(base, replica, `${saved}🙂 typing`, saved), { text: "outside\nsecond\nremote\n🙂 typing", copies: [] });
});

test("a dirty editor already equal to the recovered replica is not applied twice", async () => {
	assert.deepEqual(await attachAfterQuit("note", "note 🙂", "note 🙂", "note"), { text: "note 🙂", copies: [] });
});

test("a carried base from another note is ancestry, not permission to add its unsaved edits to this note", async () => {
	const editor = "x body\nunsaved\n";
	assert.deepEqual(await attachAfterQuit("z body\n", "z body\n", editor, "x body\n", "x body\n"), { text: "z body\n", copies: [editor] });
});

test("an engine restart uses the confirmed editor replica rather than replaying its already accepted prefix", async () => {
	const editor = "start one two three";
	assert.deepEqual(await attachAfterQuit("start", "start one", editor, "start", "start one"), { text: editor, copies: [] });
});
