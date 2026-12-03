# Owner week on a vault copy

**Draft — the release gate has not passed. Do not install a candidate from this
page yet.** The final handover must name the exact private build asset, its
SHA256, the complete suite qualification, and the successful 24-hour run.

## Prepare the copy

1. Close Obsidian before copying the vault. Keep the original and an independent
   backup unchanged. Give the trial copy a visibly different name and location.
2. Before opening the copy, remove its copied `.obsidian/plugins/yaos` directory.
   This prevents inherited pairing credentials from connecting the trial to the
   original vault's sync namespace. Keep those credentials in the original and
   its backup. Disable other sync tools for the trial directory.
3. Open only the trial copy. Install the delivered `main.js` and `manifest.json`
   in that copy's `.obsidian/plugins/yaos/`, verify the delivered SHA256, and
   enable YAOS. The deliverable must contain the qualified files; a fresh local
   rebuild is a different artifact until its hash is checked.
4. In YAOS settings choose **Create a new vault** on the agreed relay, with a
   unique trial name. Save the new recovery key privately. Pair a second isolated
   desktop copy through **Pair this device** / **Pair another device**. Never
   pair a trial copy to the original vault's existing relay vault.
5. Wait for first sync to finish and **Unsynced changes: None** before starting.
   Keep a dated baseline copy of the trial vault outside its synced directory.

The bench covers the pinned desktop versions 1.14.5 and 1.15.0. The final report
must specify the tested plugin versions. Insider access is unavailable; Android
and iOS are outside this trial's scope.

## Use it for seven days

Use the copy normally with the owner's plugins and theme. Switch notes, edit,
close tabs, rename/move notes and folders, use large notes, restart Obsidian,
and use both desktop copies. Include offline/rejoin use and drawing edits if
those are part of normal work. Keep a short dated log of anything unexpected,
including which device and note were involved.

The acceptance criteria are the charter's: the editor always shows the selected
note, bytes stay with the right file, no text disappears or becomes empty, and
conflict copies occur only when there were genuinely concurrent changes.
Drawing conflicts retain complete valid branches rather than merged encoded
scene text. A week without an observed issue is the owner trial result; it does
not replace the automated oracle evidence.

## If anything looks wrong

Stop using the trial copies and disconnect their network before making further
changes. Preserve the affected trial vault directories and Obsidian profiles,
including `.obsidian` and local recovery storage. Record the time, device,
affected paths, and last actions. Export YAOS diagnostics from a preserved copy
when safe. Share the evidence privately; recovery keys stay out of chat.

YAOS's **Browse local recovery copies** command offers **Recover a copy**.
Preserve the failure evidence before using recovery. Recovery makes a separate
copy; do not overwrite the affected file while diagnosing it. Restore from the
independent baseline only into a new investigation copy.

Any integrity failure returns to root cause, repair, real-app regression and a
fresh 24-hour gate. The original vault stays outside this process. Completing
the week does not authorize a public push; the owner decides publication.
