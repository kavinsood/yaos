import assert from "node:assert/strict";
import { test } from "node:test";
import { finalOk, World } from "./fileops.mjs";

const model = () => new World({ devs: {}, orig: new Map([["note.md", "original\n"]]), rng: () => 0, out: "", traceSrc: null, label: "oracle" });

test("mandatory typing after concurrent typing cannot disappear", () => {
	const w = model();
	w.typed("note.md", " concurrent", "par");
	w.typed("note.md", " mandatory", "must");
	const e = w.model.get("note.md");
	assert.equal(finalOk(e, "original\n concurrent"), false);
	assert.equal(finalOk(e, "original\n concurrent mandatory"), true);
	assert.equal(finalOk(e, "original\n mandatory concurrent"), true);
});

test("mandatory typing after crash uncertainty survives every allowed crash prefix", () => {
	const w = model();
	w.typed("note.md", " uncertain", "may");
	w.typed("note.md", " mandatory", "must");
	const e = w.model.get("note.md");
	for (let n = 0; n <= " uncertain".length; n++) {
		const prefix = " uncertain".slice(0, n);
		assert.equal(finalOk(e, `original\n${prefix}`), false);
		assert.equal(finalOk(e, `original\n${prefix} mandatory`), true);
	}
	assert.equal(finalOk(e, "original\n mandatory mandatory"), false);
});
