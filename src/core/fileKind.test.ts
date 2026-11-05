import { test } from "node:test";
import assert from "node:assert/strict";
import { kindOfFile } from "./fileKind";
import { utf8Encode } from "./codec/lib0";

test("drawing metadata identifies opaque Markdown regardless of the filename or YAML key spelling", () => {
	for (const yaml of ["excalidraw-plugin: parsed", "'excalidraw-plugin': parsed", '"excalidraw\\u002dplugin": parsed', '{excalidraw-plugin: parsed}', "excalidraw-plugin: false", "excalidraw-plugin: [temporarily invalid"]) {
		for (const nl of ["\n", "\r\n"]) {
			const bytes = utf8Encode(`\uFEFF---${nl}${yaml}${nl}---${nl}opaque scene`);
			assert.equal(kindOfFile("Any name.md", bytes), "blob", yaml);
		}
	}
	assert.equal(kindOfFile("Note.md", utf8Encode("---\ntitle: A note\n---\nexcalidraw-plugin: just an example\n")), "markdown");
	assert.equal(kindOfFile("Note.md", utf8Encode("# Example\nexcalidraw-plugin: parsed\n")), "markdown");
	assert.equal(kindOfFile("Any.excalidraw.md", utf8Encode("incomplete native save")), "blob");
});
