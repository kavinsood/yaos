# Real Obsidian bench

**Current manual runner:** [`run_finite_suite.sh`](../../run_finite_suite.sh).
Read [the finite plan](../../docs/FINITE-SUITE.md) for the 514 steps and usage.
The randomized soak is suspended indefinitely. The former systemd display
launcher has been deleted. Queue/supervisor/display commands below are historical
and must not be used. The runner starts its own isolated display and private bus.

Read [the charter](../../docs/REAL-APP-TESTING.md) and
[the Linux progress record](../../docs/handoff/linux-progress.md) first.
Use synthetic vaults and isolated profiles under `~/yaos-bench`. Never point
these commands at the owner's vault or profile. Run one experiment at a time,
at most three app instances, with Node 24 and `YAOS_TEST_JOBS=1 YAOS_SIM_JOBS=1`.
Check machine load before starting; queues wait for load below 7.5.

On this Linux bench, `yaos-display.service` supplies an isolated Xvfb/Openbox
session. Source `~/yaos-bench/run/display.env` before running an app experiment.
The installed versioned binaries are under `~/yaos-bench/apps/<version>/obsidian`.
`Page.bringToFront` uses native window-manager focus; do not enable CDP focus
emulation. Inputs go through raw CDP mouse/key events. The oracle reads Node fs.

## Permanent real-app regressions

The permanent combined command runs thirty-four cases across both public versions against the recorded
failure families: concurrent compressed drawing saves, existing-note conversion followed by concurrent drawing saves,
first-session process death, plugin unload/reload, native outside reloads, rapid native quit/relaunch, a worker error after a durable
prefix, a worker error before that prefix's frame commits, and native quit/relaunch after either worker-failure window.
It also covers dirty reload checkpoints, initial-save history, dirty reads after a queued native save,
explorer rows hidden by the Search pane, and root-pane commands after sidebar actions. Each validator
requires actual risky-window hits and an accepted failing control capture.
A successful experiment without those hits fails the gate.

```sh
source ~/yaos-bench/run/display.env
npm run test:obsidian-regressions -- \
  --build ~/yaos-bench/builds/BUILD \
  --relay https://yaos-relay2-obsidian-bench.kavinsood.workers.dev \
  --out ~/yaos-bench/results/REGRESSION-RUN \
  --negative-drawing ~/yaos-bench/results/native-prerequisites-20261105/drawing-offline-1145 \
  --negative-conversion ~/yaos-bench/results/drawing-conversion-negative-20261105-v2/1145 \
  --negative-reload ~/yaos-bench/results/reload-lineage-negative-20261105-v1/minimal3 \
  --negative-first-save ~/yaos-bench/results/initial-save-negative-20261106-v7 \
  --negative-save-read ~/yaos-bench/results/initial-save-concurrent-proof-20261106-v2 \
  --negative-explorer-panel ~/yaos-bench/results/save-read-fileops-matrix-20261106-v1/sqfm9-1145-mixed-2 \
  --negative-root-command ~/yaos-bench/results/explorer-panel-fileops-matrix-20261106-v1/sqfm10-1145-rename-3 \
  --negative-editor-focus ~/yaos-bench/results/root-command-fileops-matrix-20261106-v1/sqfm11-1145-edit-3 \
  --negative-external-merge ~/yaos-bench/results/editor-focus-fileops-matrix-20261106-v1/sqfm12-1145-extoverlap-3 \
  --negative-external-large ~/yaos-bench/results/external-merge-fileops-matrix-20261107-v1/sqfm13-1145-extoverlap-1 \
  --negative-quit ~/yaos-bench/results/rapid-quit-20261105/native-old-current \
  --negative-worker ~/yaos-bench/results/worker-ready-20261105/negative-durable \
  --negative-uncommitted ~/yaos-bench/results/worker-ready-20261105/negative-uncommitted \
  --negative-worker-quit ~/yaos-bench/results/worker-quit-confirmation-20261105-v2/negative \
  --negative-external ~/yaos-bench/results/isolated-controls-20261105/external \
  --negative-plugin ~/yaos-bench/results/plugin-ancestry-proof-20261105/negative \
  --negative-key ~/yaos-bench/results/first-session-basic-20261105-v3/fsb3-1145
```

Default versions are 1.14.5 and 1.15.0. `--versions` can select a subset. The
full quit timing matrix separately covers immediate human typing, immediate
zero-delay typing, 700 ms, 2 s and 5 s startup gaps. Re-prove the old-build
controls when changing the bench, oracle, input method or relevant traces.
Do not infer that a newly added runner or replay has passed: the progress record
names the product revision and the actual completed experiments.

The explorer regression is a driver correction. Native clicks select Search
before opening, renaming and moving files on both devices. It requires four
observed hidden-explorer windows, exact stopped models, and the preserved
old-driver failure. The driver selects the visible Files tab before locating
rows; pointer hit tests and every data-integrity check remain in place.

The root-command replay requires actual disabled split commands in a sidebar,
successful splits on both devices, a reading-mode window, and two empty-root
focus windows. Root tab/history/mode actions first select the intended central
pane through native input. Mode changes must actually occur before they count.
The validator rejects a replay that merely sends an ignored shortcut.

## Additional plugin matrix

The original generator pins the owner's three plugins and Minimal theme.
`--extra-plugins` adds comma-separated IDs to generated vaults, file-operation
experiments, switch matrices, or editing matrices:

