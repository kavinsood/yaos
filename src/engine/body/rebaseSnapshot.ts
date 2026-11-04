/** Live changes made before attachment use the same mapping order as ViewClient.bound on main. This runs
 * in the worker: only the DOM-free ChangeSet/Text primitives are bundled, never Obsidian's editor classes. */
import { ChangeSet, Text } from "@codemirror/state";
import { minimalDiff } from "../../core/merge/minimalDiff";

export function rebaseSnapshot(base: string, editor: string, replica: string): string {
	if (editor === base) return replica;
	if (replica === base || editor === replica) return editor;
	const changes = (target: string) => ChangeSet.of(minimalDiff(base, target).map((e) => ({ from: e.start, to: e.end, insert: e.text })), base.length);
	return changes(editor).map(changes(replica)).apply(Text.of(replica.split("\n"))).toString();
}
