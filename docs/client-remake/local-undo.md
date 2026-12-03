# Local pre-overwrite recovery

Integrated on `real-obsidian` after real-app proof of product `55df9830`.
`local-undo-proof-20261105-v2/confirmation.json` records both public versions: eight exact preimages, two UI recoveries after process crashes, two blocked overwrites when backup creation failed, and zero violations. The older build failed the exact-preimage control.

The desktop adapter in Obsidian 1.14.5 and 1.15.0 has an instance-owned
`fsPromises` object. Its `write`, `writeBinary`, and `process` methods call
`this.fsPromises.writeFile` inside the same adapter queue. This point covers
both engine writes and Obsidian's native editor saves after remote changes.
An adapter-local proxy intercepts that call; the shared Node fs module is never
patched. No Node module is imported into shipped code. Unsupported desktop
adapters prevent sync startup.

Before an existing vault file is overwritten, native copyFile preserves its raw
bytes in `<pluginDir>/undo`. The blob is fsynced and renamed, then JSON metadata
is fsynced and renamed, then the directory is fsynced before writeFile proceeds.
Newly created parent directories are synced too. Linux requires directory fsync to succeed. On Windows, unsupported directory
fsync is tolerated; file fsync remains mandatory. Windows behavior has not been proven by this Linux bench. Note text is never decoded,
hashed, or copied through JavaScript for this journal. New files need no
preimage; the plugin's own files are excluded to avoid recursive journals.

A failed backup blocks the native overwrite and stops sync with a notice.
The store has a 256 MiB physical byte budget and at most 200 committed entries.
Metadata and interrupted temporary/blob files also consume the budgets.
Retention removes the oldest committed metadata before its blob. Orphans are
retained for inspection; when they exhaust capacity the next overwrite blocks,
rather than deleting an uncertain recovery or growing indefinitely.

Plugin reloads can overlap because Obsidian does not await onunload. An
adapter-local Symbol registry retains one journal and hook until the last
runtime stops, so old and new plugin modules share serialization and retention.

`YAOS: Browse local recovery copies` works while the engine is stopped. It
lists path, timestamp and byte count. `Recover a copy` creates a new sibling
file with COPYFILE_EXCL and fsyncs it. Today's original is preserved, and the
recovered file appears through Obsidian's filesystem watcher. Recovery and
retention share the same lock. This is bounded local recovery, not a replacement
for independent vault backups.

Filesystem prefilters cover exact invalid-UTF8/binary bytes, recovery after
reopening the store, failure before overwrite, native-write failure after the
journal commit, retention, orphan capacity, plugin-state exclusion, overlapping unload/reload, long Unicode filenames, and failed Linux directory commits. Bundle smoke checks hook setup/disposal only.
Actual editor saves, engine writes to a closed peer note, UI recovery after a
process crash, and denied-backup overwrite blocking passed on 1.14.5 and 1.15.0.
The binary-byte case is currently a filesystem prefilter; the real-app proof
uses generated UTF-8 notes. This component proof does not complete the release gate.
