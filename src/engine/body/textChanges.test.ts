import { test } from "node:test";
import assert from "node:assert/strict";
import { ChangeSet, Text } from "@codemirror/state";
import { applyToString, type TextChanges } from "./textChanges";

test("applyToString gives what CodeMirror's ChangeSet.apply gives, for every shape of change", () => {
	const text = "one\ntwo\nthree";
	const cases: ChangeSet[] = [
		ChangeSet.of({ from: 0, insert: "zero\n" }, text.length),
		ChangeSet.of({ from: text.length, insert: "\nfour\nfive" }, text.length),
		ChangeSet.of({ from: 4, to: 7 }, text.length),
		ChangeSet.of([{ from: 0, to: 3, insert: "1" }, { from: 8, to: 13, insert: "3\n3" }], text.length),
		ChangeSet.of([], text.length),
	];
	for (const cs of cases) {
		assert.equal(applyToString(text, cs.toJSON() as TextChanges), cs.apply(Text.of(text.split("\n"))).toString());
	}
});

test("applyToString refuses changes for another length", () => {
	assert.equal(applyToString("abc", [2, [0, "x"]]), null);
	assert.equal(applyToString("abc", [4]), null);
});
