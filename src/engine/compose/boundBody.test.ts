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
import type { DocId, VaultPath } from "../../core/types";
import type { BodyChanges, MainToEngine } from "../../protocol/messages";
import { BoundBody } from "./boundBody";
import { BoundDocs, RECENT_TEXTS } from "./boundDocs";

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

function world() {
	let text = "";
	const bound = new BoundDocs({ post: () => undefined, window: () => 1e9, durableNow: () => false });
	bound.add(DOC, "n.md" as VaultPath, 1);
	const b = bound.get(DOC)!;
	b.attached.add(1);
	const body = new BoundBody({
		bound, disk: undefined as never, diag: () => undefined,
		runtime: () => ({ log: { boundText: () => text } }) as never,
	});
	/** The replica changes to `next` (a remote entry). */
	const change = (next: string): void => {
		const changes = changesBetween(text, next);
		text = next;
		bound.onText(DOC, changes, next.length, "remote", () => text);
	};
	return { b, body, change };
}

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