```sh
node e2e/obsidian/gen-vault.mjs --seed 1 \
  --out ~/yaos-bench/originals/extra-plugin-check \
  --extra-plugins templater-obsidian,dataview,obsidian-excalidraw-plugin,obsidian-linter,omnisearch
```

Assets are checked against `plugin-matrix.lock.json` before installation. The
lock records release tags and actual manifest versions separately. Loading
plugins is setup only; their real input scenarios and oracle checks still have
to run. A generator check does not prove app behavior.

`exp-plugin-matrix.mjs --label RUN --build DIR --relay URL --out DIR` stages
individual-extra and all-extra native editing runs on both public versions,
records the actual loaded versions/commands, and measures native save timing
during continuous input and across a file switch. It then runs
`exp-plugin-workflows.mjs`: literal template expansion, deterministic linting,
a Dataview query and result link, and an Omnisearch selection followed by a
real edit. These commands use predetermined expected content and the ordinary
filesystem/editor oracle. Excalidraw editing is a separate required proof.
Check the progress record for completed results; these are runner capabilities,
not claims that all cases have passed.

## Results and unattended runs

Experiments save replay inputs, traces, independent disk results, screenshots,
and IndexedDB on failure. The first failure stops a matrix before a restoration
can erase evidence. Failing file-operation pairs remain available for inspection.
Stop every device with `node e2e/obsidian/bench.mjs down DEVICE` before stopping
their supervising service. Systemd killing GPU children before their parents
has caused misleading native GPU-unusable crashes on this bench.

Run long queues through `systemd-run --user` with an absolute immutable Bash
snapshot, an explicit working directory, and persistent log/status files.
Never edit a running Bash script. Successors must require the predecessor's
`exit 0`, then verify product source identity before starting. A queued or
intentionally interrupted run is not a pass. Back up completed evidence and
build/checksums to the private GitHub release; never leave the only copy in tmp.

The release gate remains the entire real-app suite plus 24 hours of mixed
random sessions across the plugin/version matrix with zero violations, followed
by the owner's week on a copy. Any actual integrity failure stops gate work
until root cause, correction, and a real-app regression prove it resolved.

After a passing run's evidence is backed up and every selected device is stopped,
`node e2e/obsidian/relay-cleanup.mjs --label RUN [--devices 3]` previews relay teardown.
Add `--apply` to delete that synthetic vault. It verifies every selected isolated device
path, matching relay/vault identities, stopped processes, and the exact
registered test label. `--labels` accepts a comma-separated batch. It refuses
other relays and verifies each deletion against the registry. Once deleted,
start a fresh run; its old profiles intentionally cannot reconnect.


`soak.mjs` prepares the long-running mixed profile across the owner setup,
each pinned extra plugin, and all extras together, on both public versions
and with both two and three devices. `exp-fileops.mjs --devices 3` pairs the
third isolated peer on the next CDP port and checks it after every action;
`--devices 2` is the default and preserves earlier two-device seeds. The
three-peer replay includes an actual offline writer, all-peer typing, and a
rename by the third peer.
A release run requires `--preflight` with the passing real-suite evidence and
exact build SHA256. It counts group execution time toward 24 hours, requires
all action families and confirmed risky windows. Before pruning, it checks raw
file SHA256 against the settled independent model again after shutdown, archives
the full vaults, profiles, XDG directories, device metadata and exact session
recovery key, and verifies GitHub's stored asset digests and sizes. It deletes only its own
stopped synthetic relay pair/triple. Any failure preserves the devices and invalidates
the clock. Run it under an immutable systemd queue. `--validation --case-limit 1`
is a short harness check and always reports `qualifies24h: false`. The long
runner has not yet completed an actual validation run or a release gate.


On Linux, preserve the ordinary GitHub session bus before sourcing the private
bench display, and pass it explicitly to the detached supervisor:

```sh
export YAOS_GITHUB_DBUS_ADDRESS="$DBUS_SESSION_BUS_ADDRESS"
source ~/yaos-bench/run/display.env
# Include --setenv=YAOS_GITHUB_DBUS_ADDRESS="$YAOS_GITHUB_DBUS_ADDRESS"
# in systemd-run, or export that saved value in the immutable queue snapshot.
```

The soak reads the existing GitHub credential on that bus once, holds it only in
supervisor memory, and supplies it only to GH subprocesses. Experiment/Obsidian
environments omit GitHub tokens and the saved GitHub bus variable. Native apps
continue on the private bench bus. Validation must actually exercise full
backup, digest verification, relay cleanup and pruning before a release clock
can be accepted; this runner's implementation alone is not proof.

The editor-focus replay requires a rendered wikilink under the former centre
click position on both devices. Native editor focus must retain the intended
note and place all typing there; both stopped vaults must match the model.
The negative control preserves the actual edit-seed failure and the native
pointer events proving that the old focus click followed the link.

The external-merge replay exercises a clean disk prefix beside a conflicting
terminal editor hunk, then continued input on both devices. The independent
LCS reference predicts permitted bytes before an outside overwrite; it never
imports the product merge or infers success from app output. Every new typed
character, the exact outside copy, convergence and both stopped models remain
required. `fileOperationCases` explicitly maps all sixty version/profile/seed
cases, preserving each retained case’s original source and verified backup.

The same eight-group merge regression also requires the 474K-character note’s
measured bounded-diff conflict: a line-distance lower bound above 2,000, no
unique anchors or shared end lines, the whole editor retained, the exact
outside copy, and continued native input. An in-budget overwrite still must
apply its independently predicted clean prefix.
