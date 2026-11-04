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
  all three pinned plugins plus YAOS enabled, and `document.hasFocus() === true`.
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
  suite, then both sim suites, run sequentially under `yaos-prefilter-20261105.service`.
  Logs and exact source commit are in `~/yaos-bench/results/prefilter-20261105`.
- Added a read-only IndexedDB failure artifact, wired into switch/dirty-switch and
  file-ops failures. Verified against real Obsidian: both actual databases captured,
  including 50 file and 50 metadata records. Dumps use mode 0600 and remain local.
- Matrix returns nonzero on violations and shuts down its devices in a finally
  block. New originals and default results live entirely under `~/yaos-bench`.

Next, in order:

1. Finish the full pre-filter gate (`YAOS_TEST_JOBS=1`, `YAOS_SIM_JOBS=1`).
2. Prove this machine catches 9c4a0b55's corruption using a 2M-character hub.
3. Reproduce and root-cause the single-writer quit/relaunch conflict, capturing
   the actual base, disk, and replica texts at the merge. Fix it and retain a
   real-app regression before proceeding through HANDOFF.md sections 4.3–4.7.

No real-app pass or mutation-check result is claimed yet. The existing archive's
results remain historical evidence, not evidence for this machine or an integrated build.
