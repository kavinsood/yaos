# Real-app testing charter

**2026-11-14 owner amendment:** the only current objective is the finite suite
(regressions, switching, editing, file operations, plugins and lifecycle).
The 24-hour randomized soak is suspended indefinitely. The manual
[`run_finite_suite.sh`](../run_finite_suite.sh) executes each case once, archives
failures, continues independent cases, and fails overall if any case fails.
This supersedes the historical release gate and automatic-recovery rules below.

Approved by the owner on 2026-10-23, after the first real use of YAOS (client-remake @ 9c4a0b55) corrupted a vault.
A plain click from one note to another in the file explorer bound the new note to an editor that still held the
previous note's text. YAOS then wrote that text into the new note and synced it. Weeks of simulation had passed,
because the simulation ran against a fake Obsidian whose file switch is atomic. Real Obsidian's file switch is not.

## Goal

In real Obsidian, with real plugins, on real devices, YAOS never:
- shows one note's text in another note's editor;
- writes one note's text to another note's file;
- loses or empties text;
- makes a conflict copy unless two devices really edited the same note concurrently.

## Evidence

Only a run of the real app counts as evidence.
- **The app.** The literal Obsidian Electron binary, driven over raw CDP with real input events: mouse presses, key
  events, the command palette.
  - Each device is a separate Obsidian instance with its own `--user-data-dir` profile, its own vault folder and its
    own CDP port.
  - The devices sync through a real deployed relay. Android joins through adb when available.
  - The harness is `e2e/obsidian/`.
- **The oracle.** It is independent of the app.
  - The harness knows every keystroke and every external edit it made, so it computes what each file must contain.
  - It reads the vault with Node `fs`, never through Obsidian or YAOS.
  - It checks after every action, not only at the end.
  - Checks:
    - the editor shows the expected text of the file it is on;
    - the disk holds the expected text;
    - no file is empty unless the harness emptied it;
    - no conflict copy or held change appears without concurrent edits;
    - after the network settles, every device holds the same files.
- **Actions** are taken from real use:
  - moving around:
    - clicking files and folders in the explorer (with folder-notes);
    - the quick switcher, back and forward;
    - tabs, splits, the same note in two panes, source and reading mode;
  - editing: typing at human speed, pasting, undo and redo;
  - files: rename, drag to move, delete, create;
  - big notes;
  - disruptions:
    - app reload, quit and relaunch;
    - network loss;
    - edits from outside Obsidian (git checkout, another editor).
- **Plugin and version matrix.** The owner's plugins first (folder-notes, obsidian-hider, minimal-settings), then
  popular plugins (Templater, Dataview, Excalidraw, Linter, Omnisearch), on the current and insider versions of
  Obsidian. An app version lives in its profile (`obsidian-<v>.asar`).
- **Failures become permanent tests.** Seeded random sessions run on the real app. Each failure saves:
  - a replayable action script;
  - the trace (`tracer.js`: setViewData/getViewData, saves, every disk write, every editor transaction, every YAOS
    host↔engine message);
  - screenshots;
  - an IndexedDB dump.

  It is then minimized on the real app and joins the fast real-app suite that gates every merge.

## Safety in YAOS itself

This bug class is catastrophic, so YAOS must not be able to corrupt a file even when a bug remains:
- **Identity check at the write.** Before editor text becomes a note's content, either through an attach or upload
  or through a disk write, YAOS confirms that the editor holds that note's file, as Obsidian loaded it. If it
  cannot confirm, it holds the change; it never writes it.
- **Local safety copy.** Before YAOS overwrites or empties a file, it keeps the previous bytes in a local undo
  store, so no remaining bug can make a loss unrecoverable.
- **No swap detector.** Comparing contents across the vault on every write costs too much; fix the binding instead.

## Rules for every agent

1. Only a real-app run is proof. Sim green, unit green and "should be fixed" are not.
2. The oracle uses no mocks. Scenarios use real input only. Plugin internals may be called for setup only, never
   to make the scenario happen.
3. Never weaken a check, and never special-case the harness.
4. Data loss stops dependent testing: root cause, fix, a real-app regression, then the random sessions again.
   Follow the owner's [2026-11-08 selective-retry amendment](REAL-APP-RETRY.md): preserve/classify failures,
   retain unaffected verified passes, and collect independent failures where meaningful. Unknown native failures
   stop automatic experiments until classified. A report never lists a data-loss "remaining gap".
5. Never touch the owner's Obsidian profile or vaults. Bench devices live under `~/yaos-bench`.
6. On the laptop: at most two bench Obsidian instances and one bench run at a time. Check `uptime` first. Endless
   runs belong on the dedicated box.
7. A fake of Obsidian may remain only as a fast pre-filter, and only if it reproduces recorded real traces;
   otherwise it is deleted. The fake-Obsidian layer of the simulator is not evidence. The engine-only sim (relay,
   network, crashes, epochs) stays as a pre-filter.

## Release gate

1. The real-app suite is green.
2. 24 hours of random real-app sessions across the plugin matrix with zero oracle violations.
3. Then a week of the owner's own use on a copy of their vault.

The owner's 2026-11-12 amendment permits the 24-hour randomized run before the
broad matrices. Both automated gates must pass on the same unchanged build
before the owner trial. See [the sequencing policy](REAL-APP-RETRY.md#owner-approved-soak-first-sequencing-2026-11-12).


No feature or optimization work until the gate is passed.
