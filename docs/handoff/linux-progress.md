# Linux real-app testing progress

2026-11-05, on the owner's Arch machine. This is the continuation of
[HANDOFF.md](HANDOFF.md), not release evidence. The release gate has not passed.

Read the handoff, charter, CLAUDE.md, all owner messages, agent reports, and memory notes.
The current integration branch is `real-obsidian`; only the private
`kavinsood/yaos-real-app` remote is authorized for pushes.

Setup completed:

- GitHub authentication and access to the private release archive verified.
- Separate Node 24.22.2 runtime installed under `~/yaos-bench/tools`, checked against
  Node's published SHA256. The system Node remains unchanged.
- Official Obsidian 1.14.5 tarball extracted under `~/yaos-bench/apps/1.14.5`;
  its shared libraries resolve. Real startup now confirms app and installer 1.14.5,
  all three pinned plugins plus YAOS enabled. The original focus check used the
  inherited driver's focus emulation; that emulation has now been removed and
  native focus verified between two real windows (see below).
- `npm ci` completed in this checkout, whose node_modules is a real directory.
- `dev-yaos-bench.tar.gz` and `soak-2-bench.tar.gz` downloaded and checked against
  GitHub's asset SHA256 digests. Only bench keys, builds, and pinned plugin cache
  restored from the device archive. Keys have mode 0600 and their directory 0700.
  Archived device profiles and vaults were not restored.
- Quit/relaunch replay and evidence restored under `~/yaos-bench/evidence/soak-2`.
- The deployed bench relay responds over HTTPS; no relay state was changed.
- The owner installed Xvfb and Openbox and confirmed the suspend request done.
  `bash e2e/obsidian/linux-display.sh` starts `yaos-display.service` with a private
  X display (:99), Xauthority cookie, and D-Bus session. Its environment is in
  `~/yaos-bench/run/display.env`. Linux must pass `--ozone-platform=x11`: without
  it the official app exits with code 1 before CDP starts on this KDE Wayland host.
- Both fix branches merged cleanly (`de58c870`, `7a130d4b`). AppleDouble files
  imported by the archived file-ops branch were removed and ignored (`a0790ef1`).
- The integrated production build and plugin smoke checks passed under Node 24.
  Typecheck, lint, dependency check, and no-real-time guard passed. The full client
  suite passed: 209 files, exit 0, 712.5 seconds at concurrency 1. Both sim suites
  run sequentially under `yaos-prefilter-20261105.service`.
  Logs and exact source commit are in `~/yaos-bench/results/prefilter-20261105`.
  `test:sim` has now passed all 62 units (1759.2 seconds); the E2EE suite is running
  its full 745 runs over one worker.
- Added a read-only IndexedDB failure artifact, wired into switch/dirty-switch and
  file-ops failures. Verified against real Obsidian: both actual databases captured,
  including 50 file and 50 metadata records. Dumps use mode 0600 and remain local.
- Matrix returns nonzero on violations and shuts down its devices in a finally
  block. New originals and default results live entirely under `~/yaos-bench`.
- Removed CDP focus emulation from the input driver. Real Obsidian QA alternated
  foreground windows A/B/A/B using `Page.bringToFront`; each time the foreground
  document reported focus and the other document reported no focus. This verifies
  native switching under Openbox; simultaneous typing is still to be exercised.
- Lifecycle traces now stream through a CDP binding to `trace-live-*.ndjson`,
  outside the renderer. Verified a real trace marker survives kill -9. Trace
  sessions are separated across restarts, and messages include save/push versions
  and pending changes. This addresses the empty restarted-device trace in rp1.
- The IndexedDB codec was also verified in real Obsidian with typed bytes, a Date,
  and undefined values. Harness QA results are in `~/yaos-bench/results/harness-qa.json`.
- Official Obsidian 1.15.0 downloaded and extracted for the later version matrix;
  SHA256 matches its GitHub release asset digest. Its first Xvfb launch aborted
  with `GPU process isn't usable`. Linux now explicitly uses `--disable-gpu` as
  well as X11. The software-rendered launch stayed responsive over CDP with app
  and installer 1.15.0 and all pinned plugins enabled; this is startup QA only.
  Both real-app runners accept `--asar` and record the requested, checked version.
  The mutation check will calibrate against the same software-rendering flags.
- Browser.close can end the CDP WebSocket without a close frame; its transport
  error after sending is expected. The quit helper now bounds connection failures
  before sending, and the caller still verifies the app exits. Actual quit and
  closed-port rejection checks passed on both versions with software rendering,
  with no new native crash. Results: `browser-close-<version>.json` in the results dir.

Detached queues are active, sequentially dependent on successful prerequisites:

- `yaos-prefilter-20261105`: current full pre-filter gate.
- `yaos-mutation-20261105`: waits for that gate, then checks the old binding bug
  with a 2M-character hub, three seeds, and explicit attach/gap evidence.
- `yaos-relaunch-20261105`: waits for a reliable mutation result, then builds the
  original file-ops branch and compares its rp1 replay with the integrated build.

Queue scripts are in `~/yaos-bench/tools`; each writes its log and terminal status
under `~/yaos-bench/results`. The baseline checkout is
`~/yaos-bench/worktrees/fileops-relaunch` at f6028f5c. Its node_modules is a symlink
to this checkout's real directory: **never npm ci/install through that symlink**.

Next, in order:

1. Finish the full pre-filter gate (`YAOS_TEST_JOBS=1`, `YAOS_SIM_JOBS=1`).
2. Prove this machine catches 9c4a0b55's corruption using a 2M-character hub.
3. Reproduce and root-cause the single-writer quit/relaunch conflict, capturing
   the actual base, disk, and replica texts at the merge. Fix it and retain a
   real-app regression before proceeding through HANDOFF.md sections 4.3–4.7.

No real-app pass or mutation-check result is claimed yet. The existing archive's
results remain historical evidence, not evidence for this machine or an integrated build.
