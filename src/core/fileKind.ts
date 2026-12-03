/** File-format classification. Only the worker and snapshot codec read content. */
import { JSON_SCHEMA, load } from "js-yaml";
import { utf8Decode } from "./codec/lib0";
import { kindOfPath, type DocKind, type VaultPath } from "./types";

/** Excalidraw also supports ordinary .md names, identified by YAML frontmatter. */
export function kindOfFile(path: VaultPath, bytes: Uint8Array): DocKind {
	const kind = kindOfPath(path);
	if (kind !== "markdown") return kind;
	const text = utf8Decode(bytes).replace(/^\uFEFF/, "");
	const start = /^---[ \t]*\r?\n/.exec(text);
	if (!start) return kind;
	const tail = text.slice(start[0].length);
	const end = /^(?:---|\.\.\.)[ \t]*(?:\r?\n|$)/m.exec(tail);
	if (!end) return kind;
	const yaml = tail.slice(0, end.index);
	try {
		const metadata: unknown = load(yaml, { schema: JSON_SCHEMA });
		if (metadata && typeof metadata === "object" && Object.prototype.hasOwnProperty.call(metadata, "excalidraw-plugin")) return "blob";
	} catch {
		// A temporarily malformed save must never enter the character CRDT.
		if (/^[ \t]*["']?excalidraw-plugin["']?[ \t]*:/m.test(yaml)) return "blob";
	}
	return kind;
}
