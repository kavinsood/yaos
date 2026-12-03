# Editor identity and write paths

Static review of the integrated host, including `06f124f4`. This is a map of
checks, not a substitute for the required combined real-app matrices.

| Path from editor text to a note | Identity boundary |
| --- | --- |
| Open/query a binding | `BindingManager.openNow` captures the loaded path and slot generation. After `openDoc` answers it rechecks generation, slot ownership and normalized loaded path. A stale answer closes that worker binding. |
| Attach the initial editor text | `ObsidianViewRef.bind` requires its loaded file to be the requested path. `BindingManager.attach` checks the same generation/client/path while uploading chunks and again before posting `bodyAttach`. |
| Subsequent local transactions | The CodeMirror extension belongs to that verified binding generation. Obsidian's `setViewData(clear=true)` and `clear` wrappers detach it synchronously before changing the document. A foreign `EditorView.setState` invalidates it through `onReset`. Pending changes retain the old document identity; a new file receives a new binding. |
| Native editor save | The `getViewData` wrapper returns the last saved value when a known loaded file and `view.file` differ, and while saves are held. The return value makes Obsidian skip that save. Save marks name the replica version plus unconfirmed changes. |
| Engine-driven content write | `DiskExecutor` refuses materialize/merge/restore/snapshot-restore writes to a path owned by a live editor. Unbound writes use `ObsidianVault.write`: validate the vault path, check content precondition in the worker, recheck file stat, and check decoded length inside native `vault.process`. |
| Held/stray editor text | It is preserved separately through absent-only conflict-copy writes. `settleHeld` checks the currently loaded path before and after reading the actual file before reloading the view. Carried merge ancestry does not grant permission to move another document's live edits into the target. |
| Worker replacement | Cached ancestry is accepted only for the same document ID and loaded path. Opaque updates retain their original CRDT IDs and are committed before attachment. Disk reconciliation waits for every attached view's initial typing acknowledgement. |
| Native quit after worker failure | A fresh runtime consumes the surviving confirmed ancestry before the ordinary saved-file/CRDT checkpoint. A failed engine without any such editor ancestry is not restarted on quit. |

`ObsidianViewRef.path` derives from the actual loaded `TFile` object, not merely
the path Obsidian assigns before its asynchronous load completes. In-place
renames retain that file object; switching and clearing invalidate the loaded
identity. No cross-vault content comparison or swap detector participates.

The native adapter has a documented non-atomic precondition window for outside
writers; see the header of `src/host/obsidianVault.ts` and the sync contract.
The desktop pre-overwrite store protects content overwrites through that
adapter, including native editor saves after remote changes. It copies raw
bytes before allowing the write and blocks it on backup failure. See
[local-undo.md](local-undo.md) for scope, bounds, and actual version-specific proof.

Actual evidence is revision-bound in `docs/handoff/linux-progress.md`: Linux
old-build mutation controls, quit/recovery cases and pre-overwrite cases.
Combined switch/dirty/edit/file-operation stress on the latest product, the
remaining plugin cases, and the 24-hour gate are still required. Readiness and
identity counters must be checked alongside the independent filesystem oracle.
