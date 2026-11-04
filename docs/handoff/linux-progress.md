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
  its shared libraries resolve. It has not yet been launched.
- `npm ci` completed in this checkout, whose node_modules is a real directory.
- `dev-yaos-bench.tar.gz` and `soak-2-bench.tar.gz` downloaded and checked against
  GitHub's asset SHA256 digests. Only bench keys, builds, and pinned plugin cache
  restored from the device archive. Keys have mode 0600 and their directory 0700.
  Archived device profiles and vaults were not restored.
- Quit/relaunch replay and evidence restored under `~/yaos-bench/evidence/soak-2`.
- The deployed bench relay responds over HTTPS; no relay state was changed.
- The user systemd manager is running. System sudo requires the owner; installation
  of `xorg-server-xvfb` and `openbox` was requested, along with disabling suspend.

Next, in order:

1. Start an isolated Xvfb display with its own D-Bus session and window manager.
2. Prove this machine catches 9c4a0b55's corruption using a 2M-character hub.
3. Integrate `conflicts-while-editing` and `file-ops-lifecycle` and run the full
   pre-filter gate sequentially (`YAOS_TEST_JOBS=1`, `YAOS_SIM_JOBS=1`).
4. Reproduce and root-cause the single-writer quit/relaunch conflict, capturing
   the actual base, disk, and replica texts at the merge. Fix it and retain a
   real-app regression before proceeding through HANDOFF.md sections 4.3–4.7.

No real-app pass or mutation-check result is claimed yet. The existing archive's
results remain historical evidence, not evidence for this machine or an integrated build.
