# Linux real-app testing progress

**STOPPED by the owner, 2026-11-14.** Automatic recovery is revoked. All YAOS
services and bench processes were killed/stopped; persistent launchers disabled,
supervisor masked/deleted, and generated queue wrappers deleted. No test is
running or authorized to resume. Preserve raw evidence; failures exit nonzero
and wait for a human. Older running-status entries below are historical.

Runtime cleanup is recorded in `~/yaos-bench/run/operator-stop-20261114.json`.
Live owner desktop endpoints are excluded from bench cleanup.

**Current execution, 2026-11-13 02:29 IST onward:** the actual v34 randomized
release soak is running under `yaos-release-supervisor-20261111.service` using
explicit `soak-first-recovery` admission. It started at 20:59:55 UTC Nov 12.
The exact product remains `4fedc221…`. All 38 current permanent cases and the
current safety phase passed before admission. The original verified failure,
unchanged-product classification and focused native proof on both pinned apps
authenticate the earlier restart. Broader affected compatibility/recovery checks
and all matrices remain queued after the soak, before strict full qualification.
No failed-clock time is carried. Read the live summary under
`results/rename-binding-release-20261113-v34/soak/summary.json`; zero completed
session credit at startup does not mean the dispatched native actions are idle.

The owner requested more aggressive changes after auditing the repeated delays.
The controller now automatically checks actual generated scripts and predecessor
paths before launch and requires script/plan-bound strict verification receipts
for new recovery plans. Fast harness recovery uses focused native proof followed
by randomized restart; broader affected qualification is deferred. All fifteen
essential obligations remain explicit. Completed qualifying clocks are protected
against later operational churn when the exact product and harness remain the
same. Unknown/integrity failures, changed inputs and incomplete clocks are not
eligible for that retention. The paused controller was restarted and adopted the
same live soak unit/MainPID/InvocationID without interrupting native testing.

The preceding recovery corrected a parent-controller bug that mistook a failed,
parked mixed-validation child for active work for roughly ten hours. Structured
child failures are now checked before process liveness, the failed process tree
is quiesced before investigation, and the persistent sleep inhibitor is required
before launch and during execution. Fifteen control-plane tests pass. The actual
stalled controller detected the failure after reload and automatically preserved,
classified and resumed it. No product change or release credit is claimed.
Read the latest dated entries below and
`~/yaos-bench/results/release-supervisor-20261111-v17/state.json` for live state.

The historical campaign16 timeout remains unknown; its raw failure and full
private backup are retained. Both instrumented reproductions passed: 1,380 clicks
and 695 real load gaps. The owner's explicit resumption instruction supersedes
holding the new queue solely on that historical stall. New unclassified failures
still stop dependent tests for immediate autonomous preservation/investigation;
valid results survive selective retries. No owner action is pending. The actual
24-hour random clock follows complete qualification and has no credit yet.

Campaign 16's earlier qualification stopped on Nov 9 at a missing-result CDP
timeout in 1.15.0 h2m seed 11, gap 150. Its surviving cold state was privately
backed up before this work. The machine had rebooted; the original frozen
processes were gone. Do not describe that old queue as running. Read
[the replay guide](../REAL-APP-REPLAY.md) and the latest entries below. No owner
action is pending.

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
  `test:sim` passed all 62 units (1759.2 seconds). The full E2EE suite was deliberately
  stopped after 50/745 runs (363 seconds) to prioritize the real-app integrity
  investigation; **the E2EE gate is incomplete**, and must run on the final build.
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

Real-app progress:

- Mutation check succeeded: all three old-build runs physically corrupted files,
  including an emptied note and text copied to other paths. Across 106 loads,
  25 workspace-event load gaps produced 25 premature openDoc requests. Settings:
  old 9c4a0b55, 2M-character hub, start small, seeds 1–3, gap 150 ms, 40 clicks each,
  Obsidian 1.14.5, native focus, X11/software rendering. Artifacts and independent
  validation are in `~/yaos-bench/results/mutation-20261105`.
- I edited active Bash queue files in place, breaking their read offsets after
  the mutation experiments completed. The raw wrapper log records this error.
  The actual three result sets were independently validated by
  `e2e/obsidian/check-binding-mutation.mjs`, including their physical disk diffs.
  Active queues now run immutable copies under `~/yaos-bench/run/queue-snapshots`.
- Original rp1 replay: 0 violations on both f6028f5c and the integrated build.
  This does not close the bug: the inherited runner imposed three seconds of
  post-launch waits plus a settle between groups, missing the reported early-typing window.
- Those post-launch sleeps are removed; readiness is checked by state. Graceful
  quit now requires every delivered character, while kill -9 retains its explicit
  uncertain-prefix rule. Startup typing delays are recorded in `startup-typing.ndjson`.
- `yaos-rapid-quit-20261105` calibrates the old branch with six quit/relaunches
  in one group, at delays 0/700/2000/5000 ms. It checks after every step, settles
  at the end, and stops to inspect the first failure. Results are under
  `~/yaos-bench/results/rapid-quit-20261105`.

Queue scripts are in `~/yaos-bench/tools`; each writes its log and terminal status
under `~/yaos-bench/results`. The baseline checkout is
`~/yaos-bench/worktrees/fileops-relaunch` at f6028f5c. Its node_modules is a symlink
to this checkout's real directory: **never npm ci/install through that symlink**.

Next, in order:

1. Reproduce and root-cause the single-writer quit/relaunch conflict, capturing
   the actual base, disk, and replica texts at the merge. Fix it and retain a
   real-app regression before proceeding through HANDOFF.md sections 4.3–4.7.
2. Complete the full E2EE pre-filter gate on the final build.

The binding mutation check is proven on this machine. A real-app release pass
and a 24-hour clean run have not been achieved. The older archive's results remain
historical evidence, not proof for this machine or the integrated build.


### Rapid relaunch investigation (Linux, continued)

The owner confirmed there is **no insider access**; public versions remain 1.14.5 and 1.15.0.

The no-delay replay now reproduces the bug on both the old file-ops branch and
integrated build. Worker-side captures show a dirty editor loading a save newer
than T_synced, then typing before attachment. A second captured case has the
loaded save older than the recovered replica: merging the whole dirty editor as
an outside disk edit incorrectly conflicts with typing from the previous quit.
The worker now separates the loaded snapshot from live editor changes and maps
those live changes with the same ChangeSet order used by ViewClient. Actual
overlapping outside edits still preserve the full dirty editor in a conflict copy.
The pure ChangeSet/Text primitives are bundled for this one worker helper;
Obsidian's CodeMirror imports on main remain external.

This change is **not yet a complete fix**: the six-relaunch real-app regression
still stops at the fifth restart with a conflict copy containing all typing, while
the original file reverts to an earlier prefix. Unit cases pass (11), dependency
checks pass, and the production worker smoke check passes; these are prefilters.
The later real-app failure remains the immediate stop-the-world investigation.
Evidence: `~/yaos-bench/results/rapid-quit-20261105/{capture,combined-before,fix-capture,rebase}`.
The replay typed within 91–215 ms of readiness on four relaunches in the latest run.
All bench apps are stopped after saving artifacts. Unrelated workloads raised
machine load above the bench target; additional heavy checks wait for it to fall.


The regression is retained as `npm run test:obsidian-relaunch -- --label NAME
--build DIR --relay URL --out DIR` (plus `--asar` / `--port` as needed). It remains
red until a corrected real-app run proves otherwise. The debug build completed
six relaunches at lower load with no violations, typing 46–63 ms after readiness.
That does not explain the earlier failing run.

A faster follow-up exposed a harness defect: `Browser.close` reads the dirty
editor for a save but can terminate Electron before any note write occurs. It is
not evidence of normal user-quit durability. The scenario now clicks Obsidian's
actual titlebar Close window button and verifies the process exits. CDP calls
also reject when their transport closes rather than hanging for 180 seconds.
Typing delays apply between characters only; there is no synthetic post-typing
pause. The fast Browser.close failure remains archived with its original checks.
The next experiment runs the old build through the actual user close path before
trusting a pass from the new build. These experiments remain first priority.


The actual Close window replay fails on the old build too (`physical-old`):
T_synced is the original 192 UTF-16 units, the persisted replica is 206 (a
prefix of the previous burst), the loaded save is 211, and the dirty editor is
216. The trace proves the final five pushes, version-19 save mark, actual
211-unit disk write, and modify event were delivered before exit. The worker's
last frame was not committed before its renderer was destroyed.

A per-view asynchronous save wrapper was tried and removed: the real close
trace showed its worker request starting, but Electron exited before it answered.
Its patch/build/failure artifacts are retained (`physical-barrier`). Obsidian's
public `Workspace.on("quit", tasks)` API is the awaited cleanup mechanism;
`Plugin.onunload` explicitly is not awaited. The current candidate registers a
quit task, saves the views, flushes host changes, commits worker frames, verifies
saved disk text through BoundDisk, drains the scoped reconcile pass without its
debounce, then stops the controller. A real-app replay is queued under
`yaos-physical-quit-task`, waiting for load <7.5. It is not yet a proven fix.
Focused tests and worker smoke checks pass. Full typecheck was interrupted when
unrelated browser workloads drove load above 17; it must be rerun.


Quit-task timing is still under investigation. `physical-quit-task` failed at
restart 6 under load; `quit-task-capture` and `quit-phase` passed at lower load,
but their checkpoints did not finish before exit, so neither is accepted as a
fix. The new `check-relaunch.mjs` validator requires six completed checkpoint
responses as well as zero oracle violations and early-typing coverage. A settled
window diagnostic completes its task in ~35 ms; startup quit phase logs reach
`start` but stall in the worker flush. See `quit-probe*.ndjson` for the actual
beforeunload events and task completion probe.

The current candidate quiesces background jobs and disconnects network work
before committing frames, then records only disk-verified saved text directly in
T_synced (no final projection pass). Controller quit and stop are serialized.
Checkpoint units cover a complete save, an older save without a newer sync point,
a failed frame, and an unmerged outside write. Focused lifecycle/controller tests,
dependency checks, and the previous build smoke pass; full gates remain pending.
One quiesce replay ended with an empty restored workspace (harness error), not a
release pass. Relaunch now additionally waits for every process of its profile to
exit before starting the next instance. Response tracing no longer reads an editor
that may already be destroyed. `yaos-quiesce-phase` waits for load <7.5 before the
next instrumented real-app run. All these experiments remain stop-the-world work
on the same data-integrity failure; no release gate is claimed.


The quit deadline is now reproduced directly. The real desktop window's native
close handler schedules `destroy()` after 3,000 ms unless its native close event
was prevented. A diagnostic five-second quit task was killed after 3,041 ms,
without its completion marker (`quit-deadline-probe.ndjson`). Preventing the native
close event let the same task finish, followed by the ordinary second close at
5,061 ms (`native-quit-guard-probe.ndjson`). These are timing diagnostics, not a
pass of the data oracle.

The candidate now has DesktopQuitGuard: it prevents the native close deadline
until YAOS's awaited checkpoint finishes, and holds repeated renderer unloads
while that close is pending. A reload without native close keeps its original
behavior. The guard removes both listeners on plugin unload. Unit cases follow
the recorded close sequence. The integrated host/worker quit prefilter also passes
with its dirty editor and recovery base persisted. The production build and
six-relaunch real-app regression are queued under `yaos-native-guard`, with load
checks before both build and launch. The data-integrity bug is still not closed.


The guarded human-speed replay passes: six restarts, five early typing bursts,
six completed worker checkpoints, zero oracle violations. The old f6028f5c build
was rerun with the current harness, including actual titlebar close and full
process-exit verification; it still fails at restart 2 with a conflict copy and
wrong editor/disk text (`native-old-current`).

The zero-delay replay then found a further startup ordering bug. Captures in
`fast-native-capture` show disk text with the newest burst, but zero attached views,
no candidates, and an older worker replica. Quit was checkpointing before the
upload/attach and its buffered typing were acknowledged. BindingManager now has
an event-driven settle barrier for opening/attaching views, reloads, and local
client acknowledgements. Quit saves first, waits for that barrier, saves any
rebased result, waits again, and only then quiesces/checkpoints/stops the worker.
Its pending-attachment and fatal-stop unit cases pass. The new production replay
(`native-settle`) passes all six no-delay restarts, five early bursts, six completed
checkpoints, and zero violations. The fast replay is retained in the repo and has
its own npm target. Public-version/timing matrix and full final gates follow;
the release suite and 24-hour gate are still incomplete.

### Final quit/relaunch confirmation

The final production source `140f02ae` passed ten replay cases on the deployed
bench relay: Obsidian 1.14.5 and 1.15.0 each at immediate human typing, immediate
zero-delay typing, and startup delays of 700, 2,000, and 5,000 ms. Each case ran
six actual titlebar closes and relaunches, waited for the entire profile process
tree to exit, and checked disk/editor contents with the independent oracle.
Total: **60 restarts, 60 completed worker checkpoints, zero oracle violations**.
Each immediate case exercised five typing bursts within 700 ms of readiness;
the delayed cases used their declared delay plus a 700 ms readiness window.
The fresh old-build negative control still fails at restart 2.

Results and per-case validator output are in
`~/yaos-bench/results/quit-version-matrix-20261105`; the exact plugin snapshot is
`~/yaos-bench/builds/quit-verified`, with its hash in the results. Full client
typechecking, lint, dependency checks, clock guard, production build, and worker
smoke passed before these runs. The complete client, engine sim, and suite-1 sim
checks are queued sequentially under `yaos-integrated-gate`, with output in
`~/yaos-bench/results/integrated-gate-20261105`.

The owner confirmed no insider access. Both public versions remain in the
matrix; insider testing is unavailable. The release suite, local safety store,
broader combined-build checks, and 24-hour gate are still incomplete.

The first full client run caught the older engine hygiene test rejecting
`@codemirror/state` in `engine/body/rebaseSnapshot.ts`. The dependency guard already
allowed that single DOM-free helper. The static test now applies the same narrow
rule; no other engine file may import it, and `@codemirror/view` remains forbidden.
Focused boundary tests pass. The original run was stopped after this failure;
the complete checks restarted in `integrated-gate-20261105-v2` under
`yaos-integrated-gate-v2`. Interruption status handling in the new queue snapshots
explicitly exits nonzero on TERM/INT so cancellation cannot admit a dependent run.

Dependent queues are `yaos-combined-switch-v2` (120 switch runs and 12 dirty-switch
runs) and `yaos-combined-edit` (48 editing runs, including big at 16 seeds and
folder/pauses at six each). They wait for predecessor success and check source
identity before starting. Both matrices stop on the first failure and check load
between runs. The editing runner now serializes native focus plus each input
operation across the two writers, verifies `document.hasFocus()` rather than
emulating focus, counts handovers, uses actual wheel input for the big-note
scroll, and includes IndexedDB in failure artifacts. These harness changes still
await their real-app confirmation.

The second full client run found two functional regressions in the bind-time
startup rebase: the stray-doc test appended X's unsaved text to Z, and the engine
crash test duplicated a prefix already accepted by the replica. Both dependent
app queues were stopped before starting. Captured exact base/editor/replica
snapshots are in `results/bind-recovery-audit-20261105`.

The correction distinguishes uploaded ancestry from a startup loaded save.
Uploaded ancestry keeps the full-editor three-way merge, so a carried foreign
base cannot authorize appending its pending edits to another note. Surviving
editors also retain their confirmed replica ancestry across a manager/engine
restart (weak keys, same doc ID and loaded path only), so an older disk save does
not replay an accepted prefix. Focused checks and new regression cases are being
run. The earlier 60-restart proof remains evidence for `140f02ae`; the updated
production build must repeat that confirmation before proceeding.

The four affected files' focused tests pass (14.3 s), including the new exact
stray-base and confirmed-prefix cases. Product source is `f9fd0d5d`, snapshot
`~/yaos-bench/builds/bind-recovery-verified`. Its light checks/build passed and its
ten quit cases are running under `yaos-bind-recovery-gate`, results in
`bind-recovery-gate-20261105`.

Native worker recovery needs its own real proof; whole-app quit alone cannot
prove that path. `test:obsidian-worker-recovery` injects an uncaught task error
over raw CDP into the actual named `yaos-engine` worker, observes the production
fatal stop, types more through real input, and replaces the engine through the
real command palette. It invokes no YAOS method to cause the fault/restart.
Snapshots record saved, confirmed, durable, dirty editor, and pending state.
The validator requires an old-build oracle failure, six detected native failures
and replacements on the candidate, and at least four faults with a durable
confirmed prefix strictly between saved and dirty editor text. This new harness
is not proven until it actually runs.

Current detached sequence (one experiment at a time):
- `yaos-bind-recovery-gate`: finish ten public-version quit cases.
- `yaos-worker-recovery-first`: verify their ten validator outputs, record
  `quit-matrix-status`, stop the just-started client prefilter, then run the
  worker-fault negative control on `quit-verified` (old product `140f02ae`) and
  candidates on both public versions. Results: `worker-recovery-20261105`.
- `yaos-recovered-integrated-gate`: after that proof succeeds, rerun light checks
  and the complete client, sim, and suite-1 sim checks sequentially. Results:
  `recovered-integrated-gate-20261105`.
- `yaos-combined-switch-v4`, then `yaos-combined-edit-v3`: only after predecessor
  success, use `bind-recovery-verified` for the previously described matrices.

All queue scripts are immutable snapshots under `~/yaos-bench/run/queue-snapshots`.
The stop between quit and worker proof is deliberate; the interrupted service's
overall exit must not be mistaken for the quit-only result or a completed full
prefilter gate. Earlier integrated failures/captures and queue snapshots are
backed up in the private draft release as `linux-recovery-audit-20261105.tar`.

The corrected product `f9fd0d5d` has now repeated the complete quit matrix:
**10 cases, 60 actual restarts, 60 completed checkpoints, zero violations**.
`bind-recovery-gate-20261105/confirmation.json` aggregates the per-case validators;
`quit-matrix-status` is `exit 0`. The overall service was deliberately stopped
at the beginning of the client prefilter to prioritize the new native-worker
proof; its overall status is consequently `exit 130`, not a complete full gate.

The first native-worker control hit the intended race exactly (durable prefix
between the old save and dirty editor, pending=true) and the actual production
fatal-stop handler fired. Its restart observation then failed CDP serialization:
assigning the observed runtime returned the whole runtime object. The expression
now returns a boolean. That attempt is a **harness failure**, never accepted as
the negative control. Its results remain in `worker-recovery-20261105`.
Systemd's termination of the leftover bench processes also killed their software
GPU children before their parents, causing two GPU-unusable core dumps. Failed
app queues now record failure and stay idle for inspection; stop their devices
with `bench down` before stopping the service.

Replacement sequence: `yaos-worker-recovery-v2` →
`yaos-recovered-integrated-gate-v2` → `yaos-combined-switch-v5` →
`yaos-combined-edit-v4`. The first two results use directories suffixed `-v2`;
the switch/edit result directories retain their earlier names. Only the first
queue runs apps; all successors wait for success. No release gate is claimed.

The native-worker correction passed both public versions: six actual worker
errors and command-palette replacements per version, all twelve faults hitting
the durable-prefix race, zero oracle violations. The fresh old-build control
created a false conflict at the first fault. Results:
`worker-recovery-20261105-v2`, per-version validators included.

An earlier window was then tested (20 ms after typing instead of 250 ms).
`worker-uncommitted-20261105` reproduces another false conflict on `f9fd0d5d`:
the confirmed replica has the prefix, but its durable version is still the old
save. The worker dies before its 100 ms frame commit. All successor queues were
stopped again. The failed app pair was inspected and stopped with `bench down`
before stopping its service; its failure artifacts are intact.

The current candidate journals the actual opaque CRDT update bytes alongside
each confirmed body event on main until a durable acknowledgement. On worker
replacement it replays and commits those updates before merging the editor,
retaining original CRDT IDs rather than guessing from text prefixes. A cold
`bound` state also carries a recovery snapshot if it is not known durable.
Main still has no CRDT library, text diff, hash, or whole-file decode on this
path. Protocol version is 5, with transferred recovery fields; copies preserve
the original journal if the next worker dies during attachment. Total host
journal bytes have a safety limit, with a terminal stop retaining the last
applied state. This is a worker-crash journal, **not** the still-required local
pre-overwrite undo store.

Focused tests pass, including a confirmed/uncommitted native-trace regression,
CRDT deletions, recovery-byte retention/pruning, transfer ownership, the byte
limit, and the keystroke counter guard. Full typecheck, lint, dependency and
clock guards, and production/worker smoke have passed for the candidate. The
real pre-commit replay remains red until this new build proves otherwise;
broader matrices and the 24-hour gate remain stopped. The replay is permanent
as `test:obsidian-worker-uncommitted` and its validator requires actual
non-durable-prefix hits, not merely a green exit.

The first journal candidate (`824fe22d`) still failed the actual 20 ms replay.
`journal-capture-20261105` proves the remaining ordering error: main retained
and resent the 28-byte CRDT update; the worker restored the confirmed prefix,
then a disk reconcile job ran **inside the await for that recovery commit**.
It merged base=original, disk=full editor, replica=confirmed prefix, bound=true,
savedByEditor=false, and created a false conflict copy. Attachment then did a
clean disk-only merge. The journal itself did not lose the prefix. Console
captures show both merge inputs/results; the host disk-request trace identifies
the copy as the byte-based reconcile path. Debug instrumentation exists only in
the capture worktree/build, with a patch against `824fe22d` in the results.

The current correction adds an explicit `bodyReady` handoff (protocol 6).
Disk content jobs defer until every opened view has applied attachment and
received acknowledgement of its initial buffered typing. Main registers those
bindings before its first listing, including after an early visibility event.
Ready/close reschedules the deferred doc, without polling. Guard checks before
merge/CAS also cover attachment starting while disk I/O is in progress.
Six focused files pass (16.6 s), including the captured disk merge race and
readiness only after buffered typing is acknowledged. Full typecheck, lint,
dependency/clock guards, and production/worker smoke pass. The clean build must
now repeat the real uncommitted-prefix replay; no release claim is made.

The clean readiness candidate is `9186ebd9`, snapshot `builds/worker-ready`.
The permanent uncommitted-prefix validator now also requires retained opaque
recovery bytes in at least four actual risky faults; a green result without
exercising the journal is insufficient (`1b27cf6f`). Fresh negative controls use
`824fe22d` for the uncommitted window and `140f02ae` for the durable window.

The current detached, sequential chain is:

- `yaos-worker-ready`: both crash windows × both public versions, six native
  faults each, with fresh negative controls; results `worker-ready-20261105`.
- `yaos-worker-ready-quit`: repeat all ten quit/relaunch timing cases (60
  restarts) on the same product; results `worker-ready-quit-20261105`.
- `yaos-worker-ready-integrated`: light checks and full client/sim/suite-1
  prefilters, one process at a time; results `worker-ready-integrated-20261105`.
- `yaos-combined-switch-ready`: 132 switch/dirty cases; results
  `combined-switch-ready-20261105`.
- `yaos-combined-edit-ready`: 48 editing scenarios/seeds with native focus
  handover checks; results `combined-edit-ready-20261105`.
- `yaos-combined-fileops-ready`: ten profiles × three seeds × both public
  versions, 30 action groups each; results `combined-fileops-ready-20261105`.

Each successor waits for the prior status to be `exit 0` and checks the source
identity before starting. These are queued work, **not completed proof**.
Failing file-operation/quit/worker pairs remain idle for inspection; use bench
`down` for their devices before stopping the service. The older units marked
failed are intentionally interrupted or superseded runs, not new failures.

Static durable/uncommitted-worker evidence, the journal failure capture and
its debug patch, the clean readiness build, and queue snapshots are backed up
in the private draft release as `linux-worker-recovery-20261105.tar` with SHA256.
No owner profile or vault was used. The owner confirmed no insider access;
public versions 1.14.5 and 1.15.0 remain the available version matrix.

Readiness proof completed successfully: `worker-ready-20261105/status` is
`exit 0`. All four cases passed their independent validator: **24 native worker
failures, 24 replacements, 24 intended risky-window hits, zero violations**.
Both fresh older-build negative controls produced real false conflict copies.
`confirmation.json` aggregates these results. The complete proof and immutable
queues (including the file-operation successor) are uploaded to the private
draft release as `linux-worker-readiness-proof-20261105.tar` plus SHA256.
The quit/relaunch successor is now running on this same candidate. This proves
the two worker-recovery windows only; the full release gate remains incomplete.

The readiness candidate has now also completed the full quit/relaunch matrix:
`worker-ready-quit-20261105/status` is `exit 0`, and its aggregate confirms
**10 timing cases, 60 restarts, 60 completed checkpoints, zero violations**.
This repeats the rapid-quit proof on product `9186ebd9`, after the worker
readiness change. The full integrated prefilters are running next.
The proof is backed up privately as `linux-readiness-quit-proof-20261105.tar`.

Before the broad switch/edit/file-operation matrices started, they were
intentionally held (result directories contain `held-for-local-recovery`).
The required local pre-overwrite journal is now prepared in the separate
`pre-overwrite-safety` worktree/branch, product `ed6381fc` with real-app harness
`ca948e18`. It has six filesystem prefilters, typecheck/lint/dependency/clock
checks, and production bundle smoke; **no real-app proof yet**. Its design and
limits are in that branch's `docs/client-remake/local-undo.md`.
`yaos-local-undo-proof` waits for the baseline full gate before its negative
missing-journal control and both public-version positive runs. It tests native
and engine preimages, recovery after a killed process through real UI, and a
denied backup write that must block the overwrite. Broader final-product
matrices resume after this required safety work is proven/integrated.

Baseline full client prefilter is now complete: **211 files, exit 0, 653.9 s**,
one file process at a time (`worker-ready-integrated-20261105/client.log` and
`client-status`). Product source remains `9186ebd9`; slow sim and suite-1 are
still pending/running, so this is not a complete integrated gate yet.

Further staged harness work on `real-obsidian` (not real-app proof):

- `test:obsidian-regressions` runs the quit/durable-worker/uncommitted-worker
  replays across both public versions and requires their coverage validators
  and real failing control captures. This combined command still needs its
  first actual execution, although its component experiments passed above.
- `plugin-matrix.lock.json` pins Templater, Dataview, Excalidraw, Linter and
  Omnisearch assets from the official community registry/release repositories.
  The generator and matrices accept `--extra-plugins` (comma-separated IDs).
  Generated setup with all five passed byte/hash/manifest checks. No app was
  launched for that check. Dataview's release tag is 0.5.70 while its bundled
  manifest says 0.5.68; both are recorded instead of asserting they agree.
- `replays/open-peer-folder-big.json` stages note and folder-note renames while
  open on the peer, followed by rename/move/delete of the 474,676-unit note.
  Its original paths are checked against generator seed 1. It has not run yet.

The isolated overwrite-recovery branch is now `67cc796e`; its seventh
filesystem test covers long Unicode recovery filenames. Focused tests,
typecheck/lint and production/worker bundle smoke pass. The waiting real proof
still uses `builds/local-undo`, updated before any of its app runs began.

Bench teardown is now available as `e2e/obsidian/relay-cleanup.mjs`. After a
successful dry run and verification that all three relevant proof archives
exist in the private release, **30 completed Linux proof vaults** (all `qv-`,
`brg-`, and `wq-` cases) were deleted from the dedicated bench relay. Their
local profiles/captures and private backups remain. Do not reuse those profiles
against the server; make fresh pairs. The script validates both device/profile
paths, matching vault identities, stopped processes and exact registered run
names, then verifies absence after deletion. Before/after inventories prove
every unselected vault remained registered (172 entries became 142). The
inventories and dry-run/deletion records are private files under
`~/yaos-bench/evidence`. No other relay or vault was changed.

The costliest committed slow sim plan passed (363.6 s); the remaining 62-unit
slow suite is still running sequentially. No full sim or release gate pass is
claimed yet. `yaos-local-undo-proof` still waits for the full baseline gate.
Its worktree HEAD is `c56a6a2a`, product tree from `67cc796e`, incorporating
staged harness/startup verification without changing that compiled product.

The required native pre-overwrite store passed both public versions on
`55df9830`: **8 exact preimages, 2 UI recoveries after process crashes, 2 denied
backup writes that blocked the overwrite, zero violations**. The fresh older
build completed the same edits but failed the missing-preimage assertion.
`local-undo-proof-20261105-v2/confirmation.json` aggregates the results; the
private release holds `linux-native-undo-proof-20261105.tar` and checksum.
The feature was integrated into `real-obsidian` as `2720dfc0`.

Baseline prefilters completed: 211 client files passed (653.9 s), and **all 62
slow sim units passed** (1812.8 s). The encrypted suite has 745 runs; after its
reported 50-run milestone it was frozen using systemd's cgroup freezer, with
exact process state retained, to prioritize real-app proof. Its status file
still says `test:sim-suite1`; check `FreezerState`, not just ActiveState.
`suite1-freeze.json` records the interruption. The full gate is NOT complete.
The old waiting safety/post-safety units were intentionally superseded before
starting; the actual safety proof used the `-v2` directory/unit.

`post-safety-coverage-20261105-v2` completed the original six-case regression
gate on the undo build (both versions, all timing coverage validated), then
found a new actual integrity failure in `sc-1145-worker-quit-durable`: crash the
native worker, type while stopped, quit normally without the engine restart
command, relaunch. A false conflict copy appeared after the first restart.
The harness error is null. The capture has saved=192, durable replica=202,
editor=205 with a pending edit; after-fault typing and early relaunch typing
are preserved in a 218-unit copy while the original/editor fall behind. This
stopped all further coverage. Full IndexedDB/traces/screenshots/disk artifacts
are preserved and backed up as `linux-worker-quit-failure-20261105.tar`.
The failed pair was stopped through bench down before stopping its service.

Root: native quit saved the editor after the worker fatal, but HostRuntime
skipped its CRDT checkpoint because the engine was stopped. Next boot merged
the saved tail against the older durable replica/base. Correction `06f124f4`
recovers one fresh runtime on explicit quit when the failed carrier left
confirmed ancestry for a still-loaded view, then uses the ordinary awaited quit
checkpoint. Initial carrier failures with no editor ancestry do not restart.
The failed carrier itself remains terminal. Recorded-trace controller/binding
prefilters, full typecheck/lint/dependency/clock checks and production/worker
smoke pass; the real case remains unproven until the current run completes.

Current app queue: **yaos-worker-quit-confirmation**, immutable
`worker-quit-confirmation-20261105.sh`, results `worker-quit-confirmation-20261105`.
It freshly reproduced the old `55df9830` failure, and now runs the expanded
**ten-case** permanent gate on `builds/worker-quit-fixed` (product `06f124f4`).
Both worker windows followed by native quit are part of that gate. Only after
success will the open-peer/folder/large-note and exact external-branch replays
run on both versions. `yaos-resume-suite1-after-worker-quit-fix` will thaw the
old encrypted sweep only after this entire queue succeeds AND no bench apps
remain. On another actual failure, keep it frozen and resolve the integrity
failure first. No release clock has started.

The first `worker-quit-confirmation-20261105` attempt passed the durable-prefix
case (six genuine faults/quit-relaunches, zero violations). The uncommitted case
also completed six cycles with zero oracle violations, but its validator
correctly rejected it: only one fault occurred after binding. Four restarts
were faulted before the surviving editor had bound at all. This is insufficient
coverage, **not** a new integrity failure. The fixture now waits read-only for
the active editor to bind before typing its next prefix (`8e30f323`), keeping
its 20 ms crash window and requiring at least four actual hits. The rapid-start
quit case retains its original early typing. That first candidate attempt,
checks and build are backed up as `linux-worker-quit-first-confirmation-20261105.tar`.

The replacement `worker-quit-confirmation-20261105-v2` completed the full
expanded permanent gate on `06f124f4`: **10 cases across both public versions,
48 native worker failures, 24 worker replacements, 36 native quit/relaunches,
48 risky-window hits, zero violations**. The fresh old-build control still
created the false conflict. `fast-regressions/confirmation.json` aggregates
validated rows. The worker-fatal→native-quit integrity failure is now proven
resolved for both durable and uncommitted windows on both public versions.

The following targeted open-peer case passed a note rename and peer typing,
then hit a harness failure on the folder note's explorer row. The screenshot
and active leaf show that the folder note DID open; folder-notes consumes the
ordinary click before the document-level recorder sees it. `6150c746` observes
the actual window-level pointer-down/up and click targets, rejecting press or
release on a different row. A real retry on the preserved pair recorded both
pointer targets and the opened folder note correctly with zero misses.
The failed pair was stopped through bench down before stopping its queue.

Current actual queue: `yaos-targeted-coverage`, results
`targeted-coverage-20261105`, runs open-peer/folder/large-note and exact external
branch cases on both public versions using the same `worker-quit-fixed` build.
The real folder rename is now in progress. `yaos-resume-suite1-after-targeted`
will thaw the exact frozen encrypted-sim state after the entire targeted queue
passes and both apps are down. Old resume units failed conservatively and never
thawed it. The broad matrices remain held; the 24-hour clock has not started.

Staged, unproven additions: `soak.mjs` (with a seeded all-family `soak` profile,
private per-case backup before pruning, source/build guards, own-vault teardown,
24 actual random hours and risk coverage, and no release qualification in
validation mode); `replays/plugin-dirty.json` (real disable, type while disabled,
re-enable, with a measured unsaved durable-prefix window). Do not count staged
code as actual coverage. The plugin replay still needs an actual run, and
`typeText`'s await-bound ordering should be checked for reading-mode use before
that scenario is generalized. A static identity/write map is in
`docs/client-remake/identity-write-audit.md`; combined stress proof is pending.

The complete ten-case native worker/quit gate and the stopped first targeted
run are now backed up as `linux-worker-quit-complete-20261105.tar` plus checksum
on the private progress release. The first targeted open-peer/folder/big case
passed all nine groups on 1.14.5. Its following outside-edit case stopped at the
first deliberate overlap: the copy held the editor prefix plus the outside
suffix, while the independently modeled outside append had read older bytes.
The old action used a separate read then O_APPEND; a native save in between
can change the branch that the append actually modifies. This is a harness
race, pending fresh real-app confirmation, not permission to accept arbitrary
copy bytes. `4e667bb3` writes exactly the predetermined outside branch and
records full before/desired/editor bytes in `external-writes.ndjson`. It also
rechecks exact expected copies after a partial native creation sample, while
rejecting persistent truncation, unrelated/unsolicited and duplicate copies.
Seven oracle checks pass with virtual timers; `9c031dff` covers confirmation.
Failure captures now include the complete expected-copy branches.

Fresh queue `yaos-targeted-coverage-v2`, immutable snapshot
`targeted-coverage-20261105-v2.sh`, results with that same basename, uses product
`06f124f4` and fresh `tc2-*` pairs. Both versions must pass all four targeted
cases. `yaos-plugin-dirty-proof` follows only after its `exit 0`: six native
plugin unload/type/reload cycles per version, with at least four measured
unsaved durable-prefix windows required by `check-plugin-cycle.mjs`. Neither
queued work nor an insufficient-window run is proof. After BOTH queues pass
and every bench app is down, `yaos-resume-suite1-after-plugin` thaws the exact
frozen encrypted sweep. Earlier target-only resumers were stopped before they
could resume it. One actual experiment remains the rule. The 24-hour release
clock has not started. No insider account exists; the owner answered once.

**Actual new integrity failure, found by the fresh exact-write run:**
`tc2-1145-external-contract` still copied 1,746 units when the recorded original
outside branch was exactly 1,734. `external-writes.ndjson` and
`expected-copies.json` now prove the input, so the append race is NOT the cause
of this reproduction. The earlier harness-only interpretation was premature.
All successors were stopped, encrypted sims remain frozen, and no release clock
has started. This is being resolved before any broad-matrix work.

The native trace pinpoints the boundary: TextFileView.loadFileInternal reads D,
sets lastSavedData = D, then its built-in plaintext merge combines old base,
dirty editor and D BEFORE setViewData(false). That method receives C + outside
suffix; YAOS then conflicts/copies that already changed branch. The recorded
native method is in the stopped v2 result's `native-view-methods.json`.
`aca22dfc` calls the original native load routine with an invocation-local
receiver: only the native isPlaintext premerge check is false while this loaded
file's YAOS reload handler owns the view. Field writes still reach the original
view and methods execute on that actual view; no temporary flag leaks to other
reads, saves or plugins. The worker performs the single documented merge with
original D. Clearing loads and unbound/changed-file behavior keep native flow.
Two recorded-flow tests cover the negative, exact D, ordinary reads and an
unbind during the await. Three focused host files, typecheck, lint, dependencies,
clock guard and production build/worker smoke pass. Those are prefilters only.

Current real proof: `yaos-external-raw-proof`, immutable snapshot
`external-raw-proof-20261105.sh`, results with that basename, product
`aca22dfc` in `builds/external-raw`; it requires four non-overlapping and eight
measured overlapping external edits/exact copies on EACH public version.
The failing exact-write capture/build/queue are backed up in the private release
as `linux-external-premerge-failure-20261105.tar` and checksum.
The permanent regression gate now includes this external replay and requires
`--negative-external` pointing at the v2 exact-write failure. The plugin-cycle
proof remains unrun, and must use the latest proven product when resumed.

The first candidate proof passed its first exact outside overlap, then stopped
on the next typing action because the oracle had placed the most recent lineage
entry on D. Subsequent typing actually extends retained C. The real trace's
bodyPush and read-only editor show exactly C + the next token, and the copy was
exactly original D. `9514b9aa` adds the retained C checkpoint after the temporary
D version; seven oracle checks still reject loss, truncation, unrelated and
duplicate copies. This was oracle bookkeeping, not a new product failure.

Replacement actual proof `yaos-external-raw-proof-v2`, results
`external-raw-proof-20261105-v2`, has **passed 1.14.5: four non-overlapping
outside edits, eight actual dirty/confirmed/older-disk overlap windows, eight
exact copies, zero violations**. The negative exact-write capture is accepted
by `check-external.mjs`. 1.15.0 is running; no two-version completion claim yet.
The installed 1.15.0 asar's native TextFileView method also has the same
isPlaintext premerge boundary (`evidence/native-load-1.15.0.txt`).

Ordered successors are installed, each requiring predecessor exit 0 and exact
product-source checks before doing work:
- `yaos-post-external-coverage-v2`: expanded twelve-case permanent native gate,
  then open-peer/folder/large-note and dirty plugin cycles on both versions;
- `yaos-resume-suite1-after-external-v2`: thaw the original encrypted process
  only when that native queue passes and no bench apps remain;
- `yaos-latest-host-prefilters`: after native proof AND the encrypted sweep pass,
  run current host/client prefilters. It verifies unchanged core/engine/protocol/
  sim trees against the older full-engine prefilter source, and records both
  revisions instead of claiming those old runs used the new host;
- `yaos-combined-switch-latest`: 132 switch/dirty rows per public version;
- `yaos-combined-edit-latest`: 48 editing rows per public version;
- `yaos-combined-fileops-latest`: ten profiles x three seeds x both versions.

Snapshots are immutable `*-20261105[-v2].sh` under `run/queue-snapshots`.
These broad matrices are **waiting, not passes**. The active product is
`aca22dfc`, `builds/external-raw`. Any failure blocks its successors. No 24-hour
qualification, extra-plugin actual coverage, or owner-week readiness is claimed.

**Two-version native outside-reload proof is green:**
`external-raw-proof-20261105-v2/confirmation.json` validates both real versions
against the exact-write failing control: eight non-overlapping edits, sixteen
actual overlap windows, sixteen exact copies, zero violations. The full
capture, candidate build and immutable queue are uploaded privately as
`linux-external-raw-proof-20261105.tar` plus checksum. The native premerge
integrity failure is proven resolved on product `aca22dfc` for these scenarios.
The twelve-case permanent regression gate is now actually running under
`yaos-post-external-coverage-v2`; later native/plugin and broad queues still wait.

A new standalone `exp-tab-close.mjs` stages six native X, six Mod+W and six
palette closes, with same-row real explorer reopen attempts and byte-exact
full-vault/editor checks after every action. `--vanilla` uses no community
plugins; YAOS mode uses a real paired device and relay. A stuck row is explicitly
recorded and photographed, then recovery uses a real click on another file.
Comparison and actual runs are still pending: do not count this as coverage.

`yaos-tab-close-proof` is now queued after the complete post-external native
queue: vanilla and owner-plugins+YAOS comparisons on both versions, eighteen
closes each (six per mode). It rejects a worse same-row reopen rate in the YAOS
setup and preserves every oracle failure. `yaos-resume-suite1-after-tab` now
replaces the earlier external-only resumer; the earlier resumer was stopped.
Encrypted sims will resume only after this native comparison also passes.
The current immutable tab/resume snapshots are
`tab-close-proof-20261105.sh` and `resume-suite1-after-tab-close-20261105.sh`.

**Bench isolation correction (08:24 IST):** read-only backend inspection found
that the private display bus had auto-started kwalletd6 with HOME=/home/kavin
and no private XDG data/config paths. Electron reported `kwallet6`. A private
D-Bus session alone did not isolate the wallet's storage. The agent inspected
only backend/daemon environment metadata, no stored secret values; it cannot
claim Electron never accessed that default wallet. No wallet files or entries
were inspected, deleted or migrated. This setup mistake was disclosed to the
owner and corrected before further gate work.

The in-progress post-external gate was deliberately interrupted at four passing
1.14.5 rows (external, quit, durable worker, uncommitted worker). Its status is
exit 130, NOT a gate pass. The current failed-worker→quit case was interrupted,
not classified as a new product failure. All dependent native/matrix/resume
units from that chain were stopped. The encrypted sim state remains frozen.

`fa418fda` and follow-ups give every fresh bench device private XDG data,
config/cache/runtime directories and an explicit persisted password-store
choice. Linux defaults to `--password-store=basic`; launch refuses old profiles
without recorded backend metadata rather than silently changing their backend.
Startup reads the actual Electron backend and all four actual main-process XDG
paths and requires exact expected paths. Explicit kwallet6 requires a separate
already-running daemon whose actual data/config environment points under
`~/yaos-bench/keyrings`; setting an env flag alone cannot bypass that check.
An actual setup probe rejected the old default-path daemon before device
creation. Both public binaries reported `basic_text` in fresh core-only setup
probes. The first ad hoc /proc path captures were empty (bad NUL splitting) and
are NOT path proof; `evidence/actual-basic-worker-isolation.json` instead reads
the actual running Electron process's four exact private paths and backend.
The production guard uses explicit NUL splitting and runtime path assertions.

Current actual queue: `yaos-isolated-controls`, results
`isolated-controls-20261105`, freshly reproduces all five old failure families
with basic storage. Quit and durable-worker controls already caught their
expected old-build integrity failures; later controls are running. This is
followed by `yaos-post-isolation-coverage` (fresh twelve-case gate, open-peer,
dirty plugin cycles on both versions), then `yaos-tab-close-isolated`, then
`yaos-resume-suite1-after-isolation`. Successor full-host and broad-matrix units
are now `yaos-host-prefilters-isolated`, `yaos-switch-matrix-isolated`,
`yaos-edit-matrix-isolated`, and `yaos-fileops-matrix-isolated`. Their results and
immutable snapshots have `isolated` in their names. Nothing queued is a pass.
The earlier file-I/O/crash proofs remain revision/backend-specific evidence;
the new complete gate is required for the corrected setup. A separately
isolated encrypted KWallet survival test remains to be built/run. No 24-hour
clock or owner-week handoff has started.

All five basic-backend controls completed with the intended old-build integrity
failures and no harness failures (`isolated-controls-20261105/status exit 0`).
Their stopped evidence plus the interrupted prior gate, isolation metadata and
immutable queues are privately backed up as
`linux-basic-isolation-controls-20261105.tar` plus checksum. The current fresh
positive gate has passed all six 1.14.5 rows and external/quit/durable-worker/
uncommitted-worker rows on 1.15.0; its remaining cases are still running.

Additional uncovered setup limitation: exp-fileops did a graceful quit/relaunch
of BOTH devices after pairing to work around the previously observed Linux
SecretStorage persistence delay. Those experiments cannot prove an immediate
first-session crash. `--first-session` now explicitly skips that setup quit and
records `setup-lifecycle.json`. Its new replay types a mandatory prefix, observes
actual mirror durability without saving the editor, kills the literal process
with SIGKILL, relaunches and types again. `check-first-session.mjs` requires an
unsaved durable prefix and a kill within the first three minutes; it rejects a
preparatory quit or missing key. Native recovery records only phase/key-missing
reason, no secret values. Harness failures now also get IndexedDB dumps.

The separate encrypted-wallet SETUP uses display :100 and its own bus, config,
data, cache, runtime and GPG home under `keyrings/session`. The actual KWallet
frontend AND ksecretd/Secret Service provider environment was verified and
recorded in `evidence/isolated-wallet-daemons.json`; the launch guard verifies
all three service names. An encrypted private wallet was created through native
GUI input (XTest only for this OS setup; all Obsidian scenarios still raw CDP),
with a bench-generated password held only in mode-600 `keys/keyring-session.pass`.
Do not print it. `yaos-keyring-display-v3` supervises that display/daemon; its
snapshot is `keyring-display-20261105.sh`. Earlier two setup attempts were
stopped: the first activation environment lacked X11 settings; the current bus
starts with those settings and private GPG home before D-Bus activation. No
Obsidian experiment has yet run against this backend. Git authentication must
run from the ordinary tool environment, not after sourcing the private wallet
bus (that bus deliberately has no GitHub credentials).

Current serial chain after `yaos-post-isolation-coverage`:
`yaos-first-session-basic` -> `yaos-first-session-kwallet` ->
`yaos-tab-close-isolated-v3` -> `yaos-resume-suite1-after-keyring`.
Both first-session queues cover both public versions. The KWallet queue sources
`keyrings/session/run/display.env`, passes explicit `--password-store kwallet6`,
and must find no live bench Obsidian processes before it starts. Tab-close then
uses the basic backend on :99. Earlier tab/resume successors were stopped before
starting. Broad matrices still wait on the full prefilters; no release clock
has started. Removing the general setup warm quit requires the new first-session
proof, rather than assuming the old key-persistence workaround is harmless.

The corrected-basic native gate completed **12 cases, 48 native worker failures,
24 worker replacements, 36 native quit/relaunches, 46 measured risky worker
windows, 16 outside overlap windows, 16 exact copies, zero violations** on
product `aca22dfc`. Its confirmation and full stopped evidence are uploaded as
`linux-isolated-native-gate-20261105.tar` plus checksum. The following 1.14.5
open-peer/folder/big replay also passed nine groups, fifteen actions, zero
violations. That product is NOT release-ready: a subsequent plugin test found
another actual integrity failure.

The first plugin attempt stopped because a single Escape focused native
Settings' search instead of closing it; no off-plugin typing occurred. Actual
input on the preserved pair confirmed the second Escape closes Settings.
`7d8cbac3` corrects that input sequence. The fresh `remaining-native-coverage-
20261105/rncp-1145` then **did reproduce an integrity failure**: disable plugin,
type while disabled, re-enable -> false conflict copy (229 units) on both peers,
root note reverted to the confirmed prefix (211 units). There was no concurrent
writer. The input and `plugin-cycle.ndjson` show the original save, confirmed
prefix and new off-plugin typing. Native Settings saved E before re-enable;
requiring E still be dirty at re-enable would miss this real failure.

Root: BindingManager's module-scoped WeakMap was keyed by the old JS
EditorViewRef. Plugin unload discards both module and wrapper even though the
actual MarkdownView/editor lives on. Rebind lost its confirmed ancestry and
compared the full new E with recovered R against an older base.
Candidate `7eb20a28`, `builds/plugin-ancestry`, retains that ancestry on the
actual native view via a namespaced Symbol. The port provides O(1) retain/read
methods; state includes the existing immutable CM Text and opaque recovery
journal, never a decoded CRDT on main. The native TFile identity guards reads,
a new file load clears state, and an acknowledged bind consumes it. Two new
recorded-flow checks exercise wrapper disposal/recreation and same-path TFile
replacement. All four focused host files and current type/lint/deps/clock/
production build/worker smoke pass. A prior `Function.bind` unsafe-return lint
error at the native reload proxy was missed by the earlier semicolon-chained
check command; the earlier lint-green statement was premature. The explicit
unknown cast fixes it without runtime behavior change, and the strict set-e
current checks passed. Full current prefilters still must run.

Current actual proof: `yaos-plugin-ancestry-proof`, immutable
`plugin-ancestry-proof-20261105.sh`, results with that basename. A fresh old
`aca22dfc` control reproduced the false copy with an actually durable prefix,
and candidate 1.14.5 is running six unload/type/re-enable cycles. Each positive
version must hit at least four confirmed-prefix windows and preserve all exact
model text, no copies; native dirty-through-reenable hits remain separately
recorded, not required when native Settings itself saves E. The permanent gate
now has FOURTEEN cases and requires `--negative-plugin`. No candidate-module
unload fix is claimed proven yet. All old successors were killed before work.

The old encrypted sweep was intentionally terminated while frozen, with no
pass claim (`suite1-interrupted.json`, systemd MainPID 0 / SIGKILL). The new
workspace port/model contract invalidates using that old incomplete run as the
current full prefilter pass. Native proof comes first, then full current
client/sim/encrypted checks again. The prior old-source 211-file and 62-unit
passes remain evidence only for their recorded revision. The actual unload
failure, stopped traces, build and queue are privately archived as
`linux-plugin-unload-failure-20261105.tar` plus checksum. No release clock.

The plugin-module ancestry fix is now **proven on both public versions**:
`plugin-ancestry-proof-20261105/confirmation.json` records twelve actual unload/
off-plugin-type/re-enable cycles, twelve measured durable-prefix windows,
zero violations. The fresh previous-build control still created its false
copy. Full capture/build/queue are private release asset
`linux-plugin-ancestry-proof-20261105.tar` plus checksum.

The very next first-session check found another real failure on `7eb20a28`:
`first-session-basic-20261105-v3/fsb3-1145` killed A at **38,543 ms** app age,
with a confirmed durable prefix still absent from its native saved file, no
preparatory quit. It relaunched in `key-missing` / `no-key`. This is an actual
stored-key survival failure, not an oracle error. All successors stopped.
Native read-only source captures show SecretStorage.setSecret -> desktop
adapter.save -> App.saveLocalStorage -> Chromium localStorage.setItem. A memory
readback did not prove a disk commit. The case, IndexedDB, Native API sources,
old build and queue are privately backed up as
`linux-first-session-key-failure-20261105.tar` plus checksum.

Product **`93f7ea75`**, immutable `builds/secret-flush`, requests the actual
window session's native DOMStorage flush after SecretStorage readback and
before `keyringStored` can be returned; forgetting a key requests it too.
Missing native flush support blocks desktop sync startup, and flush errors
refuse the acknowledgement with fixed secret-free text. No second key file,
no keys in IndexedDB/data.json, and no change to the approved SecretStorage
location/encryption scheme. The [Electron API](https://www.electronjs.org/docs/latest/api/session#sesflushstoragedata)
documents this disk-flush operation; Electron 43.8.3's implementation and the
actual installed runtime method were checked. This is a native flush request;
the actual evidence below concerns process kills, not power-loss durability.
Four key/controller/at-rest test files, type/lint/deps/clock and production/worker
smoke passed with strict failure handling before building the candidate.

**Real key-survival proof completed:** `secret-flush-proof-20261105/status exit 0`,
confirmation.json: twelve independent fresh profiles (three x each public
version x basic_text/isolated kwallet6), twelve SIGKILLs, twelve unsaved durable
prefixes recovered and further typed text converged, zero violations. Every
kill was under 43 seconds app age, without a setup quit. Runtime backend and
actual encryption-available evidence was added during the sweep; later captures
are retained for offline verification (earlier core survival captures are
validated by their recorded harness revision). The private KWallet runtime was
confirmed encryption-available, not merely backend-selected. Full evidence,
source/build and queue are uploaded as `linux-secret-flush-proof-20261105.tar`.
The separate bench-generated wallet/password/setup (NO owner wallet material)
is backed up privately as `linux-isolated-wallet-bootstrap-20261105.tar`.
Never print its password. GitHub auth uses the ordinary tool environment;
private display :100 deliberately has no GitHub credentials.

`9e7a2e47` deletes the general harness's preparatory quit workaround: every
fresh file-operation run now stays in its first session. The permanent command
has **sixteen** cases (eight per public version), with the first-session failure
now gated by `--negative-key`. Current actual unit `yaos-post-flush-native-gate`
uses product `93f7ea75`, results `post-flush-native-gate-20261105`; all eight
1.14.5 rows passed and 1.15.0 is progressing. This expanded current-source gate
is not yet complete. Old post-ancestry/first-session successors were killed.

Current serial successors, all guarded and still unproven until results exist:
- `yaos-tab-close-after-flush`: vanilla vs YAOS tab-X/Mod+W/palette comparison;
- `yaos-final-native-safety`: old raw-preimage negative, then actual text and
  raw-binary pre-overwrite/recovery/process-kill proofs on both versions;
- `yaos-offline-history`: 601 confirmed remote edits while the other peer holds
  an offline edit; actual trace version span must exceed the 512-text cap;
- `yaos-flush-full-prefilters-v2`: full CURRENT client + slow sim + encrypted
  sweep, serial jobs=1, no reuse of the killed earlier sweep;
- `yaos-switch-matrix-flush-v2`, `yaos-edit-matrix-flush-v2`, and
  `yaos-fileops-matrix-flush-v2`: both-version combined matrices.

Immutable snapshots have the corresponding `*-20261105[-v2].sh` names under
run/queue-snapshots. `exp-binary-undo.mjs` uses known raw PNG+invalid-UTF8 trailing
bytes, actual causal peer overwrites and the real recovery UI; no app write API.
`exp-offline-history.mjs` generates only ordinary real input/network actions and
checks actual acknowledged bodyPush version span, not an action-count proxy.
These two new experiments are STAGED, not proof yet. Additional plugin-command
scenarios, mutation recalibration under the corrected setup, random-runner
validation and remaining audit items still need work before qualifying a soak.
The 24-hour release clock has not started, and no owner-week build is ready.


## 2026-11-05 10:16 IST — sixteen-case gate and native tab comparison complete

Product remains `93f7ea75` (`builds/secret-flush`, protocol 6). The expanded
permanent gate completed all sixteen cases: 48 native worker faults, 24 worker
replacements, 36 native quit/relaunches, two fresh-session kills, 48 confirmed
risky worker windows, twelve plugin cycles/twelve risky ancestry windows,
sixteen dirty outside-edit windows and sixteen exact conflict copies, zero
violations. `post-flush-native-gate-20261105/status` is `exit 0`; the subsequent
open-peer/folder-note/large-note rename/move/delete replays also passed on both
public versions (nine groups each).

`tab-close-after-flush-20261105-v3/status exit 0`: six Mod+W, six actual X and six
palette closes per version/mode, both 1.14.5 and 1.15.0, vanilla and owner plugins
plus YAOS: **72 closes, zero stuck explorer rows, zero byte/editor violations**.
The older October stuck-row report did not reproduce with these pinned Linux
binaries and actual palette input. Do not claim that it can never occur on
other platforms or with direct `leaf.detach()` calls.

Two incomplete predecessors are preserved as harness failures. The vanilla
explorer virtualizes root rows; expanding parents alone did not render a target
below its viewport (`tab-close-after-flush-20261105`). The next run completed
vanilla but clicked above Minimal's moving close button and timed out. In the
instrumented repeat, actual pointer records show y=7/11.5 missing the button,
then y=21.5 hitting it. Retries occur only for proven misses; a landed close that
does not close still fails. `0fcb3020` scrolls the explorer, `83737653` records
and verifies X press/release targets. No product workaround was added.

`f64cd331` extends the common oracle/runner to two or three devices (default two
keeps existing seed selection). Every peer is checked after each action and at
settle; the third can type, rename, go offline, crash and receive actual native
focus. A three-peer offline/same-note/rename replay is staged. The random runner
now requires both device counts across every plugin/version combination, with
actual editing input on every device. Relay cleanup verifies every selected
peer is stopped and names the same bench vault. **Three-device proof has not
run yet.** `1bc13d40` stages twelve native extra-plugin boot/edit/switch runs
(individual extras and all five, both versions), with actual command inventories.
These do not prove plugin-specific workflows.

Current detached serial chain (immutable snapshots, separate result dirs):
`yaos-final-native-safety-v3` -> `yaos-offline-history-v3` ->
`yaos-extended-native-coverage` (three peers, three fresh old-build mutation
controls under corrected isolation, twelve extra-plugin runs) ->
`yaos-flush-full-prefilters-v5` -> `yaos-switch-matrix-flush-v5` ->
`yaos-edit-matrix-flush-v5` -> `yaos-fileops-matrix-flush-v5`.
Earlier successors exited 2 after the harness failures and were killed while
idle; none count as passes. Current safety run has begun the raw-preimage
negative; later phases are unproven until their artifacts exist.

`yaos-bench-watch.timer` now records a read-only heartbeat every minute through
`linux-watch.mjs` (queue status, native app PIDs, load, free memory). The timer
actually fired at 10:15 IST with successful service exit. It survives this chat
session; it is not a claim of agent intervention while disconnected. No 24-hour
clock has started. Full client/sim and broad current-build matrices still need
completion, along with plugin-specific command workflows and the remaining
recorded-host fidelity/identity stress audit.


## 2026-11-05 10:21 IST — current-build text and raw-byte recovery passed

`final-native-safety-20261105-v3/status exit 0`: first the pre-WAL
`worker-ready` build failed exactly after one actual peer overwrite because its
raw preimage was missing. Then current `93f7ea75` passed on both public versions:
eight exact text preimages, six exact raw PNG/invalid-UTF8 preimages, four
process kills and four UI recoveries into new siblings, two actual backup
failures blocking their attempted overwrites, zero violations. Existing files
and independent peer byte oracles stayed correct. Complete artifacts, the
exact candidate build and script are backed up privately as
`linux-current-native-recovery-20261105.tar` (+ SHA256).

`yaos-offline-history-v3` has started the actual 601-version run on 1.14.5;
it is not yet a pass. Current mixed runner remains product-identical; additional
harness commits record start/end of a deliberately slow real typing action in
the extra-plugin matrix. Its trace must contain actual partial-editor saves
*during* continuous typing. Read-only source inspection of both pinned native
binaries confirms a 2s non-resetting default debounce, while SimWorkspace's
`markDirty()` still resets its timer. That simulator fidelity mismatch needs
correction against the upcoming measured trace before accepting its full
prefilter result; it is not evidence of a newly reproduced product loss.

The heartbeat initially split `/proc/.../cmdline` on NUL, but Electron rewrites
its process title into one argument. `69e0a0b0` counts only matching bench app
executables and excludes child `--type=` titles. The actual repeated timer
capture at 10:18 IST correctly shows two main app PIDs, load below 1, about
8.5 GiB free. Earlier empty PID arrays were a monitor parsing error and must
not be used to claim there were no apps. The oracle/native tests are unaffected.


## 2026-11-05 10:38 IST — offline history and three-device proof complete

`offline-history-20261105-v3/status exit 0`: both supported native versions
retained the offline peer's edit and every one of the 601 remote edit tokens,
with zero oracle violations. Actual acknowledged pushes/version spans were
610/609 on 1.14.5 and 609/608 on 1.15.0; both exceed the 512-text history cap.
This exercises an old offline branch against more than 512 actual remote
versions, not a forced stale save-mark eviction at an exact scheduler point.
Full evidence is uploaded as `linux-offline-history-20261105.tar` (+ SHA256).

The instrumented fresh three-peer replay passed on both versions in
`extended-native-coverage-20261105-v3/three3-{1145,1150}`: thirty total actions,
all three peers actually typed and received native focus, one offline writer
rejoined, the third renamed the shared note, then all three typed again, zero
filesystem/editor violations and zero opens in native load gaps. No product
change, Tab fallback or alternate rename commit was used.

The earlier `extended-native-coverage-20261105/three-1145` stopped after its
third-peer rename stayed in the native contenteditable field after Enter.
The screenshot preserves that field, and the trace shows no native rename call
until later focus changed; all original concurrent text survived and eventually
all peers converged. A diagnostic second rename on the same app committed
immediately with Enter. The next fresh run records actual unmodified,
non-composing Enter down/up on the intended filename field and commits normally.
The initial ignored Enter is not explained and must not be misreported as
actual corruption or as a product fix. Its complete evidence is uploaded as
`linux-three-peer-rename-timeout-20261105.tar`.

One queue-preparation attempt (`extended-native-coverage-20261105-v2`) exited
before any app started: my label substitution also renamed the replay filename.
The corrected snapshot validates every literal local script/replay path before
launch. Waiting successors were stopped and replaced, not treated as passes.
Current chain is extended native coverage v3 -> full prefilters v7 -> combined
switch/edit/fileops matrices v7; heartbeat config names these actual results.
Old failed transient systemd units were reset after their list was saved to
`evidence/systemd-unit-history-20261105.txt`; their result files remain intact.

The corrected-isolation old-build mutation sweep is progressing: seeds 1 and 2
both produced actual disk changes, wrong editor text and peer divergence on
9c4a0b55 with the 2M hub/stress 2. They hit 13/15 load gaps respectively, with
13/15 bad gap opens. Seed 3 is still running. The twelve extra-plugin cases,
command workflows and drawing input are still staged, not passes.

`source-snapshot.mjs` now preserves the actual harness files, SHA256 map,
Git head and working patch at each fresh file-operation, switch, dirty-switch,
editing and plugin process start. Earlier queues record their creation-time
head, but later serial cases can load newer committed harness files; a queue
head alone must not be claimed as the exact source of every later case.
All referenced harness revisions remain in the private repo. The product's
source and bundle remain the same pinned `93f7ea75` throughout these proofs.


## 2026-11-05 11:17 IST — trace fidelity, plugin workflows, and soak backup corrections

The three corrected-isolation mutation controls completed with actual original-
build disk corruption: loads 50/56/48, load gaps 13/15/18, bad opens 13/15/18,
287/476/357 problems. The subsequent updated-tracer control also caught actual
disk changes (50 loads, two measured gaps/two bad opens, 271 problems).
`linux-three-peers-mutation-timing-20261105.tar` is uploaded and its GitHub
stored SHA256 was independently checked against the local 182,661,120-byte tar.

The native timer probe initially looked for wrapped `save()` calls. Obsidian
binds that callback in its constructor, before instrumentation, so those calls
were invisible to a later wrapper. Actual intercepted save reads and their
`vault.modify`/adapter writes show 2,003 ms to the first write during continuous
typing and 617 ms to the new file's write after switching. The corrected checker
requires paired matching read/write observations. The fresh repeated Templater
case measured 2,003/600 ms with **162 actual native input transactions**.

`504f9be1` + `1b62b9e7` correct only SimWorkspace: later edits do not reset the
pending timer, and manual/unload saves or reloads do not cancel it. A committed
measured fixture backs two virtual-clock tests; all nineteen workspace contract
tests passed. Strict type/lint/deps/clock/build checks passed in
`native-fidelity-prefilter-20261105-v2`. Rebuilt `builds/native-fidelity` records
source `98435d95` but its main.js is **byte-identical** to product `93f7ea75`:
`9bad587c5fabc116fbe87748399d7fd158f422ebc1b69fdafe67e10f22482364`.
No production behavior changed. A new oracle-only dev dependency later also
rebuilt/smoked to exactly these bytes (`compressed-oracle-check-20261105`).

The tracer now observes `EditorView.update()` and `setState()`; wrapping the
pre-bound dispatch function also missed native typing. Calibration on the
corrupting build still failed, and each new plugin timing case requires >=100
observed input transactions. The editing runner now streams complete traces
outside the renderer instead of relying on its 20,000-event ring. Native input
requires both document focus and Electron native-window focus; a recorded X11
active-window PID matches the actual focused app, with the other app unfocused
(`evidence/native-window-focus-20261105.json`).

Completed plugin compatibility results: all five individual extras on 1.14.5 in
`plugin-native-proof-20261105-v2/plugin-matrix`, plus the combined all-five case
in `plugin-native-proof-20261105-v3/1.14.5`: six cases, zero violations. The
combined setup originally hit Excalidraw's informational welcome modal; its
Close button was below the viewport. Setup now scrolls, hit-tests and actually
clicks that exact known Close button. It does not dismiss arbitrary warnings.

`plugin-native-proof-20261105-v4/1145-plugin-workflows/result.json` **passed**:
literal Templater replacement, deterministic Linter cleanup, a visible Dataview
list of exactly the two predetermined files and a clicked result, then an
Omnisearch selection and real edit, all checked against known expected bytes
and peer editors. The predecessor's Dataview timeout counted four DOM list
items: two in the hidden Live Preview and two in the visible reading-mode
preview. The screenshot/visibility records prove the actual UI showed two;
the selector was corrected without changing the data oracle.

The following Excalidraw case stopped before any drawing text input because
startup converted the empty fixture to compressed-json. An independent upstream
`lz-string@1.5.0` decoder is a pinned dev dependency, not a plugin API used as an
oracle. Both captured scenes decode to exactly zero elements; all fifty other
files are unchanged on both peers. A recorded compressed fixture and ten oracle
tests include rejection of lost text, duplicate elements, unrelated content,
invalid packed data and duplicate scene fences. The actual drawing edit is
still unproven. Current `yaos-plugin-native-proof-v5` runs that compressed
1.14.5 drawing case, then all six 1.15.0 compatibility cases and its actual
command/drawing workflows. Earlier source/results remain preserved as failed
harness attempts; retained compatibility passes are checked explicitly.

The staged soak's backup had omitted profiles/vaults before pruning. It now
checks raw post-shutdown SHA256 against the already-settled model, archives full
vaults/profiles/XDG/device metadata and the exact session recovery key, and
verifies GitHub's stored digest/size for both archive and checksum before any
pruning or relay deletion. Exp-fileops records the exact vault name so setup
retries cannot select the wrong recovery key. GitHub auth is read once on the
ordinary desktop bus and kept only in supervisor memory/GH child environments;
Native experiment environments omit those tokens and the GitHub bus variable.
An actual isolated-bus auth + private-repo + stored-digest read check passed in
`evidence/soak-github-auth-digest-20261105.json`. **Full archive/cleanup/pruning
validation has not run yet.** On Linux, capture YAOS_GITHUB_DBUS_ADDRESS before
sourcing display.env and pass it into the detached soak supervisor.

Current broad successors are full prefilters / switch / edit / fileops **v9**.
They deliberately wait for `results/native-prerequisites-20261105/status exit 0`,
which has NOT been created. Finish the actual native prerequisites (remaining
plugin workflows, drawing coverage including concurrent/offline drawing edits,
mixed-runner validation with verified full backup/pruning, and a fresh permanent
regression gate on the final harness) before writing that gate's result. Then
complete the full current client + slow/745 encrypted sim prefilters and both-
version combined matrices, and only afterward qualify a 24-hour mixed run.
No 24-hour clock has started, and no owner-week build is ready.

### 2026-11-05, concurrent drawing integrity failure: investigation active

The first prerequisite drawing case (`drawing-offline-1145`) reproduced actual
corruption. A saved a valid base + ALPHA scene while offline; B saved a valid
base + BRAVO scene online. After rejoin both disks held an undecodable 4435-char
compressed scene, while each native view still displayed its own valid branch.
This stops every broad gate and the soak. The prerequisite failed; v9 successors
failed their dependency checks. No new green result or 24-hour clock exists.

The frozen failure's full profiles/vaults/XDG/IndexedDB/traces/exact recovery key
are backed up in the private draft release asset
`linux-excalidraw-concurrent-corruption-20261105.tar` (46551040 bytes), with
GitHub's stored SHA256 verified against local:
`58d6ff72317cca0c4efa92947f7c6e1fede67e213914f50af4e0b14c4c4cbb03`.
Only after verification were the frozen processes killed, without a native quit
that might rewrite evidence. Original bench files remain on disk.

Root cause: extension-only classification treated `.excalidraw.md` as editable
Markdown and published concurrent whole encoded scene replacements into a
character Y.Text. Replaying those captured valid branches with minimalDiff /
Yjs reproduces a 4435-char undecodable result. The byte ordering is not asserted
equal to the native failure (fresh Yjs client IDs determine concurrent ordering).
The native trace independently shows YAOS's merge write producing the bad file.

The first repair routes `.excalidraw.md` through the existing exact-byte blob
CAS / keep-both path, preserving the compound extension for every suffixed name.
An engine prefilter using the captured native branches preserves both exact
files across crash/restart; typechecking passed. **Native confirmation is still
required.** Continue this integrity investigation through both versions and
ordinary `.md` drawing names before unblocking any broader gate. A product
change invalidates the previous `9bad...` bundle as proof of the new candidate.

### Paused at the owner's request, 2026-11-05

`excalidraw-integrity-20261105-v3` built `drawing-atomic-v3` and passed
production smoke, lint and four targeted test files. Both real concurrent
`.excalidraw.md` cases passed (1.14.5 and 1.15.0): each had two actual drawing
writers, one offline window, all three intended texts retained, one exact whole
branch conflict copy, native view convergence and zero oracle violations.

Its ordinary-name `qa drawing.md` case then reproduced the same compressed
scene corruption. The cached native plugin identifies drawings by frontmatter,
so the filename-only repair is insufficient. This remains the active integrity
investigation; no broader gate is unblocked. The frozen full three-case evidence
and exact keys are uploaded privately as
`linux-excalidraw-atomic-and-ordinary-control-20261105.tar` (119173120 bytes),
with GitHub stored SHA256 verified:
`0c260d6c05e72a1f0987733534105974fa55201159826ca836aaaba7b150765b`.
After verification the frozen failed apps were killed without native saves.

An **unvalidated, incomplete draft** for content-based classification is saved
on private branch `drawing-content-integrity`, checkout
`~/yaos-bench/worktrees/drawing-content`. It adds YAML frontmatter detection,
opaque Markdown namespace allowance, worker hash/scan and snapshot classification,
and starts a fold-rules bump. It has NOT been built, typechecked or run in real
Obsidian. In particular, live Markdown-to-drawing conversion, namespace-version
handling, snapshot cases, and related tests still require implementation/review.
Its node_modules is a symlink: never run npm ci/install through it. The two npm
commands there used `--package-lock-only --ignore-scripts` and did not install
the draft dependency changes into shared node_modules.

All experiment/matrix/prefilter supervisors were killed and the heartbeat timer
stopped at the owner's explicit pause. No bench Obsidian processes remain.
Only the two idle isolated display/keyring infrastructure services remain up.
Do not restart work until the owner resumes it. The release suite, full current
prefilters, 24-hour gate and owner-week handoff remain incomplete.

### Resumed: drawing conversion handoff repair, 2026-11-05 13:00 IST

The owner resumed work. Heartbeat monitoring was recreated and verified firing.
All broad successors remain stopped; no 24-hour clock has started.

`drawing-content-v1` (product source 954f97d8) passed the actual ordinary-name
concurrent drawing case on 1.14.5. The following initial-pairing case checked
its new peer before all downloads completed (4/51 files); the independent
follow-up found both peers at 51/51, byte exact with no extras or differences.
Bootstrap now validates every present file and waits for the entire expected set
before scenario actions. This is a preserved harness failure, not a lost-file
product result.

A real native Convert markdown note command exposed a native empty-scene format
with no `files` property. The original oracle rejected it before any drawing
input; its complete native fixture is now recorded. The revised oracle permits
an absent empty attachment map while continuing to reject image elements,
nonempty/null maps, lost text, duplicate content and undecodable scenes. All
eleven oracle tests passed. The first conversion attempt is a harness failure.

The corrected conversion negative control did reproduce actual corruption on
954f97d8: the command completed, baseline drawing input and peer views passed,
both complete concurrent branches saved validly, then rejoin wrote undecodable
scene data. Results: `drawing-conversion-negative-20261105-v2/1145`. Full frozen
profiles/vaults/XDG/recovery keys and the earlier ordinary-name proof are backed
up privately as `linux-drawing-content-and-conversion-control-20261105.tar`,
202465280 bytes, verified GitHub SHA256
`d2365749afff2ff3e3f3746ea48d5e6138c6d8bec4d8fa15f52855cc4fa43d64`.

The first replacement candidate (`drawing-content-v2`, source 3a594523, protocol
6) then caught a new transient conversion failure: B trashed `qa drawing.md`
before its replacement downloaded (50/51 files). Both peers later held all 51
files and the same intact 617-character converted drawing. The native B trace
records YAOS's `remote-delete` at t=1290 ms. This was a real transient deletion,
not permanent loss and not an initial-bootstrap issue; the check is unchanged.
Its full frozen evidence is privately backed up as
`linux-drawing-conversion-peer-delete-20261105.tar`, 52817920 bytes, verified
GitHub SHA256 `6c3d179feaf3b423d6ec4e91dbee9a25133f39937cb3f4e8afd8bb5777aeb122`.
The trace also proves native conversion sends the encoded scene via bodyReload
before leaving the Markdown view, so guarding disk reconcile alone is insufficient.

The new repair prepares uploaded bytes before retiring the namespace identity,
publishes retirement/create together, and carries peers' existing disk baseline
into the new blob identity so it is overwritten in place rather than trashed.
Opaque reloads/attach uploads leave character collaboration; saved conversion
input avoids false conflicts, and pending editor work is preserved before
release. The host protocol is now 7, namespace fold rules 2. Six focused test
files, client-test typechecking, dependency checks and targeted lint pass.
**This updated repair still requires real-app proof.** Permanent native gate now
has twenty cases, including concurrent compound-name drawing and ordinary-name
conversion per public version, each validated against a corrupting control.
Resume from the updated candidate proof; never treat the earlier partial passes
or the old sixteen-case results as proof of this new product.

### 2026-11-05 13:11 IST — six drawing integrity cases green

Product source `96ad0572`, immutable `builds/drawing-content-v3` (host protocol
7, namespace rules 2), main.js SHA256
`466d36ce1ebaa2f795b0489709de25719ab92d38fac0c50a01197b94ec9a79c3`,
passed all six actual drawing cases: compound names, ordinary Markdown names,
and native conversion of an already-synced Markdown note, on BOTH public
versions. Each case exercised two real drawing writers and one offline/rejoin
window, preserving all three declared texts in valid exact native branches.
Native conversion retained the original Markdown and caused no transient file
delete or spurious copy before concurrent input. Twelve stopped-device vaults
also exactly match their final independent disk maps after shutdown.
`drawing-content-proof-20261105-v3/confirmation.json` records six cases, twelve
actual drawing writers, six offline windows, two native conversions and zero
violations. It explicitly says `realSuiteGreen: false`.

Full proof, stopped profiles/vaults/XDG, exact recovery keys, candidate and queue
snapshots are off-machine in private asset
`linux-drawing-integrity-proof-20261105.tar` (320686080 bytes), with stored
GitHub SHA256 verified as
`aa07c6d360b3749e12625b59f5c057013ef3ef6f9d0c031d894f033b6c0bc636`.

The expanded twenty-case gate is running under `yaos-post-drawing-native-gate-v1`.
It then runs the open-peer/folder/large-note replay and two-/three-device mixed
validation with verified full backup and pruning. Ordered waiting successors
are `yaos-post-drawing-{tab-close,safety,offline,key-survival,plugin-and-triple,
full-prefilters,switch-matrix,edit-matrix,fileops-matrix}-v1`, each with a fresh
immutable `post-drawing-*-20261105-v1.sh` snapshot and result directory. They
require predecessor exit 0, idle bench, exact product source and clean code.
They rerun all current native recovery/key/plugin/version coverage, full client
and 62/745 simulations, then 264 switch, 96 edit and 60 file-operation cases.
These waiting queues are not passes. The heartbeat timer is firing again.

`qualify-suite.mjs` independently checks every required phase, case count,
version, absence of violations, candidate/source hash and proof-file SHA256
before writing a release preflight. It must refuse partial or different-build
evidence; adding the qualifier itself is not evidence that qualification passed.
No 24-hour clock has started and the owner-week build is not ready.

The release qualifier's guards were exercised against actual evidence in
`results/qualification-guard-20261105`: it rejected the six completed drawing
cases as an incomplete suite and rejected a separate one-byte-mutated bundle.
Both commands exited 1 and created no qualification JSON; the tested candidate
was untouched. `yaos-post-drawing-release-soak-v1` waits behind the complete
file-operations matrix, invokes this qualifier, then starts at least 24 actual
random-session hours only if every proof passes. The heartbeat additionally
reads nested validation/soak summary status, so an inner runner's preserved
failure is visible even while its outer service remains alive.

At 13:20 the new gate had four passing 1.14.5 cases (drawing, conversion, first
session, plugin cycle). It was waiting for unrelated machine load to fall below
7.5; observed load was about 16 with zero bench apps open. Other workloads were
not touched. All queues continue automatically when admission permits.

### 2026-11-05 13:46 IST — twenty-case permanent native gate green

The exact drawing-content-v3 candidate passed all twenty permanent native
regressions (ten per public version). Independent SHA256 checks of all forty
installed device bundles match the candidate. Results are in
`post-drawing-native-gate-20261105-v1/fast-regressions`;
`permanent-confirmation.json` records the counts and explicitly leaves
`realSuiteGreen: false`. Coverage: eight actual drawing writers, four offline
drawing windows, two native conversions, two fresh-session SIGKILLs with
unsaved durable prefixes recovered, twelve plugin cycles, eight non-overlap
external edits, sixteen overlap windows with sixteen exact conflict copies,
48 native worker failures, 24 replacements without app relaunch, and 36
native quit/relaunches (twelve rapid-startup plus 24 after worker failure).
All validations accepted their recorded failing controls; zero violations.

Machine load fell below admission limits around 13:29 and testing resumed
automatically. The same detached queue is now running open-peer/folder/large-note
operations, followed by the two-/three-device mixed validation and its actual
backup/pruning cycle. These and all later phases remain unproven. No release
qualification or 24-hour clock has started.

All forty permanent-regression vaults were independently re-read with Node fs
after shutdown. File sets and SHA256s match every settled model; the drawing
cases match their exact captured disk maps. Zero unload-time changes. Full
stopped-device evidence (forty profiles/vaults/XDG, twenty exact recovery keys,
all traces and candidate) is stored privately as
`linux-post-drawing-permanent-gate-20261105.tar`, 522485760 bytes, with verified
GitHub digest `764772da5211d9e306050bd979d5efba62c2a7cadd6e05838b2484734d1b861b`.
The separate `linux-post-drawing-permanent-gate-20261105-proof.json` includes
the later post-shutdown oracle and confirmation. Of 48 native worker failures,
47 met their cases' strict risky-window predicates; the validators require
and verified positive risky coverage for every case.

At 13:50 the 1.14.5 open-peer replay had completed nine groups/fifteen actual
actions with zero violations. Both apps stopped; admission is waiting before
1.15.0 because unrelated load is about 17. The heartbeat confirms zero bench
apps. `owner-week.md` is a draft prepared during this wait, explicitly gated
on completed qualification and the 24-hour run; it is not an install approval.

### 2026-11-05 14:04 IST — open-peer proof and first mixed lifecycle validated

The new candidate passed both public versions of the open-peer/folder/large-note
replay: eighteen groups/thirty actual actions in total, zero violations. All
four stopped vaults independently match their final models. Results:
`post-drawing-native-gate-20261105-v1/pdn1-open-{1145,1150}`.

The first actual mixed validation completed forty groups/79 input actions on
two devices: 304067 ms of random action time, four overlapping outside-edit
windows with four expected copies, and zero violations. Both stopped vaults
matched all 56 modeled files. The supervisor uploaded the complete stopped
profiles/vaults/recovery key, verified GitHub's stored byte count and SHA256,
deleted only this exact synthetic relay vault, then pruned the passing device
state. This is actual proof of the backup/cleanup/pruning path, not only code
review. Asset `post-drawing-validation-s1.tar`, 33054720 bytes, SHA256
`b3c5aab3f0a1ad9863b6029839c175f53e399ee06182a34158815148e7068653`.
The mixed-validation summary explicitly remains `qualifies24h: false`.

The three-device validation is waiting for load below 7.5. No bench apps are
needed while waiting. The full phase and later suite remain incomplete.

### 2026-11-05 14:10 IST — mixed validation stopped on a new integrity failure

The three-device validation failed after five groups/nine input actions. B
edited offline, A deleted that note, B rejoined (the concurrent edit restored
the note), then B typed and invoked native Reload app without saving. A
spurious conflict copy appeared on B. Frozen disk states show every peer had
the same canonical text missing the last four characters, with the full latest
text in the conflict copy. The pre-reload trace records that full text was
already written by Obsidian before reload. This is an integrity failure, not
a permitted discard of unsaved input. No root cause or fix is claimed yet.

All three apps were frozen, full profiles/vaults/XDG/IDB dumps/traces/recovery
key/candidate and original replay were captured and uploaded privately, with
stored digest verified: `linux-three-device-delete-reload-conflict-20261105.tar`,
46233600 bytes, SHA256
`01e833660e453ff006c1bce164fb52ac86111dab8a1efad57c0e261dec5235be`.
Only after verification were the frozen apps killed without normal quit. The
serial campaign is stopped; its native gate phase is exit 1, all later phases
blocked/not run. The first mixed case remains a valid backed-up pass, not a
passing validation phase or release qualification. Resume by minimizing this
actual failure, root-causing, repairing, and proving a permanent real-app
regression. The 24-hour gate has not started.

The separate successful open-peer capture is off-machine as
`linux-post-drawing-open-peer-20261105.tar`, 55971840 bytes, verified SHA256
`ff730e1d9af77ca7ad0b9b49917830d5ecbe07ae19652ec9b0991f96d76b3534`.

### 2026-11-05 14:22 IST — reload control minimized; checkpoint repair awaiting native proof

Removing the unrelated type/rename/navigation still reproduced the failure on
three native devices: two groups/six actions, no harness error, actual false
conflict after delete/restore and dirty native reload. Replay:
`e2e/obsidian/replays/delete-restore-dirty-reload.json`. Frozen complete control
asset `linux-delete-restore-reload-minimal-control-20261105.tar`, 45445120 bytes,
verified GitHub SHA256
`2149156a2cdc03b05e49f8804a015ffe85ec2c4c07d05763f9b88cd1ed15a398`.
The apps were killed without quit only after that verification.

Independent replay of the original failure's persisted Yjs rows exactly matches
the truncated canonical file. The conflict copy extends it by `5215`: native
save length 15731 UTF-16 units, persisted body length 15727. All recent body rows
are from B. The pinned app's reload command calls `window.location.reload()`;
its quit hook triggers checkpoint Tasks only for a closing native window. The
existing desktop guard deliberately allowed reloads through, so the renderer
could destroy the worker while the newer saved tail was not yet durable.

Proposed repair 3e01d53e checkpoints native reloads too, disables further window
input during the final save/checkpoint, retries reload only after completion,
and retains the page on failure. Six lifecycle unit tests pass (no real-time
waits), including failure/retry, concurrent close and pending disposal. It is
pushed on `reload-checkpoint` and integrated privately into `real-obsidian`.
**Native proof is still pending; this is not a proven fix.**

`check-dirty-reload.mjs` requires the actual failing control, no violations,
full typed suffix on every peer, exact full modeled corpus, an observed
completed checkpoint and actual renderer reload. It rejects the minimized
failing control when supplied as its candidate. The detached
`yaos-reload-checkpoint-proof-v1` waits for load below 7.5, runs typechecking,
lint/dependencies/clock/oracle/build smoke, then twelve fresh native cases
(two public versions × two/three devices × three repetitions), with independent
checks before and after shutdown. Immutable new build: `reload-checkpoint-v1`.
All broad post-drawing v1 queues remain stopped; a changed bundle requires
fresh qualification evidence and a new 24-hour clock.

### 2026-11-05 14:41 IST — compliant reload prefilters and fresh guarded campaign

Reload proof attempts v1/v2 never built or launched a candidate. Both passed
typechecking, then stopped in lint: first on DOM deprecation of returnValue,
then on the repository's prohibition against disabling that rule. The exception
was removed. 18c12557 models Electron's explicitly required unload event shape
at the native platform boundary; no lint rule is disabled. Targeted lint is
green and all six lifecycle unit tests pass after that change.

Current service `yaos-reload-checkpoint-proof-v3`, snapshot/result basename
`reload-checkpoint-proof-20261105-v3`, has passed full typechecking and is
waiting for load admission before full lint. Its twelve cases use labels
`rlp3-{1145,1150}-d{2,3}-s{1,2,3}` and immutable build `reload-checkpoint-v1`.
No native pass or fixed bundle is claimed yet. Source has the proposed guard,
and no product changes followed the successful focused checks.

77ba9186 integrates the permanent three-device dirty-reload case on both
versions, requiring `--negative-reload` and validating after shutdown too:
22 cases total. c8870013 requires explicit exact-build twelve-reload and
six-drawing proofs plus all 22 cases before release qualification, with
`--iteration 2 --date 20261105` selecting this fresh campaign. All other suite
checks and full counts remain required.

The guarded successor chain is active as waiters: `yaos-drawing-after-reload-
proof-v1` waits for all twelve reload cases, then reruns six drawing cases with
new labels `rld1-*` and stopped-vault checks. The eleven services
`yaos-post-drawing-{native-gate,tab-close,safety,offline,key-survival,plugin-
and-triple,full-prefilters,switch-matrix,edit-matrix,fileops-matrix,release-
soak}-v2` follow serially. Snapshots are fresh `post-drawing-*-20261105-v2.sh`
and results use v2; device labels are pdn2/pdt2/pds2/pdo2/pdk2/pdt4/pdp2/
pdsm2/pdem2/pdfm2. Mixed validation uses `post-drawing-validation-v2` and
release sessions `post-drawing-release-v2`, preserving old failed states.
No successor can start an experiment before its predecessor exits 0; failures
remain preserved. All scripts were individually syntax checked.

The release successor passes both explicit integrity-proof directories to the
qualifier, then starts at least 24 actual random-session hours only if the
entire v2 suite qualifies. The heartbeat watches all new phase statuses and
nested mixed/release summaries. Fifteen current immutable scripts/configs
are backed up privately as `linux-reload-proof-and-campaign-queues-20261105.tar`,
61440 bytes, verified GitHub SHA256
`eca4a94722105e059d8dbb2e54e1ca96825d1ba809d3f21a35da6c53a8fe050d`.
The independent stored-prefix forensic JSON is separately backed up as
`linux-three-device-reload-prefix-forensics-20261105.json`.

At 14:41 unrelated load was about 14; the bench has no apps open and is waiting
at admission. Other processes have not been touched. The old v1 broad campaign
remains a failed/incomplete historical run; the owner-week draft is not an
installation approval. Continue the active v3 reload proof and waiting v2
campaign, root-causing any actual violation before proceeding.

### 2026-11-05 14:46 IST — first native reload proofs green

Load fell below admission and all v3 candidate prefilters completed: full
client/test/conformance typecheck, full lint without disabled rules, dependency
check, no-real-time guard, eleven independent oracle tests, production build
and bundle smoke. The new immutable `builds/reload-checkpoint-v1` is from
d1a013d5 (same product src tree as 18c12557), main.js SHA256
`968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`,
1043.4 KiB, protocol 7 / namespace rules 2. Its three files are read-only.

All three two-device repetitions on 1.14.5 passed the reduced native replay,
including the complete typed suffix on both peers, exact full models, one
completed checkpoint before the actual renderer reload, and checks after
shutdown. The first three-device repetition is running. These partial passes
are not the full twelve-case confirmation or the real-suite release gate.

`reload-qualification-guard-20261105/partial-suite-result.json` records that
the updated qualifier rejected the actual first two passing reload cases as
an incomplete suite and created no preflight JSON. A separate different-bundle
guard check is still pending completion of the reload proof.

### 2026-11-05 14:59 IST — twelve native reload cases green, drawing reruns active

`reload-checkpoint-proof-20261105-v3` exited 0: twelve fresh native
delete/restore/dirty-reload cases on both public versions, two and three devices
with three repetitions each. Every reload completed its observed durable
checkpoint, all typed characters survived on every peer without a false copy,
and thirty stopped-device checks matched the full models. Confirmation is
`reloadIntegrityGreen: true`, `realSuiteGreen: false`, zero violations, exact
bundle SHA256 `968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.
This proves the repair for the reproduced native reload boundary; it is not
a passing broad suite or release gate.

Complete stopped vaults/profiles/XDG, twelve exact recovery keys, all traces,
candidate and queue are off-machine as
`linux-native-reload-checkpoint-proof-20261105.tar`, 379320320 bytes, verified
GitHub SHA256 `bbc82daf94812d4a40d08fe0657c69145cd2ae70fe746040e3a129098cd6c6b1`.

The current qualifier accepted the twelve-case proof as far as its checks went
and refused the still-incomplete drawing/suite phase. A separate one-byte
mutant of a copy of the bundle was rejected specifically on hash mismatch;
its hash was `e6f7137b12f32f8bf49675f8b824412584359e754f572fc8bcf4c303a0628f09`.
No preflight JSON was created, the mutant copy was removed, and the actual
candidate remained unchanged. Raw checks and result:
`reload-qualification-guard-20261105`.

The exact-build six-case drawing rerun started automatically. Native conversion
and ordinary-name concurrency have passed on 1.14.5; compound-name concurrency
is active. Current service `yaos-drawing-after-reload-proof-v1`; the entire
post-drawing v2 successor chain remains guarded behind it.

0cf609fc strengthens the permanent reload regression with a third group that
types through real input into the newly reloaded editor. Its validator requires
actual post-reload CodeMirror input and the complete additional suffix on every
peer; qualification requires this three-group result on both versions. The
twelve focused proofs retain their original two-group minimized replay. The
stronger continuing replay will run in the permanent 22-case gate.

### 2026-11-05 15:04 IST — all six drawings green on the reload candidate

`drawing-after-reload-proof-20261105-v1` exited 0 on exact bundle
`968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.
Six native cases passed: conversion of an already-synced Markdown note,
ordinary-name drawing concurrency and compound-name drawing concurrency, on
both versions. Twelve actual drawing writers, six offline/rejoin windows,
two native conversions, twelve exact stopped-device checks, zero violations.
The confirmation explicitly leaves `realSuiteGreen: false`.

Full evidence, twelve stopped vaults/profiles/XDG, six exact recovery keys
and the candidate are off-machine as
`linux-drawing-after-reload-proof-20261105.tar`, 236984320 bytes, verified
GitHub SHA256 `d0e3eb318e129d85daba02df71b2de936fc790bb795b23e1ea6b326c4a2d9fe6`.
The qualification guards are also backed up as
`linux-reload-qualification-guards-20261105.tar`, 20480 bytes, verified
SHA256 `a3ed547683249e820700294ef95492ae775722b44ccbb391f6e82a28405e247e`.

The v2 permanent native gate started automatically and its first 1.14.5 drawing
case passed. Continue through its 22 cases, especially the new reload-then-type
regression, and its original two-/three-device mixed validation. All later
v2 phases remain guarded waiters. No full-suite qualification or 24-hour clock
has started.

### 2026-11-05 23:35 IST — completed native prefix; rename readiness repaired; full prefilters active

The detached v2 campaign completed the 22-case permanent gate, both nine-group
open-peer replays, both forty-group mixed validations (two and three devices),
72 tab closes, four positive local/raw recovery cases, two long-offline history
cases and twelve fresh key-survival pairs. Mixed validation is explicitly not
a 24-hour gate. Its complete-state uploads were verified before relay cleanup
and pruning. The original three-device dirty-reload failure is absent in this
rerun. All evidence uses immutable reload-checkpoint-v1, SHA256
`968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.

Tab close comparisons have zero stuck rows for Mod+W, X and palette on both
versions, with or without YAOS. Recovery coverage: eight text preimages, six
exact raw preimages, four process kills, four recovered copies and two blocked
overwrite attempts; the pre-WAL raw negative control still catches the missing
backup. Offline cases confirmed 611/607 remote pushes over version spans
610/606 while preserving one offline peer edit each. Key survival passed three
seeds per basic_text/kwallet6 backend per public version, twelve first-session
SIGKILLs and twelve recovered unsaved durable prefixes, without a warm setup
quit. Independent later filesystem checks match fifty stopped native/open-peer
vaults, six tab-control vaults, four offline vaults and all 24 key-test vaults.

The first triple phase stopped at 16:09 IST with a harness timeout: Enter did
not commit C's explorer rename. The original experiment captured traces,
screenshots and IDB then. When inspected at 22:49, all three peers still held
the original name and all three writers' texts. The apps were frozen and the
full state backed up before further input. Inspection found a hidden menu's
keyboard scope above the native rename scope despite focus and a correct
contenteditable field. Real Escape released it and triggered native blur/save
to commit; the original failed result was retained. That probe is separate
evidence, not a retroactive pass.

The minimal vanilla immediate-click control committed all twelve renames: it
did NOT reproduce the failure in that simpler setup. Readiness-aware vanilla
controls then committed twelve renames per public version with rename keyboard
ownership observed at Enter. d1f261ab makes the harness wait for native context
menu keyboard readiness before selection and rename ownership before typing.
All actions remain real mouse/key input; no native rename API was invoked and
no oracle was relaxed. Fresh three-peer replays passed on both versions after
that change: six groups/thirty actions, including real C rename and further
input from all three peers, zero violations. All six stopped vaults match their
models. There was no product-source or bundle change.

`post-drawing-plugin-and-triple-20261105-v3` is green: those two triple replays,
all twelve compatibility cases, both actual command/render/search workflows
and both native drawing workflows. Independent stopped-state checks cover all
38 vaults. `campaigns/20261105-reload-rename-v3.json` explicitly selects the
already-passing v2 native/tab/safety/offline/key phases and fresh v3 plugin and
remaining phases. The qualifier still checks the identical bundle/source, every
case/count/version and proof-file hashes. It accepts the completed native
prefix and refuses to create a preflight while full-prefilters is incomplete.

Current active queue: `yaos-post-drawing-full-prefilters-v3`, results
`post-drawing-full-prefilters-20261105-v3`. Typecheck, full lint, dependencies,
clock guard and oracle tests passed; full client tests are running (no failure
markers at 23:34). The 62/745 engine sweeps are still pending. Ordered waiting
successors are `yaos-post-drawing-{switch-matrix,edit-matrix,fileops-matrix,
release-soak}-v3`, with fresh pdsm3/pdem3/pdfm3 labels and release label
post-drawing-release-v3. Their immutable snapshots are individually syntax
checked. Release uses the committed campaign manifest, then requires at least
24 actual random-session hours. No 24-hour clock or owner trial has started.

034811c6/c09be08f add scoped Linux freezing after diagnostic capture for failed
file-operation/drawing/plugin-workflow runs and permanent validators, with a
soak-supervisor fallback. Only explicitly named bench profile processes and
their descendants receive SIGSTOP; unrelated processes are excluded. The
negative scoping guard rejected an invalid name and sent zero signals for two
nonexistent names. A future failure records roots/processes/missing names in
frozen-processes JSON. Original data failures remain root/fix/regression blockers.

Current verified private full backups (each also has a checksum asset):

| Asset | Bytes | GitHub SHA256 |
| --- | ---: | --- |
| linux-native-gate-after-reload-20261105.tar | 648734720 | 19b8fd8435e7c9421b4430351c2f3d02e9334588e5579cc6aef926ae412e3410 |
| linux-after-reload-tab-close-20261105.tar | 51537920 | bc32d7e1939a615e33e1f51cea9d1029d6051f19c7985505601c79fb1e78f932 |
| linux-after-reload-safety-20261105.tar | 125655040 | c5b67f3ae2fda149606a6387fd4ab4d9593755eb569f988458c4d64b46d8555b |
| linux-after-reload-offline-20261105.tar | 54210560 | ba1164790cc096da0ddfe119d8628aa9c01a8676d639cb0a936d5946675572cb |
| linux-after-reload-key-survival-20261105.tar | 298670080 | a52011deba5ca755afcde7cd73942f3597e3fac7c8c7d6b52bae5afedbc2621c |
| linux-three-peer-native-rename-timeout-20261105.tar | 39004160 | 42e198bab1c3707792f27b9293ccb52ac238a6775f5977ff53fa768192de4cd0 |
| linux-three-peer-rename-scope-probe-20261105.tar | 18554880 | 8f51f93af141908be8e8e7324fa6456ea7b66369ac5fa91746212587314c85a5 |
| linux-native-rename-controls-20261105.tar | 14192640 | e97d37f6a1a59a8f2e2c708b13c8d036c032d2aaeaac84c1ead6a62bd89300b8 |
| linux-rename-continuation-queues-20261105.tar | 30720 | 713e023b0a634a09c6740aab2edef07a789b3e0e9339078f6999fa15c28463b9 |
| linux-plugin-and-triple-after-reload-20261105.tar | 611215360 | 5357c95cedf7b86662b8c380800102095a3036f12c647ce9fb42c27caf3ec9aa |

These include complete stopped profiles/vaults/XDG and exact recovery keys;
the key-survival backup also contains the isolated bench wallet and its
generated bench-only password. No owner vault/profile/wallet was included.


## 2026-11-06 00:01 IST — test/model contracts repaired; ordered v4 continuation

The v3 full client prefilter failed six tests: five blob planner fixtures used
inconsistent content hashes and raw fingerprints (or inconsistent sizes for the
same bytes), and the binding fuzz test counted legitimate native save/reload
snapshots as typing uploads. After correcting that accounting, seed 31 exposed
that the simulated body worker ignored save marks entirely. These were fixture
and recorded-host-model defects; no new real-app data failure was observed.
1361f3ab makes the blob fixtures coherent, counts reload snapshots independently,
and models production save ancestry in the simulated body worker. The original
convergence, undo preservation, no-trash and planner budget assertions remain.
Focused tests, all forty binding fuzz seeds, typecheck, targeted lint and dependency
checks passed. The production rebuild is byte-for-byte identical to the tested
candidate: SHA256 `968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.
The preserved rebuild and explicit identity proof are under
`results/prefilter-contract-investigation-20261105` in the isolated bench.

85ae687f permits retained native evidence only with this byte-identity proof,
an ancestor rebuild commit, exact current source tree and changed-file list,
and changes restricted to tests/test fixtures/simulator code. Application runtime
source changes still invalidate this route. Six negative controls reject absent
proof, wrong bundle/tree/file list, false identity and changed preserved bytes.
The full qualifier accepted the completed native prefix and stopped at the
unfinished full prefilters without creating a preflight.

Active ordered services are now `yaos-post-drawing-{full-prefilters,switch-matrix,
edit-matrix,fileops-matrix,release-soak}-v4`; immutable snapshots are under
`run/queue-snapshots`, each syntax checked. The first waits on the already-green
plugin/triple v3 phase; the rest wait on their new v4 predecessor. Campaign
`20261105-prefilter-contract-v4.json` explicitly retains the same-bundle native
proof and selects fresh remaining phases. Full prefilters rerun all eight tasks
with jobs=1; the remaining broad coverage is 264 switch rows, 96 edit rows and
60 file-operation sessions. The failed/blocked v3 services were killed without
rewriting their historical result statuses. The verified heartbeat watches v4.
No 24-hour clock or owner week has started.


The investigation and v4 queue snapshots are privately backed up in
`linux-prefilter-contract-repair-20261106.tar` (1,187,840 bytes), verified against
GitHub SHA256 `f21cf76838e3ec6ad705734b158081dfdc8a81a24d38b23766b63d30d1c47e33`.
4ce30c77 closes the same failure-preservation gap in the older switch and edit
matrix wrappers: diagnostics finish before failed apps are frozen, and successful
runs still shut down normally. A synthetic process control verified the helper
stopped exactly the selected bench-shaped root plus its child and observed both
in Linux stopped state; both were killed after verification. This tests process
selection and freezing, not a new real-app scenario. The existing negative
scoping controls remain valid. Full prefilters currently passed five tasks and
are running the full client suite; engine sweeps and all broad matrices remain
pending. There has been no candidate bundle change.


At 00:11 IST, the v4 full client suite completed: all 214 files passed, exit 0,
638.6 seconds. Typecheck, full lint, dependency checks, clock guard and oracle
checks also passed. The 62-unit engine sweep has begun with one worker and full
default seed counts, followed by the 745-run encrypted sweep. These are
prefilters; the 264/96/60 broad native matrices and actual 24-hour gate remain
pending. The matrix preservation backup is privately verified as
`linux-matrix-failure-preservation-20261106.tar`, 30,720 bytes, SHA256
`57d1b9b81e0ef020258cca1e310fae56fe37ce08cd3ae718d562b9ff39de8528`.


## 2026-11-06 00:42 IST — hostile generator contract correction

The v4 engine sweep finished 61/62 units green (1,685.8 seconds). The only failure
was the hostile-member generator's `nsInvalid` case, at six of twenty seeds.
Its supposed kind mismatch was a blob at `notes/hostile.md`; the namespace now
intentionally permits opaque blobs at Markdown paths for encoded drawings. The
generator therefore submitted a valid create with no uploaded blob and expected
it to be ignored. The one-action seed-7 replay reproduced that failure before
correction. No new actual Obsidian failure was observed.

96e5f16a changes that generated fault to markdown at `notes/hostile.png`, which
remains an invalid kind/path combination. All existing rejection, convergence
and quiescence assertions remain. The minimized one-action replay now passes
and is committed as a permanent simulator regression. Both full hostile-member
sweeps passed: twenty unencrypted seeds and five encrypted seeds. Typecheck,
targeted lint and dependency checks passed. The production rebuild is again
byte-for-byte identical to the native-tested SHA256 `968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.
The new preserved rebuild and six-file test/model-only source proof live under
`results/hostile-generator-contract-investigation-20261106`.

The old failed phase is retained. A fresh v5 campaign reruns all full prefilters
before the ordered switch/edit/file-operation matrices and actual 24-hour gate.
It retains only the explicitly selected same-bundle green native phases. The
client-prefilter backup is verified privately as
`linux-client-prefilters-green-20261106.tar`, 40,960 bytes, SHA256
`ec9409e19807ff9dadc9f625adef05a295feb25b7361204295ae76c84155da1c`.
No 24-hour clock or owner trial has started.


Fresh services `yaos-post-drawing-{full-prefilters,switch-matrix,edit-matrix,
fileops-matrix,release-soak}-v5` are active in the same strict predecessor order,
with pdsm5/pdem5/pdfm5 and post-drawing-release-v5 labels. The full-prefilter
source guard accepted the new preserved byte-identity proof and rejected the
stale four-file proof. Qualification accepted all completed native evidence and
stopped at unfinished v5 full prefilters, without producing a preflight. The
heartbeat was observed watching the new chain. Typecheck, full lint, dependencies,
clock guard and oracle tests passed again; full client tests are running.

Failed v4 logs, exact before/after replay evidence, both hostile sweeps, build
identity proof, preserved rebuilt bytes and immutable v5 queues are privately
backed up as `linux-hostile-generator-contract-repair-20261106.tar`, 1,177,600
bytes, verified GitHub SHA256
`1fd05afb003af6747ddc10afcc7f8280948afabb1561acb2cce0938336fe7c60`.
The old v4 failed/blocked services were killed without rewriting historical
statuses. No actual Obsidian test is running concurrently with prefilters.


At 00:54 IST, v5 full client tests passed: all 214 files, exit 0, 636.9 seconds,
including the new one-action hostile-generator regression. The other five early
prefilter tasks also passed. The complete 62-unit sweep restarted with the
corrected generator, still jobs=1 and full default seed counts. The 745 encrypted
runs and broad real-app matrices remain waiting. Candidate bytes are unchanged.


At 01:22 IST, all 62 v5 engine units passed, wall 1,676.0 seconds. The corrected
hostile-member sweep passed all twenty seeds within the complete run; its
suite-1 counterpart also passed all five. Both measured 1,000-seed replay and
stale-epoch checks passed. The 745-run encrypted sweep has begun across all nine
matrices, with one worker, suite1 crypto and scaled checkpoints. All seven
completed prefilter tasks are green; broad native matrices and the 24-hour gate
remain waiting for the final prefilter task.

The v5 client prefilter logs are privately verified as
`linux-client-prefilters-green-v5-20261106.tar`, 40,960 bytes, SHA256
`2d100110466f3b0346616c3b2ad7509611eb9e615dee836b9d3c181cd91ddb73`.


The complete green engine sweep is privately backed up and verified as
`linux-engine-sweep-green-v5-20261106.tar`, 20,480 bytes, GitHub SHA256
`c73482e96f5895009a6ece868ab0cd1af31550dec2280cbd93b31333c1bd511d`.
At 01:46 IST, the encrypted runner has reported 250/745 completed seeds. It
validates all matrix invariants and fault-hit counters after finishing the
seeds, so that count is progress rather than a pass. No native matrix or
24-hour run has begun. The heartbeat remains current and the machine healthy.


## 2026-11-06 02:06 IST — require stopped-state proof for broad matrices

A harness review found that broad switch/edit/file-operation rows checked their
oracles before the matrix quit its apps, without a final stopped-vault comparison.
Qualification now additionally requires 148 stopped-device checks: both devices
for each of twelve switch families, two edit matrices and sixty file-operation
sessions. Switch/dirty-switch and edit experiments preserve raw SHA256 hashes
from their independent final text models; file-operation sessions already persist
an exact final model. The qualifier checks the full file list and every raw file
hash, rejects unresolved model inputs and still-running apps, and includes the
resulting proof-file hashes in preflight. No app API supplies expected file bytes.
The existing native oracles and all case/coverage counts remain required.

The new oracle accepts valid expected content (including an empty modeled vault)
and rejects shutdown text loss, extra files, missing files and a raw-byte mutation
that UTF-8 decoding would conceal. All twelve oracle tests and full lint passed.
It also independently checked two retained, stopped real-app vaults from
pdn2-open-1145: 49 exact files on each. That is a helper/integration check using
existing native evidence; the 148 broad comparisons have NOT run yet. Guard
results are under `results/stopped-oracle-guards-20261106`.
The candidate bundle is unchanged. The 745-run encrypted prefilter is still
running; broad native matrices and the 24-hour clock have not started.


## 2026-11-06 02:15 IST — all full prefilters green; native switch matrix starting

All eight v5 full-prefilter tasks passed. The encrypted sweep completed all 745
seeds across nine matrices with clean invariants, token-work, RealWork, targeted
fault-hit and checkpoint coverage checks, wall 3,198.3 seconds. The complete
62-unit engine sweep and 214-file client suite were already green. These remain
prefilters; they do not replace actual Obsidian proof.

`yaos-post-drawing-switch-matrix-v5` is now admitted to its 264-row native matrix.
The 96 editing rows, 60 file-operation sessions, independent qualification
(including 148 stopped-vault comparisons) and actual 24-hour mixed-session gate
remain in strict order. No 24-hour clock or owner trial has started.
The new stopped-oracle guard backup is verified privately as
`linux-stopped-oracle-guards-20261106.tar`, 81,920 bytes, SHA256
`d0074d500ee23db1be9be3fec9232004c33924b7fff97215c08c75ae61f7ee8f`.


At 02:23 IST, the first thirteen actual Obsidian 1.14.5 switch runs are green:
250 observed load-gap events, zero document opens inside a gap and zero oracle
problems. Both bench devices are running with the expected pinned plugins and
candidate. The first case's expected-file list matches all fifty files in the
independent generated garden. The stopped-state checker was also exercised
against this live real app: it rejected it and created no passing proof. The
separate earlier stopped pdn2-open case had 49 modeled files after its actions;
these are different corpora, not a changed file-list requirement.

The complete eight-task prefilter phase is privately backed up and verified as
`linux-full-prefilters-green-v5-20261106.tar`, 81,920 bytes, GitHub SHA256
`295aefc1617100afb94146f14acaf6ff4bec0dca7709bc345aa62ae67a665e7e`.
All remaining native rows, final stopped-state qualification and the actual
24-hour run remain outstanding. The 24-hour clock has not started.


## 2026-11-06 02:38 IST — first complete native switch family backed up

Obsidian 1.14.5 small-note switching passed all forty runs: 725 observed native
load-gap events, zero document opens in gaps and zero oracle problems. After
both apps stopped, independent Node fs checks matched all fifty modeled files
on each vault. Both installed plugin bundles match SHA256
`968395e4057888c69c1832bd8508b13240f4622df9a94be5957c1fc857ebfae8`.
The queue has moved to the two-million-character hub family on 1.14.5.

Complete stopped profiles, vaults, device configs, XDG state, exact recovery key,
immutable candidate and all case evidence are privately backed up as
`linux-switch-v5-1145-small-20261106.tar`, 56,637,440 bytes, verified GitHub SHA256
`4c6d6679d1106499fda529c60227df9f3620f80bba0c52d0191fc499b20a3c1a`.
No passing profile or relay namespace has been pruned. The separate live-app
oracle rejection proof is also privately verified as
`linux-stopped-oracle-live-control-20261106.tar`, 20,480 bytes, SHA256
`64d7ba67c9ed9a968ceba700d40058a604dd04c86ad0488cb4806dca2c790512`.
The remaining 224 switch rows, 96 edit rows, 60 file-operation sessions,
qualification and actual 24-hour run remain outstanding.


## 2026-11-06 03:08 IST — native load sampling failure isolated

Switch v5 stopped at h2m seed 13/gap 150 after 64 passing rows and one
`transient-wrong-text` result. At click 32, the 60 ms sample read the old 4,108-char
note under the next note's path. Trace ordering is explicit: native onLoadFile
1055022, sample 1055084, native setViewData 1055086, CodeMirror replacement
1055093, YAOS openDoc 1055097. The final 150 ms sample was correct. Both frozen
vaults match all fifty original files byte-for-byte; no disk change, bad attach
or premature open was observed. Twelve bench processes were frozen and the
full state backed up before they were killed without resuming. The failed
result remains failed; it is not retroactively counted as a pass.

A vanilla control with zero community plugins and a 2M note passed sixty clicks
and did NOT reproduce this early sample. A 20M vanilla note then reproduced it
seven times: every early old-text sample preceded setViewData by 16–28 ms;
all final samples and disk bytes were exact. This proves the native loading
transition, not that the simpler 2M vanilla run failed. The sampler now records
native lifecycle state in the same renderer task. An early sample is classified
as pending only when the current leaf has a recorded load not yet reaching
setViewData and its editor exactly equals the previous note's independent
expected text. Empty, truncated, unknown and post-load wrong text still fail.
The final sample, disk, attachment and premature-open checks remain strict.

All thirteen oracle tests passed. A fresh corrected vanilla 20M control passed
twenty clicks, recorded four native pending transitions, and has exact stopped
vault bytes. A fresh old-build corruption mutation is still pending before
trusting the amended oracle on the candidate. No application source or bundle
changed. The broad v5 chain is blocked; no 24-hour clock has started.

Verified private captures:
- `linux-h2m-transient-wrong-text-20261106.tar`, 63,498,240 bytes, SHA256
  `b38ac57559eabb67803e4e3e352fed711241bcb47aeb2aeb7b743b64da399ed6`.
- `linux-vanilla-native-loading-controls-20261106.tar`, 91,596,800 bytes, SHA256
  `99592114c242f37de3e878e3949e7e55af5feab30b6d01f7bb8a254dfd7d242a`.


## 2026-11-06 03:18 IST — amended sampler still detects real corruption

The fresh original-build negative control on 9c4a0b55 failed with 526 problems,
including actual file swaps, wrong editor text, peer divergence and wrong-file
attachments. It measured 51 loads, 22 loads with workspace events in the gap and
22 premature opens. The existing mutation validator independently required both
wrong-file attachment evidence and a physical empty/swap; it passed. Both apps
were frozen, backed up, then killed without resuming. This proves the native
loading classification does not authorize the original corruption.

The unchanged candidate then passed the seed-13, gap-150, 2M-hub, stress-2 replay
on both public versions. They observed 5/8 load-gap hits, zero premature opens
and zero problems. All four stopped vaults match fifty modeled files each, and
all installed bundles match the native-tested 968395e4…57ebfae8 SHA256.
`native-loadgap-candidate-proof-20261106-v1/confirmation.json` binds these cases,
the vanilla before/after control, mutation evidence, module/experiment/test
hashes and thirteen passing oracle tests. Qualification explicitly checks these
controls and rechecks the four stopped candidate vaults before admitting the
new campaign. Full lint also passed.

Campaign `20261106-native-loading-v6.json` retains the already-green full
prefilters and targeted same-bundle native phases. Fresh switch/edit/file-op
phases will rerun the complete 264/96/60 matrices under pdsm6/pdem6/pdfm6 labels;
the failed v5 phase is not accepted retroactively. Final qualification still
requires all 148 broad stopped-vault checks. No product source or bundle changed,
and no 24-hour clock or owner trial has started.

Additional verified private archives:
- `linux-native-loading-classification-proof-20261106.tar`, 60,037,120 bytes,
  SHA256 `bcf8390a86ab6b9d97d1a9d917a13d7d725da964d87d32a2f3b801a64436e1ad`.
- `linux-native-loading-oracle-mutation-20261106.tar`, 169,472,000 bytes,
  SHA256 `50474e41eb37ce2e2e9c2c128affd273f83c20eae724edc2865ba48e32ca25e6`.


At 03:23 IST, the fresh v6 chain is active:
`yaos-post-drawing-{switch-matrix,edit-matrix,fileops-matrix,release-soak}-v6`.
The switch phase depends on the already-green full-prefilters v5; the remaining
phases wait in strict order. Source guards still use the six-file test/model
byte-identity proof. The first two pdsm6-1145-small rows passed with 21 measured
load-gap hits, zero premature opens and zero problems. The heartbeat was observed
watching the new chain. Old v5 and completed control service processes were
killed without changing their historical result statuses.

Qualification guard controls rejected a forged sampler-module hash and rejected
using the candidate hash as the corrupting mutation build. The real new prefix
accepted all completed proofs, rechecked four stopped candidate vaults, and
refused a preflight at the still-incomplete switch phase. None of these checks
created a passing preflight. Guard details are under
`results/native-loading-qualification-guards-20261106`.

Complete positive replay states (four stopped profiles/vaults/XDG, exact recovery
keys and candidate bytes), control proof, qualification guards and immutable v6
queues are privately backed up as
`linux-native-loading-candidate-proof-20261106.tar`, 58,183,680 bytes, verified
GitHub SHA256 `e1b076000d6fa9d498a4f8a34d1f2610d3f4ae305b6f68650dab2fec2b1f793c`.
No 24-hour clock or owner trial has started.


## 2026-11-06 04:06 IST — KDE suspend interrupted the bench; awake guard added

The v6 small-note matrix completed twenty clean rows (323 measured load-gap
hits, zero premature opens/problems) before a setup CDP request timed out.
The system journal identifies the interruption: PowerDevil requested suspend at
03:36:59, the kernel entered sleep at 03:38 and resumed at 03:56:36. The heartbeat
has the same gap. The matrix froze both apps after the timeout. All fifty files
on each frozen vault matched the originals exactly. The full capture was backed
up before resuming either app. Fresh CDP connections responded on both, both
returned to synced, and normal shutdown left both vaults matching all fifty
modeled files. No application integrity violation was observed. The interrupted
matrix stays failed and will not be counted as complete.

A bench-only `yaos-bench-inhibit.service` now holds logind block inhibitors for
sleep, idle and lid handling. Its active logind entry was checked; no KDE
preference or owner vault/profile was changed. The kernel's successful-suspend
counter is readable and currently 1. Heartbeats now report that counter and the
bench inhibitor PID. Three focused guard tests passed, including rejection of
an advanced suspend counter and incorrect/missing inhibitor. Random-session
group durations now use floored monotonic nanoseconds rather than wall time;
the soak requires this clock basis and invalidates its clock if the kernel
suspend counter changes. This prevents asleep time or a wall-clock jump from
being credited to the actual 24-hour requirement. A short actual-app validation
of the clock/awake path is next; it cannot qualify as the 24-hour run.

Verified private frozen capture:
`linux-native-switch-suspend-interruption-20261106.tar`, 38,420,480 bytes, SHA256
`0e39f4aaae93391e3fa78ff9382b8b9c9ff90a30475b8a79d39ddbcdf9d84b0f`.
No 24-hour clock or owner trial has started.


## 2026-11-06 04:19 IST — awake/monotonic path validated in actual Obsidian

The short real-app mixed validation completed all forty groups with zero
violations and 293,784 ms of floored monotonic active-session time. Kernel
suspend count stayed 1 and the bench block inhibitor remained held. Both stopped
vaults matched all 56 independently modeled files. Full case backup was verified
before deleting this exact synthetic relay namespace and pruning the passing
profiles/vaults/XDG. The summary is validation=true, qualifies24h=false. This
exercise is not credited to the future 24-hour requirement.

GitHub stored digests were checked independently:
- `awake-clock-validation-v1-bootstrap.tar`, 1,075,200 bytes,
  `c5cd99ce50bfba0c126eb2b3c1c006f4f5cc875ebc9c32920965337e6bb936f2`.
- `awake-clock-validation-v1-s1.tar`, 33,955,840 bytes,
  `aa5b816598c421f708c71650e6fd82a8a47aafd10e87a50ad9d01b51d3b189b2`.
- `awake-clock-validation-v1-completed.tar`, 92,160 bytes,
  `810cd3050278e64495e2174a1310741c4337f4f3dffe5da34b5cce8f8cf8ec64`.
- `linux-awake-clock-and-resume-guards-20261106.tar`, 92,160 bytes,
  `f710a8f3949477681d47d86341dd36abc99e6fee44f41e84e21666d4e7e2ff3c`.

The new `20261106-awake-v7.json` campaign retains green same-bundle prefilters and
targeted proofs, including native-loading/mutation controls, and requires this
actual clock validation. The three fresh broad phases record kernel/inhibitor
snapshots at start and end; qualification rejects any changed suspend counter.
The soak also checks the counter before/after cases and requires monotonic group
durations. All 264/96/60 broad cases will run under fresh pdsm7/pdem7/pdfm7 labels.
The interrupted v6 result remains failed. No application source or bundle has
changed. No 24-hour clock or owner trial has started.


At 04:27 IST, ordered services
`yaos-post-drawing-{switch-matrix,edit-matrix,fileops-matrix,release-soak}-v7` are
active. Their immutable scripts require a held bench inhibitor and check each
phase's kernel suspend counter. The first switch phase also waits for the green
awake-clock validation and retained full prefilters v5. Its first four native
rows passed with 116 observed load-gap hits, zero premature opens and zero
problems. The heartbeat reports suspendCount=1 and inhibitor PID 2066768.

Qualification controls rejected changed clock source, an advanced suspend
counter and wall-clock timing. The valid completed prefix still stops at the
incomplete native switch matrix, without creating a preflight. Validation
metadata, actual timing proof, focused guard logs, negative controls and the
four immutable queue scripts are privately backed up and verified as
`linux-awake-validation-and-campaign-20261106.tar`, 215,040 bytes, SHA256
`a10f50e30e42c4f6a83e9ac4d05e0651fc96a45c1ed475ce055cc201c15ff28a`.
No 24-hour clock or owner trial has started.


## 2026-11-06 04:51 IST — first awake native family complete

V7 Obsidian 1.14.5 small-note switching completed all forty rows: 973 measured
load-gap hits, zero premature opens and zero problems. Both stopped vaults match
all fifty modeled files and installed bundle SHA256 968395e4…57ebfae8. Kernel
suspend count stayed 1 with the bench inhibitor held. Full stopped profiles,
vaults, device configs, XDG, exact recovery key, candidate and evidence are
privately backed up as `linux-switch-v7-1145-small-20261106.tar`, 58,183,680 bytes,
verified GitHub SHA256
`48782a595ad5f4de67bfa55454bd0b6783138b63c08a14563a46a13518be84b9`.

The first 2M-hub row passed and recorded three normal native pending-load
samples. An independent trace review places them 32/18/5 ms before setViewData,
with no premature open in any window; final editor, attachment and disk checks
passed. The review is preserved as `native-loading-window-check.json` in the
case. The full 264-row switch phase, editing/file-operation phases and actual
24-hour clock remain incomplete. No owner trial has started.


## 2026-11-06 05:25 IST — awake large-note family complete

V7 Obsidian 1.14.5 switching with the 2M-character hub completed all forty
rows: 1,428 measured load-gap hits, zero premature opens and zero oracle
problems. Both stopped vaults match all fifty independently modeled files;
both installed bundles match SHA256 968395e4…57ebfae8. The kernel suspend
counter remains 1 and the bench inhibitor is held.

Full stopped profiles, vaults, device configs, XDG, exact recovery key,
candidate and evidence are backed up privately as
`linux-switch-v7-1145-h2m-20261106.tar`, 69,949,440 bytes. GitHub's stored
SHA256 was verified as
`a7a99a361914c1eef072de9b87ff445f9f3bf52543b06fcc4a3d283d439911af`.
The stress family is running next. The broad phases and actual 24-hour gate
remain incomplete; no owner trial has started.


## 2026-11-06 05:32 IST — awake stress family complete

All twenty Obsidian 1.14.5 stress rows passed with two CPU workers active.
The last seeds exercised two native load gaps; neither opened YAOS's document
before the native load completed. There were zero oracle problems. Both
stopped vaults match all fifty independent modeled files and the exact
candidate bundle; suspend count stayed 1. The modest gap count is recorded
as measured, without attributing the other eighteen runs' passes to gap coverage.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1145-stress-20261106.tar`, 33,812,480 bytes, verified GitHub
SHA256 `df4ef67b0c32d7e8afa6c55052e42c91077132c00e45ec348f867711a5a0ffec`.
The second vault-seed family is running. No 24-hour clock or owner trial has
started.


## 2026-11-06 05:40 IST — second vault seed complete; dirty switching started

The 1.14.5 hub3 family (vault seed 3) passed all twenty rows with 371 measured
native load gaps, zero premature opens and zero problems. Both stopped vaults
match all fifty independent modeled files and the exact candidate bundle.
Suspend count remains 1. Full cold state is privately backed up as
`linux-switch-v7-1145-hub3-20261106.tar`, 38,174,720 bytes, verified GitHub
SHA256 `fa183cd5daf577ba101a1eb97f44016024b3f12e4b5c47fb71624641bc8064be`.

The first four families total 120 passing rows and 2,774 measured gaps. The
next two families type before immediate switches/closes (six seeds × forty
rounds each, ordinary and 2M hub). Obsidian 1.15.0 follows in the same queue.
The complete broad suite, actual 24-hour gate and owner week remain pending.


## 2026-11-06 05:55 IST — ordinary dirty-switch family complete

All six 1.14.5 dirty-switch seeds passed their forty rounds each: 240 real
input rounds, 227 measured load gaps, zero premature opens and zero problems.
Checks after every round preserved the modeled typed tokens and complete file
list; the peer converged. After normal shutdown, both vaults match all fifty
final modeled files exactly, including the final seed's typed tokens. Both
installed bundles match the candidate and suspend count remains 1.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1145-dirty-20261106.tar`, 32,296,960 bytes, verified GitHub
SHA256 `a44dc1a8a536f9b18af0a164e19bd4d55ed5922ff7eec55e8a43f0ad2858a546`.
The 2M-hub dirty-switch family has started. V7 totals 126 passing matrix rows
and 3,001 native load-gap hits. No 24-hour clock or owner trial has started.


## 2026-11-06 06:09 IST — complete 1.14.5 native matrix; 1.15.0 started

The last 1.14.5 family, dirty switching with a 2M-character hub, passed all
six seeds and 240 rounds: 211 measured native load gaps, zero premature opens
and zero problems. Both stopped vaults match all fifty final independently
modeled files and the exact candidate bundle. Suspend count remains 1.
Full cold state and evidence are privately backed up as
`linux-switch-v7-1145-dirty-h2m-20261106.tar`, 38,983,680 bytes, verified GitHub
SHA256 `f4741064ce984aa3d0e7743c0475bd2b513bc4a441e9b9c5e2b10953c6761146`.

This completes all six 1.14.5 families: 132 passing rows, 480 dirty-input
rounds, 3,212 measured load gaps and zero premature opens/oracle problems.
All twelve stopped family-device vaults were independently checked against
their final models, with full state privately backed up and digests verified.
The 1.15.0 small-note family is running (first two rows passed). This completes
half of the native-switch rows, not half of the entire release gate. Editing,
file operations and the actual 24-hour gate remain incomplete; no owner trial
has started.


## 2026-11-06 06:30 IST — 1.15.0 small-note family complete

All forty 1.15.0 small-note switching rows passed: 618 measured native load
gaps, zero premature opens and zero oracle problems. Both stopped vaults
match all fifty independent modeled files and the exact candidate bundle.
Suspend count remains 1 with the bench inhibitor held.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1150-small-20261106.tar`, 60,672,000 bytes, verified GitHub
SHA256 `35438a97ea59de75cc86d335e257dfad8cdbffc7a34c4b755aa63bc6e42a64ea`.
The 1.15.0 2M-hub family is running; its first row passed with 24 native load
gap hits. The complete suite and actual 24-hour gate remain incomplete; no
owner trial has started.


## 2026-11-06 07:00 IST — 1.15.0 large-note family complete

All forty 1.15.0 switching rows with the 2M-character hub passed: 1,034
measured load gaps, zero premature opens and zero oracle problems. Both
stopped vaults match all fifty independently modeled files and the exact
candidate bundle. Suspend count remains 1 and the bench inhibitor is held.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1150-h2m-20261106.tar`, 72,386,560 bytes, verified GitHub
SHA256 `98cc2c4092c05be2f787b211e39e18f025c085d9801b3d17245acecb8dbfd00b`.
The 1.15.0 stress family is running next. The first eight completed families
total 212 passing rows and 4,864 native load-gap hits. The complete broad
suite and actual 24-hour gate remain incomplete; no owner trial has started.


## 2026-11-06 07:09 IST — 1.15.0 stress family complete

All twenty 1.15.0 stress rows passed with two CPU workers active. Later seeds
exercised two measured native load gaps; both had zero premature opens. There
were zero oracle problems. The other eighteen rows are recorded as passes,
without claiming they exercised that timing. Both stopped vaults match all
fifty independently modeled files and the exact candidate bundle. Suspend
count remains 1 with the inhibitor held.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1150-stress-20261106.tar`, 36,341,760 bytes, verified GitHub
SHA256 `7fc991ed8022e48155c5e240be5110ebd58eceeef115d2460c4b4776daf8a04e`.
The 1.15.0 second vault-seed family is running. The complete broad suite and
actual 24-hour gate remain incomplete; no owner trial has started.


## 2026-11-06 07:18 IST — 1.15.0 second vault seed complete

All twenty 1.15.0 hub3 rows (vault seed 3) passed: 326 measured native load
gaps, zero premature opens and zero oracle problems. Both stopped vaults
match all fifty independently modeled files and the exact candidate bundle.
Suspend count remains 1 with the bench inhibitor held.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1150-hub3-20261106.tar`, 40,714,240 bytes, verified GitHub
SHA256 `cf4ec570038a474f448ee7406bb0199bde1d362585aeaf560d0312b8d6948f6e`.
The ordinary dirty-switch family is running next, followed by dirty switching
with the 2M hub. The first ten families total 252 passing rows and 5,192 load
gap hits. The complete broad suite and actual 24-hour gate remain incomplete;
no owner trial has started.


## 2026-11-06 07:31 IST — 1.15.0 ordinary dirty switching complete

All six 1.15.0 ordinary dirty-switch seeds passed their forty rounds each:
240 real input rounds, 45 measured native load gaps, zero premature opens
and zero oracle problems. Both stopped vaults match all fifty final modeled
files exactly, including typed tokens. Both installed bundles match the
candidate, and suspend count remains 1.

Full cold state and evidence are privately backed up as
`linux-switch-v7-1150-dirty-20261106.tar`, 34,805,760 bytes, verified GitHub
SHA256 `e00e075e1f1c083432d946b0034434c2fd64f0a623990d86d44df2d9a49445c1`.
The final native family, dirty switching with the 2M hub, is running. V7 has
258 passing matrix rows and 5,237 native load-gap hits. The complete broad
suite and actual 24-hour gate remain incomplete; no owner trial has started.


## 2026-11-06 07:49 IST — native matrix complete; concurrent-edit conflict blocks release

V7 completed the full native-switch matrix with status exit 0: all 264 rows
across both public versions, 960 dirty-input rounds, 5,274 measured load gaps,
zero premature opens and zero oracle problems. Each of the 24 stopped
family-device vaults matched its final independent model. A completion audit
also checked every expected seed/gap pair and each underlying case result.
The final 1.15.0 dirty-h2m family passed 240 rounds and 37 gaps; its full cold
backup is `linux-switch-v7-1150-dirty-h2m-20261106.tar`, 41,543,680 bytes,
verified GitHub SHA256
`e89cff8b41505bb71cbd34cec9b69bf116d352b7284711319835d1468e4ac73f`.
All native matrix evidence, provenance and the completion audit are backed up
as `linux-switch-v7-complete-evidence-20261106.tar`, 268,113,920 bytes,
verified GitHub SHA256
`ef1b89b3b42682005e026fb27eac2e43af1e1ab5023ac4e0b2d676a00b6c0237`.

The automatically following editing matrix failed its first concurrent seed
on 1.14.5: B created a conflict copy after its first two characters while A
was typing at the opposite end. The canonical files matched the model, but
the extra copy is a genuine integrity failure until repaired. The harness
froze all twelve scoped app processes. Full profiles, vaults, XDG, device
configs, exact recovery key, traces, IndexedDB and candidate were archived
before killing those frozen processes without resuming them. Verified private
backup: `linux-concurrent-edit-conflict-20261106-v1.tar`, 26,664,960 bytes,
SHA256 `549d2cbeef84eecd60de2caddf6a0ad96e51276ecc76b71d7620cbbe67620a10`.
The editing phase stays failed and both downstream phases stopped. No 24-hour
clock or owner trial has started.

Trace B posts its first bodyPush at 71 ms and bodySaveMark(version=0,
pending=first-character) at 72 ms. BoundDocs retained post-change texts only;
the initial attachment's version 0 was absent, so the save mark could not
resolve. The reconciler consequently treated that native save as an outside
edit and copied it. Two focused unit regressions reproduce missing initial
history after a fresh attachment and after reopening at a nonzero version.
Both fail on original source and pass when attachment text is retained;
all fifteen BoundBody tests pass. Initial test-harness attempts omitted the
attachment's format-classification dependency and are retained separately;
the valid before/after evidence is unit-before-v2.log/unit-after-v2.log.
The candidate retains the initial text within the existing 512-version bound.
Real-app proof and a permanent native regression are still required; this is
not a proven fix yet. Any product change requires fresh same-bundle suite and
24-hour evidence.


## 2026-11-06 07:59 IST — initial-save candidate and native minimization

Candidate source `4a7c93df` retains the actual attachment version's text before
the first body entry, within the existing 512-text bound. Typecheck, lint,
dependency and no-real-time guards passed; all fifteen focused BoundBody tests
passed (unit-after-v3.log). The immutable production candidate is
`builds/initial-save-history-v1`, SHA256
`8b9b03c50f43e55a610d9aeaf6950e8577bebdb3d2727d6540b7db9839f2e06f`.
It has not yet passed native validation or the release gate.

A short `first-save` scenario uses the same real input, independent editor/
disk oracle and native window-focus proof as concurrent editing: B types two
characters at the start while A types six at the end. The first two old-bundle
control seeds passed while exercising initial-version marks, demonstrating
that the later reconciliation timing also matters. An expanded old-bundle
control (`initial-save-negative-20261106-v2`) failed seed three after six total
typed characters with a conflict copy. Its scenario trace, IndexedDB and disk
artifacts were captured before the harness froze all twelve processes.

The control wrapper exited immediately afterward. Systemd's control-group
termination then resumed/terminated the frozen children before the full
physical archive, and both app mains generated coredump journal records.
This limits that archive: it is explicitly post-unit-exit physical state,
not a pristine frozen capture. The original full concurrent failure was
already archived while frozen and remains intact. The v2 scenario artifacts,
remaining physical profiles/vaults/keys and the service journal are backed up
as `linux-initial-save-negative-post-unit-exit-20261106-v2.tar`, 25,845,760
bytes, verified GitHub SHA256
`90cb22faabcce477d4fd6fa3998fa9b05b3a4ca7ef37c53c218507528ed32b37`.
A v3 control wrapper now remains alive on failure, preserving its frozen
children until an independently verified full backup. It is running.

The permanent native gate is being extended to require six minimized seeds
per public version, actual first-push/initial-version pending-save windows,
an actually failing different bundle, and exact stopped vault models. Its
new trace guard has two focused tests including rejection of acknowledged,
empty, pre-push and unrelated-view marks. The complete native gate now
requires 24 cases instead of 22; broad editing defaults retain all 48 cases
per version. No old-bundle result qualifies the new candidate. No 24-hour
clock or owner trial has started.


## 2026-11-06 08:08 IST — minimized first-save fix proven on both versions

The corrected v3 mutation control failed seed eleven after seven typed
characters. Its twelve processes stayed frozen under the corrected wrapper
until the full archive was verified. Only then were those exact processes
killed without resuming. The copy is exactly the first native saved character
plus the original note; its trace contains the initial-version pending-save
window. Verified private full frozen backup:
`linux-initial-save-negative-frozen-20261106-v3.tar`, 32,409,600 bytes,
SHA256 `6a33ecefaef7b11cc4ac8c6d1b64826d2027574cf11a9c4ee19f88892a0a5ede`.

Candidate `initial-save-history-v1` (8b9b03c5…39f2e06f) passed six minimized
seeds on each public version: twelve cases, twelve actual first-push /
initial-version pending-save windows, 96 typed characters, zero violations.
All four stopped vaults match all fifty final independently modeled files.
Suspend count stayed 1. Full profiles, vaults, XDG, device configs, exact two
recovery keys, candidate and evidence are privately backed up as
`linux-initial-save-candidate-proof-20261106-v1.tar`, 48,496,640 bytes,
verified GitHub SHA256
`0b7ea9e17c4eb3d9384705593dffd84f5171f4c6f88a2c6eee142a5714d8b50a`.

The standalone native validator accepted the valid proof and rejected four
altered captures: removed native save-window evidence, a missing seed, a wrong
final file hash, and the candidate bundle masquerading as its own mutation
control. Logs and confirmation are in
`results/initial-save-validator-guards-20261106`.
The immutable candidate and focused investigation/bootstrap scripts are also
privately backed up as `linux-initial-save-candidate-bootstrap-20261106.tar`,
1,136,640 bytes, verified GitHub SHA256
`12c718e2a6ddb783ed100c07cf48a979aa1da32cc52936e70b9e31f95408f8d2`.

A separate fresh run now repeats the original sixty-second concurrent-edit
scenario at seeds 1 and 2 on both versions, with the same strict oracle and
native focus minimum. It runs as `yaos-initial-save-concurrent-proof-v1`.
The minimized regression is green; the longer proof and fresh full
same-bundle suite remain pending. No 24-hour clock or owner trial has started.


## 2026-11-06 08:16 IST — longer proof hit an explorer harness failure before typing

The first longer concurrent case stopped before typing: the harness could not
find the target explorer row on B. Both canonical vaults matched the model,
with no conflict notice/copy. Both apps stayed frozen until a full archive
was verified: `linux-concurrent-explorer-harness-failure-20261106-v1.tar`,
26,214,400 bytes, GitHub SHA256
`9557b36c691e0b3d7333cea26a1dbc5fc5881e4bcd260796e5aeefec93099f1f`.
The failed run stays failed and proves no sixty-second editing coverage.

After backup, the exact pair was resumed for layout inspection and native
wheel probes. Wheel input made the virtual row appear. The original helper
then succeeded when replayed, so the intermittent failure's exact trigger was
not reproduced. Its existence-only test did return true for a row centered at
y=1037, outside the visible explorer pane. Navigation now requires a row
center inside the visible pane, moves the native pointer into that pane and
retries a missing-row lookup at most twice before failing. The actual click,
text checks and filesystem oracle are unchanged. Both apps were closed
normally after the probe; both stopped vaults matched all fifty original
modeled files. Inspection/probe logs are retained alongside the failed case.

The simulator's worker mirror now retains the attachment version too, matching
the recorded real first-save contract. The focused BoundBody/binding-fuzz
prefilters, typecheck and lint passed. This model correction does not stand
in for real proof. A new immutable production build will verify byte identity
with 8b9b03c5…39f2e06f. Fresh native controls and minimized/longer confirmations
will use the corrected navigation, before the new full campaign.

Campaign `20261106-initial-save-v8.json` names fresh evidence for every phase
of the new exact bundle. Qualification requires the twelve first-save native
cases and rechecks their four stopped devices, binds the proof to its current
collector/validator/test sources and requires 24 permanent native gate cases.
Its native-loading labels are explicit and fresh. No new full-suite phase or
24-hour clock has started, and no owner trial has started.

## 2026-11-06 09:22 IST — queued native save can read a re-dirtied editor

The strengthened first-save proof passed twelve cases (fourteen fresh-note
attempts, 112 typed characters, twelve unrepaired save/continued-input windows)
on both pinned versions, with four exact stopped vaults. Its private archive
`linux-initial-save-bounded-candidate-proof-20261106-v2.tar` is 50,636,800 bytes;
GitHub digest `50499e7d93780f303f0ccd51a41a776821d473ffdcb05ddfd95719c1bf168ff7`.
The bounded old-build control failed on its first attempt after three keys;
its pristine frozen archive is `linux-initial-save-bounded-negative-20261106-v7.tar`,
26,583,040 bytes, digest
`2a7f5e2bd4d2f28faf6a5d0df575c2c025b718b43ca432e64cb472bbf3469938`.

The longer sixty-second concurrent replay passed both 1.14.5 seeds but failed
on 1.15.0 seed 1 after 210 native typed characters. Canonical files matched
the independent model, but a spurious conflict copy appeared. This remains an
integrity failure. Both apps were frozen and fully backed up before any
termination: `linux-concurrent-later-save-conflict-20261106-v2.tar`, 36,546,560
bytes, verified GitHub digest
`772a7e456cac76b3629cdcf76b727e61b365ef6c23bedab8e9747920320ed525`.
The old 8b9b03c5 build's downstream campaign is blocked; no soak clock started.

Native 1.15.0 clears dirty, awaits its previous savePromise, then calls
getViewData. Continued typing during that await re-dirties the editor. Our
old dirty-bit test therefore omitted a bodySaveMark for a real native write
(1758 units in the captured failure), and also bypassed held-save protection.
The adapter now scopes only the synchronous getViewData reached through the
native reload proxy as a reload read. All other reads retain save marking,
identity checks and holds even when dirty is true. The scope does not cover
an asynchronous reload's wait or overlapping ordinary reads.

Two recorded queued-save tests failed before this fix (missing mark and an
unwanted held write). All 22 adapter tests now pass, including native reload
and overlapping-read coverage. Client typecheck, lint, dependency checks and
no-real-time guard passed. This is prefilter evidence only: a fresh immutable
build and real concurrent replay must prove the fix before the full suite.

## 2026-11-06 09:30 IST — queued-save fix proven on both pinned apps

Runtime fix `5176d4dc` is in immutable `builds/save-read-context-v1`, SHA256
`b30fac8864f9bf1eb80f64628f25fdc595310235523759dab80439ba680433b9`.
`results/save-read-concurrent-proof-20261106-v1` passed both sixty-second
concurrent seeds on each pinned version: four cases, 2,194 typed characters,
1,793 actual native save writes, zero oracle violations. The 1.15.0 traces
contain 25 native writes whose editor was re-dirtied before the read; every
one carries its own matching save mark. The 1.14.5 traces have zero such dirty
reads; that version's ordinary native save coverage is reported separately.
All four stopped vaults match all fifty independently modeled files; suspend
count remained 1 throughout.

The permanent validator requires the actual old 8b9b03c5 failure, including its
three unmarked re-dirtied native writes and a conflict-copy signature matching
one of them. Its preserved canonical vault bytes match the independent final
model. It requires two full concurrent seeds per version, actual native writes
with matching marks, actual dirty-read writes on 1.15, installed bundle hashes,
and complete stopped candidate vaults. It accepted the genuine proof and
rejected five altered captures: missing marks, missing dirty-read exposure,
a missing seed, a wrong final model hash, and a candidate used as its own
negative control. The three focused trace tests and all nineteen oracle tests
pass. The merge gate now has 26 permanent cases (13 per version).

Full four-device profiles, vaults, XDG, configs, exact recovery keys, build,
trace/artifacts, validator guards, investigation and persistent queue scripts
are backed up as `linux-save-read-concurrent-proof-20261106-v1.tar`,
80,773,120 bytes, verified private GitHub digest
`5eeee9b1b374d9f426892562d080ecb21fb1c0838a9aa1364bbad0b6ec72864b`.

The same new bundle is repeating the twelve stressed first-save cases as
`yaos-save-read-certify-initial-v1`. Full prefilters wait on both proofs in
`yaos-save-read-full-prefilters-v1`. The serial
`yaos-save-read-full-native-pipeline-v1` then runs fresh reload/drawing proofs,
the 26-case gate, tab comparison, safety, offline history, fresh-key survival,
plugins/three-device coverage, native load-gap and awake-clock proof, all 264
switch cases, 96 editing cases, 60 file-operation sessions, qualification, then
the genuine 24-hour random gate. Every phase uses fresh v9 labels/results and
this exact bundle; failures stop progression and preserve bench processes.
Campaign: `e2e/obsidian/campaigns/20261106-save-read-v9.json`.
The watch timer includes all new phase paths and the sleep inhibitor remains
active. No 24-hour clock or owner trial has started.

## 2026-11-06 09:33 IST — fresh first-save proof complete; full prefilters running

The new b30fac88 bundle also passed all twelve stressed first-save cases:
thirteen fresh-note attempts, 104 typed characters, twelve actual unrepaired
save/continued-input windows and zero violations. Four stopped vaults match
all fifty modeled files. Evidence is
`results/save-read-initial-proof-20261106-v1`; suspend count remained 1.
Its full four-profile backup is
`linux-save-read-first-save-proof-20261106-v1.tar`, 68,864,000 bytes,
verified private GitHub digest
`d7b9c16c08c88c4923324b23accee21019ce824d629fd438db07abaa377b75ea`.

The earlier thirty quiet stressed controls, the bounded first-save validator
guards and the successful old-build 1.14.5 longer replays with their full
profiles/keys are separately retained in
`linux-first-save-supplement-20261106.tar`, 77,885,440 bytes,
verified private GitHub digest
`dee9142cf9b579a12e394d78625f7f023c8524066acbc90cd8938f79eeddfd39`.
These quiet controls are not claimed as reproductions.

The fresh full prefilters started automatically after both native proofs.
Client typecheck passed and lint is running. All eight tasks retain their
full seed counts and single-worker limits. The serial native pipeline waits
for them. The watch heartbeat has fired with the new paths, zero running
bench apps during prefilters, and the active sleep inhibitor.

## 2026-11-06 09:45 IST — complete client prefilter passed

The fresh full client run passed all 214 files, exit 0, in 639.0 seconds.
Typecheck, lint, dependency checks, the no-real-time guard and all nineteen
oracle tests passed too. The full 62-unit sim sweep is running over one
process; the complete encrypted suite follows. Native testing remains
queued behind these prefilters.

`yaos-save-read-backup-watch-v1` waits for each completed campaign phase,
archives only its scoped stopped profiles and evidence, uploads privately,
and checks GitHub's stored digest. It never prunes source evidence. The
pipeline/backup scripts and certificates are also preserved in
`linux-save-read-campaign-ops-20261106-v1.tar`, 1,095,680 bytes, verified digest
`db7f125597a70eb06a01a87c24f4dfa5afd16f1ed9a537b498b9d00684220ded`.
Its first campaign-phase upload is still pending phase completion; startup
alone is not proof that the upload loop has fired. The heartbeat's session
paths now include the fresh mixed validation, awake validation and release
soak. No release clock or owner week has begun.

## 2026-11-06 10:12 IST — full engine sweep passed

The new bundle's full engine prefilter passed all 62 units in 1665.5 seconds,
including the 1000-seed measured replay and stale-epoch checks. The final
prefilter is now the full 745 encrypted runs in nine matrices, over one
worker. No prefilter failure has been reported. The native pipeline is still
waiting for that complete result; no random release clock has started.

The backup watcher now bounds failures to three attempts and exposes its
status in the concise monitor, rather than retrying a permanent failure
forever. Its transient unit was recreated after this waiting-only change.
Updated persistent scripts, monitor and watch config are backed up in
`linux-save-read-campaign-ops-20261106-v2.tar`, 1,095,680 bytes, verified private
GitHub digest
`dd164eee5c6678f9826458cc85479941a5af4e59120c59f9f2d5f3e16b03a720`.

## 2026-11-06 11:06 IST — all full prefilters green; native queue advanced

All eight full prefilters passed on b30fac88. The encrypted suite completed
all 745 runs in nine matrices in 3222.5 seconds: every matrix is clean and
all required actor/fault/checkpoint coverage checks passed. Together with the
214-file client pass and 62-unit engine pass, this completes the fresh full
prefilter phase without reducing counts or adding workers.

The native pipeline advanced automatically to the twelve reload proofs.
Its phase-local prechecks are running before the first real-app replay.
The backup watcher also actually fired: it uploaded
`linux-save-read-full-prefilters-20261106-v1.tar`, 2,242,560 bytes, and verified
GitHub digest
`f76562d2a03e2edd9b34e5dfb22a2774af101269996340ff55be416f02704b74`.
Confirmation is `run/save-read-full-prefilters-backup-confirmation.json`.
This phase has no app profiles; the native proofs' full profiles are in their
separately verified archives. Suspend count remained 1. The complete native
suite and actual 24-hour release gate remain pending; no owner trial started.

## 2026-11-06 11:20 IST — twelve fresh native reload proofs passed

`results/save-read-reload-proof-20261106-v1` passed all twelve real-app
reload cases on the exact b30fac88 bundle: each pinned version, two and three
devices, three repetitions each. Every case completed its native-reload
checkpoint and retained the full input. All thirty stopped-device checks
passed, with zero violations. This also exercises native reload handling
with the queued-save adapter correction; it does not substitute for the
remaining full native suite.

The phase's evidence and all thirty scoped stopped profiles/vaults/configs,
XDG directories and recovery keys are backed up in
`linux-save-read-reload-proof-20261106-v1.tar`, 390,615,040 bytes, verified
private GitHub digest
`d361f3e626dc4d51b3a6fe7c90dcb4f3ff4229995bd1ec109112e26b1ed15357`.
The watcher confirmation is `run/save-read-reload-proof-backup-confirmation.json`.
It has now actually completed both prefilter and native-profile backups.
The pipeline has advanced to six fresh drawing/conversion cases, starting
with native conversion on 1.14.5. No release clock or owner trial has started.

## 2026-11-06 11:27 IST — all six fresh drawing proofs passed

The b30fac88 bundle passed all six drawing/conversion cases: both pinned
versions, native conversion plus ordinary and compound drawing filenames.
Coverage includes twelve native drawing writers, six offline windows, two
native conversions and twelve stopped-device checks. There were zero
violations; legitimate concurrent drawing branches remained complete and
valid under the independent decoder/oracle.

All evidence and twelve scoped full profiles/vaults/configs/XDG directories
and recovery keys are backed up as
`linux-save-read-drawing-proof-20261106-v1.tar`, 242,769,920 bytes, verified
private GitHub digest
`aa67c5bf9691c16ffa0c8f86ea8fd1025a7098322a1c35f32300dcfd3b5cebc1`.
Confirmation: `run/save-read-drawing-proof-backup-confirmation.json`.
The pipeline advanced to the full 26-case permanent native gate; its first
1.14.5 drawing case has passed. Remaining native phases and broad matrices
still gate qualification. No 24-hour release clock or owner trial started.

## 2026-11-06 12:10 IST — all 26 permanent native regressions passed

The complete permanent gate passed all thirteen regressions on each pinned
version. This includes drawing/conversion, native dirty reload with further
typing, six stressed first-save seeds per version, two sixty-second
concurrent-save seeds per version, first-session crash, plugin cycles,
external edits, quit/relaunch and durable/uncommitted worker-crash variants
with and without quit. The 1.15.0 queued-save proof counted 1,101 typed
characters, 918 actual native writes and 26 writes read after re-dirtying;
all had matching save marks, with zero violations. Each validator accepted
its required real failing old-build control.

Both open-peer folder/large-note replays also passed: nine groups and fifteen
actions per version, zero violations. Immediate independent post-shutdown
checks of all four profiles match each complete 49-file model; those checks
are saved in each open-peer case's `post-stop-confirmation.json`.

The native-gate phase now runs two real random 40-group validations, across
two and three devices, with verified per-case backups and scoped cleanup.
These are validation sessions and cannot count toward the 24-hour release
gate. The first session is in progress. The phase's full-profile archive
waits for these remaining validations, while the prior reload/drawing and
prefilter archives are already verified off-machine. No owner trial started.

## 2026-11-06 12:24 IST — native phase and tab comparisons complete; backup pruning handled

Both mixed validations passed: 80 groups, 560,205 monotonic milliseconds of
actual random activity, zero violations, and exact stopped-device models.
These remain validation-only sessions. This completes the fresh native-gate
phase, including all 26 permanent regressions and both open-peer replays.

The whole-phase archiver initially failed on profiles the random runner had
already backed up, verified and pruned; their device configuration files
remain. No evidence was lost. The archiver now accepts a missing profile
only for a completed, stopped, cleaned-up case whose full local tar and
GitHub asset digests match its stored backup proof. It also checks that tar's
profile/vault/XDG/config/recovery-key entries and installed candidate hashes.
Unexpected missing or partially present profiles still fail.
`yaos-save-read-backup-watch-v2` replaces the failed v1 watcher and exposes
which phase it is waiting for.

The completed native phase archive is
`linux-save-read-native-gate-20261106-v1.tar`, 779,089,920 bytes,
verified digest
`9bb6ed97fed565abcde324a6b0c6381a95d7e578e9ec82cde97648d5aa76ae0f`.
It contains 58 retained full profiles and references five pruned profiles in
two independently verified case archives:
- `save-read-validation-v1-s1.tar`, 33,935,360 bytes,
  `687c265a862ca932ba33949f20c84d2024fd12adb31eb09308541f893919e392`;
- `save-read-validation-v1-s2.tar`, 43,171,840 bytes,
  `3429d3b08bb0465d1285ff57183e9b28e0d79db588d82e07e03c89d9dc0d889a`.

The new tab-close comparison passed all 72 closes. Mod+W, X and palette each
had zero stuck-row cases in this run, for vanilla and YAOS on both versions;
there was no YAOS worsening and no integrity violation. This does not erase
the earlier recorded native quirk. Six full scoped profiles are preserved in
`linux-save-read-tab-close-20261106-v1.tar`, 54,016,000 bytes,
verified digest
`625b59eb9a00e91fa0f400f2c98e06f3ff89a0809f194978391fe828f4e448c7`.
The pipeline is now on text/binary local recovery safety, with both 1.14.5
positive cases passed. No release clock or owner trial has started.

## 2026-11-06 12:40 IST — recovery safety and beyond-history offline checks passed

Both text/binary recovery safety cases passed on each pinned version:
four native preimages per text case, three exact raw preimages per binary
case, a recovered copy and process kill in every case, and the required
blocked-overwrite checks. The old worker-ready binary control still failed
for its missing raw preimage. The ten full scoped profiles and evidence are
backed up as `linux-save-read-safety-20261106-v1.tar`, 129,218,560 bytes,
verified private GitHub digest
`7e3f6cbd8d6029230b8e8c92cf71479936f2db30f5ab7b358f033f8e8256c628`.

The offline-history proof passed on both versions. With one offline peer
edit, 1.14.5 exercised 605 confirmed remote pushes and a 604-version span;
1.15.0 exercised 606 pushes and a 605-version span. Both exceed the 512-text
history bound with zero violations. The 1.15.0 session needed time to drain
its reconnect backlog, then completed all 606 actions cleanly. Four full
scoped profiles and evidence are preserved in
`linux-save-read-offline-20261106-v1.tar`, 56,924,160 bytes, verified digest
`d0217833dbc07da08a6320db004e6076071bacb333a21ac004500e55cbe8e7c7`.

The pipeline is now on twelve fresh-session kill-9/key-survival cases:
three repetitions per version on basic storage and isolated KWallet6.
All six basic cases and the first two wallet cases have passed so far.
The wallet validator observes the exact recovered process and requires
`encryptionAvailable=true`; the backend name alone is insufficient.
No owner wallet/profile is used. No release clock or owner trial started.

## 2026-11-06 12:47 IST — all twelve fresh key-survival tests passed

Three fresh-pairing repetitions per pinned version passed on both basic
storage and isolated KWallet6: twelve first-session kill-9 events, twelve
unsaved durable prefixes retained, twenty-four isolated profiles, zero
violations. Each test observes the recovered process's actual storage
backend; all wallet cases also require real encryption availability. No
warm quit precedes the crash, and no owner wallet/profile is touched.

All twenty-four profiles, vaults, configs, XDG and exact recovery keys are
backed up as `linux-save-read-key-survival-20261106-v1.tar`, 308,398,080 bytes,
verified private GitHub digest
`bf7d44b30256d80c7494f461b5d3bebf310190a5e867d719badd35c436777a4a`.
The isolated bench wallet's persistent data/config and generated bench-only
password are separately preserved in
`linux-save-read-keyring-state-20261106-v1.tar`, 30,720 bytes,
verified digest
`6a666a4c3be9dcab6c37ec9f9caf1bd3b3e3d64cd311d007a1b0e7fc4703b935`.
All four persistent files had unchanged sizes, timestamps and hashes across
that snapshot. No owner keyring data is included.

Both three-device offline/rejoin/rename replays also passed: three macro
groups and fifteen actual actions per version, zero violations, with native
focus/input on every actor and no premature opens. The pipeline is now on
the full twelve-case plugin matrix and actual command/drawing workflows.
Broad matrices and the real 24-hour release gate remain pending.

## 2026-11-06 13:10 IST — plugin matrix/workflows and fresh load-gap proofs passed

All twelve plugin compatibility cases passed on b30fac88, including each
popular plugin separately and the combined set on both pinned versions.
The native command workflows passed on both versions, as did both actual
drawing workflows. Together with the two three-device replays this completes
`save-read-plugin-and-triple-20261106-v1`, with zero violations.
All thirty-eight full profiles and scoped evidence/keys are privately backed
up as `linux-save-read-plugin-and-triple-20261106-v1.tar`, 620,718,080 bytes,
verified digest
`8ba3eeeb2d34d7b62094e36a1a448a292fd0fc1dbb98b1e93f5fbada59156bb1`.

Both fresh native load-gap proofs passed with the unchanged, mutation-tested
sampler: ten actual gap windows on 1.14.5 and five on 1.15.0, no premature
opens, zero oracle violations, and four exact stopped candidate profiles.
The proof reuses only unchanged vanilla/oracle/buggy mutation evidence; its
positive cases and bundle hashes are fresh. Full profiles and evidence are
in `linux-save-read-native-loadgap-proof-20261106-v1.tar`, 59,432,960 bytes,
verified digest
`0c16d87aed4faffb861820918e024cf6f1059dc011c1a86dd2daf4bd3121d02a`.

The pipeline is running the fresh forty-group monotonic/awake-clock
validation. The full 264-case switch matrix, 96-case edit matrix and sixty
file-operation sessions follow in sequence, before complete qualification
and the actual 24-hour random gate. No release clock or owner trial started.

## 2026-11-06 13:16 IST — awake-clock proof passed; full switch matrix running

The fresh clock validation passed forty real random groups with zero
violations. It measured 288,738 monotonic milliseconds of random activity,
with kernel suspend count unchanged at 1; setup/backup time is excluded and
`qualifies24h` is false. Its module hashes still match the three focused
clock tests. The certificate was created successfully and admitted the broad
matrix queue.

Its metadata/remaining evidence is backed up in
`linux-save-read-awake-clock-validation-20261106-v1.tar`, 2,304,000 bytes,
verified digest
`222d77f4959591c120e6de466cc55649fb4a7111a77f5fdb0834ef996fc8394a`.
The two full profiles were already backed up and verified before scoped
cleanup/pruning, in `save-read-awake-validation-v1-s1.tar`, 33,966,080 bytes,
verified digest
`50a278e84e7893143de08728e41f41a1b40def515cdefab9e1e28121f95171fb`.
The pruning-aware archive watcher checked this second independent case's
full tar members and installed candidate hashes as well.

The full 264-case switch matrix is now running as the next phase of
`yaos-save-read-full-native-pipeline-v1`, on b30fac88. The first seven small
1.14.5 cases passed with 123 actual load-gap windows, zero premature opens
and zero oracle violations. The complete switch/edit/file-operation matrices
still precede qualification and the genuine 24-hour random gate. No owner
trial has started.

## 2026-11-06 13:45 IST — first full switch family passed and archived

The forty-case small-note family on 1.14.5 passed with 722 actual load-gap
windows, zero premature opens and zero oracle violations. Both stopped
profiles match all fifty independent final model files and have the exact
b30fac88 plugin bytes. Its full evidence, profiles/vaults/configs/XDG and
recovery key are backed up as
`linux-save-read-switch-1145-small-20261106-v1.tar`, 59,975,680 bytes,
verified private GitHub digest
`072d0f8844073e0db0e1d789ab7d9fb2f3be7e1364122c38c480e92aa8f74481`.

`yaos-save-read-switch-family-backups-v1` now archives each completed switch
family independently after its apps stop and its last model is checked. The
whole-phase archive still follows all 264 cases. The new family archiver and
watcher, together with the current persistent pipeline/backup scripts, are
also preserved in `linux-save-read-campaign-ops-20261106-v3.tar`, 1,116,160
bytes, verified digest
`48020b1d8e0da730f2121f51127fdcd2f7d2f6bff44a426eaf73a3a311c0a37b`.

The current two-million-character hub family is continuing: 53 total switch
cases passed so far, with 1,025 actual gap windows and zero premature opens
or oracle violations. Full switch/edit/file-operation completion still gates
the 24-hour release run; no release clock or owner week has started.

## 2026-11-06 14:16 IST — hub and CPU-stress switch families passed

The forty two-million-character hub cases on 1.14.5 passed with 978 actual
load-gap windows, zero premature opens and zero violations. Both stopped
profiles match all fifty final model files. Full evidence/profiles/keys are
in `linux-save-read-switch-1145-h2m-20261106-v1.tar`, 71,639,040 bytes,
verified digest
`16eaa163ea80ba126213e1eae86fae5127b9b1aa183fc7859089c13f9d03180e`.

The twenty CPU-stress cases passed too, with one measured load-gap window.
The early cases were quiet; the family retained its required nonzero
coverage check and eventually exercised it. There were zero premature opens
and zero oracle violations, and both stopped fifty-file models match.
Archive: `linux-save-read-switch-1145-stress-20261106-v1.tar`, 34,498,560 bytes,
verified digest
`7cde4cfe9e1b4f81fa6e9a9f482a59145386eab5b7f910c8975fbe9d223c7869`.

The third vault-shape family is running. At the latest check, 106 of the 264
switch cases were clean, with 1,813 actual gap windows and zero premature
opens. The matrix and later phases remain required; no release clock or
owner trial started.


## 2026-11-06 14:37 IST — third vault shape and dirty switches passed

The twenty third-vault-shape switch cases on 1.14.5 passed with 364 actual
load-gap windows, zero premature opens and zero oracle violations. Both
stopped profiles match all fifty independent final model files and contain
b30fac88. Full evidence, profiles, vaults, configs, XDG and recovery key are
in `linux-save-read-switch-1145-hub3-20261106-v1.tar`, 39,116,800 bytes,
verified private GitHub digest
`33242f58ab9b7f30f164e6abe8018ed25f2fa9fc187ac263890b6ed908ca25c7`.

All six small-note dirty-switch seeds also passed: forty rounds each, 227
actual load-gap windows, zero premature opens and zero violations. Both
stopped fifty-file models match. Archive:
`linux-save-read-switch-1145-dirty-20261106-v1.tar`, 32,583,680 bytes,
verified digest
`8ab524854aa43061c965c3c624b9c1e83915c2146ecdae09afdeee6f629c4f43`.

That completes 126 of 264 switch cases with 2,292 measured load-gap windows
and no violations. The large-hub dirty-switch family is running next, then
the complete 1.15.0 switch matrix. The full edit/file-operation matrices,
independent complete-suite qualification and genuine 24-hour random gate
remain required. No release clock or owner trial has started.


## 2026-11-06 14:49 IST — full 1.14.5 switch matrix passed

All 132 prescribed switch cases on the current b30fac88 candidate passed:
forty small, forty two-million-character hub, twenty CPU-stress, twenty
third-vault-shape, six dirty and six large-hub dirty cases. Together they
exercised 2,498 actual native load-gap windows with zero premature opens
and zero oracle violations. All six families retained their required nonzero
timing coverage; no cases or checks were reduced.

The last family completed 240 dirty-switch rounds with 206 measured gap
windows. Both stopped profiles match all fifty independent model files and
the exact candidate bytes. Its full private backup is
`linux-save-read-switch-1145-dirty-h2m-20261106-v1.tar`, 39,321,600 bytes,
verified GitHub digest
`4d6bac943124ac436dcf110c96c4acc90d09f3fc4ca4fe06e25d85e88ab8d70e`.
All six completed 1.14.5 families now have independently verified full
profile/vault/config/XDG/key backups.

The same 132-case matrix is now running on 1.15.0. The 96-case editing
matrix, sixty file-operation sessions, complete-suite qualification and
24 actual random-session hours still follow. The release clock and owner
week have not started.


## 2026-11-06 15:12 IST — first full 1.15.0 switch family passed

All forty small-note switch cases on 1.15.0 passed on b30fac88, with 649
actual native load-gap windows, zero premature opens and zero oracle
violations. Both stopped profiles match all fifty independent model files
and the exact candidate bytes. Full evidence, profiles, vaults, configs,
XDG and recovery key are in
`linux-save-read-switch-1150-small-20261106-v1.tar`, 62,504,960 bytes,
verified private GitHub digest
`1bf70ed44b989877ef461cbe4817a38c1cadce5c1e0ca7e2231e1c9f64fd2f54`.

Together with the complete 1.14.5 matrix, this completes 172 of 264 switch
cases, with 3,147 measured gap windows and no violations. The 1.15.0
large-hub family is running. All remaining matrices and complete-suite
qualification still precede the actual 24-hour gate; no release clock or
owner trial has started.


## 2026-11-06 15:41 IST — 1.15.0 large-hub switch family passed

All forty two-million-character hub cases on 1.15.0 passed on b30fac88,
with 948 actual native load-gap windows, zero premature opens and zero
oracle violations. Both stopped profiles match all fifty independent final
model files and the exact candidate bytes. Full evidence, profiles, vaults,
configs, XDG and recovery key are in
`linux-save-read-switch-1150-h2m-20261106-v1.tar`, 74,219,520 bytes,
verified private GitHub digest
`16044d216fe45203a9bcde4f9e7065bd7b9ba94492a564dcfa0a66ddc9e2103a`.

The two completed 1.15.0 families plus the full 1.14.5 matrix account for
212 prescribed cases and 4,095 actual gap windows, all clean. The first
1.15.0 CPU-stress case also passed and exercised one measured gap. The
remaining switch families and complete edit/file-operation matrices still
precede qualification and the genuine 24-hour random gate. No release
clock or owner trial has started.


## 2026-11-06 15:49 IST — 1.15.0 CPU-stress switch family passed

All twenty CPU-stress switch cases on b30fac88 passed on 1.15.0. This
family measured two actual load-gap windows, zero premature opens and zero
oracle violations. Most stress cases were quiet on the native gap; the
required nonzero family coverage check remains unchanged. Both stopped
profiles match all fifty final model files and the exact candidate bytes.
Full evidence, profiles, vaults, configs, XDG and recovery key are in
`linux-save-read-switch-1150-stress-20261106-v1.tar`, 37,294,080 bytes,
verified private GitHub digest
`8ded84ba08c5884bcb312f1cddcea060b1687583cb18b1824c8120c0df63d7a6`.

The completed families account for 232 clean cases and 4,097 measured gap
windows. The third-vault-shape family is running; its first case also
passed with 27 gap windows. Both dirty families and the full editing and
file-operation matrices still precede qualification and the actual
24-hour random gate. No release clock or owner trial has started.


## 2026-11-06 15:58 IST — 1.15.0 third-vault-shape switch family passed

All twenty third-vault-shape cases on 1.15.0 passed on b30fac88, with 378
actual load-gap windows, zero premature opens and zero oracle violations.
Both stopped profiles match all fifty independent final model files and
the exact candidate bytes. Full evidence, profiles, vaults, configs, XDG
and recovery key are in
`linux-save-read-switch-1150-hub3-20261106-v1.tar`, 41,656,320 bytes,
verified private GitHub digest
`b23da59605a0aadb79af7fddbeada4b3f7705710891d4833e0357362436f8653`.

The matrix has completed 252 of 264 prescribed cases, with 4,475 measured
load-gap windows and no violations or premature opens. The final two
six-seed dirty-switch families on 1.15.0 are now running, each with forty
rounds per seed. The full editing/file-operation matrices, qualification
and actual 24-hour random gate still follow. No release clock or owner
trial has started.


## 2026-11-06 16:12 IST — 1.15.0 small-note dirty switches passed

All six small-note dirty-switch seeds on 1.15.0 passed on b30fac88: 240
rounds, 48 actual native load-gap windows, zero premature opens and zero
oracle violations. Both stopped profiles match all fifty independent final
model files and the exact candidate bytes. Full evidence, profiles, vaults,
configs, XDG and recovery key are in
`linux-save-read-switch-1150-dirty-20261106-v1.tar`, 38,563,840 bytes,
verified private GitHub digest
`61099601b5b813c5f6d9b06cf73d7310434c570d52d726ade5c2f93c2b267902`.

The full matrix is at 258 of 264 clean cases and 4,523 measured gap
windows. The final six large-hub dirty-switch seeds are now running. The
96-case edit matrix and sixty file-operation sessions still follow before
complete-suite qualification and the actual 24-hour random gate. No
release clock or owner trial has started.


## 2026-11-06 16:26 IST — full 264-case switch matrix passed and archived

The complete prescribed switch matrix passed on b30fac88: 132 cases each
on Obsidian 1.14.5 and 1.15.0, 4,550 measured actual native load-gap
windows (2,498 and 2,052 respectively), zero premature opens and zero
oracle violations. The four dirty families completed 960 rounds in total.
Every family exercised its required nonzero gap coverage. All twelve
families have verified full backups and two stopped fifty-file models
matching their independent expectations and exact installed candidate.

The final 1.15.0 large-hub dirty family passed 240 rounds with 27 measured
gap windows. Its full backup is
`linux-save-read-switch-1150-dirty-h2m-20261106-v1.tar`, 41,799,680 bytes,
verified digest
`3f1dc6ab5dcd538be34136fd8903ef7f70c40fbe6d4c207a541b987f033861d5`.

The complete phase is also archived with all 24 profiles, vaults, device
configs, XDG directories, recovery keys, evidence and build as
`linux-save-read-switch-matrix-20261106-v1.tar`, 562,206,720 bytes,
verified private GitHub digest
`c3caa33bd21335a3b985377a14356acab358b40a3b417f2fcdda500cbeb5a79f`.
The family backup watcher exited successfully; the whole-phase watcher is
now waiting for the editing matrix.

The 96-case edit matrix is running on fresh paired 1.14.5 profiles, with
the owner's pinned plugins on A and core plugins on B. It includes every
prescribed scenario, sixteen big-note seeds, six folder and pause seeds,
and real two-window focus checks. Both versions, sixty file-operation
sessions, complete-suite qualification and the genuine 24-hour random gate
still remain. No release clock or owner trial has started.


## 2026-11-06 16:30 IST — editing underway with intermediate backup queue

Both broad concurrent-edit seeds on 1.14.5 passed with 1,084 typed
characters and 795 native focus switches. The first solo-other seed passed
too; the current total is three cases, 1,649 characters, 1,222 native focus
switches and zero oracle violations. The complete 96-case matrix continues.

`yaos-save-read-edit-version-backups-v1` is active and waiting for the
completed 1.14.5 version. It requires the exact 48 prescribed
scenario/seed pairs, no violations, stopped profiles, exact installed
candidate bytes and the independent final model before uploading full
profiles/vaults/configs/XDG/keys/evidence. It then does the same for 1.15.0.
The original whole-phase backup remains required. Syntax checks passed,
and the archiver rejected the current incomplete matrix before creating
any archive; the full backup has not yet run.

The added archiver/watcher and current operations are privately preserved
in `linux-save-read-campaign-ops-20261106-v4.tar`, 1,126,400 bytes,
verified GitHub digest
`8c49d61cc93901719dda2b2a7768fdc4eb55d7d686c0870da706c861f557f748`.
No product or oracle code changed. No release clock or owner trial started.


## 2026-11-06 16:42 IST — first fourteen editing cases clean

The full 1.14.5 editing matrix has completed both seeds for concurrent,
solo-other, solo-idle and solo-open, and all six pause seeds. All fourteen
cases passed with zero oracle violations, totaling 4,119 typed characters
and 1,692 native focus switches. The paired profiles remain active for the
remaining scenarios; stopped-profile verification and the version archive
have not run yet. Switch-back/post-sync scenarios, six folder seeds,
sixteen big-note seeds, outside-edit/offline/multiple-view scenarios and
the complete 1.15.0 editing matrix remain in the unchanged queue. The full
file-operation matrix and actual 24-hour gate still follow.


## 2026-11-06 16:55 IST — folder-note editing family passed

Both switch-back and post-sync editing seeds, followed by all six
folder-note editing seeds, passed on 1.14.5. This brings the version's
matrix to 24 of 48 clean cases, totaling 5,673 typed characters and 1,742
native focus switches, with zero oracle violations. The sixteen-seed
big-note family is next, followed by concurrent external edits, offline,
offline-closed and multiple-view scenarios. The profiles remain active;
the stopped-model/version backup check follows full version completion.
The entire 1.15.0 edit matrix, sixty file-operation sessions, independent
qualification and actual 24-hour random gate remain required. No release
clock or owner trial has started.


## 2026-11-06 17:16 IST — all sixteen 1.14.5 big-note editing seeds passed

The complete sixteen-seed big-note editing family passed on b30fac88 in
real Obsidian 1.14.5. Those cases added 2,778 typed characters with zero
oracle violations. The version's matrix is now at forty clean cases,
8,451 typed characters and 1,822 native focus switches in total.
Concurrent external editing, offline, offline-closed and multiple-view
scenarios remain before stopping/checking/archiving these profiles. The
complete 1.15.0 edit matrix and subsequent file-operation/qualification/
24-hour phases are still required; no release clock or owner trial started.


## 2026-11-06 17:25 IST — full 1.14.5 editing matrix passed and archived

All 48 prescribed editing cases on b30fac88 passed in Obsidian 1.14.5:
all thirteen scenarios, sixteen big-note seeds, six pause/folder seeds each,
and two seeds of every other scenario. They typed 10,545 characters and
recorded 2,268 native window-focus switches with zero oracle violations.
This includes both external-edit contract cases, both offline cases,
both offline-closed cases and both multiple-view cases.

The new version archiver completed successfully. Both stopped devices
match all fifty independent final model files and the exact candidate
bytes. Full profiles, vaults, device configs, XDG, recovery key, evidence,
build and operations are in
`linux-save-read-edit-1145-20261106-v1.tar`, 105,963,520 bytes,
verified private GitHub digest
`2ac4b8d754ea3dc9558e7bff2909ca2fe0b6be5ac484dfc038915061d36d28fd`.
The backup watcher is now waiting for the complete 1.15.0 version.

The other 48 editing cases are running on fresh 1.15.0 profiles. The sixty
file-operation sessions and complete-suite qualification still precede the
actual 24-hour random gate. No release clock or owner trial has started.


## 2026-11-06 17:43 IST — first fourteen 1.15.0 editing cases passed

Both seeds of concurrent, solo-other, solo-idle and solo-open editing,
followed by all six pause seeds, passed on 1.15.0. The two concurrent
cases typed 1,124 characters and made 857 actual native focus switches
without an oracle violation. This version's first fourteen cases total
4,152 typed characters and 1,752 native focus switches, all clean.

Combined with the fully completed and archived 1.14.5 version, the edit
matrix stands at 62 of 96 cases, 14,697 typed characters, 4,020 native
focus switches and zero oracle violations. All remaining 1.15.0 scenarios
retain their prescribed counts, including six folder seeds and sixteen
big-note seeds. The file-operation matrix, independent qualification and
actual 24-hour gate still follow; no release clock or owner trial started.


## 2026-11-06 17:55 IST — 1.15.0 folder-note editing family passed

Both switch-back and post-sync seeds and all six folder-note editing seeds
passed on 1.15.0. This version is at 24 of 48 clean cases, with 5,695 typed
characters and 1,802 native focus switches. The complete two-version edit
matrix is at 72 of 96 cases, 16,240 typed characters, 4,070 native focus
switches and zero oracle violations.

The sixteen prescribed 1.15.0 big-note seeds are next, followed by
external-edit/offline/multiple-view scenarios and stopped-model checks.
The profiles remain active, so the version archive is still pending.
The sixty file-operation sessions, complete-suite qualification and actual
24-hour random gate still follow. No release clock or owner trial started.


## 2026-11-06 18:17 IST — all sixteen 1.15.0 big-note editing seeds passed

The complete sixteen-seed big-note family passed on 1.15.0, adding 2,795
typed characters with zero oracle violations. Both versions have now
completed all sixteen prescribed big-note seeds. The combined editing
matrix stands at 88 of 96 cases, 19,035 typed characters and 4,150 native
focus switches, all clean. The final external-edit, offline, offline-closed
and multiple-view seeds remain before full stopped-model checks and
archives. The file-operation matrix, complete-suite qualification and
actual 24-hour gate still follow. No release clock or owner trial started.


## 2026-11-06 18:26 IST — complete 96-case edit matrix passed and archived

The full prescribed editing matrix passed on b30fac88: 48 cases on each
Obsidian version, all thirteen scenarios, sixteen big-note seeds and six
pause/folder seeds per version. The combined total is 21,119 typed
characters and 4,588 native window-focus switches with zero oracle
violations. The 1.15.0 cases contributed 10,574 characters and 2,320 focus
switches. All four stopped profiles match all fifty independent final
model files and contain the exact candidate bytes.

The 1.15.0 version's full evidence, profiles, vaults, device configs, XDG,
recovery key, build and operations are in
`linux-save-read-edit-1150-20261106-v1.tar`, 108,410,880 bytes,
verified private GitHub digest
`cb3cd43cbacfa8f65cf79c0da32cbd8c4068ce35d5dc65f240829aa8bc46fe46`.
Both per-version backups are complete and their watcher exited successfully.

The whole editing phase with all four profiles is also preserved in
`linux-save-read-edit-matrix-20261106-v1.tar`, 214,364,160 bytes,
verified digest
`2a5c0d85c58e8c98b6705891db16f15f3c8aee400d43eca56d6dcb6336163442`.
The main serial service is now running `sqfm9-1145-mixed-1`, the first of
sixty file-operation sessions (both versions, ten profiles, three seeds,
thirty groups each). Complete-suite qualification and the genuine 24-hour
random gate still follow. No release clock or owner trial has started.


## 2026-11-06 18:31 IST — first file-operation session passed and archived

`sqfm9-1145-mixed-1` completed all thirty mixed file-operation groups with
zero oracle violations and one measured native load-gap window. Both
stopped vaults match its independent 48-file final model, including the
session's deletes, and have the exact b30fac88 candidate installed.
Full profiles/vaults/configs/XDG/recovery key/evidence are preserved in
`linux-save-read-fileops-1145-mixed-1-20261106-v1.tar`, 27,176,960 bytes,
verified private GitHub digest
`6e8db67b86f39078b8142227678dfdb912e187095240a8c7dbef9d5ae280380f`.

`yaos-save-read-fileops-case-backups-v1` is active and waiting for mixed
seed two. After each session finishes and its apps stop, it verifies all
thirty groups, no violations/harness error, the exact installed build and
both independent final models before backing up the full isolated session.
The original whole-phase backup still follows all sixty sessions. This
adds intermediate durability without changing product, driver or oracle
code, and prunes nothing.

The added archiver/watcher plus the current operations are in
`linux-save-read-campaign-ops-20261106-v5.tar`, 1,126,400 bytes,
verified digest
`8ba5913c92fc0021c7ab2f408cb3ad2d47e04251abe8cd0f95a3f645992c4ca4`.
All four incremental edit/file-operation backup scripts were also checked
byte for byte against the uploaded archive. The main session continues on
mixed seed two. No release clock or owner trial has started.


## 2026-11-06 18:52 IST — hidden explorer driver failure reproduced and repaired

The second mixed file-operation session stopped after sixteen completed
groups with a harness error opening
`skill's tool/critic (benchmark)/über reading result.md`. Search owned the
sidebar. The Files pane and target row still existed but both had zero-size
bounds, so the old row locator could never hit the row. The queue stopped;
the failed session is not counted as a pass. Both frozen vaults matched
all 51 independent model files exactly, and both disk-diff artifacts were
empty. No data divergence was found in this failure.

Before any resume, all twelve processes, full profiles/vaults/configs/XDG,
recovery key, exact build and evidence were backed up as
`linux-save-read-fileops-explorer-failure-20261106-v1.tar`, 31,385,600 bytes,
verified private GitHub digest
`37285b2398890315c6a1b5309ab5448228c3429e13665ada764ff848bb8589db`.
Only B's six processes were then resumed for inspection. The old locator
failed again. A native Files-tab click exposed the target; actual pointer
press/release/click all landed on that exact path, its editor matched the
model and both vaults still matched all 51 files. The corrected locator
was then exercised from Search again, with the same exact pointer/model
checks passing. Both trees were frozen again and the probe state was
backed up before scoped SIGKILL without resume:
`linux-save-read-fileops-explorer-probe-20261106-v1.tar`, 32,092,160 bytes,
verified digest
`fde6288c5321bc50bcf367ddb87f5313fb514554ea5a9974a33ae770b568773f`.
The failed phase/status and original pristine archive remain intact.

`Dev.rowPoint` now selects the visible Files tab with native input when
the explorer pane is hidden, before the existing scroll/hit tests. No
integrity rule, model or pointer-target check was relaxed. A permanent
six-group replay closes tabs, selects Search, opens and types on both
devices, then renames and moves through the hidden explorer. Both desktop
versions passed: eight observed hidden-pane windows, 24 native actions,
zero violations and four stopped fifty-file models exact. Its validator
accepts the preserved old failure/source snapshot and rejects incomplete
window coverage and self-as-negative input. Lint and all nineteen existing
oracle tests passed.

The full development evidence, four profiles/vaults/configs/XDG, two keys,
exact build, final harness snapshot and new persistent queues are in
`linux-explorer-panel-proof-20261106-v1.tar`, 49,827,840 bytes,
verified digest
`b77b6c77f719085ede25e2e984a7936d93918019a42bf18b5b1fb63ac64f3ae1`.
This development proof is explicitly not release qualification.

The permanent gate now requires 28 cases and independently revalidates the
new explorer proof, including four additional stopped-device checks.
Campaign `20261106-explorer-panel-v10.json` retains the exact b30fac88
product bundle and the already completed product prefilters, targeted
proofs, 264-case switch and 96-case edit evidence. It requires a fresh
expanded native gate and a completely fresh sixty-session file-operation
matrix; it does not reuse the failed matrix or drop any seeds. New serial
native/file-operation/qualification/24-hour and intermediate backup queues
are prepared for startup after this commit. No release clock or owner
trial has started.


## 2026-11-06 19:08 IST — expanded permanent gate running after committed driver repair

Repair/regression commit `4c30a85d` is pushed. The immutable candidate's
source check still reports identical product source 5176d4dc and exact
bundle b30fac88. `yaos-explorer-panel-full-native-pipeline-v1`,
`yaos-explorer-panel-backup-watch-v1` and
`yaos-explorer-panel-fileops-case-backups-v1` are active. Their scripts and
archivers are preserved in the verified development-proof archive above.

The first eight permanent cases on 1.14.5 have passed: drawing, drawing
conversion, three-device dirty reload, initial save, queued save, hidden
explorer, first-session process death and plugin lifecycle. The initial-save
case exercised six required windows over seven attempts/56 typed characters.
The queued-save case passed both full one-minute seeds with 1,091 characters
and 887 actual native writes, all marked; it observed no dirty native reads
on 1.14.5, as before. The committed hidden-explorer replay exercised all four
required hidden-pane windows and both stopped models matched.

The remaining permanent cases and 1.15.0 version, open-peer operations and
fresh two-/three-device mixed validation precede the completely fresh
sixty-session file-operation matrix. Full qualification and actual 24-hour
random sessions remain queued afterward. The old failed matrix is retained
as failed; no release clock or owner trial has started.


## 2026-11-06 19:24 IST — twenty expanded permanent cases passed

All fourteen permanent cases on 1.14.5 passed. The first six on 1.15.0
also passed: drawing, drawing conversion, three-device dirty reload,
initial save, queued save and the new hidden-explorer regression. No
permanent case has failed in this expanded run.

The repeated 1.15.0 queued-save proof completed two one-minute seeds with
1,092 typed characters and 901 actual native writes, including 25 dirty
native writes, all marked. The committed hidden-explorer test passed on
both versions with eight observed hidden-pane windows and four exact
stopped fifty-file models. The preserved old driver failure remains its
accepted control. This is in addition to the earlier development proof;
it ran from the committed harness in the permanent gate.

The remaining eight 1.15.0 cases, open-peer operations and fresh two-/
three-device mixed validation still precede the fresh sixty-session
file-operation matrix. Complete-suite qualification and actual 24-hour
random activity remain queued. No release clock or owner trial started.


## 2026-11-06 19:35 IST — all 28 expanded permanent regressions passed

The committed expanded permanent gate passed all fourteen cases on each
Obsidian version, including the new hidden-explorer regression. All 28
validators accepted the actual risky-window coverage and their preserved
negative controls; no case was skipped or reduced and no failure occurred.
The exact product bundle remains b30fac88.

The native phase continues with the nine-group open-peer folder/large-note
replay on both versions, followed by fresh forty-group two-/three-device
mixed validation. The whole-phase archive follows those checks; it has
not yet been created. Then the complete fresh sixty-session file-operation
matrix, independent qualification and actual 24-hour random gate remain.
No release clock or owner trial has started.


## 2026-11-06 19:52 IST — expanded native phase complete and archived

The expanded native phase passed all 28 permanent cases, both nine-group/
fifteen-action open-peer folder/large-note replays, and both forty-group
mixed validation sessions on two and three devices. The mixed sessions
recorded 561,722 actual monotonic milliseconds of random activity with
zero violations; validation is true and 24-hour qualification is false.
Both open-peer runs also passed independent post-shutdown checks: all
four stopped vaults match their 49-file models exactly.

The complete native phase is preserved with 62 retained full profiles,
vaults, configs, XDG, recovery keys, build and evidence in
`linux-explorer-panel-native-gate-20261106-v1.tar`, 823,244,800 bytes,
verified private GitHub digest
`3e8a9ca420150bd94c94eaedb6798fb68f74696873ecd407bfe6eccda011396e`.
The five mixed-validation profiles were separately verified and archived
before scoped cleanup/pruning:

- `explorer-panel-validation-v1-s1.tar`, 33,914,880 bytes,
  `046f35c639a306a54ba834e4c57b6cd77bf2b5ba7374f846ce7e7c51dcd2e20e`;
- `explorer-panel-validation-v1-s2.tar`, 45,025,280 bytes,
  `6681e3f48ca7f5cc21773774a0f4426fad1156553b2c45458933378c897e77cd`.

The pruning-aware whole-phase archiver rechecked those two local archives,
GitHub digests, full tar members, installed build hashes, exact stopped
models and relay cleanup records before referencing them. The main
persistent queue is now running `sqfm10-1145-mixed-1`, the first of the
completely fresh sixty-session file-operation matrix. Per-session and
whole-phase backup watchers are waiting normally. The independent complete
suite qualification and actual 24-hour gate still follow. No release clock
or owner trial has started.


## 2026-11-06 20:01 IST — fresh mixed file-operation family passed

All three mixed seeds on 1.14.5 completed thirty groups each with zero
oracle violations. In particular, seed two passed the exact explorer action
that stopped the old driver at group sixteen, then completed all remaining
groups. Both of its stopped vaults match its full 51-file model exactly.
All six stopped devices across the family match their independent models
(48, 51 and 46 files respectively) and the exact b30fac88 plugin bytes.

The per-session watcher verified full private backups of each pair,
including profiles, vaults, configs, XDG, recovery key, evidence and build:

- `linux-explorer-panel-fileops-1145-mixed-1-20261106-v1.tar`,
  26,593,280 bytes,
  `8cc77ba93afec139c1e9308e537f72529e89ccc81ca5048f87b80813df1cab64`;
- `linux-explorer-panel-fileops-1145-mixed-2-20261106-v1.tar`,
  28,067,840 bytes,
  `bda736fb8c54a40f6ccf899d4b07866bcad84df43d6893e40a7e60fcd13c1d6b`;
- `linux-explorer-panel-fileops-1145-mixed-3-20261106-v1.tar`,
  23,644,160 bytes,
  `4ac3ef03c5509d59bcb9305026b94e4b854464dc51de2903b8ab33314f4e5324`.

The dedicated rename profile is now running. The fresh matrix is at three
of sixty sessions and ninety completed groups, all clean; it retains all
ten profiles/three seeds on both versions. Qualification and actual 24-hour
random sessions still follow. No release clock or owner trial has started.


## 2026-11-06 21:12 IST — root-pane command context repaired and proven

The third dedicated rename seed stopped after two groups because the
palette had no enabled “Split right” command. The active leaf was Files in
the sidebar; the most recent root note was still open. Obsidian's actual
command check rejects a sidebar leaf. Both frozen vaults matched all fifty
model files. The five earlier complete sessions remain passing/backed up;
the failed matrix is retained as failed, not accepted as complete.

Before any resume, the complete twelve-process state was privately archived.
A native “Focus on last note” command enabled Split right; the split created
one extra root leaf, and all loaded editors and both filesystems matched
the model. The first probe initially sampled the new leaf before its native
async text load finished; its source/error note is preserved, and the final
probe waited for loaded editors. The complete post-probe state was archived
before scoped SIGKILL without resume. These verified archives are:

- `linux-explorer-panel-rename-failure-20261106-v1.tar`, 39,495,680 bytes,
  `d0040397f134f8c7cc60203784effc673f2c45e1d84a7015467fdfe2bf8b8b0d`.

- `linux-explorer-panel-root-command-probe-20261106-v1.tar`, 39,936,000 bytes,
  `2ccd965a200aa6cb00ad4b6569bf8ae63cc4d6889283975a8a13be0796b627ae`.

The initial development replay completed six groups/eleven actions with zero
file violations, but its proof was rejected: its mode shortcut had not
actually entered reading mode while the sidebar held focus. Both stopped
fifty-file models matched. This rejected run is preserved as:
`linux-root-command-reading-coverage-rejection-20261106-v1.tar`, 23,029,760 bytes,
`d2955d17733791448de7b91d2de5ab0d83ee732baaff2f1c376cadf4aa84b6e7`.

Root tab/history/mode commands and editing focus now select the intended
central pane through native input: the native last-note command for a source
editor, or a hit-tested non-interactive point for reading/empty panes. The
selected root leaf ID is verified before the command. A mode action must
actually change mode. This also prevents next-tab commands from cycling the
sidebar instead of the root notes. The oracle/model rules are unchanged.

A later fresh run timed out with B holding two stale wiki-link updates and
both sockets offline. This was my operational error: the new experiment
reused proxy processes owned by the older experiment unit, and I stopped
that older unit. Its exit at 20:45:08 IST followed the last successful sync
at 20:45:03 IST. Both engines remained running, close code was 1006, and no
proxy processes were left. Dedicated per-port user services restored the
connections; both devices then matched all fifty files with zero conflicts,
without manual file edits. The timed-out run remains failed. Its pristine
and complete recovered states were separately verified before any kill:

- `linux-root-command-rename-convergence-failure-20261106-v2.tar`, 28,139,520 bytes,
  `0aa7157e0aadff0ad910d30717cf4a7d70156070453fbaa8511f8cd6523478b7`.

- `linux-root-command-proxy-recovery-20261106-v2.tar`, 29,061,120 bytes,
  `e113aa19c56c27d053c7c4bf82e67f1ae90c8568152376e7ceb1cda850814910`.

Proxy ports 9440/9450/9460/9470/9480/9490 now have independently owned
`yaos-bench-proxy-PORT` services. `ensure-bench-proxies-20261106.py` verifies
listener/PID/command/cgroup ownership; clearing stale network flags requires
zero active bench apps. The proxy PIDs survived stopping the failed runner
and the subsequent successful runner's exit. New queues require this check.

The final eight-group regression passed on both versions: sixteen groups,
36 native actions, four actual sidebar-disabled split windows, two actual
reading-mode windows, four empty-root focus windows, four native root splits,
zero violations and four exact stopped fifty-file models. Its validator also
rejected missing reading exposure and self-as-negative input. Lint and all
nineteen oracle tests passed. Full development evidence/profiles/vaults/
configs/XDG, two recovery keys, exact build, final harness snapshot and new
persistent queues/proxy manager are preserved in:
`linux-root-command-proof-20261106-v3.tar`, 50,237,440 bytes,
verified GitHub digest
`31ac1fff5a2c3645785b2110ac7e26d536edc4af965c100d30018e40bde1df4e`.

The permanent gate now requires thirty cases and four additional independent
stopped-device checks for root-command focus. Campaign
`20261106-root-command-v11.json` retains the unchanged b30fac88 product and
its completed product prefilters/targeted proofs/264-case switch/96-case edit
evidence. The next persistent queue first runs a completely fresh sixty-
session file-operation matrix, then the complete thirty-case native gate,
open-peer and two-/three-device mixed validation, then independent complete-
suite qualification and actual 24-hour random sessions. This exercises the
full action profiles before final regression qualification. All old failed
runs remain failed. No release clock or owner trial has started.


## 2026-11-06 21:26 IST — committed root-focus matrix underway, mixed family clean

Root-pane repair/regression commit `f13c706c` is pushed. The exact product
source/bundle check remains identical to 5176d4dc/b30fac88. The new
`yaos-root-command-full-native-pipeline-v1`, phase backup watcher and
per-session backup watcher are active; independent proxy services are
healthy. This queue runs the full file-operation matrix before final native
regression qualification.

All three fresh mixed seeds on 1.14.5 passed thirty groups each, with zero
oracle violations. They exercised eleven actual sidebar-to-root focus
restorations, four confirmed mode changes and one empty-root focus. All six
stopped vaults match their independent models (48/51/46 files by seed) and
contain the exact candidate bytes. Full per-session backups are verified:

- `linux-root-command-fileops-1145-mixed-1-20261106-v1.tar`, 26,234,880 bytes,
  `b7231e86e03b43229902d10c9b72df0f052e448a2a84b189ab8166dcd22b86da`.

- `linux-root-command-fileops-1145-mixed-2-20261106-v1.tar`, 28,119,040 bytes,
  `bdee953f88cef1dc13fc95efbc468f4e81490985b44afb1a4ab3eb8898299c12`.

- `linux-root-command-fileops-1145-mixed-3-20261106-v1.tar`, 23,746,560 bytes,
  `ce7cd6b803f97e472ec5e782a53bc05a6966242357aefbef10083684c4c5e20b`.

The first dedicated rename session is running. This fresh campaign has
completed three of sixty sessions/ninety groups; the remaining profiles and
both versions retain their full counts. The full thirty-case native gate,
open-peer/mixed validation, complete-suite qualification and actual 24-hour
gate still follow. No release clock or owner trial has started.


## 2026-11-06 21:41 IST — complete dedicated rename family passed

All three dedicated rename seeds on 1.14.5 passed thirty groups each with
zero oracle violations. Seed three completed the exact split action that
failed with the old sidebar command context, then completed the remaining
rename/typing/dirty-rename groups. All six stopped devices match their
independent final models (50/53/51 files by seed) and exact b30fac88 bytes.
The full private per-session archives are verified:

- `linux-root-command-fileops-1145-rename-1-20261106-v1.tar`, 47,718,400 bytes,
  `09c4931bb9a51623a52824c7d307f7fd5c77b961df1026b076764f068dc99565`.

- `linux-root-command-fileops-1145-rename-2-20261106-v1.tar`, 40,581,120 bytes,
  `250447bc98324fa94b13c462588982d2be0a509563d0307a3551ba0ee4fca9e9`.

- `linux-root-command-fileops-1145-rename-3-20261106-v1.tar`, 43,827,200 bytes,
  `53ea6ae3052faa0923b013deb903622df08e6de865627ea39d0c070fd097cb46`.

The move profile is now running. The fresh file-operation matrix stands at
six of sixty sessions and 180 completed groups, all clean. Every remaining
profile/seed/version and the final thirty-case native gate, mixed validation,
complete-suite qualification and actual 24-hour random gate remain required.
No release clock or owner trial has started.


## 2026-11-06 21:55 IST — complete move and tab families passed

All three move and all three tab seeds on 1.14.5 passed thirty groups each,
with zero oracle violations. The fresh matrix has completed twelve of sixty
sessions and 360 groups; editing is running next. All twelve stopped devices
from these two families match their independent models and exact b30fac88
candidate bytes. Move seeds retained 51/46/51 files per device; tab seeds
retained fifty each. The tab family exercised native splits, confirmed mode
changes, opening/closing/switching tabs and back/forward navigation.

Full per-session private backups have verified GitHub digests:

- `linux-root-command-fileops-1145-move-1-20261106-v1.tar`, 21,319,680 bytes,
  `b057b9b9c0ba92d443a048fa5d101a7870b423f30389dab047b78d17be993e22`.

- `linux-root-command-fileops-1145-move-2-20261106-v1.tar`, 24,320,000 bytes,
  `935b3c10ad3a2d1aed022c8ff6f2e537b221fa6a1659e7a34f9390b51c7d78a6`.

- `linux-root-command-fileops-1145-move-3-20261106-v1.tar`, 20,070,400 bytes,
  `f3273b5cb7f658484da0795d8210460c4b9bddac832e27f7bdd9f2822fee37eb`.

- `linux-root-command-fileops-1145-tabs-1-20261106-v1.tar`, 21,841,920 bytes,
  `8feef3baa26f3a0f6bd950af631a916e541d831ebe9293a92fc07698d08e0534`.

- `linux-root-command-fileops-1145-tabs-2-20261106-v1.tar`, 21,637,120 bytes,
  `902cd8258b5b77352aaeb5cf41c5bd4b3af2d9a218d1ea476f2fffbfa355c8bc`.

- `linux-root-command-fileops-1145-tabs-3-20261106-v1.tar`, 22,108,160 bytes,
  `6cbbaa3654e0a86a8f8e422548b6bceb3b2994230c530a33b56c9352a784b8ba`.

The remaining file-operation profiles and both-version coverage, final
thirty-case native gate, open-peer/mixed validation, independent complete-
suite qualification and actual 24-hour random gate remain required. No
release clock or owner trial has started.


## 2026-11-06 22:12 IST — native editor focus followed a wikilink; repaired and proven

The root-command campaign passed fourteen complete thirty-group sessions,
then edit seed three on 1.14.5 stopped after twelve groups with one transient
editor-wrong-text violation. The failed run remains failed. The two device
process trees were frozen before inspection. Full pristine state was uploaded
and its GitHub digest verified before resuming only device B for diagnosis:
`linux-root-command-edit-3-failure-20261106-v1.tar`, 52,275,200 bytes,
`5db57303946ed6c041e515b1fb5e6a8c35e9222f43b70a0a35708cd134701d55`.

The old harness focused an editor by clicking the centre of its scroller.
After Ctrl+End scrolled `window question week (review).md`, that point lay
on the rendered `déjà-vu` wikilink. A native pointerdown/up/click with no
modifier opened `déjà-vu/déjà-vu.md`; the following input reached the new
note while the model still attributed it to the previous note. The preserved
trace shows Obsidian loading the proper new file before YAOS attached it.
A separate native probe reproduced the exact centre-link navigation without
sending any new text. This is an input-driver error; no product change or
oracle exception was made.

Full post-probe state was frozen, uploaded and verified before retiring all
twelve scoped app processes without resuming them:
`linux-root-command-edit-link-probe-20261106-v1.tar`, 52,428,800 bytes,
`4b93e4a063d00df64be73239cf55183d52952a119c06938d1a1172c5595f6863`.
Independent proxy services stayed active throughout.

Editor actions now use native **Focus on last note**, and require the same
leaf/path in source mode with its CodeMirror content owning keyboard focus.
The six-group regression passed on both versions: twelve groups, fourteen
native actions, four actual wikilinks under the former focus point, ten native
focus commands, six avoided centre links, zero violations and four exact
stopped fifty-file models. Missing risky exposure and self-as-negative were
both rejected. Lint and all nineteen existing oracle tests passed. Product
source remains 5176d4dc and bundle b30fac88, verified identical.

The permanent gate now requires thirty-two cases, with four additional
independent stopped-device checks for this regression. Campaign
`20261106-editor-focus-v12.json` prepares a fresh complete sixty-session
file-operation matrix, then the full native gate/open-peer/mixed validation,
independent suite qualification and actual 24-hour gate. Unchanged product
prefilters, targeted product proofs, 264 switch cases and 96 edit cases remain
retained on the exact candidate. No release clock or owner trial has started.

The full accepted development proof, all four profiles/vaults/configs/XDG,
two private recovery keys, exact build, source snapshots and persistent
queues/archivers/proxy manager are backed up in
`linux-editor-focus-proof-20261106-v1.tar`, 47,718,400 bytes, verified digest
`07c7cf3752870cc2ffbb3c312bcd4b81e0c09b4463da66b78add02f054ff223e`.
Repair/regression commit `f98f72a1` is pushed. The new
`yaos-editor-focus-full-native-pipeline-v1`, phase backup watcher and case
backup watcher are active. The matrix and backup watcher run the edit family
first, with seed order 3/1/2, so the full previously failing sequence is
exercised immediately. All ten profiles × three seeds × both versions ×
thirty groups are still required. Prior failed campaigns remain unchanged.

## 2026-11-06 22:19 IST — full previously failing edit seed passed

Fresh `sqfm12-1145-edit-3` completed all thirty groups, with zero violations
and no harness error. Its 27 native editor focus actions avoided six actual
links under the former centre-click point, including the old group-eleven
failure. Both stopped fifty-file vaults exactly match their independent
models and the b30fac88 installed bundle. Full per-case backup verified:
`linux-editor-focus-fileops-1145-edit-3-20261106-v1.tar`, 24,842,240 bytes,
`8bcf43c752a54308e96208a0b9cc2cd97e0795a640f6125c5daf1a0d4f3fe52e`.
The fresh matrix continues with edit seed one; one of sixty sessions is
complete. The old failed run is retained as the permanent negative control.


## 2026-11-06 22:26 IST — complete edit family passed after native editor-focus repair

All three edit seeds on 1.14.5 completed thirty groups each with zero
violations. All six stopped fifty-file vaults match their independent models
and the exact candidate. The fresh campaign has completed three of sixty
sessions/ninety groups; mixed seed three is running. Across these edit seeds,
57 native editor focus actions avoided 6 actual centre-point links.

- `linux-editor-focus-fileops-1145-edit-3-20261106-v1.tar`, 24,842,240 bytes,
  `8bcf43c752a54308e96208a0b9cc2cd97e0795a640f6125c5daf1a0d4f3fe52e` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-edit-1-20261106-v1.tar`, 25,016,320 bytes,
  `dc4343f35561fa06e340573d03a78b2e39fca88455ac5f0f6f7ee9d2eb490e9e` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-edit-2-20261106-v1.tar`, 23,961,600 bytes,
  `6e53e0109dffe5463be417609022755824f311e5494e262c771263b379a910cd` (GitHub digest verified).

All remaining profiles/version coverage, the complete thirty-two-case
native gate, mixed validation, qualification and actual 24-hour gate remain
required. No release clock or owner trial has started.


## 2026-11-06 22:36 IST — complete mixed family passed

All three mixed seeds on 1.14.5 completed thirty groups each with zero
violations. The fresh matrix has completed six of sixty sessions/180 groups;
rename seed three is running. All six stopped vaults match their independent
models (46/48/51 files by seed 3/1/2) and exact candidate bytes. Full private
per-case backups have verified GitHub digests:

- `linux-editor-focus-fileops-1145-mixed-3-20261106-v1.tar`, 23,695,360 bytes,
  `fa94ae78c65a7e3493aca5f6bce7df7fea1b44e75507cf6953b5aaae90a62fb2`.

- `linux-editor-focus-fileops-1145-mixed-1-20261106-v1.tar`, 26,296,320 bytes,
  `e8a4bdc16de6cade7b2aed6ab43133568db467fe3328b9492d0ef096aad24da2`.

- `linux-editor-focus-fileops-1145-mixed-2-20261106-v1.tar`, 28,037,120 bytes,
  `38bce8bbe9ac920cf7109b8c5815bec963f81c539c19b5115060f3f50a8dbfcf`.

The remaining matrix, final thirty-two-case native gate, mixed validation,
qualification and actual 24-hour gate remain required. No release clock or
owner trial has started.


## 2026-11-06 22:51 IST — complete rename family passed

All three rename seeds on 1.14.5 completed thirty groups each with zero
violations. All six stopped vaults match their independent models and exact
candidate bytes. The fresh matrix stands at nine of sixty sessions/270
groups; move seed three is running. Full private backups are verified:

- `linux-editor-focus-fileops-1145-rename-3-20261106-v1.tar`, 43,878,400 bytes,
  `7adcac92e2ec941522b2cd7aa76950dfc9f7f2dc4b74c9de3e7db08b33b9e6cd`.

- `linux-editor-focus-fileops-1145-rename-1-20261106-v1.tar`, 47,759,360 bytes,
  `d7de3ac29c1b2b021df59bf805f0e71222c69dfce859382d0f8aff98f9cfbddf`.

- `linux-editor-focus-fileops-1145-rename-2-20261106-v1.tar`, 41,287,680 bytes,
  `65fdefcc920eaa82dde2a6e13dd673f1f883894cb9222c11131942f383774137`.

The remaining profiles and both-version matrix, full thirty-two-case native
gate, validation, qualification and actual 24-hour gate remain required.
No release clock or owner trial has started.


## 2026-11-06 23:06 IST — complete move and tab families passed

All three move and all three tab seeds on 1.14.5 passed thirty groups each
with zero oracle violations. All twelve stopped vaults match their independent
models and exact candidate bytes. The fresh matrix has completed fifteen of
sixty sessions/450 groups; dirty seed three is running. These two families
exercised 26 native drag moves, 15 with the note open on the peer,
3 native splits and 4 confirmed mode changes.

- `linux-editor-focus-fileops-1145-move-3-20261106-v1.tar`, 20,142,080 bytes,
  `1d1aabef717a91a7ae730851c8a4cb4769f1d7e2e3e1d19020ec61f31e437a35` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-move-1-20261106-v1.tar`, 21,340,160 bytes,
  `57530fd754b228bf3a7ef82439730dca58c98f9ea4007ea6e54c4c0a854782d8` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-move-2-20261106-v1.tar`, 24,442,880 bytes,
  `b22138ad9b3b7234e3a78049d7b2dbbe69ba2e42c8dc19693e74c32d80ca83b9` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-tabs-3-20261106-v1.tar`, 22,108,160 bytes,
  `fb7122d42c4bbb4859ef51585154e74283cee8422fb142ebdbcf8a18a164e9a5` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-tabs-1-20261106-v1.tar`, 21,790,720 bytes,
  `cd68611ddfbde4fd9be57ce96021556d99a44081b4077cd4f050840d2f507a66` (GitHub digest verified).

- `linux-editor-focus-fileops-1145-tabs-2-20261106-v1.tar`, 21,688,320 bytes,
  `1e819aa94c04fb06e24d97bd05a5781858aff302bed5bd6b40769ddc580265c1` (GitHub digest verified).

All remaining profiles, both-version coverage, full thirty-two-case native
gate, mixed validation, independent qualification and actual 24-hour gate
remain required. No release clock or owner trial has started.


## 2026-11-06 23:21 IST — complete dirty-edit family passed

All three dirty-edit seeds on 1.14.5 passed thirty groups each with zero
violations. All six stopped vaults match their independent models and exact
candidate bytes. The fresh matrix stands at eighteen of sixty sessions/540
groups; disrupt seed three is running. The completed dirty groups exercised
typing followed by switches, tab closes, moves, renames and deletes.
Full private per-case backups have verified GitHub digests:

- `linux-editor-focus-fileops-1145-dirty-3-20261106-v1.tar`, 29,716,480 bytes,
  `b947070e471565ca059b18878363a4f1f3f51ec1e8d7e843a1b9550b1a4fbfa2`.

- `linux-editor-focus-fileops-1145-dirty-1-20261106-v1.tar`, 29,245,440 bytes,
  `943c48567256cd5fd06f76d0f513fbcbb3c2f194b7265a0ec2e0fdde029ce473`.

- `linux-editor-focus-fileops-1145-dirty-2-20261106-v1.tar`, 26,644,480 bytes,
  `59f2db68331f405489fef5745b3b3d4e24e46dce9817b5f1c98a5dc68a8c2fed`.

All remaining profiles/version coverage, full thirty-two-case native gate,
validation, qualification and actual 24-hour gate remain required.
No release clock or owner trial has started.


## 2026-11-06 23:33 IST — complete disruption family passed

All three disruption seeds on 1.14.5 passed thirty groups each with zero
violations. They exercised 23 reloads, 26 restarts, nine actual kill-9 crashes
and two complete plugin disable/enable cycles. All six stopped vaults match
their independent models and exact candidate bytes. The fresh matrix stands
at twenty-one of sixty sessions/630 groups; network seed three is running.
Full private per-case backups have verified GitHub digests:

- `linux-editor-focus-fileops-1145-disrupt-3-20261106-v1.tar`, 32,266,240 bytes,
  `fde579d9aa545540ba68c948211c880710921fb91061b317c0bf83cae306bbe5`.

- `linux-editor-focus-fileops-1145-disrupt-1-20261106-v1.tar`, 33,003,520 bytes,
  `57d03febbebb1522d938b1e880723b54b966d47b0456ff31dd260d1a0960677a`.

- `linux-editor-focus-fileops-1145-disrupt-2-20261106-v1.tar`, 31,805,440 bytes,
  `386af94ef2743aa6d800e71fc5e11dda668fc7886fba1b351fe878eae065251a`.

The remaining network/external profiles and 1.15.0 matrix, full thirty-two-
case native gate, validation, qualification and actual 24-hour gate remain
required. No release clock or owner trial has started.


## 2026-11-06 23:49 IST — complete network family passed

All three network seeds on 1.14.5 passed thirty groups each with zero
violations. The groups combine network cuts/rejoins with editing, renames,
moves and deletes. All six stopped vaults match their independent models
and exact candidate bytes. The fresh matrix stands at twenty-four of sixty
sessions/720 groups; external seed three is running.
Full private per-case backups have verified GitHub digests:

- `linux-editor-focus-fileops-1145-net-3-20261106-v1.tar`, 26,654,720 bytes,
  `9e2884074ea49dcff37857b816a863731e6b9725d310ef88ece4fa87f001ef7a`.

- `linux-editor-focus-fileops-1145-net-1-20261106-v1.tar`, 33,576,960 bytes,
  `695b41e7aabe62836721f39bd9f6437281262aa02c49ddc39824a7657ee09f9b`.

- `linux-editor-focus-fileops-1145-net-2-20261106-v1.tar`, 28,160,000 bytes,
  `096506fd89abb60faa1c6a8027c78f4f98178557d3eb5949278a53c50fdefd52`.

The remaining external-edit profiles and 1.15.0 matrix, full thirty-two-case
native gate, validation, qualification and actual 24-hour gate remain
required. No release clock or owner trial has started.

## 2026-11-06 23:58 IST — guarded final handover queued

The independent `yaos-editor-focus-final-handover-v1` service waits for the
entire pipeline and all three phase backup confirmations. It cannot create
a qualified deliverable while any gate is incomplete; the current dry run
rejected that state before writing/uploading anything.

After a passing actual 24-hour run, the finalizer independently checks the
saved complete-suite preflight and all its evidence hashes, unchanged product
and harness, all 28 version/plugin/device configurations, required native
input and risky-window counts, the sum of actual monotonic group durations,
zero violations, stopped-device model checks, relay cleanup and local/GitHub
digests of every case and full-phase archive. It then packages the exact
existing `main.js`/`manifest.json`, hashes, qualification metadata and isolated
copy instructions; uploads/verifies that private artifact; and commits/pushes
`qualified-build.md`, the completed build references in `owner-week.md`, and
the report. The owner week and public publication decision remain outstanding.
It never installs into any owner vault. No release gate is claimed passed now.

The finalizer, persistent queues, backup scripts, monitor and independent
proxy ownership tools are preserved in verified private asset
`linux-editor-focus-queues-finalizer-20261106-v1.tar`, 1,218,560 bytes,
`7c09a5c505fe4a1069e870d835658ed4d5bdd9dd47c6252c1a6a6d0e75667c12`.
Future full phase archives also include the finalizer and its waiting queue.
The file-operation matrix continues independently; external seed two is
running after 26 clean sessions/780 groups.


## 2026-11-07 00:01 IST — complete external-edit family passed

All three external-edit seeds on 1.14.5 passed thirty groups each with zero
violations, including outside appends/prepends and non-overlapping outside
edits while an editor is dirty. All six stopped vaults match their independent
models and exact candidate bytes. The fresh matrix stands at twenty-seven
of sixty sessions/810 groups; explicit external-overlap seed three is running.
Full private per-case backups have verified GitHub digests:

- `linux-editor-focus-fileops-1145-external-3-20261106-v1.tar`, 22,210,560 bytes,
  `eda9a110d06bfec05e5cef77ab67020d4e00a64fa905f29177abe5622e7df974`.

- `linux-editor-focus-fileops-1145-external-1-20261106-v1.tar`, 21,401,600 bytes,
  `c066cb1c3ea22f4455a1306b37bf6cceecf63f463662fb4a7a22d266414338f0`.

- `linux-editor-focus-fileops-1145-external-2-20261106-v1.tar`, 20,623,360 bytes,
  `5602cdef6802421344ea7f12bf862a228653023f92cbfcf2a38f754f0265c59b`.

The overlap profile and complete 1.15.0 matrix, full thirty-two-case native
gate, validation, qualification and actual 24-hour gate remain required.
No release clock or owner trial has started.


## 2026-11-07 00:25 IST — external overwrite oracle corrected to the documented merge contract

Campaign 12 completed 27 sessions/810 groups, then explicit-overlap seed
three on 1.14.5 stopped after nineteen groups with one editor-wrong-text
violation. It remains failed. Full pristine profiles/vaults/configs/XDG,
recovery key, traces/IndexedDB/screenshots/model and exact build were frozen,
uploaded and digest-verified before any resume:
`linux-editor-focus-external-overlap-failure-20261107-v1.tar`, 88,586,240 bytes,
`28b3f9accad8f00ccfb169759bf3eebd8904af4852fc869822e8e862c100637b`.

The old oracle required the entire 2,091-character editor branch unchanged
after every outside overwrite. DESIGN f.3 explicitly applies non-overlapping
disk hunks even when the terminal hunk conflicts. Here the outside replacement
changed the first paragraph cleanly; the terminal paragraph and all new typing
were retained in a 1,170-character result, with the exact 400-character outside
branch in its copy. This was a stricter-than-contract oracle assumption, not
a product binding failure. No production code or copy-byte check changed.

A separate independent LCS reference now predicts permitted whole-overwrite
results from the pre-write base, generated outside bytes and modeled EOF
typing. It imports no production merge/diff code. Ambiguous line alignments
stay as compact exact prefix/suffix alternatives; every permitted result must
retain every newly typed character. Unsupported shapes fail closed. Ordinary
overlapping appends retain the existing strict whole-editor expectation.
Both devices must converge to the same permitted bytes before the model can
collapse that choice; outside conflict copies still require every exact byte.

After pristine backup verification, a read-only resume of the captured pair
converged all 65 files on each device to the independently predicted model,
with all new typing and the exact outside copy retained. No new editing/file
actions were sent. Full diagnostic state was refrozen, uploaded and verified
before retiring the twelve captured processes without resume:
`linux-external-clean-prefix-convergence-probe-20261107-v1.tar`, 89,077,760 bytes,
`65e3167e727c0748665758550ef67e83fecce78c1d4e1eb411369434fe312c75`.

The new four-group native regression passed on both versions: eight groups,
twelve actions, two actual clean-prefix/overlap windows, two exact outside
copies, continued input on both devices and four exact stopped 51-file models.
Missing exposure, lost continued typing, wrong copy bytes and self-as-negative
were rejected. All 25 oracle tests and lint passed. Product source remains
5176d4dc and bundle b30fac88, verified identical. The full permanent native
gate now requires 34 cases and four additional independent device checks.

Campaign `20261107-external-merge-v13.json` explicitly lists all sixty required
version/profile/seed cases: 27 completed cases retained under their original
labels/source/verified archives, plus 33 required fresh cases. An independent
precheck revalidated all 27 retained results, all 54 stopped vaults against
their complete models and installed bundle, every archive's local/GitHub
digest, and the uninterrupted suspend counter. None of the failed overlap
session is selected as a pass. Final qualification rereads all sixty results
and all 120 stopped vaults; aggregate proof and backups remain mandatory.
The 34-case native gate, mixed validation, suite qualification and actual
24-hour random gate still follow. No release clock or owner trial has started.

The accepted two-version regression proof, all four full profiles/vaults/
configs/XDG, two recovery keys, exact build, final source and persistent
queues/verifiers/backup tools are preserved in
`linux-external-merge-proof-20261107-v1.tar`, 50,616,320 bytes, verified digest
`78ebe1322cec94326dffd5f02b8e2a436e07605254a4071956fedbecbda25810`.
Oracle/campaign commit `b190d64e` is pushed. The new
`yaos-external-merge-full-native-pipeline-v1`, phase backup watcher, per-case
backup watcher and guarded final-handover service are active. The remaining
33 sessions start with full overlap seed three, then finish all 1.14.5 overlap
seeds and all thirty 1.15.0 sessions. The complete manifest still requires
60 sessions/1,800 groups, plus all subsequent gates. Old failed campaigns and
their blocked handover services are not resumed or overwritten.


## 2026-11-07 00:30 IST — full overlap seed three passed; qualification evidence capture queued

Fresh `sqfm13-1145-extoverlap-3` passed all thirty groups with zero violations,
including the previously rejected clean-prefix window. Both stopped vaults
match their independent final models and exact candidate. Full backup verified:
`linux-external-merge-fileops-1145-extoverlap-3-20261107-v1.tar`, 27,064,320 bytes,
`4792d9527a95699d61767e0cb8c5ab411777813318f5a454dbcba8ba91d5b5c5`.

The full manifest now has 28 completed sessions/840 groups: 27 retained and
one fresh; overlap seed one is running. The remaining 32 fresh cases and
all subsequent release gates remain required. No 24-hour clock has started.

Before the release clock starts, the queue now archives the complete suite
certificate and every evidence file it hashes, verifies every stored member
and GitHub digest, and records that proof. Final handover rechecks that
qualification archive as well as all sixty case backups, all soak cases,
all phase archives, actual 24-hour time and the complete configuration set.
Both the qualification archiver and finalizer reject the current incomplete
gate. Persistent queues/verifiers/backup/finalization tools and the complete
27-case retained precheck are preserved in verified private asset
`linux-external-merge-queues-20261107-v1.tar`, 1,361,920 bytes,
`a2ba4cd6b8f4e6ee45ce06e2ea43d8a9fadb694e603ff3c0bd70daba79806163`.


## 2026-11-07 00:51 IST — bounded large-note overwrite is now part of the independent reference

The full overlap seed one stopped at group 27 after its 120-second settle
limit. The old LCS reference required a fine-grained clean prefix even though
the product's documented bounded diff deliberately returned one coarse hunk.
The failed session remains failed. Full pristine frozen state was uploaded
and verified before resume:
`linux-external-merge-large-overlap-failure-20261107-v1.tar`, 47,564,800 bytes,
`4ed1150721a5b4b27337a02c8406f868f32d2447b86d134a9b51c0083c2ca2a8`.

The captured inputs prove the fallback independently: 2,792 base lines versus
109 outside lines gives a minimum edit distance of 2,683, above the native
line-diff search budget of 2,000. There are no unique shared anchors and no
shared first/last lines, so the fallback is one whole conflicting replacement.
The exact whole editor and exact outside copy are required. A read-only resume
confirmed both native editor hashes and all seventy files on each device
match the full independent model, with no new editing or file actions. Full
probe state was refrozen, backed up and verified before retiring all twelve
scoped app processes without resume:
`linux-bounded-whole-editor-probe-20261107-v1.tar`, 46,612,480 bytes,
`c8cc6b422d4e01c5371cc3312d23eb47142b52f702f1a83d9df21fa79abf7cf8`.

The reference now handles that mathematically proven bounded case; shared
anchors/end lines outside its supported form fail closed. Under-budget
merges still must apply their predicted clean prefix, and truncated or
duplicated typing and wrong copies are still rejected. Production source
and bundle are unchanged. All 26 oracle tests and lint passed.

The same permanent merge regression now has eight groups: small-note clean
prefix, large-note bounded whole-editor conflict, exact copies of both
outside branches, and continued typing from both devices after both merges.
It passed on 1.14.5 and 1.15.0: sixteen groups, 24 actions, two clean-prefix
windows, two bounded windows, four exact outside copies and four exact
stopped 52-file models. Missing clean/bounded exposure, lost large-note
continued typing, wrong large copy, missing large control and self-as-negative
are rejected. The full native gate still has 34 required cases, now including
both independently preserved oracle-mismatch controls.

Campaign `20261107-bounded-merge-v14.json` explicitly retains the original
27 complete sessions plus the completed full overlap seed three. A fresh
precheck revalidated all 28 sessions, all 56 stopped vaults and exact installed
bundle, every local/GitHub archive digest, and byte-for-byte result/model/
harness-snapshot agreement with those archives. The remaining 32 cases start
with full overlap seed one, then seed two and all thirty 1.15.0 sessions.
Final qualification still checks every one of the sixty cases and all 120
stopped vaults, with witness hashes bound to the complete-suite aggregate.
All failed sessions retain their original status/evidence. The subsequent
34-case gate, mixed validation, qualification/evidence archive, actual
24-hour random gate and owner week remain required. No release clock has
started and no build is qualified for owner installation.

The full accepted expanded merge proof, all four profiles/vaults/configs/XDG,
two recovery keys, exact build, final source/queues/verifiers and retained-case
precheck are backed up in `linux-bounded-merge-proof-20261107-v1.tar`,
67,000,320 bytes, verified private GitHub digest
`401e594e6dec61119854ca5330de8ed67d75f148a95cc968aca555281d304877`.
Correction commit `bd4d3709` is pushed. The independent
`yaos-bounded-merge-full-native-pipeline-v1`, phase backup watcher, per-case
backup watcher and guarded final-handover service are active. Campaign 14
starts with full overlap seed one, then seed two and the thirty remaining
1.15.0 sessions. The verified 28-case/56-vault precheck is retained as explicit
evidence. All sixty cases, 1,800 groups, 120 final stopped-vault checks and the
subsequent expanded native/validation/qualification/24-hour gates are still
required. No build is qualified for owner installation yet.


## 2026-11-07 01:01 IST — complete thirty-session 1.14.5 matrix passed

All ten profiles × three seeds × thirty groups on 1.14.5 now have complete
passing evidence on the exact b30fac88 candidate: thirty sessions/900 groups,
zero violations, all sixty stopped vault models exact, and all thirty full
per-case archives verified. The explicitly retained cases keep their original
source labels; full overlap seed one and seed two passed under the bounded
reference. All failed controls retain their failed status. The fresh 1.15.0
matrix has started with edit seed three.

The complete overlap family exercised 68 actual overlap windows with
68 exact outside copies. The two bounded-reference full seeds also exercised
3 bounded whole-editor fallbacks; independently predicted clean-prefix
merges remained required where applicable. Full overlap backups:

- `linux-external-merge-fileops-1145-extoverlap-3-20261107-v1.tar`, 27,064,320 bytes,
  `4792d9527a95699d61767e0cb8c5ab411777813318f5a454dbcba8ba91d5b5c5` (GitHub digest verified).

- `linux-bounded-merge-fileops-1145-extoverlap-1-20261107-v1.tar`, 34,652,160 bytes,
  `8cdb4f5841179377aada48fa561d47319ca44d0e7c94249f33d60e73976b2296` (GitHub digest verified).

- `linux-bounded-merge-fileops-1145-extoverlap-2-20261107-v1.tar`, 41,932,800 bytes,
  `0fe45890277372276182a3741b8ff61ff19ce778e81b69cc1b0f049095715b31` (GitHub digest verified).

The thirty 1.15.0 sessions, 120-vault combined recheck, full 34-case native
gate, mixed validation, independent qualification/evidence capture and actual
24-hour random gate remain required. No release clock or owner trial has
started.


## 2026-11-07 01:13 IST — complete 1.15.0 edit family passed

All three 1.15.0 edit seeds passed thirty groups each, zero violations. All
six stopped fifty-file vaults exactly match their models and b30fac88 bytes.
The combined explicit matrix has 33 completed sessions/990 groups: 28 retained
plus five fresh. Mixed seed three is running. Full private backups verified:

- `linux-bounded-merge-fileops-1150-edit-3-20261107-v1.tar`, 27,822,080 bytes,
  `baaed2beb9ad76617b89b8c0a383639266d577ed41dd7eaa8286d6e7aa29bdd4`.

- `linux-bounded-merge-fileops-1150-edit-1-20261107-v1.tar`, 28,016,640 bytes,
  `f5c21e736746f7c7a34f86c7c45c47d550b710b21b500899c4414a1f5354db13`.

- `linux-bounded-merge-fileops-1150-edit-2-20261107-v1.tar`, 26,992,640 bytes,
  `249ff3344d8eaffc2a700690a35cff9ac6c778c3b0e262fa35201b01848b3027`.

The remaining 27 sessions, full 120-vault recheck, 34-case native gate,
validation, independent qualification/evidence archive and actual 24-hour
gate remain required. No release clock or owner trial has started.


## 2026-11-07 01:23 IST — complete 1.15.0 mixed family passed

All three mixed seeds on 1.15.0 passed thirty groups each with zero violations.
All six stopped vaults match their independent models and exact candidate.
The combined matrix stands at 36 completed sessions/1,080 groups: 28 retained
plus eight fresh; rename seed three is running. Full private backups verified:

- `linux-bounded-merge-fileops-1150-mixed-3-20261107-v1.tar`, 26,654,720 bytes,
  `4654fda921cb58c0a684431cbbe86370523d2e1c9c451488cd3e93a431b65db6`.

- `linux-bounded-merge-fileops-1150-mixed-1-20261107-v1.tar`, 29,276,160 bytes,
  `18708c89cb71c9e58177c49abec1e5113e6396832b6c350214312ae74e194b0c`.

- `linux-bounded-merge-fileops-1150-mixed-2-20261107-v1.tar`, 31,057,920 bytes,
  `82169abad158a68512f872cdf5181f07610b74ecbb70163e37cddc84dd826676`.

The remaining 24 sessions and complete combined recheck, full native gate,
validation, qualification/evidence archive and actual 24-hour gate remain
required. No release clock or owner trial has started.


## 2026-11-07 01:38 IST — complete 1.15.0 rename family passed

All three dedicated rename seeds on 1.15.0 passed thirty groups each with
zero violations. All six stopped vaults match their independent models and
exact candidate. The combined matrix has 39 completed sessions/1,170 groups,
28 retained plus eleven fresh. Move seed three is running. Full private
backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-rename-3-20261107-v1.tar`, 46,858,240 bytes,
  `d1353e52767f27765ba6eaa09e7396cf571c4f38af6bfb09e8033399513a78c9`.

- `linux-bounded-merge-fileops-1150-rename-1-20261107-v1.tar`, 50,708,480 bytes,
  `16a9921f77f8e61f7b1b0e708ea9e2329000ec82cde2845bb59ea5da01d79348`.

- `linux-bounded-merge-fileops-1150-rename-2-20261107-v1.tar`, 44,267,520 bytes,
  `711ab8ad02dd8c00acaba3acba12739209b1d0fb8ac59aaf186f5e79a880e94e`.

The remaining 21 sessions and combined 120-vault recheck, full native gate,
validation, qualification/evidence archive and actual 24-hour gate remain
required. No release clock or owner trial has started.


## 2026-11-07 01:46 IST — complete 1.15.0 move family passed

All three move seeds on 1.15.0 passed thirty groups each with zero violations.
All six stopped vaults exactly match their independent models and installed
candidate. The combined matrix has 42 completed sessions/1,260 groups,
28 retained plus fourteen fresh. Tab seed three is running. Full private
backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-move-3-20261107-v1.tar`, 23,111,680 bytes,
  `6e23dde0ae676aa912afd5d35ada9aa457808d4ab5c0b5e263ce4c25912497ee`.

- `linux-bounded-merge-fileops-1150-move-1-20261107-v1.tar`, 24,371,200 bytes,
  `591de6e7123a4ea1eda12ff210c77be578b514ab61b9694a0bf704389818294b`.

- `linux-bounded-merge-fileops-1150-move-2-20261107-v1.tar`, 27,340,800 bytes,
  `03e0dd607915aece0b447bbb7d87ba619d90d73001b4a3f8160234cf082f2bde`.

The remaining eighteen sessions and all combined/native/validation/
qualification/evidence/actual 24-hour gates remain required. No release
clock or owner trial has started.


## 2026-11-07 01:53 IST — complete 1.15.0 tab family passed

All three dedicated tab seeds on 1.15.0 passed thirty groups each with zero
violations. All six stopped fifty-file vaults exactly match their models and
installed candidate. The combined matrix has 45 completed sessions/1,350
groups, 28 retained plus seventeen fresh. Dirty seed three is running. Full
private backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-tabs-3-20261107-v1.tar`, 25,108,480 bytes,
  `86e19080d1ed34f30403345b6fffd37ceecbba3fa17916a92b6f1ecf456efada`.

- `linux-bounded-merge-fileops-1150-tabs-1-20261107-v1.tar`, 24,842,240 bytes,
  `d8291831efc20ffc9386322000c5aeacda4935f165a56623d9f451bf8b8dc5bb`.

- `linux-bounded-merge-fileops-1150-tabs-2-20261107-v1.tar`, 24,647,680 bytes,
  `377484c6e86b53facac91eaeccb2f329fc4cb657d6611157053df304f3e60122`.

The remaining fifteen sessions and all combined/native/validation/
qualification/evidence/actual 24-hour gates remain required. No release
clock or owner trial has started.


## 2026-11-07 02:07 IST — complete 1.15.0 dirty-edit family passed

All three dirty-edit seeds on 1.15.0 passed thirty groups each with zero
violations. All six stopped vaults match their independent models and exact
candidate. The combined matrix has 48 completed sessions/1,440 groups,
28 retained plus twenty fresh. Disruption seed three is running. Full private
backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-dirty-3-20261107-v1.tar`, 32,686,080 bytes,
  `ea82fe19fbf9ae92279747876e0335e398da3947f8953df2fd6bff7293663bbb`.

- `linux-bounded-merge-fileops-1150-dirty-1-20261107-v1.tar`, 32,286,720 bytes,
  `167fee3b31b29c1e2f4b51072226b553940d7a3f344480e118eeb6a79edcbcb5`.

- `linux-bounded-merge-fileops-1150-dirty-2-20261107-v1.tar`, 29,501,440 bytes,
  `b1e326e9e83dbe21d160d4068f0bbc11a383b4d6eac75cfed794fee737bdb52f`.

The remaining twelve sessions and all combined/native/validation/
qualification/evidence/actual 24-hour gates remain required. No release
clock or owner trial has started.


## 2026-11-07 02:20 IST — complete 1.15.0 disruption family passed

All three disruption seeds passed thirty groups each with zero violations.
All six stopped fifty-file vaults exactly match their independent models and
installed candidate. The combined matrix has 51 completed sessions/1,530
groups, 28 retained plus twenty-three fresh. Network seed three is running.
Full private backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-disrupt-3-20261107-v1.tar`, 34,775,040 bytes,
  `c8cbe300c331e388c97ea486ac3592db3b31da2ae422a83bef49a1f072384f56`.

- `linux-bounded-merge-fileops-1150-disrupt-1-20261107-v1.tar`, 35,379,200 bytes,
  `a609be07e387744b95d5a4f8ac5358283dc95dfc3fae843cf7ae185fba10979d`.

- `linux-bounded-merge-fileops-1150-disrupt-2-20261107-v1.tar`, 34,017,280 bytes,
  `7fb7c18e56c4a1be6b966a9fe9c7b6314983377850c30424d08f5281258a5e4c`.

The remaining nine sessions and all combined/native/validation/
qualification/evidence/actual 24-hour gates remain required. No release
clock or owner trial has started.


## 2026-11-07 02:36 IST — complete 1.15.0 network family passed

All three network seeds passed thirty groups each with zero violations.
All six stopped fifty-file vaults exactly match their independent models and
installed candidate. Coverage includes 108 network-state changes, seventeen
renames, five moves and ten deletes with a dirty open peer, and 99 native
editor-focus/typing actions. The combined matrix has 54 completed sessions/
1,620 groups, 28 retained plus twenty-six fresh. External seed three is running.
Full private backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-net-3-20261107-v1.tar`, 29,624,320 bytes,
  `16b174e99d1e1d34b73186c9fd8526c63a47ef7e182515176d9ebc005ad9263e`.

- `linux-bounded-merge-fileops-1150-net-1-20261107-v1.tar`, 36,505,600 bytes,
  `be1c24675029ab4e028b5cb7e85a1032aae6ceb0964aeedfb243e6fcb6380108`.

- `linux-bounded-merge-fileops-1150-net-2-20261107-v1.tar`, 29,276,160 bytes,
  `ba23f111196b09f7165adc31fd5d2da415186b81c3751ecffa8651d279bc1ce5`.

The preceding disruption family exercised nine actual process kills,
23 reloads, 26 restarts and forty typing actions after relaunch. Its existing
verified full backups retain the evidence.

Six external-edit sessions and all combined/native/validation/qualification/
evidence/actual 24-hour gates remain required. No release clock or owner
trial has started.


## 2026-11-07 02:48 IST — complete 1.15.0 external-edit family passed

All three external-edit seeds passed thirty groups each with zero violations.
All six stopped vaults match their independent models and installed candidate
(fifty files per device for seed three, forty-nine for seed one, fifty-three
for seed two). Coverage includes 66 outside edits, ten against this device's
dirty editor and two against a dirty peer, plus twenty native-focus/typing
actions. The combined matrix has 57 completed sessions/1,710 groups,
28 retained plus twenty-nine fresh. Overlap seed three is running.
Full private backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-external-3-20261107-v1.tar`, 25,272,320 bytes,
  `e66edd5eed00749a333cde845d2682f6050e605956c801c301ab28f623317ff7`.

- `linux-bounded-merge-fileops-1150-external-1-20261107-v1.tar`, 24,586,240 bytes,
  `01d66df560f84156f6bcf94ca10fe8f3b10df30585290928b12034b7162747a1`.

- `linux-bounded-merge-fileops-1150-external-2-20261107-v1.tar`, 23,746,560 bytes,
  `d7008546a0175d56c59468454d115c23b590c688aaa1b5426bc7e371c19f1734`.

Three overlap sessions and the combined 120-vault recheck, full native gate,
validation, qualification/evidence archive and actual 24-hour gate remain
required. No release clock or owner trial has started.


## 2026-11-07 02:59 IST — complete sixty-session file-operation matrix passed

All sixty selected sessions (thirty per Obsidian version) passed 1,800 groups
with zero violations. The combined verifier independently rechecked all
120 stopped vaults against the complete expected file sets and raw-byte
hashes, exact installed candidate, and verified private archive witnesses.
The explicit campaign selects twenty-eight unchanged retained sessions plus
thirty-two fresh sessions; failed historical runs remain failed. No suspend
occurred between the retained baseline and final aggregate check.

Aggregate: `bounded-merge-fileops-matrix-20261107-v1/`
`all-cases-confirmation.json`, SHA-256
`1b808a9fa6e356f25dad2df16a49fb0e4e4ada471ff8f3b5915d0ffaf19eab4c`.

The final 1.15.0 overlap family passed all ninety groups, exercising 68 actual
overlap windows and exact outside-text conflict copies, six clean-prefix
merges and three bounded whole-editor outcomes. All six stopped vaults match
the independent model (71/72/75 files per device at seeds three/one/two).
Its full private backups have verified GitHub digests:

- `linux-bounded-merge-fileops-1150-extoverlap-3-20261107-v1.tar`, 29,972,480 bytes,
  `a5c1f47ca174b4db77430dd99fe16ada2711cf08627e57d1d3099aa3a80950f0`.

- `linux-bounded-merge-fileops-1150-extoverlap-1-20261107-v1.tar`, 37,601,280 bytes,
  `1e903e6f383f1edd2b85d60cf0d5ed87a7988fce40017d1480ab4befd057b5af`.

- `linux-bounded-merge-fileops-1150-extoverlap-2-20261107-v1.tar`, 44,810,240 bytes,
  `ce7746b41895c9a15d5906430e994af1756bf63926036b910337ec3c1bd71a8b`.

The detached pipeline has moved directly to the full thirty-four-case native
gate. Whole-phase matrix archiving is running independently. Open-peer
operations, mixed validation, complete-suite qualification and evidence
backup, and the actual 24-hour random-session gate remain required.
The release clock and owner trial have not started.


## 2026-11-07 03:20 IST — complete matrix phase backup verified; native gate continues

The full matrix archive `linux-bounded-merge-fileops-matrix-20261107-v1.tar` is 985,190,400 bytes,
SHA-256 `72b15b07a675421b96ba400bac88ed6de6473caf840a46cdbe2a28d73b978df1`. Its private GitHub stored
digest is verified. It physically includes all sixty-four fresh profiles,
full evidence and aggregate checks, plus references to the independently
verified full archives containing the fifty-six retained profiles. All sixty
individual case backups are also independently verified.

The permanent native gate has twelve passes so far on 1.14.5: drawing,
drawing conversion, dirty reload, first save, concurrent save-read, hidden
Files panel, sidebar root commands, editor focus, external merge,
first-session persistence, plugin lifecycle and external-edit recovery.
The remaining cases and later qualification/actual 24-hour run are still
pending. No release clock or owner trial has started.


## 2026-11-07 03:29 IST — worker recovery timing exposure repaired; product unchanged

The first bounded-merge native gate stopped at its 1.14.5 worker case after
thirteen passes. Six real worker faults recovered with zero oracle violations,
but the strict validator correctly rejected zero qualifying saved < confirmed
replica < dirty-editor windows. Every captured fault had saved == replica.
The editor-focus repair unconditionally opened the native command palette
before the fault suffix; that blur saved the prefix and erased the intended
window. This is a harness coverage failure, and the original run remains failed.

Before retiring any process, the full frozen phase, both profiles/vaults/XDG
stores, recovery key and exact build were privately archived and verified:
`linux-bounded-merge-worker-window-failure-20261107-v1.tar`, 54,917,120 bytes,
SHA-256 `6211b1ad91655b3ad0ad4216377a3bc185862a6be54dbd9566fc42bdaf46c7ba`.
Only the twelve captured frozen bench processes were killed, without resuming.
Dedicated network proxies and owner apps were untouched.

Only the fault-time typing path changed: it now requires the intended root
editor to remain natively focused and continues typing there without a palette
round trip. It fails closed if that focus condition does not hold. Ordinary
editor focus and link-navigation protection are unchanged. The permanent
worker validator additionally requires six continued-focus observations; its
existing strict straddle/durability checks and all oracle checks remain intact.

Fresh durable and uncommitted replays on both 1.14.5 and 1.15.0 passed:
24 actual worker faults, 24 replacements, all 24 required risky windows,
eight stopped vaults matching their complete models, zero violations.
The original real buggy-build controls remain caught. All 26 oracle tests
and lint passed. No production source or candidate bundle changed.

Campaign 14 revision two selects a new complete native gate/result directory
and retains the completed sixty-session matrix with its verified 120-vault
aggregate. The native gate will run from the beginning under new labels,
followed by open-peer operations, mixed validation, independent qualification
and its verified evidence archive, then 24 actual random-session hours.
No release clock or owner trial has started.


## 2026-11-07 03:30 IST — worker-focus proof backed up; revised native pipeline running

`linux-worker-focus-proof-20261107-v1.tar`, 90,705,920 bytes, SHA-256
`8a48c297af390321e11a71a9e6b481a5c4c1c706d06c63bbcffb457dc7f8a82f`, has a verified private GitHub digest.
It includes all eight full profiles/vaults/XDG stores, four recovery keys,
exact candidate, complete replay evidence, and queued operational scripts.

Fix/source record `b6f25ef8` is pushed. Detached services
`yaos-bounded-merge-full-native-pipeline-v2`,
`yaos-bounded-merge-backup-watch-v2` and
`yaos-bounded-merge-final-handover-v2` are active. The fresh native gate is
`bounded-merge-native-gate-20261107-v2`, labels `sqno14v2`; validation uses
`bounded-merge-validation-v2`. After all native/mixed checks pass, release
qualification and the actual 24-hour run use
`bounded-merge-release-20261107-v2`, label `bounded-merge-release-v14v2`.
The guarded finalizer uses the v2 paths and independently rejects incomplete
gates; its rejection was checked. Monitoring uses `bounded-merge-monitor-v2.py`.
The original failed native v1 capture and status remain unchanged.
No release clock or owner trial has started.


## 2026-11-07 03:56 IST — all seventeen 1.14.5 native regressions passed

The revised full native gate passed all seventeen permanent cases on
1.14.5, with no failures. This includes both worker recovery modes and both
worker-failure/quit modes, in addition to all drawing, reload, save,
focus, external merge, plugin and first-session cases. The worker checks
retain their strict saved < confirmed replica < dirty-editor and durable/
uncommitted requirements; the earlier coverage failure remains failed.

The gate is now running the same seventeen cases on 1.15.0. The complete
phase backup follows the final native/open-peer/mixed checks. Independent
qualification and evidence backup, then 24 actual random-session hours,
remain pending. No release clock or owner trial has started.


## 2026-11-07 04:21 IST — complete thirty-four-case native regression suite passed

All seventeen permanent cases on each of 1.14.5 and 1.15.0 passed in the
revised native gate. There are no failed cases. The eight worker recovery/
quit cases exercised 48 actual native worker faults and 47 qualifying
saved < confirmed replica < dirty-editor windows, retaining the strict
durable/uncommitted requirements. The candidate bundle remains b30fac88.

The pipeline has moved directly to open-peer folder and large-note operations
on both versions, followed by forty-group two- and three-device mixed
validation. Full native phase archiving, independent complete-suite
qualification and its verified evidence backup, then 24 actual random-session
hours remain required. No release clock or owner trial has started.


## 2026-11-07 04:36 IST — complete-suite qualification passed; actual 24-hour stage entered

All native/open-peer/mixed checks passed. The two- and three-device mixed
validation completed eighty groups with zero violations and five exact
stopped-vault checks, independently verified full case backups and cleanup.
Its 559,085 ms of actual random activity is validation only and receives
no release-clock credit.

Independent `qualify-suite.mjs` passed all 386 referenced proof checks.
The certificate records 264 switch cases, 96 edit cases, sixty file-operation
sessions with all 120 stopped vaults rechecked, 34 permanent cases, twelve
reload cases, six drawing cases, 72 tab closes, twelve key-survival cases,
twelve plugin-compatibility cases, 148 base stopped-device checks and the
additional loading/save/focus/merge checks. Product source is unchanged
5176d4dc, exact bundle b30fac88.

The full qualification evidence archive `linux-bounded-merge-qualification-20261107-v2.tar`,
3,123,200 bytes, SHA-256 `dce7e30474916b382227906b45e93087d5b7195cb4216b595def1cb365c28f38`,
is uploaded privately with its GitHub digest verified. It includes the
certificate and all 391 unique referenced proof/build files. Certificate
SHA-256 is `7bad87904cc155be3b6c7357a2133105af265617e33b5263fdb4c65588ceaf69`.

The actual release runner started at 2026-11-06T23:05:58.379Z, label
`bounded-merge-release-v14v2`, immutable harness tree
`e72c1a41a83d49e071e321a34366b965cce75ddd`. The first two-device owner-plugin
session is running; credited random time is initially zero during setup.
Only completed actual monotonic random-action time counts toward the
86,400,000 ms requirement. All 28 configurations and the required native
fault/overlap exposure thresholds still must complete without any violation.
The whole native phase archive is being verified independently.
The 24-hour gate has not passed, and the owner week has not started.


## 2026-11-07 04:58 IST — first actual random session failed; clock reset required

The first two-device owner-plugin release session stopped at group 141
`extOverwriteDirty` (142 groups/250 actions captured): a 140,000-character
file received twelve native typed characters, followed fifty milliseconds
later by an outside overwrite of 6,000 characters. Both devices converged
to the 140,012-character editor branch, but the mandatory exact outside-text
conflict copy is missing. The only reported violation is `not-settled` with
`expected-conflict-copy-missing`; both disk/model comparisons otherwise pass.
This is being investigated as a possible data-preservation bug. No production
change or oracle relaxation has been made.

The complete frozen phase, both full profiles/vaults/XDG stores, recovery key,
exact build, IndexedDB/trace/screenshots and failure metadata were preserved
before any resume/termination: `linux-bounded-merge-random-overwrite-failure-20261107-v1.tar`,
78,049,280 bytes, SHA-256
`b0e438435af559cbcfa596b13ac6e1c9f1af0fe3e2e1311b8b1462e89170a7cb`.
Private GitHub stored digest and size are verified. The apps remain frozen.
Native tracing shows no outside modify event before the native editor saved
its branch roughly two seconds later. Root cause is not yet established.

The release summary is failed, `clockResetRequired: true`, with zero credited
random milliseconds. The 24-hour gate will restart only after root cause,
repair and real-app regressions. All prior completed gates remain recorded,
and the owner week has not started.

The full preceding native phase archive is independently verified:
`linux-bounded-merge-native-gate-20261107-v2.tar`, 970,526,720 bytes, SHA-256
`52864d39ebb8d879983de4cca06468d854be32b4189905dd725b9b79b6741390`,
with 74 full profiles and two verified case-archive references for the five
pruned mixed-validation profiles.


## 2026-11-07 21:39 IST — missing-copy failure minimized to Linux descendant watchers

The corrected sequential three-group control (80K replacement, 60K paste,
short native typing and 6K outside overwrite) passes with the exact outside
copy and two complete fifty-one-file stopped models. An earlier setup-order
error scheduled open/replace together; that exploratory run is preserved
separately and is not relied on as the sequential control. Both full pairs
are backed up in `linux-random-overwrite-simple-controls-20261107-v1.tar`,
48,762,880 bytes, SHA-256
`9c927ba0caa3137fbe065cfa1d23ca58a833b53eeb9e6502ceb2339a918987d1`,
with private GitHub stored digest verified.

Adding one native parent-folder move reproduces the original missing-copy
failure in four groups/six actions. A read-only raw-CDP snapshot before
timeout shows Obsidian folder metadata under `skill's tool/buffer/...`,
while child watchers retain `buffer/embedding` and `buffer/reading`, and
there is no watcher for the moved `relay` descendant. The pinned native
adapter.rename implementation restarts only the renamed root watcher and
reparents descendant file metadata without restarting descendant watchers.

The complete pristine frozen negative pair is privately backed up and its
GitHub digest verified: `linux-random-overwrite-folder-move-negative-20261107-v1.tar`,
26,490,880 bytes, SHA-256
`ebba77d715c2604b9202a09b4e43c85f9ccfef43ca5d95b2f29a99d39d98f663`.
The exact 6,000 outside bytes are present in the local recovery journal in
both the original random failure and this minimal failure (same SHA-256
`7d85843b4ad02d4c1ad87c580b5e2c6ee1e5a2e0cb166a3e87fad6b2d03cf9db`).
That recovery protection does not excuse the missing merge/conflict copy.

A targeted Linux native-adapter watcher repair is implemented but NOT YET
proven in the real app. It reparents descendant watchers after native folder
renames, repairs stale paths at plugin start, shares its lifecycle across
plugin reloads and reports watcher failures rather than silently continuing.
Four tests derived from the captured native behavior and client typechecking
pass. A new six-group real-app regression drives parent moves on each device,
records actual watcher maps and requires both exact outside-text copies plus
all continued typing. Real positive proofs and all new-product gates remain
required; no owner trial or passing 24-hour claim is authorized.


## 2026-11-07 21:44 IST — watcher candidate built; positive replay destination corrected

Production fix `479397ad` is pushed. Build/typecheck, all four focused tests
and lint pass; the bundle smoke verifies native-hook installation/disposal
and worker wiring. The immutable candidate is `builds/folder-watchers-v1`,
SHA-256 `ecb9cbe07b83e9219c1941da7f62aa284a27e1e4d29401b660672a9f163aa7da`,
with source 479397ad and identical-source verification. This is a new product;
the old b30fac88 qualification cannot qualify it.

Its first 1.14.5 overlap window after the parent move preserved the exact
outside copy. The test subsequently failed because its second destination,
`naïve`, is absent from vault seed one. This is a fixture error, and the run
is not counted as a complete positive proof. Before retirement, all twelve
frozen processes and full state were privately backed up and verified:
`linux-folder-watchers-destination-fixture-failure-20261107-v1.tar`,
26,716,160 bytes, SHA-256
`5ddede164bbc8148f3fc1f2a9015356a8086698a93e4f49fad7f0facf6cdc9ec`.

The corrected second destination `déjà-vu` was confirmed to exist and contain
no `buffer` child on both actual vaults. A fresh proof is running under
`yaos-folder-watchers-proof-v2`, result `folder-watchers-proof-20261107-v2`,
labels fwfix2-1145/fwfix2-1150. The six-group replay must preserve two exact
outside branches, the full continued editor text and both stopped models,
while recording valid descendant watcher maps after moves on both devices.
The 24-hour clock remains reset and no owner trial has started.


## 2026-11-07 22:12 IST — watcher fix proven on both versions; fresh campaign prepared

Both corrected six-group real-app proofs passed: twelve groups/twenty native
actions, four parent moves, four observed descendant-watcher windows, four
exact outside-text copies and complete continued typing. All four stopped
vaults match fifty-two-file models. Full private backup `linux-folder-watchers-proof-20261107-v2.tar`,
47,595,520 bytes, SHA-256 `acf320f957cd2dd7edd402ff6983af4ce3279038c446ebbb8453c897bdb799c3`, has a verified
GitHub digest and contains four full profiles and two recovery keys.

The same native rename defect is present in the inspected 1.15.0 source: one
root-watch restart and descendant metadata reparenting without child-watch
restarts. The live positive proofs, rather than code inspection alone, show
the repair works on both pinned versions.

The expanded permanent gate now requires eighteen cases per version (36
total), including the folder-watcher regression and its preserved real
negative. Independent qualification re-executes that validator and all four
stopped-device checks. Six guard mutations are rejected: missing child
watch, stale prefix, missing outside copy, wrong final model, duplicated
device evidence, and a missing real negative control before app launch.
Lint and syntax checks pass; incomplete handover is still rejected.

The complete original 142-group/250-action history now passes on 1.14.5 with
zero violations, all nine expected exact outside copies and two stopped
sixty-one-file models. Its full private backup `linux-folder-watchers-full-history-1145-20261107-v1.tar`,
62,750,720 bytes, SHA-256 `131c9542a4017a56c0b8df9dc87ec0cf375c5f9f64dab597d2b9b7d61038dd8a`, is verified.
The same full history is running on 1.15.0 and is not yet counted as passed.

Fresh campaign `20261107-folder-watchers-15` uses only candidate ecb9cbe0.
All sixty file-operation cases are fresh (zero retained old-product cases).
The serial queue will run first-save/concurrent proofs, all eight prefilters,
reload/drawing/native-36/tab/safety/offline/key/plugin/loading/awake proofs,
264 switch cases, 96 edit cases and sixty thirty-group file-operation sessions,
then independent qualification and its verified evidence archive before
starting a new actual 24-hour gate. Phase, family, version and per-case
backup watchers and the guarded private handover are prepared.

The complete operational bootstrap `linux-folder-watchers-campaign15-bootstrap-20261107-v2.tar.gz`, 636,387 bytes,
SHA-256 `b25c5583118b41b3fd9cd85e98436c2a4a24d476100cc54bf3fc3433905e670d`, is privately verified. Phase archives
use lossless gzip and retain complete profiles. The queue waits for both
full histories and their verified backups.

Other work on the machine raised load above the bench limit. Its processes
were left untouched. The running history is capped at one CPU core with
CPU/IO weight ten; the fresh queue is limited to two CPU cores with lower
priority and will admit new heavy phases/versions only below load 7.5.
No release-clock time or owner-week credit is claimed.


## 2026-11-07 22:19 IST — fresh qualification campaign activated under systemd

Source/campaign commit `6a6eaa11` is pushed. Services
`yaos-folder-watchers-full-native-pipeline-v1`,
`yaos-folder-watchers-backup-watch-v1`,
`yaos-folder-watchers-fileops-case-backups-v1`,
`yaos-folder-watchers-switch-family-backups-v1`,
`yaos-folder-watchers-edit-version-backups-v1` and
`yaos-folder-watchers-final-handover-v1` are active. The existing
`yaos-folder-watchers-full-history-v1` and
`yaos-folder-watchers-history-backups-v1` feed their prerequisites.
The full serial queue waits for both history replays and verified full
backups, then admits heavy stages below load 7.5. No concurrent native
experiment or simulation fan-out is authorized by the queue.

The ordinary health/awake timer and isolated displays/proxies remain active.
Use `/home/kavin/yaos-bench/run/folder-watchers-monitor.py` for the current
combined status. The old failed b30fac88 clock remains failed and reset;
none of this setup or diagnostic time counts toward the new 24-hour gate.


## 2026-11-07 22:30 IST — both full failure histories passed; fresh first-save gate running

The exact original 142-group/250-action history passed on both 1.14.5 and
1.15.0 with candidate ecb9cbe0: 284 groups/500 actions total, zero violations,
all eighteen expected exact outside-text copies, and four stopped sixty-one-
file models matching byte for byte. Both full private backups have verified
GitHub stored digests:

- `linux-folder-watchers-full-history-1145-20261107-v1.tar`, 62,750,720 bytes,
  `131c9542a4017a56c0b8df9dc87ec0cf375c5f9f64dab597d2b9b7d61038dd8a`.

- `linux-folder-watchers-full-history-1150-20261107-v1.tar`, 65,198,080 bytes,
  `53d6cbb65d9c0bc459d13cd2d1b4bd713961ea688deec8e21a35f95b112e77b3`.

Both history prerequisite and backup services exited successfully. Machine
load fell below the admission threshold, and the detached full campaign
started its fresh first-save proofs on 1.14.5. All later fresh gates remain
required. Current actual 24-hour release credit is still zero; the owner
week has not started.


## 2026-11-07 22:49 IST — first-save gate passed; queued-save certificate enforced

The fresh first-save gate passed twelve cases with twelve actual risky
windows across twenty-seven attempts, four complete stopped-device checks
and zero violations. Full private archive
`linux-folder-watchers-initial-proof-20261107-v1.tar.gz`, 14,344,245 bytes,
SHA-256 `c326cf8a0215001105941b41289289a8869ee4100c9727ba6a3feabfc36af93f`,
is verified on GitHub.

The concurrent phase runs 1.15.0 first, then 1.14.5. The detailed 1.15.0
check already passes two cases: 824 typed characters, 518 native writes,
153 actual dirty native writes, zero violations, and the historical three-
dirty-write negative control caught. The 1.14.5 run is now starting after
waiting for machine load; it is not yet counted as passed.

Review caught that the inherited serial queue did not itself generate the
required detailed `save-read-confirmation.json` after its raw concurrent
proofs. The existing strict certificate generation was copied to a new
current-product helper; its real negative control and all trace/unit/model
checks remain required. A separate certificate service runs it after both
raw versions pass. Only the parent orchestration shell (PID 4013847) was
held to prevent advancing before this certificate; no native app was paused.
`yaos-folder-watchers-certificate-resume-v1` verifies the complete current-
product certificate and resumes only that metadata shell automatically.
The on-disk master also calls the certificate helper explicitly, and the
phase backup waits for it before archiving.

Updated operational snapshot `linux-folder-watchers-campaign15-bootstrap-20261107-v3.tar.gz`, 636,994 bytes,
SHA-256 `9baeebdd73e028f02bbf577b3ac8c090e121fd47d240dfeb8a3ce23f8a258c3d`, has a verified private digest.
This is an orchestration correction, not a product/oracle change. The
candidate remains ecb9cbe0, all later gates remain required, and no actual
24-hour release time or owner-week credit is claimed.


## 2026-11-07 22:53 IST — detailed queued-save gate passed; full prefilters running

The detailed current-product save-read certificate passed all four native
cases and four stopped-device checks with zero violations. 1.14.5 typed
1,047 characters across 879 native writes (zero dirty-write observations,
reported honestly); 1.15.0 typed 824 characters across 518 native writes,
including 153 actual dirty native writes. The historical three-dirty-write
negative control remains caught. All three trace tests passed.

Full private archive `linux-folder-watchers-concurrent-proof-20261107-v1.tar.gz`, 13,786,536 bytes,
SHA-256 `e7c633ce7d9701d6592c11f0a4cfd423a59517fc48a97aa9df86e1db56f905c5`, has a verified GitHub digest and
contains all four complete profiles. The certificate and automatic metadata-
orchestrator resume services both exited successfully. The temporary hold
is cleared; no native app was paused.

The detached queue survived an API/server interruption. Five prefilters have
passed: client typechecking, lint, dependencies, the no-real-time guard and
the complete oracle tests. The full client suite is running, followed by the
two serial simulation suites and all remaining real-app gates. Current
release-clock and owner-week credit remain zero.


## 2026-11-08 — drawing bootstrap failure preserved; native creation control

All eight current-product prefilters passed, followed by all twelve reload
cases (30 stopped-device checks, zero violations). Drawing passed four cases
then stopped during the ordinary 1.15.0 initial download, before any drawing
input: the independent reader observed an empty note. Both captured vaults
subsequently matched all 51 original files exactly; no empty file remained.

The complete pristine frozen pair (12 processes, profiles, vaults, IndexedDB,
keys, build and evidence) was archived privately before retirement without
resume: `linux-folder-watchers-drawing-bootstrap-failure-20261108-v1.tar`,
64,849,920 bytes, SHA-256
`4763250280ce8f11481a9a3d6b513d2a44af7792ef92db652d89eff92eeb2354`.
GitHub size and digest are verified. The failed phase is not rewritten.

A focused native 1.15.0 control with zero community plugins created forty
84,600-byte notes through the same native vault.create used during download.
Independent fs observations captured 34 empty samples during creation; all
forty notes were exact when native creation completed. This demonstrates a
real non-atomic initial-create window independent of YAOS, rather than proof
of persisted empty-note corruption in this failed case.

The drawing bootstrap oracle now permits only an exact prefix of the known
fixture for a never-completed new download. Seeded notes, previously completed
notes, unexplained files, wrong text, and all post-bootstrap scenario checks
remain strict. Three adversarial tests cover those distinctions. A fresh
drawing phase uses a new directory/labels; real-app confirmation is pending.
Production source/build is unchanged (ecb9cbe0). Completed unrelated checks
remain evidence; no release-clock or owner-week credit is claimed.

The native control's full stopped profile and evidence are also backed up:
`linux-native-create-window-control-20261108-v1.tar`, 6,666,240 bytes,
SHA-256 `318e9eca399a21490f5fb756df693efc02d4302484b25c86a9c21d179436a2ba`,
with verified GitHub digest. All 29 oracle tests pass. Commit 8d895192 is
pushed; the first fresh conversion case has passed. Other fresh drawing
cases are still running, so the drawing phase is not yet claimed green.

A detached v2 parent waits for the fresh drawing phase, then continues from
native-gate without repeating completed product prefilters or reloads. The
backup watcher, monitor and guarded final handover follow the revised phase;
all later qualification and 24-hour requirements remain intact. Restore
snapshot `linux-folder-watchers-campaign15-bootstrap-20261108-v4.tar.gz`,
644,691 bytes, SHA-256
`35927ec985e2662c33cf0cfce8f74e33aa83e5392db1723e729b517aade5c360`,
is verified privately. The old failed statuses and original evidence remain.

## 2026-11-08 — owner-approved selective retry installed

The owner explicitly requested preserve/classify/selectively-continue instead
of restarting broad suites after harness corrections. `docs/REAL-APP-RETRY.md`
now records that policy, linked from CLAUDE and the charter. Unknown native
failures still stop experiments; the agent classifies them, preserves verified
backups, and reruns only affected cases with fresh labels/directories.

The permanent native runner now seals per-case passed checkpoints after strict
validation and native shutdown. Explicit `--resume-from` verifies the same
product, pinned app, case inputs/code, negative controls, raw evidence and
physical stopped profiles/vaults before retaining a pass with provenance.
Failed, missing, changed or live evidence cannot be retained. All 36 cases and
existing qualification checks remain mandatory. Source changes during a run
prevent sealing. No blind retries or automatic harmless classifications.

The independent prefilter runner collects failures serially while keeping
passed checks; it supports verified per-check resume and marks scoped runs as
not the full gate. Eight checkpoint tests cover invalidation, immutable
provenance, repeated retention, dependency blocking, and native failure stops;
all 37 oracle tests pass. A real stopped conversion case was copied/retained
with all six physical roots verified; an actual scoped prefilter rerun reported
`retained: true` without rerunning its test. These controls claim no additional
native coverage or release time.

All six fresh drawing cases passed: twelve actual drawing writers, six offline
windows, two native conversions and twelve stopped-device checks, zero
violations. The queue metadata parent was briefly held while installing retry
support; no native app was paused. Completed simulations/reloads stay retained,
and the queue resumes at the permanent native gate with the new checkpoints.

The live native gate has now passed its first drawing case and sealed a real
checkpoint: 27 hashed input roots/files, nine physical roots (two complete
vault/profile/XDG/config sets plus recovery key), and 145 artifact entries.
The metadata hold is cleared and the serial native queue is running. Lint and
the no-real-time guard pass. Scoped prefilter controls on the final code again
proved actual `retained: true`, with `fullGate: false`.

The complete fresh drawing phase is privately backed up, digest verified:
`linux-folder-watchers-drawing-proof-20261108-v2.tar.gz`, 173,165,950 bytes,
SHA-256 `ee12838aed47b2f79806cd0c1545ae552d2353f5763688a6e8bd4ab3a3ced2a9`.
The failure classification is saved beside the original failed attempt.
Updated restore snapshot and controls:
`linux-folder-watchers-campaign15-bootstrap-20261108-v5.tar.gz`, 2,407,058 bytes,
SHA-256 `3b5b87841e9eec9e09af9937af8759f6ca54a958e5f890e8e24d99d74622bdd5`,
with verified private GitHub digest. The candidate remains unchanged; the
24-hour release clock and owner week have not started.

## 2026-11-08 — resumed native queue monitored; future backup watchers repaired

The permanent gate has passed 26/36 cases without failures; all 25 completed
cases at the initial audit had valid passed checkpoints. All 1.14.5 cases are
complete and 1.15.0 is progressing. No native run was interrupted or repeated.

Health inspection found the future switch-family and edit-version backup
watchers had exited at startup because `set -e` treated their not-yet-created
phase status files as errors. Fresh v2 watcher scripts now treat a missing
status as not started, preserve the historical failed scripts, and wait under
separate low-priority user units. Both units remain active; the monitor now
shows their status explicitly. This is an operational wait-loop correction,
not an application failure or a reason to invalidate completed tests.

Restore snapshot `linux-folder-watchers-campaign15-bootstrap-20261108-v6.tar.gz`,
2,407,358 bytes, SHA-256
`02bea13248e776469ecdd562bc070ac8e0a7d7dcca3a9e243a6e96914f8dfe9f`,
has a verified private GitHub digest. Product ecb9cbe0 (full hash in campaign15)
is unchanged. All later gates, 24 actual random-session hours and the owner's
copy-vault week remain required; no release-clock credit is claimed.

## 2026-11-08 — all 36 permanent native regressions passed

Both pinned versions completed all eighteen permanent cases each, with zero
failed cases. All 36 have passed checkpoints sealed after validation and
native shutdown. The candidate and test source remain unchanged. This covers
fresh drawing/conversion, dirty reload, first-save, queued-save, explorer/root
commands/editor focus, outside-merge, folder watchers, first-session, plugin
cycles, outside-edit contract, rapid quit/relaunch, and worker recovery/quit
variants. Valid completed phases remain retained; no broad suite reset ran.

The parent has advanced automatically to open-peer folder/large-note
operations on 1.14.5, followed by 1.15.0 and mixed validation. These additional
checks are still required before the native phase and its full backup count
as complete. The release clock has not started.

## 2026-11-08 — complete native phase passed and privately backed up

The native phase exited successfully: all 36 permanent cases/checkpoints,
18 open-peer folder/large-note groups (30 actions across both versions), and
80 mixed validation groups (154 actions across two- and three-device 1.14.5
sessions), with zero violations. Mixed validation recorded 562,306 actual
milliseconds but `validation: true`, `qualifies24h: false`; this is not release
clock credit. Its two full-case backups were verified before profile pruning.

Full phase archive `linux-folder-watchers-native-gate-20261107-v1.tar.gz`,
324,712,016 bytes, SHA-256
`56dccbac51cfed7b635b73fe0c58f8b55e5ab5e216bc6fd5071bd7f0ae7c2179`,
has a verified private GitHub digest. It retains 78 full profiles and references
five pruned profiles in the two independently verified complete case archives.
The queue advanced automatically to tab-close, completed its 1.14.5 portion,
and is running 1.15.0. All completed earlier phases stay retained. No new
integrity failure occurred; no dependent test needed to be stopped.

The tab-close phase also passed all 72 trials (Mod+W, X, and palette; vanilla
and owner-plugin/YAOS comparisons across both versions), with zero violations
and zero stuck rows in this run. Full archive
`linux-folder-watchers-tab-close-20261107-v1.tar.gz`, 14,685,290 bytes,
SHA-256 `e3fba33e22deb116ca1d16e23738d1f10bb3f27814ca977fe7b5aa11c454c24a`,
contains six complete profiles and has a verified private GitHub digest.
The parent advanced automatically to current-product local safety-copy and
recovery checks; all valid completed phases remain retained.

## 2026-11-08 — safety harness failure classified, preserved and narrowly retried

The safety phase stopped at 04:53 IST with `w.cover is not a function` in the
local-recovery scenario. Its typed-only placeholder input context no longer
met the shared focus action's coverage API. This happened before blocked-save
typing; four exact native preimages, one recovered copy and a process crash had
already succeeded. It is a harness exception, not evidence of failed product
recovery. The failed status and raw evidence remain unchanged.

The pristine frozen pair was fully archived and its private digest verified
before twelve captured processes were retired without resume:
`linux-folder-watchers-safety-harness-failure-20261108-v1.tar`, 35,358,720 bytes,
SHA-256 `06e335209afab72343258b314d217d230233721f57b9f54ae1293e763a8ee970`.
The existing binary negative control's nineteen source dependencies are
unchanged; its two full stopped profiles and key were separately archived:
`linux-folder-watchers-safety-negative-control-20261108-v2.tar`, 26,511,360 bytes,
SHA-256 `5d8a4137c57ae848affba873196b97837c166184dff0453771656acdee9809f6`,
with verified GitHub digest. That proven control is retained without rerunning.

Commit 9ee4a0be replaces the incomplete local input placeholder with the real
World model, records actual native focus, and checks the exact modeled typing.
Production source/build is unchanged. All 37 oracle tests pass. Fresh safety
phase `folder-watchers-safety-20261108-v2` uses new labels; both 1.14.5 text and
binary cases have now passed with zero violations, including the previously
unreached real save-blocking check. 1.15.0 is running; not yet claimed green.

A detached v3 parent/backup watcher/guarded finalizer resumes from safety and
then continues all remaining phases. Completed first-save, concurrent, full
prefilters, reload, drawing, native and tab-close gates remain retained. There
was no full suite restart. The failure classification is saved alongside the
original attempt. Restore snapshot
`linux-folder-watchers-campaign15-bootstrap-20261108-v7.tar.gz`, 2,412,272 bytes,
SHA-256 `da3abfd3867eb71cc1da52d6b7c78a3ee853a1f780dbe5faf20b194e5c4581f6`,
is verified privately. The 24-hour release clock and owner week remain unstarted.

The fresh safety phase has now passed all four cases on both pinned versions,
with zero violations. Both real text saves were blocked when the recovery
store was unwritable, both process-crash recovery copies were exact, and the
binary cases each preserved all three exact raw preimages and restored a copy.
Full archive `linux-folder-watchers-safety-20261108-v2.tar.gz`, 47,603,481 bytes,
SHA-256 `c394734f0587479a7bb083aeab2d4192732c0e8810aa2cdd9fac004a3c123953`,
contains twelve full profiles (including preserved earlier attempts/negative)
and has a verified private GitHub digest. The parent advanced automatically to
long-offline history testing on 1.14.5. No previous passing phase was rerun;
24-hour release credit remains zero.

## 2026-11-08 — native-load final-sample false positive fixed; switch passes retained

Since safety, the current build passed long-offline history, twelve first-
session key-survival cases, plugin/triple-device compatibility/workflows,
native loading, and awake-clock validation. Switching then passed both complete
1.14.5 small/h2m families (80 cases) and eight stress cases. Stress seed nine
stopped at 14:58 IST on one `editor-shows-wrong-text` observation.

The actual 150ms sample still recorded nativePending and held the exact previous
note. Native setViewData began six milliseconds later, with the target editor
state installed seventeen milliseconds after the sample. No YAOS document was
opened during the load gap, no disk difference existed, and independent frozen
checks matched both complete fifty-file vault models. This exposed a sampler
inconsistency: early samples already allowed that proven native-loading state,
but the final timed sample rejected it regardless of native loading status.

The pristine twelve-process pair was privately archived/digest-verified before
retirement without resume: `linux-folder-watchers-switch-identity-failure-20261108-v1.tar`,
136,161,280 bytes, SHA-256
`594016ec9d52c48ab5526a79efa15465ef59fa4bfcda43296497cb7036fc8513`.
The old failed case/status is preserved and its classification recorded.

Commit f954f321 applies the same exact-previous-note/native-load predicate to
all samples, preserves rapid-click spacing, and additionally requires an exact,
non-pending final editor. Unrelated/empty/truncated text, old text after native
loading, premature binding and physical disk corruption remain violations.
All forty oracle tests pass, including the captured six-millisecond boundary.
Fresh seed nine passed 45 actual load-gap windows, zero premature opens and two
exact stopped models; it did not itself hit a late pending sample. Complete
private proof `linux-native-final-sample-proof-20261108-v1.tar`, 20,981,760 bytes,
SHA-256 `c8ff2dc03e711426288e435148b92b7b268fdd0dc06ae0c844f26a5ed42af794`,
has a verified digest. Fresh 2M/stress loading proofs on BOTH pinned versions
then exercised two actual late pending samples, with exact final editors and
four exact stopped models. Original vanilla/mutation controls remain explicit
retained controls; their native predicate and physical-corruption check are
unchanged and revalidated. The new qualifier checks that provenance directly.

The two full passing family archives were checked byte-for-byte against every
retained result/trace. Eight passing stress traces were revalidated; the old
failed seed nine was excluded and replaced by its fresh passing replay.
The campaign retains 89 verified cases and runs only 175 remaining switch
cases. It requires every seed/gap exactly once. Earlier full prefilters and
unrelated native/plugin/safety/key/awake passes remain retained.

Qualification rehearsal caught an overly narrow retry-prefix identifier rule,
which now accepts safe hyphens without permitting path separators. A metadata-
only precheck also caught my verification-report path under run/ rather than
required results/; that guard was kept, the caller fixed, both families directly
reverified, and its failed zero-app attempt preserved. The active v5 parent now
uses fresh switch attempt v3. Fresh stress has completed; hub3 is running. At
last check 105/264 valid cases were complete, with zero new oracle failures.

Fresh loading archive `linux-folder-watchers-native-loadgap-proof-20261108-v2.tar.gz`,
42,985,726 bytes, SHA-256
`cb8f62b0f6941692eef6f4592f993366dbaf50f85e80acf9f194b48fd759afc6`,
has a verified private digest. Restore snapshot
`linux-folder-watchers-campaign15-bootstrap-20261108-v8.tar.gz`, 3,677,693 bytes,
SHA-256 `65eb937059cf05739c2c814d11da0ec97761cecd9944d995b1ca22e4065774b2`,
is verified and includes the current ops/helpers, retained-case plan and proofs.
Production build/source remain unchanged. The 24-hour release run and owner
week have not started; all remaining gates are still mandatory.

## 2026-11-08 23:43 IST — switch and editing matrices passed; file operations nearly complete

The detached queue continued without another failure. All 264 required switch
seed/gap cases passed (89 explicitly retained, 175 fresh), followed by all 96
editing cases. Both phase backups have verified private GitHub digests:

- `linux-folder-watchers-switch-matrix-20261108-v3.tar.gz`, 165,488,481 bytes,
  SHA-256 `a41c12a7540909369664f42f06ae618b59e679ada9ccbf78927f07fa632fae7e`.
- `linux-folder-watchers-edit-matrix-20261107-v1.tar.gz`, 50,557,535 bytes,
  SHA-256 `bc993e9600067505fb9159ecba09c45ca297496933820acbb6900916f2751d9e`.

File operations have completed 52/60 fresh sessions and 1,560 groups, with no
harness errors or oracle violations. All 52 completed sessions have independent
verified full-case backups. 1.15.0 net seed two is running, followed by the
remaining network and outside-edit/overlap cases. Matrix aggregate validation,
complete qualification and verified qualification backup still precede the
automatic 24-actual-hour release run. No release-hour credit is claimed yet.
All main and backup services are active, completed switch/edit backup watchers
exited successfully, machine load is low, and suspendCount remains one.

## 2026-11-09 — release soak stopped on native quit; shared replica pin correction

The remaining file-operation matrix passed all 60 sessions / 1,800 groups and
complete-suite qualification succeeded. The release soak started at
2026-11-08T18:43:20Z. Session one passed 200 groups / 1,387,691 ms of actual
random work. Session two stopped after 162 groups: after a deliberate worker
fault and further native typing, native window close remained on Saving.
The failed clock is reset-required; none of its time qualifies for a retry.

Pristine full three-device evidence was frozen and privately archived before
any resume: `linux-folder-watchers-soak-quit-timeout-20261109-v1.tar`,
108,513,280 bytes, SHA-256
`1d51ad7204e73efd902adc95814905eba97488369a68cbc3fb03e4660f3b3635`.
Only B was then resumed for read-only CDP diagnostics. Its recovered engine
was ready, with no pending RPC or queued body events, but one of two panes of
`rd125 zephyr.md` remained attaching. Worker state had both views registered,
only one attached/ready. Native quit waited in bindings.settle. The other two
apps stayed frozen throughout. All three were refrozen and the complete
post-probe profiles, vaults, key, build and diagnostics backed up before
retirement: `linux-folder-watchers-soak-quit-probe-20261109-v1.tar`,
109,885,440 bytes, SHA-256
`9097ecb7d01c02c5bc33881c96355f0c01b94a48aa754b857578801c1ed155bc`.
Both private GitHub asset sizes/digests were verified.

Code investigation found openDoc only awaited the asynchronous replica pin
for the first view. A sibling could receive bind and upload before the pin
finished, causing body attachment to fail. A timer-free engine regression
reproduced the early view-two reply on the old source. The correction makes
all sibling replies await the same pin, without adding another pin per view.
The regression and related body/bind-target tests pass; client typechecking
passes. A fresh native sibling-pane worker-fault/quit replay is being measured
against the old immutable build before accepting the correction as proven.
No native fix proof or new release-hour credit is claimed yet. A production
change requires fresh qualification on its own immutable build. The old
failed raw results remain unchanged; the obsolete waiting queue/backup/final
handover services have been retired. Owner week and public release remain
unstarted. No owner action is needed.

## 2026-11-09 — sibling-pane quit regression proven; fresh campaign 16

The old immutable build reproduced the same native Saving hang at the first
quit of the minimized sibling-pane replay. Its complete frozen pair is
privately verified as `linux-quit-siblings-negative-20261109-v2.tar`,
26,429,440 bytes, SHA-256
`6aec7871ff9b21b6a17cfa9649f9fb2a7d94a6e9975e4c29251faf257b7597e6`.
The first launcher attempt omitted OBSIDIAN_APP and failed before starting an
app; that zero-app harness failure remains recorded separately as v1.

Fix d9483ab7 makes every openDoc wait for the shared replica pin. New immutable
`builds/sibling-pin-v1` has main SHA-256
`fc1a3239d85258b4f92ba6ada632ec95d2600a0ce7d91a3fce2879542a226cdd`.
The same replay passed on 1.14.5 and 1.15.0: twelve real worker faults and native
quit/relaunches, all twelve saved < replica < editor uncommitted windows,
no engine-restart command, zero oracle violations, and four complete stopped
vaults matching the independent model. Both sibling panes remained present
with matching text, beside the third edited note. Full four-profile evidence
is privately verified in `linux-sibling-pin-proof-20261109-v1.tar.gz`,
15,201,338 bytes, SHA-256
`6cefa445e4db66bb9df764e39a1e9aba906c71ce26fcc64c94fb384c3bb9f908`.
The original three retired soak devices also passed complete independent
post-stop checks: all 60 files on each device match, including the faulted
note and its typed suffix. No data loss was observed.

The replay and strict cold-vault validator now join the permanent native gate,
which requires 38 cases across both versions. Campaign
`20261109-sibling-pin-v16.json` uses fresh paths, namespaces and positive cases
on the changed product. Historical failing/vanilla controls remain retained;
old product passes stay preserved as historical evidence. No failed clock
credit carries forward. The serial systemd queue is
`yaos-sibling-pin-full-native-pipeline-v1`, with durable status/results under
`results/sibling-pin-full-native-pipeline-20261109-v1`. It runs fresh integrity
proofs, independent prefilters, the complete native/plugin/safety/switch/edit/
file-operation matrices, verifies private phase/case backups, independently
qualifies the full suite, then starts a fresh 24-actual-hour release run.
An unknown native failure freezes the affected apps and stops dependent work.
The finalizer still requires every gate and verified backup, and prepares only
a private owner-copy trial build. Owner week and public release remain unstarted.

Restore snapshot `linux-sibling-pin-campaign16-bootstrap-20261109-v2.tar.gz`,
1,388,084 bytes, SHA-256
`08ed3b7313c8362b31b13cac882ba1235caafc4839fee51b8e764e1cab10f755`,
has a verified private GitHub digest. It contains the exact build, queue,
backup/certification/finalizer helpers, monitoring configuration, focused proof
and classification records. Use it over the earlier campaign-15 v8 restore
base; v2 corrects the new file-operation archive namespace before those cases
run. At the latest live check, the new first-save gate had completed four
1.14.5 seeds without problems. Source and harness work are pushed privately.

## 2026-11-11 — durable recording and replay implementation

The owner requested all four stages: durable action recovery, complete CDP
journaling, replay verification, and controlled network delay/jitter replay.
Three explicitly authorized subagents implemented the independent components;
the root integrated and tested them. See [REAL-APP-REPLAY.md](../REAL-APP-REPLAY.md).
Core work is pushed privately at 7bf53518, 2b6037ea and a679576c. The exact
plugin build remains unchanged; this is harness work only.

The runner now syncs resolved plans before dispatch and logs separate action,
step and completion identities. Recovery preserves concurrency and reports
uncertain inputs without resuming old side effects. Strict journal replay
checks app/resources, build, plugins/themes, pre-up settings/notes, harness,
relay and network policy. Fixed-product proofs require an explicit variant.
CDP commands precede dispatch durably, include actual send brackets and receive
entry timestamps, and retain complete encrypted payloads with private keys.
Native input replay merges device timelines and refuses owner/unmanaged ports.
The proxy records seeded byte-offset timing decisions, receive events, durable
forwarding intents and separate socket-enqueue outcomes; replay fails closed
on divergence or recording failure. Native main-process HTTP has an explicitly
awaited NetLog API observer plus an auxiliary bootstrap capture. Partial crash
logs and startup coverage limits are reported. Random/permanent supervisors
require recording quality before checkpoints/backups; blind setup retry is gone.

Native CDP input playback passed on 1.14.5 and 1.15.0: 47 commands each, correct
live editor and saved file, and four complete post-stop file comparisons. Full
physical evidence is in the verified setup-failure archive below. A first
paired setup attempt revealed an independent bench environment problem:
Electron's cookie store hung on the private bus. Plain and recorded native
GETs both timed out, even on localhost and with the original proxy. A native
fetch omitting credentials succeeded. Portal/secret-service process environments
showed DISPLAY :0 and unset XDG paths on the private bus. The D-Bus daemon had
been started before its child set the bench display environment.

The display launcher now gives the daemon DISPLAY :99 and isolated XDG service
directories before startup. Fresh plain/recorded public requestUrl controls then
returned HTTP 200 (171/95 ms), without a timeout increase, credentials bypass,
Chromium feature change or preparatory warm quit. A permanent launcher regression
covers this boundary. A subsequent native-capture check showed CLI NetLog alone
missed requestUrl traffic; the primary observer now explicitly awaits NetLog API
startup before provisioning/reconnection. Its raw capture contains the relay
capabilities requests; abrupt shutdown can leave partial JSON and is labelled.

The expanded old-build sibling replay reproduced Saving after its first worker
fault and quit. The audit also rejected early forwarding-intent timestamps.
Inspection found all actual socket enqueues occurred after the selected due
time; Node's timer callback could wake slightly early before the durable intent
barrier. The proxy now rechecks the monotonic deadline after every wake and the
audit checks actual enqueue timing too. No guard was relaxed. The failed v2
capture stays failed, fully archived; fresh attempt v3 is the current proof.
52 infrastructure tests, full lint and the earlier oracle checks pass. Native
fixed-product recovery/complete proof is still being completed; no new release
hour or owner-week credit is claimed from these recorder tests.

Verified private archive assets (all sizes and GitHub SHA-256 digests checked):

- `linux-pre-journal-switch-cold-failure-20261111-v1.tar.gz`, 55,983,284 bytes,
  SHA-256 `21658cb3b319537749db65b312d4e7335198c5b5e01a5c0c4030a5cede4fecc8`.
- `linux-record-replay-setup-failure-20261111-v1.tar.gz`, 6,346,793 bytes,
  SHA-256 `50295b69a932f827b9dc18be2e69d232e5a07cdf526e8089154abb9e84e79143`.
- `linux-record-replay-setup-probe-20261111-v1.tar.gz`, 6,392,733 bytes,
  SHA-256 `f22cac9e32148ccdfd28572ac44f72f561f8b5e77e22a410afde2387978c1274`.
- `linux-recording-bridge-startup-failure-20261111-v1.tar.gz`, 711,286 bytes,
  SHA-256 `bec61357e4a78b0253aaa7964b774344cfdf9a2e419d2641b85bd0c661174dde`.
- `linux-recording-timer-intent-failure-20261111-v2.tar`, 38,113,280 bytes,
  SHA-256 `fb0c0ef6c2840ce64918b92281a39109083793c8d87cadc9ffc591f3e44a9c45`.

The pristine setup profile was backed up before read-only native proxy/HTTP
probes, then refrozen and a supplemental full archive verified before retirement.
The bridge-startup fault was an observer invoked before the native bridge was
ready; it now runs after ordinary trust/plugin setup, before provisioning. All
native tests use synthetic bench data, pinned app binaries and private displays.
No owner vault/profile was opened and no public repository was pushed.


### Replay proof and final review follow-up

Final negative v3 captured the old native quit hang with a green recording audit;
recovery exported all seven dispatched inputs without a torn or uncertain action.
Strict replay v4 verified original app/resources, harness, settings, notes,
plugins, relay and shaped-network policy and reproduced the same hang. Both were
fully archived and GitHub digests verified before frozen processes were killed
without resumption. The explicit corrected-build variant v5 then passed those
seven inputs and both stopped-vault models (50 files each).

The subsequent six-cycle 1.14.5 run had zero violations and correct stopped models,
but only three snapshots met the existing minimum-four uncommitted-window check.
Two inputs had already been acknowledged; another prefix was already durable.
That is insufficient coverage, not a qualified pass. Its raw failure is retained;
only affected native proof is rerun fresh. The fixture and threshold are unchanged.

A separate final review added a monotonic deadline recheck for CDP playback and
a conservative timing bound around synchronous intent/sent journal writes.
Closed CDP streams with unacknowledged commands cannot report complete capture.
The infrastructure suite now has 54 passing tests; lint and earlier independent
oracle checks pass. Original input smoke results remain diagnostic evidence;
current playback is rerun after the timing change. Native NetLogs from abrupt
app exits may remain partial JSON; controlled proxy journals still finalize and
are audited separately. No exact OS/TLS/public-internet determinism is claimed.

Additional verified private assets:

- `linux-recording-known-quit-failure-20261111-v3.tar`, 38,645,760 bytes,
  SHA-256 `3613d2548793036bae3d96a5065bf44e0278a7496ea316f8aed915d7bea61ac0`.
- `linux-recording-strict-quit-replay-20261111-v4.tar`, 38,481,920 bytes,
  SHA-256 `46536b7927e575a2867b594da54e4a5d4f27846067ca920b0aaa3d3dba8ac904`.
- `linux-recording-coverage-shortfall-20261111-v5.tar.gz`, 21,251,625 bytes,
  SHA-256 `480c56d3fc43e61ddf7c3b911fea5c7e82d92437e2912daa79f5ae9ed2e1ab66`.


The second full 1.14.5 proof (v6) also met only three uncommitted windows, despite
pending input in all six snapshots. Actual CDP timings showed 90–128 ms between
prefix and suffix, including redundant focus/path/cursor round trips. The
continued-input path now verifies native window focus, correct active source
editor and collapsed cursor at its end in a single read-only call; it fails
closed instead of repairing focus/cursor. Normal typing, fixture gap, six cycles
and minimum-four threshold stay unchanged. Fresh negative/current fixed proof
is required after this change.

Independent v7 validation passed: actual seeded planner (10 groups, 14 actions),
zero violations, two stopped vaults matching 50 files each, and current CDP
playback on both versions (47 acknowledged native commands plus two stopped-file
checks each). Its full six profiles, one recovery key and recorder payload/key
are privately archived as `linux-recording-independent-native-proof-20261111-v7.tar.gz`,
14,227,856 bytes, SHA-256 `62ea3a51893f5e268afb6b0d7829e0b52ccb6b0b34e8353c660b2fab52d532f3`.
The v6 coverage failure is `linux-recording-coverage-shortfall-20261111-v6.tar.gz`,
10,978,012 bytes, SHA-256 `87f05ce1ef3ef8c94952ddcdaa4ee0145df7d0b8cb8d33527eef8a083dd92323`.
Both GitHub asset sizes and digests were independently verified.

The older campaign16 1.15.0 h2m timeout remains classified unknown. Both cold
vaults match all 50 files of the preceding independent expected model; that does
not prove renderer/engine integrity at the hang. No recorded command context or
failure artifacts survived from the original child. A narrow switch-runner
extension now persists planned clicks and evaluation substeps, writes partial
replay/error/Node-fs evidence before frozen capture, and supports switch recovery
through the same journal-export CLI. RNG, oracle and gap sleeps are unchanged.
A suspected retained 2M bodyAttach payload was ruled out: the field is an integer
upload ID, and all 1,060 prior trace entries confirm it. Instrumented focused
reproduction follows the recorder native proof; dependent qualification remains
blocked until the timeout is classified.


The final calibration v9 has its own failed coverage record and verified private
archive: `linux-recording-calibration-shortfall-20261111-v9.tar.gz`, 20,953,752
bytes, SHA-256 `78c778ac6e5df643d255b17903eb381f4a2ae753fad6f0af85bfdd7295aff967`.
Its strict seven-action variant passed, but the full keyboard case is not a
qualified pass. The fresh v8 negative was captured with recording quality green,
then verified as `linux-recording-known-quit-failure-20261111-v8.tar`, 38,656,000
bytes, SHA-256 `277f11b1892e853cfc387a08da3c77f9a19d3ee17b09b083bbca34838a833e34`,
before all 12 frozen processes were killed without resumption. Source commit
51d584d9 and 60 infrastructure tests were pushed before those captures.


### Completed native recorder proof (cd8e525d)

Atomic native insertion resolved the measured observer-timing problem without
lowering a guard: 1.14.5 hit five intended uncommitted windows in six faults;
1.15.0 hit six in six. All 12 native quits/relaunches completed, with no engine
restart command, no violations, sibling panes retained and both complete
50-file stopped models exact per version. The strict variant also passed all
seven recovered actions and its two stopped models. The original keyboard
fixture remains available; the permanent sibling gate now explicitly uses the
atomic suffix fixture, preserving its byte inputs and six/minimum-four checks.

Fresh old-build negative v10 reproduced Saving with a green recording audit,
seven recovered inputs and no uncertain high-level actions. Its full frozen
capture was privately uploaded and size/digest verified before retiring all
12 processes without resumption. Asset:
`linux-recording-known-quit-failure-20261111-v10.tar`, 38,072,320 bytes,
SHA-256 `de744b6aad5dab2f673f52583384c5dedf0976d3cf4952631c8b4f03fb817dc6`.

Passing full native proof v11 includes six stopped physical profiles, all
three recovery keys, complete controlled proxy journals and private encrypted
CDP payloads/key. Asset:
`linux-record-replay-complete-native-proof-20261111-v11.tar.gz`, 32,156,590
bytes, SHA-256 `fbba73c093bb2d6e6ef773bad9058320156dcac565bd09d08e6107251f1af2f2`.
GitHub asset size and digest independently match. `native-validation-summary.json`
under the phase records the proof counts and explicit limits. Native NetLogs
from abrupt exits remain partial where reported; no exact OS, TLS or public
internet execution replay is claimed. The proxy and CDP journals retain actual
observed timings and uncertainties separately from planned replay inputs.

The next experiment is the original 1.15.0 2M-hub switch stall: fresh seed11,
gap150, then seeds1–11 at gaps150/400 on a warmed pair. This diagnostic uses the
original direct network route, explicitly records its 8 GiB payload budget,
and verifies recovered click plans, actual live tracer binding events, encrypted
payloads and complete stopped file models. A passing retry alone cannot classify
the old failure harmless. Its historical cold vaults match all 50 expected files,
but the renderer state at the original unrecorded hang is unknown. New failures
stop dependent inputs and preserve physical profiles; original failed evidence
and coverage-short attempts remain failed.


The focused switch diagnostic also passed on the current recorder: seed11,
gap150, 60 resolved clicks, 48 loads/32 real load gaps, zero premature openDoc
calls or oracle problems. Seven encrypted CDP connections authenticated; 1,763
live tracer binding events survived on the host. All 60 click plans recover
without uncertainty, and both stopped vaults match all 50 expected files. This
validates the new switch-journal/live-binding success path, not the cause of the
old hang. Its full two profiles and one recovery key are verified privately:
`linux-recorded-focused-switch-proof-20261111-v1.tar.gz`, 57,156,202 bytes,
SHA-256 `aa649b41df1cb2640157460b64eadade47087b408203f934921a45313e1f9041`.

The warmed-pair 22-case diagnostic has started under the same detached service;
seed1/gap150 has passed. It retains explicit stopping/freezing for any failure.
The read-only minute monitor wrote automatic ticks at 22:41:04 and 22:42:04 UTC,
confirming its timer actually fires. Restoration commands, archive/retirement
helpers, diagnostic auditor, monitor unit files, negative final journals and
classification/verification records are separately backed up in
`linux-record-replay-ops-bootstrap-20261111-v1.tar.gz`, 8,463,070 bytes,
SHA-256 `56ed34b783e10ee41baff747d618532ae4fa3e750d36134f77a6146a78b56204`.
The private GitHub asset sizes/digests match for both assets. The restore
manifest identifies the active diagnostic and the unknown original failure;
it does not authorize skipping it or starting release credit.


## 2026-11-11 — timeout diagnostic completed; cause not reproduced

Checked at 10:55 IST. The detached diagnostic completed at 04:34 IST (23:04:05
UTC Nov 10), exit success. It is inactive, not stuck. No native experiment has
run since the planned diagnostic ended; only the read-only status timer remains.

The fresh case and 22 warmed cases total 1,380 clicks, 1,204 loads and 695 load
gaps, with zero oracle problems. Seed11/gap150 passed after twenty preceding
cases, recreating the original sequence. Warm evidence has 42,392 host-persisted
tracer binding events and authenticated encrypted CDP journals. Every case's
60 planned clicks recovered without uncertainty. Both stopped warm vaults match
all 50 expected files; the fresh pair also matched its complete models. The
original failure remains unknown: neither a passing retry nor those cold file
matches establishes what blocked its renderer evaluation.

Full warm evidence, two stopped profiles and its recovery key were privately
archived on this check-up:
`linux-recorded-warm-switch-proof-20261111-v1.tar.gz`, 159,009,690 bytes,
SHA-256 `afdd06011c17c37a12933c5a5e1fe4e8fadfc6935075cc3f3c99f05f9952b7f1`.
The private GitHub asset size and SHA-256 digest match. The source status/result
files remain unchanged. This is diagnostic evidence;
release qualification remains blocked on classification of the historical stall,
and the 24-hour release run has not started.

## 2026-11-11 — release native quit validator recovery

The resumed campaign17 native gate stopped at 1.14.5 quit validation after
thirteen passed cases. Its six actual restarts had zero oracle violations, but
the live CDP trace contained only four prepareQuit requests and two responses.
The complete failed phase, physical devices, keys, exact build and frozen
captures were privately backed up before all twelve frozen processes were
retired without resumption. Asset
`linux-native-gate-validator-failure-20261111-v1.tar.gz`, 147,013,470 bytes,
SHA-256 `1337c2ea296c3210fa8ef133af346a3f74276e815f2b9c692494d1f4e643bf74`;
GitHub size/digest verified. Both stopped failed vaults match all 50 model files.

Fresh simultaneous-channel native diagnostics demonstrate the harness cause:
1.14.5 lost five quit events from CDP while the native fsynced journal retained
all six request/ok-response pairs; 1.15.0 lost six events while its journal also
retained all six pairs. Both strict validations passed, five startup typing
windows each, zero oracle violations, four exact stopped 50-file vaults and
green finished recording audits. The tracer now persists quit checkpoints
before native teardown, and the strict relaunch validator requires six distinct
process sessions with matched successful responses. No product code, input,
startup threshold, qualification requirement or release-hour check changed.
All 60 recording tests and full lint passed.

The recovery record lives under
`results/release-supervisor-20261111-v17/recovery-c5c2958dc5eb7cd354c72858-1`.
Fresh native-gate v2, archive/audit and dependent clock-projection scripts are
prepared in the external plan. The existing supervisor owns launch/sequencing;
the worker runs no replacement full phase. Old failed evidence stays failed,
normal checkpoint validation decides retention, and unchanged product phases
retain their existing provenance. This adds no release-clock credit.

## 2026-11-11 — release drawing proxy session recovery

Native-gate v2 failed before provisioning its first drawing vault. The frozen
app's setup dialog reported an empty transport response. Proxy 9470's control
and matching acknowledgement still belonged to the preceding quit diagnostic,
in explicit `idle` mode. The launcher checked a listening socket and cleared
cut flags, but did not acquire a fresh proxy session. The proxy intentionally
refuses all transport in idle mode. This is a demonstrated harness lifecycle
fault; a green retry alone is not the classification evidence.

Before resuming the app for read-only dialog inspection, the complete failed
phase, frozen captures, physical profile/vault/XDG/runtime state, operator keys
and exact build were privately archived and GitHub size/digest verified:
`linux-native-drawing-setup-failure-20261111-v1.tar.gz`, 8,134,165 bytes,
SHA-256 `a489396c3041ba0ea393800ce305bf3065a020e22d45687ce53d6c5492e2aa7b`.
No recovery key had been generated. The app was then retired; its stopped
vault matches all 51 original fixture files. The failed raw status stays red.

Concurrent drawing setup now explicitly prepares and awaits fresh per-device
proxy controls before starting either app. Successful cases finalize those
journals only after native shutdown. A real TCP regression proves that a
listening idle proxy returns no transport response and that a fresh acknowledged
session restores forwarding. All 61 recording tests and full lint passed.

Fresh drawing and Markdown-conversion native proofs passed on both 1.14.5 and
1.15.0: four strict validations, four real offline concurrent-edit windows,
all three declared texts retained with conflict copies, zero oracle violations,
and eight complete stopped physical vaults matching their independent models.
Evidence is under `results/native-drawing-session-recovery-20261111-v1`;
full physical proof is packaged as
`linux-native-drawing-session-recovery-20261111-v2.tar.gz`, 66,860,831 bytes,
SHA-256 `d5c53e6995c8402d1f5602efa962ec55a13ba85889d8a5f8c991207c2a4cd6e6`.
GitHub size/digest match; v2 includes the corrected immutable campaign references.
The recovery record
is `results/release-supervisor-20261111-v17/recovery-10cf23a4734c5b2ded40894c-1`.

Native-gate v3 and fresh immutable audit/archive, clock-projection,
qualification/release and finalizer specifications are prepared in the external
plan. Campaign readers receive new command specifications; unchanged standalone
checks keep theirs. The supervisor owns replacement launch and sequencing.
Normal checkpoint validation retains only matching valid passes from v1; v2
has none. Product sources and exact build remain unchanged. Neither the
historical unknown timeout nor this failed attempt gains release-clock credit.

## 2026-11-11 — release uncommitted worker coverage recovery

Native-gate v3 reached 1.14.5 uncommitted worker validation with zero oracle
violations, but only two of six snapshots met the existing minimum-four risky
window requirement. Authenticated CDP timing and the fault snapshots identify
the harness cause: six suffix keyboard commands took 22–34 ms to reach the
snapshot; three suffixes were already acknowledged, and another prefix was
already durable. The full failed phase, all physical devices/keys, exact build
and frozen captures were privately archived before retirement without resumption:
`linux-native-uncommitted-coverage-failure-20261111-v1.tar.gz`, 178,410,087 bytes,
SHA-256 `061e49688f1d476c340391ad2b6aa7fff07292f8d9e774ddd8255b65339e4961`.
GitHub size/digest match. Both stopped failed vaults match all 50 model files.

Atomic suffix input alone, then atomic original prefix/suffix input, each
produced three qualifying snapshots; both diagnostic attempts remain failed
and were privately archived and digest verified before retiring their frozen
apps. Their raw snapshots show prefix durability overtaking the fault during
intervening observer work. The corrected fixture keeps every original action,
20 ms gap and oracle boundary, and adds an explicit native prefix inside each
compound fault action, after tracer/oracle/worker discovery. Read-only observation
requires that prefix to be acknowledged while main holds actual uncommitted
recovery bytes. Native atomic suffix input follows without focus/cursor repair.
No engine state or commit timing is changed. The original keyboard fixture is
retained. Six actual faults/replacements and minimum four risky snapshots are
unchanged; six explicit native prefixes and twelve continued-focus checks are
now additionally required.

Fresh old-build negative v3 reproduced the false conflict with two actual
uncommitted snapshots and green recording quality. It was fully backed up and
GitHub verified before retirement. Fresh current-build v3 passed on both
1.14.5 and 1.15.0, with five and six qualifying windows respectively, twelve
actual worker faults/replacements, zero violations, finished recording audits
and four stopped vaults matching all 50 expected files each. All 101 independent
oracle/recording tests passed serially with Node 24 and one test/simulation worker.
Product sources and the exact sibling-pin build remain unchanged.

Recovery evidence is under
`results/release-supervisor-20261111-v17/recovery-fccfe7d0834a39235bfb0393-1`.
The external plan has fresh immutable native-gate v4 and dependent audit,
archive, clock-projection, qualification/release and finalizer commands.
Normal checkpoint hashing determines which earlier passes remain reusable.
The existing supervisor owns full-phase launch and sequencing. Failed evidence
stays failed; no release-clock time is credited by these diagnostics.

Full passing proof, fresh negative control, all six physical profiles/vaults,
recovery keys, encrypted recorder payloads/key, exact builds, immutable scripts
and campaign references are verified privately as
`linux-native-uncommitted-atomic-proof-20261111-v3.tar.gz`, 31,460,467 bytes,
SHA-256 `42f9d618eaa0a9dafeb4430c1fbe2d942f53f8f511c958f0ebf96d0c1181d906`.
Full lint passed. Harness correction commit: `71a70088`; no product correction
or release-clock reset is claimed for this demonstrated coverage fault.

## 2026-11-11 — release durable worker coverage recovery

Native-gate v4 stopped at 1.14.5 durable worker validation: all six actual
faults/replacements completed with zero oracle violations, but only three
snapshots met the unchanged minimum-four durable risky-window predicate.
Authenticated CDP recordings show six keyboard suffix commands taking 21–33 ms
before each snapshot; two suffixes were already fully acknowledged, and one
was partly acknowledged with new uncommitted recovery bytes. Both stopped
failed vaults match all 50 expected files. The failed raw status remains red.

The full phase, frozen captures, physical profiles/vaults/XDG/runtime state,
operator/recovery keys and exact build were privately archived and GitHub
digest verified before retirement without resumption:
`linux-native-worker-durable-coverage-failure-20261111-v1.tar.gz`, 117,681,445
bytes, SHA-256 `973c919c4864c3c5973c57fe0e24aa2b6cff8970c3ed7e51cf68b7780222d91c`.
All four failure-backup generations were rehashed locally and reverified
against private GitHub sizes/digests, including the retained physical roots.

The fixture now inserts each fault suffix atomically through native CDP,
preserving its bytes, keyboard prefix, 250 ms prefix gap, every oracle boundary,
six faults/replacements and minimum-four durable-window requirement. The old
keyboard fixture remains available. The original buggy `quit-verified` build
reproduced its false conflict at the first atomic fault, with green recording
quality and an actual durable risky window. Its complete frozen backup was
GitHub verified before retirement. The unchanged current build passed both
1.14.5 and 1.15.0, six risky windows each, twelve actual faults/replacements,
zero violations, green finished recording audits and four complete stopped
50-file models. No product source or validator changed.

An initial diagnostic used `worker-journal`, which already fixes durable
recovery and passed. A shutdown helper import-path error then left its apps
running; the next launch's idle guard refused to start and froze them before
provisioning. Both attempts and the full physical state were privately backed
up and digest verified before retirement. These diagnostic/launch records stay
unchanged; the subsequent negative uses fresh v3 labels and the correct build.

Recovery evidence is under
`results/release-supervisor-20261111-v17/recovery-4246d824ee5331360f9693c5-1`.
The external campaign has native-gate v5 with fresh immutable commands for all
affected audit/archive, projection, qualification/release and finalizer stages.
Five unaffected standalone stage specifications remain unchanged. Normal
checkpoint hashing determines retention; the failed worker case cannot retain
credit. The existing supervisor owns full-phase launch. No release-clock credit
or historical timeout reclassification is claimed.

Full lint and all 101 oracle/recording tests passed serially under Node 24 with
one test/simulation worker after this fixture-only correction.

## 2026-11-11 — release worker-quit uncommitted coverage recovery

Native-gate v5 stopped at 1.14.5 worker-quit uncommitted validation. Six actual
faults and native quit/relaunches completed with zero oracle violations, but
only three snapshots met the unchanged minimum-four requirement. Authenticated
CDP recordings show six suffix keyboard commands taking 23–53 ms before the
snapshot; all three missed windows already had editor equal to replica and no
pending input. Both cold failed vaults match all 50 independent model files.

The complete failed phase, all phase physical profiles/vaults/XDG/runtime,
operator/recovery keys, frozen captures and exact build were privately backed
up and GitHub size/digest verified before retirement without resumption:
`linux-native-worker-quit-uncommitted-coverage-failure-20261111-v1.tar.gz`,
78,789,602 bytes, SHA-256
`490b8f42c113396ef8134b0b31bdee4a1f45ea64449dd7ddd9edbad31f5f2366`.
All five retained failure-backup generations were locally rehashed and their
private GitHub sizes/digests reverified. Failed raw statuses remain unchanged.

The fixture now inserts each suffix atomically through native CDP. Every byte,
keyboard prefix, 20 ms gap, awaitBound, after-fault edit, independent oracle
boundary, six faults/native quits and minimum-four risky-window check remains.
The original workload is retained as `worker-quit-uncommitted-keyboard.json`.
No product, validator, qualification or release-hour check changed.

Fresh native proofs passed on 1.14.5 and 1.15.0 with five and four risky windows,
respectively: twelve actual faults/native quits, zero violations, green finished
recording audits and four stopped vaults matching all 50 expected files each.
A fresh local-undo build control reproduced the known false conflict after its
first actual uncommitted fault/native quit, with green recording quality. Its
full frozen backup was privately size/digest verified before retirement:
`linux-native-worker-quit-uncommitted-atomic-negative-20261111-v1.tar.gz`,
16,887,318 bytes, SHA-256
`60583c6b2ba408c9a1aff7e03195a0b25069deb664e2c89d99a1bf38c4235e1e`.

Recovery evidence is under
`results/release-supervisor-20261111-v17/recovery-ea8654109288724546f2d876-1`.
The external plan has fresh immutable native-gate v6 and all affected archive,
audit, projection, qualification/release and finalizer specifications. Five
unaffected standalone stages retain their specifications. Normal checkpoint
validation determines retention from v5. The existing supervisor owns full-phase
launch and sequencing; this worker has not launched the replacement phase.
No release-clock credit or historical unknown-timeout reclassification is claimed.

Full lint passed under Node 24 with one test/simulation worker. The correction
changes only the replay input selectors and accompanying documentation.

## 2026-11-11 — worker-quit uncommitted prefix coverage recovery

Native-gate v6 retained seventeen verified cases, then failed the 1.14.5
worker-quit uncommitted minimum-four coverage check with three risky snapshots.
All six suffixes used atomic native input and remained pending, but three
prefixes were already durable with zero recovery bytes. Authenticated input
recordings and fault snapshots demonstrate the missed prefix window; a passing
retry is not the classification evidence. All six faults/native quits completed
with zero oracle violations. Both cold failed vaults match all 50 model files.

The complete failed phase, physical profiles/vaults/XDG/runtime/device configs,
operator/recovery keys, exact build and frozen captures were privately backed
up and size/digest verified before retirement without resumption. Final capture:
`linux-native-worker-quit-uncommitted-coverage-failure-20261111-v3.tar.gz`,
60,881,325 bytes, SHA-256
`f12bfe2107607dc1704082e613f52113f240329b01e01e89a6a82af23fff94cc`.
Archive verification matched 20,795 files; continuing proxy journals retain the
exact archived prefixes. An attempted diagnostic launch during content
verification was refused by the idle guard, launched no apps, and generated
another frozen capture. That failed status/capture is included in v3. All six
retained failure-backup generations were locally rehashed and GitHub reverified.

The fixture now adds an explicit native prefix inside each compound fault,
after observer and worker-discovery work. The existing read-only check requires
acknowledged editor bytes and actual uncommitted recovery bytes before the
native suffix. Every original action, keyboard prefix, 20 ms gap, awaitBound,
after-fault edit, six faults/native quits and minimum-four coverage check remains.
The atomic-suffix-only and original keyboard fixtures remain available.
No product, validator, qualification or release-hour check changed.

Fresh current-build proofs passed on both 1.14.5 and 1.15.0, with six and five
risky snapshots respectively, twelve actual faults/native quits, twelve explicit
native prefixes, twenty-four continued-focus checks, zero violations, finished
green recording audits and four complete stopped 50-file models. The fresh
local-undo negative reproduced its false conflict after the first actual
uncommitted fault/native quit with green recording quality. Its full frozen
backup was privately size/digest verified before retirement:
`linux-native-worker-quit-uncommitted-atomic-negative-20261111-v3.tar.gz`,
16,867,123 bytes, SHA-256
`ad0d9b2a7752f9eb55ba7b9d07698221928ccaeff51441ce573d8055cd557811`.

Recovery evidence is under
`results/release-supervisor-20261111-v17/recovery-e956bee70375836273ee661b-1`.
Native-gate v7 and fresh affected archive, audit, clock projection,
qualification/release and finalizer specifications are prepared in the external
plan. Five unaffected standalone stages retain their specifications. Normal
checkpoint validation decides retention from v6; its failed case retains no
credit. The existing supervisor owns full-phase launch. Product sources and the
exact sibling-pin build remain unchanged; no release hours are added and the
historical unknown timeout is not reclassified.

Full lint passed serially under Node 24 with one test/simulation worker. Only
replay input and documentation changed; the native proofs above validate it.

## 2026-11-11 — sibling-pane worker-quit prefix coverage recovery

Native-gate v7 retained seventeen verified cases and freshly passed the repaired
worker-quit uncommitted case, then failed sibling-pane worker-quit coverage.
All six real faults/native quits completed with zero oracle violations, but
only three snapshots met the unchanged minimum-four uncommitted-window check.
Authenticated recordings show 80–205 ms between the separate keyboard prefix
and fault snapshot. All six atomic suffixes stayed pending; the three missed
windows already had durable equal to replica and zero recovery bytes. Both
stopped failed vaults match every one of their 50 independent model files.

The full failed phase, frozen capture, all 39 current and retained physical
devices/profiles/vaults/XDG/runtime/configs, operator/recovery keys, encrypted
recordings/key and exact build were privately archived and GitHub digest
verified as `linux-native-sibling-prefix-coverage-failure-20261111-v1.tar.gz`,
191,637,067 bytes, SHA-256
`1957262f31d38a004cbe17be359a61e0aac6fd6b40ccc3913e5d65bea893b248`.
All 30,931 archived files matched local evidence (ongoing proxy journals retain
exact archived prefixes). The supervisor captured no live apps; none needed
resuming or retirement. All seven failure-backup generations were rehashed
locally and reverified against private GitHub sizes/digests. Failed raw evidence
and its red status remain unchanged.

The sibling fixture now adds six explicit native prefixes inside the compound
faults, after observer/oracle/worker-discovery work. The existing read-only
predicate requires acknowledged bytes with actual uncommitted recovery bytes
before atomic suffix input. Every original action, two native sibling splits,
keyboard prefixes, 20 ms gaps, awaitBound, after-fault edits, six faults/native
quits and minimum-four check remains. The suffix-only and original keyboard
fixtures remain available. No product or validator code changed.

Fresh strict proofs passed on both 1.14.5 and 1.15.0 with five risky windows
each, twelve actual faults/native quits, twelve explicit prefixes, twenty-four
continued-focus checks, green finished recording audits, zero violations and
four stopped vaults matching all 50 expected files each. The fresh immutable
pre-sibling-pin control reproduced the known native quit hang at its first
actual uncommitted fault, retaining both sibling panes and green authenticated
recording quality. Its full frozen physical backup was privately digest verified
before all twelve processes were retired without resumption:
`linux-native-sibling-prefix-negative-20261111-v1.tar.gz`, 14,593,622 bytes,
SHA-256 `c3584b61c844448166331255060539d9e13880f254689918b2a796d98e9a3a0b`.

Recovery evidence lives under
`results/release-supervisor-20261111-v17/recovery-88977268e9226a3d04bfc605-1`.
The external plan has fresh immutable native-gate v8 plus every affected audit,
archive, projection, qualification/release and finalizer command. Five unaffected
standalone stage specifications remain unchanged. Normal checkpoint hashing
decides retention from v7; its failed sibling case retains no credit. The existing
supervisor owns full-phase launch and sequencing. Product sources and exact
build remain unchanged; no release-clock time or historical unknown-timeout
reclassification is claimed.

## 2026-11-12 — missing inhibitor and parked mixed-validation recovery

Native-gate v8 completed all 38 permanent cases and both nine-group open-peer
cases, then failed mixed validation's initial awake check before authentication,
provisioning or native input. The structured failed summary retains zero cases
and zero random milliseconds. The missing bench inhibitor and legacy child's
parked systemd state caused the halt; the parent restored the enabled persistent
`yaos-bench-awake.service` and corrected structured child-failure detection in
`d1283bfa`. No product change, integrity classification or release credit is claimed.

The parent full archive matched all 67,107 local files. Its complete physical
profiles/vaults, keys and exact build, plus the newer full unit/process receipt,
frozen capture and raw child-failure manifest, are privately digest verified in
`linux-mixed-inhibitor-stall-20261112-v2.tar.gz`, 453,052,393 bytes, SHA-256
`df7ee1954206c4d8ad821fbeb4ad3a38c24b346a2cf5433841e2750002c5f864`.
Only after verification, both parked wrapper/Node processes were SIGKILLed without
resumption. No native apps remain. The failed raw child summary stays failed.

The parent's prepared native-gate `20261112-v9` composition revalidates all 38
current-input checkpoints and both stopped-model open-peer captures; only the
failed two-/three-device 40-group mixed validation executes fresh. All 38 capture
dependency locks match. Fifteen supervisor tests and three awake tests pass;
current awakeSnapshot reports suspend count zero and the required user inhibitor.
The external campaign/plan has fresh r11 affected archive, projection,
qualification/release and finalizer commands; five unaffected standalone stage
specifications remain unchanged. The existing supervisor owns the replacement
launch. Recovery proof and classification are under
`results/release-supervisor-20261111-v17/recovery-84f5020dc6cfc79c6162aed8-1`.

## 2026-11-12 — mixed validation completed; qualification advancing

Both fresh mixed sessions completed 40 groups each, 154 actions in total, with
zero violations and verified private profile/key archives. Their approximately
10.16 minutes are qualification evidence, not 24-hour release credit. All 38
permanent cases were retained via strict current-input checkpoint checks; both
open-peer cases retained their original authenticated recordings and stopped
models. The composed audit authenticates original capture paths and verifies
copied evidence rather than rewriting recording provenance.

The native-gate archive passed remote SHA-256 verification at 20:33:36 UTC Nov 11.
Retained concurrent-save proof, current prefilters and awake-clock validation
then passed and were archived. The controller launched the native loading-gap
proof at 20:35:47 UTC. Remaining phases are queued through strict qualification,
24 actual randomized hours, verified backup, and owner-copy trial preparation.
There is no pending owner request. The release gate remains incomplete.

## 2026-11-12 — native-loading certificate coverage recovery

The certificate rejected both completed native-loading cases because their
150ms observations never saw a pending native load. Both cases had exact settled
editors, 92 combined load gaps, no premature opens or oracle violations, and four
stopped vaults matching all 50 expected files. Authenticated encrypted CDP
responses match the raw traces; 21 pending observations occurred at 60ms and none
at 150ms. Recording and response serialization enlarged the nominal 90ms interval
between observations to as much as 1702ms. Serial pressure diagnostics remained
clean but missed late coverage, including a capture with 26 native loads longer
than 150ms. This is an evidenced harness coverage failure, not a classification
inferred from a green retry. The failed certificate receipt remains failed.

The complete failed phase, all four physical profiles/vaults/XDG/runtime/configs,
operator and recovery keys, exact build, full unit/process receipt, frozen and
quiesced captures, and raw failure manifest were privately backed up and GitHub
size/digest verified before any diagnostic launch. Archive:
`linux-loadgap-certificate-failure-20261112-v1.tar.gz`, 117,945,923 bytes, SHA-256
`636dbd7f15bc16b120b38d3ab044d5784f11a8caeaa923528becdcc9d733776c`.
All 6,576 stable archived files matched. The failed unit had already exited with
no app or wrapper processes; none was resumed. The persistent current-user bench
sleep/idle/lid inhibitor remains enabled and active.

Commit `064f4911` adds opt-in `--sample-in-page`: both existing read-only 60ms
and 150ms observations happen inside one renderer evaluation before their editor
text is serialized through CDP. Default sampling, native input, the exact previous
note/native-load predicate, per-action physical oracle, premature-binding checks,
and eventual exact settled editor remain unchanged. No product or qualifier
source changed. Full lint and all 101 oracle/recording tests passed under Node 24.
The fresh serial 1.14.5 native regression completed 60 clicks, 51 load gaps, three
late pending samples, no premature opens or violations, and two exact stopped
50-file models. Its raw trace matches authenticated encrypted CDP responses.

All 38 current-input native checkpoints and both stopped-model open-peer captures
reverified after the harness change. The fresh external v13 plan gives affected
archive, prefilter, projection, qualification/release-clock and finalizer readers
new immutable commands and output receipts. Six unchanged prefilters remain
eligible for hash-verified retention; lint and oracle/recording checks recompute.
The original general loading evidence retains explicit captured-source provenance;
the supervisor-owned replacement certificate runs fresh affected cases on both
pinned apps with the corrected sampling mode. Four truly unaffected stage
specifications stay unchanged. The worker did not launch that replacement phase.
The finalizer now checks the exact queued release label, preserving every gate.

The complete three-diagnostic physical state and recovery scripts also have a
verified private archive: `linux-loadgap-recovery-ready-20261112-v13.tar.gz`,
277,671,490 bytes, SHA-256
`c03d97b6d31062046aa08531d4a2e64f1dcff8466595fd66ec84570e77d177b0`.
Classification, native proof, backups, source-equivalence checks and plan receipts
are under `results/release-supervisor-20261111-v17/recovery-5d5717bd03c19488de6d4b75-1`.
Product build remains `fc1a3239…`; no random release hours are credited and the
historical timeout remains unknown. The existing supervisor owns sequencing.

## 2026-11-12 — completed-switch retention packaging recovery

The r13 retention phase stopped after four successful family archives at its
`len(keys)==1` assertion. Its `dirty-*` recovery-key glob also selected the
separate `dirty-h2m` vault key. Original provisioning receipts identify exactly
one key for each family. No native child or app was launched by this failed
phase; its raw failed log/status remain unchanged.

The complete source captures, all fourteen retained devices' physical profiles,
vaults, XDG/runtime state, device receipts, operator/recovery keys, exact build,
and full failed-unit/process and child-failure receipts were preserved privately.
GitHub size/digest verification and local content verification passed for
`linux-switch-retention-failure-20261112-v1.tar.gz`: 96,868,542 bytes, SHA-256
`5db4ba9215f14f39723f074a466e264c78fe0965e6cdc77ac4feca276fea2876`.
32,786 files were checked; the live supervisor state is retained as its incident
snapshot. The failed unit had already exited, with zero remaining processes or
apps; none was resumed. The persistent current-user sleep/idle/lid inhibitor
remains enabled and active.

The fresh r14 packager reads the exact recovery-key basename from each original
provisioning receipt and checks its full family, vault-seed and nonce identity.
Read-only revalidation passed all seven completed families: 172 required
seed/gap cases, actual load gaps, no premature opens or corruption, matching
relevant harness predicates/modules, the exact product, and fourteen matching
stopped vault models. The four already sealed family archives also match their
local contents byte for byte. No new native experiment or full replacement
phase was launched by the recovery worker.

The external r14 campaign/plan gives the failed phase and affected campaign
readers fresh commands and receipts, including archives, the remaining 92 switch
cases, the dependent edit matrix, file-operation cases and their suite projection,
qualification, random release clock, and finalizer. Retention precedes
campaign-reading archives so the archives seal the final seven-family manifest.
Seven truly unaffected stage
specifications remain unchanged, including the awake projection, which reads
unchanged native mixed-validation inputs. Product and qualifier sources remain
unchanged; no release hours are credited and the historical timeout remains
unknown. Controller admission and syntax/graph checks passed. The existing
supervisor owns replacement launch and sequencing. Evidence and the atomic retry
decision are under
`results/release-supervisor-20261111-v17/recovery-0033b5d874d8770eb1cdc97d-1`.


## 2026-11-12 — edit archive size and private asset capacity recovery

The completed edit matrix retains all 96 native cases on the exact `fc1a3239…`
build. Its archive wrapper failed after producing a complete 3,824,593,108-byte
compressed tar, at the existing 1.9GB single-asset assertion. Every one of the
229,359 archived files matched local bytes. Independent revalidation also
matched all four stopped physical vaults against their final filesystem models.
No native child failed or launched in the archive phase.

The full original compressed archive is preserved as four ordered private
assets, with concatenation SHA-256
`9239daef69995b6d52dba4aceee86c12cd469910f314fb04c8f3b5b05e0df46a`.
All part sizes and GitHub digests were verified. A separate complete physical
preservation includes the four profiles/vaults/XDG/runtime/configurations,
operator and recovery keys, exact build, full failed-unit/process receipts,
frozen/quiesced captures and raw child-failure manifest:
`linux-edit-archive-failure-preservation-20261112-v15.tar.gz`, 45,913,234 bytes,
SHA-256 `6d4af64ba8ef739d11f533eb7bb997f054e650b198fb22d7f0b5f5ca9017a77d`.
Content verification passed before retirement admission. The failed wrapper
had already exited; no processes or apps remained, and none was resumed.
The persistent current-user sleep/idle/lid block inhibitor remains active.

Preservation encountered the old private draft's evidenced 1,000-asset limit.
Its failed upload log remains failed. New evidence uploads use private draft
`linux-bench-recovery-2026-11-12` (442381461); fresh readers verify assets across
both drafts. Existing assets remain intact. The random runner uses its existing
explicit backup-release option; no product, native harness, qualifier or clock
source changed. Every original finalizer assertion remains in the fresh version,
with recursive checks added for referenced multipart assets.

The fresh v15 edit archive index verifies every retained input and ordered
asset before sealing current campaign metadata. The external plan retains ten
unchanged stage specifications and gives twelve affected archive, file-operation,
qualification/clock and finalizer stages fresh commands and receipts. A new
immutable campaign preserves the original campaign bytes and all completed
native results. No replacement full phase was launched by this worker; the
existing supervisor owns sequencing. No release hours are credited, and the
historical timeout remains unknown. Classification, backups, graph checks and
controller admission receipts are under
`results/release-supervisor-20261111-v17/recovery-02731ca0cd649bd13db0c369-1`.

## 2026-11-12 — native rename binding integrity recovery

The file-operation matrix failed at 1.14.5 rename seed 3, group 23, when YAOS
made a conflict copy after a dirty rename of the large self-linked note. This
violates the no-spurious-conflict requirement. The original failed status and
raw evidence remain failed. An unchanged-product action replay reproduced the
same conflict at the same action. The first ancestry-only candidate passed one
replay but still made the false stray retarget; it was rejected as a correction.
An instrumented reproduction then captured the worker's exact decision: the
namespace already named the new path, the old local path was absent and the
observed rename had been consumed, but the synced disk base still named the old
path. Two reconcile passes wrongly classified the view as another file. A save
while the same doc was attaching then became a redundant conflict copy.

Commit `c7653cbe` makes stray detection respect both pending rename ancestry and
the identity resolver used by `openDoc`. The virtual regression fails on the
original code and on the incomplete ancestry-only correction. Its genuine-stray
control still retargets. The permanent native fixture and its strict validator
are now mandatory in complete-suite qualification; every previous qualification
assertion is unchanged. The exact corrected bundle is
`4fedc221097155d4eae278bfcc2880fbec1982050d20e574ece45d40318ba0cc`.
On both pinned apps, fresh serial native regressions completed 24 groups / 34
actions each with no violations or false stray retargets. All four stopped vaults
match their 51-file independent models, and encrypted recordings authenticate.
The full client suite passed all 217 files with one test worker.

Before retiring any failed app, the complete failed phase, all twelve physical
profiles/vaults/XDG/runtime/configurations, operator/recovery keys, exact old
build, full failed-unit/process receipts and raw child-failure manifest were
privately backed up and verified against all 20,412 local files:
`linux-rename-conflict-failure-20261112-v16.tar.gz`, 130,738,049 bytes, SHA-256
`1518809a998ca8c984241259315f94abd1678a533dc342bfca4c38216afaa95d`.
Every frozen identity was retired without resuming a parked wrapper. Both failed
reproductions also have verified full private physical backups. The successful
native regression archive matches 7,241 files:
`linux-rename-binding-native-regression-20261112-v18.tar.gz`, 39,169,969 bytes,
SHA-256 `257c1b275cfaf9c3f3f8e2cf705047f8d736026f5ebf840ec69797efb178d108`.
The persistent current-user sleep/idle/lid block inhibitor remained active, with
zero suspends throughout both corrected native runs.

The new v18 campaign invalidates all prior-product native credit and resets the
release clock. Fresh immutable scripts/outputs cover all positive proof phases,
archives, complete switch/edit/file-operation matrices, projections,
qualification, 24 actual random hours and final handover. Existing independent
negative/vanilla controls retain their original provenance. The archive wrapper
keeps the earlier bounded-asset repair for oversized complete archives, with an
ordered reconstruction check. Recovery work ran only serial diagnostics and the
necessary native regression, not the replacement full matrix. The existing
supervisor owns all subsequent launches. Evidence and the retry decision live
under `results/release-supervisor-20261111-v17/recovery-6a243a13f93de2cf769e42a8-1`.
No release hours are credited; the historical timeout remains unknown.

## 2026-11-12 — isolated KWallet service recovery

The key-survival phase completed its six basic-store cases, then stopped in
`requireBenchKeyring` before launching the first KWallet app. Its authenticated
seven-record journal contains setup failure and no dispatched scenario action;
neither KWallet physical-device receipt exists. The saved Nov 5 environment
pointed to a missing private D-Bus socket, and its old transient display service
was absent. This is an evidenced bench prerequisite failure. The failed raw
status, log and capture remain failed.

Before changing the isolated wallet setup, the full phase, twelve physical
profiles/vaults/XDG/runtime states, exact build, operator/recovery keys, encrypted
bench wallet and its bench-only password, full failed-unit/process receipts and
raw child-failure manifest were preserved privately. GitHub size/digest and all
7,949 local files matched `linux-keyring-bus-failure-20261112-v20.tar.gz`:
61,321,291 bytes, SHA-256
`03ce9577847f0d2fc3bdc4fedd44ef48ea0a333823eef1fe33e58d69e4535aff`.
The wrapper, Node and apps had already exited; no process was resumed.

The restored `yaos-bench-keyring.service` is enabled persistently. Its private
XDG/GPG/display/Qt environment is established before D-Bus activation, and all
three wallet service names resolve to verified isolated daemons. Only the
preserved synthetic wallet was unlocked with its existing private bench password.
Fresh serial native diagnostics on both pinned apps completed two first-session
SIGKILLs against unsaved durable prefixes, recovered encrypted keys and text,
and authenticated their recordings. All four stopped vaults match their
fifty-file models. Their full private archive is
`linux-keyring-bus-native-diagnostic-20261112-v20.tar.gz`: 20,556,161 bytes,
SHA-256 `7f779f5d03ab4711155dc5889718ad2557293216298f3ec52b5a3316b641b38d`;
2,547 local files matched. The persistent sleep/idle/lid block inhibitor remained
active, with no suspend during either diagnostic.

All six completed basic-store cases revalidated against unchanged harness,
dependency lock, exact build and pinned apps, authenticated recordings and
twelve stopped models. The v20 replacement copies those raw captures with
explicit provenance and preserved original result labels, then runs all six
KWallet cases under fresh labels. No failed KWallet case receives credit.
The external plan retains fourteen unaffected specifications and replaces
twenty-six affected specifications, including campaign-reading archives,
dependent matrices, qualification, random release clock and finalizer. The
awake projection still reads unchanged native-gate mixed validation and is
retained. Product, strict validators, qualification and clock sources are
unchanged. The existing supervisor owns replacement launch; the worker did
not launch the full replacement phase. Recovery evidence and the atomic
decision are under
`results/release-supervisor-20261111-v17/recovery-bda6e75caa509b1a33354e27-1`.
No release hours are credited, and the historical timeout remains unknown.

## 2026-11-12 — durable worker-quit coverage recovery

The corrected-product native gate passed sixteen permanent cases, then its
worker-quit durable validator rejected two risky windows against the required
minimum four. All six actual worker faults and native quit/relaunches completed
with zero oracle violations. Authenticated encrypted CDP responses match all six
raw snapshots: four keyboard suffixes had already reached the replica before
sampling; two remained pending against a durable prefix. Both failed stopped
vaults match all fifty model files. This is a demonstrated harness coverage
failure; the failed status and raw evidence remain failed.

The complete phase, all thirty-five physical devices/profiles/vaults/XDG/runtime
states, operator/recovery keys, exact corrected build, full failed-unit/process
receipts, frozen/quiesced captures and raw child-failure manifest were privately
backed up before retiring all twelve frozen processes without resumption.
GitHub size/digest verification and all 27,132 local file checks passed for
`linux-native-durable-coverage-failure-20261112-v19.tar.gz`, 174,094,038 bytes,
SHA-256 `0b823a66ec2cfb8d0cf012a98351260d9b97e9a7b310959ea33e14f057f50894`.
The persistent current-user sleep/idle/lid block inhibitor remains active.

Only the durable fixture's six three-character suffixes now use native
`Input.insertText`. Original text, keyboard prefixes, 250 ms gaps, post-fault
edits, six faults/native quits and minimum-four coverage assertion remain.
Fresh serial runs on both pinned apps exercised six durable windows each,
with twelve actual faults/native quits, zero violations, authenticated finished
recordings and four exact stopped fifty-file models. Their private full backup
is `linux-native-durable-coverage-regression-20261112-v19.tar.gz`, 21,227,123 bytes,
SHA-256 `df290503f01c450a89ca187052af21ad13a550bf6dd1dd12935fdb8b51866252`.
A fresh native known-buggy control caught the original conflict copy in its
first durable window. Its full frozen capture was privately verified before
retirement: `linux-native-durable-coverage-negative-20261112-v19-preservation.tar.gz`,
15,401,695 bytes, SHA-256
`1e24ba4821edbd0978365c551af8abc5d2773eb1926e1197de9d5d837121db9b`.

All sixteen current-product checkpoints and captured dependency locks reverified.
The v19 campaign/plan retains fourteen unaffected stage specifications and gives
twenty-six affected stages fresh immutable commands and output receipts,
including every campaign-reading archive, native gate, awake projection,
dependent matrices, qualification, random clock and finalizer. Full lint passed
under Node 24 with one test/simulation worker. Product, strict validator,
qualifier and clock sources remain unchanged. The earlier product invalidation
and release-clock reset remain in force; no release hours are credited and the
historical timeout remains unknown. The supervisor owns the full replacement
launch. Recovery evidence is under
`results/release-supervisor-20261111-v17/recovery-aae4d2cfc3773bd7d9106183-1`.

## 2026-11-12 — soak-first sequencing activated

The owner's explicit “Agreed.” approved the proposed order change. Commit
`7254a67d` implements essential admission separately from full-suite preflight.
Six admission tests reject stale or wrong-build evidence, missing checks,
validation/qualification confusion, path escapes and shortened release clocks.
Full lint and oracle/recording checks passed. Product source and bundle did not
change. No existing release coverage threshold or independent oracle changed.

At 08:01:55 UTC, the persistent supervisor's live plan was atomically replaced
with the reviewed v21 sequence. All 23 completed receipts and the running final
simulation prefilter were retained. A narrow prefilter composition refreshes
only lint/oracle checks affected by the harness change, retaining six unaffected
checks, including both simulations. Current-supervisor awake validation runs
one fresh 40-group native case. Remaining essential loading and rename evidence
then admit the actual 24-hour soak before the broad 264/96/60 matrices. Genuine
full-suite qualification and its verified archive follow the matrices. Final
handover requires both automated gates on the same exact build and harness,
the original immutable admission hash, all existing suite counts, independent
stopped models, 28 configurations, risk counts and verified private archives.

Review caught and corrected an obsolete v19 awake-proof wait in the future
switch wrapper; a fresh v21 wrapper awaits current prefilters, awake proof and
the early soak while retaining the original broad-case labels and outputs.
The live plan is `run/release-phase-commands-20261111-v17.json`; activation
receipt is `run/soak-first-activation-20261112-v21.json`. The candidate campaign
filename intentionally retains its `.pending.json` suffix as an immutable
referenced input; it is now the active campaign, not awaiting owner approval.

The full controller/campaign/queue/admission/finalizer bootstrap is privately
backed up as `linux-soak-first-controller-20261112-v21.tar.gz`, 30,219 bytes,
SHA-256 `f1b818ad5b36ab77f92cee0dc147267a7d5e9f56c83aefc9a5f8ddc35eec8b33`;
remote size and digest match. The actual release clock has not started at this
activation; no qualification or random time is fabricated. No owner action is
pending. The persistent controller owns launch and automatic failure recovery.

## 2026-11-12 — native loading setup interrupted by network loss

The corrected-product loading certificate stopped while pairing its first peer,
before any switch scenario started. Authenticated CDP and the frozen peer's
native NetLog show enrollment succeeded, then physical connectivity changed to
`CONNECTION_NONE` for 78,426 ms. The first relay key-record read arrived
102,706 ms after enrollment, beyond the existing 60-second link-key handoff
deadline. The peer remained unpinned and blocked. This is an evidenced independent
network interruption; the classification does not rely on stderr or a green
retry. The creator's fifty files match the original model exactly, and the new
peer remains empty. Failed raw statuses and captures remain failed.

Before retirement, both complete physical profiles/vaults/XDG/runtime states,
operator/recovery keys, exact build, encrypted recordings, full failed-unit and
process receipts and raw child-failure manifest were privately preserved.
All 780 archived files matched. GitHub size/digest verified
`linux-loadgap-pair-failure-20261112-v22.tar.gz`: 8,019,022 bytes, SHA-256
`5be28caf4e69de27b92b139fb5ae27df0e74cdc3c17ca8113e425d6994df9154`.
All twelve frozen processes were killed after verification; no wrapper or app
was resumed. The persistent current-user sleep/idle/lid block inhibitor remains
active and the awake checks pass.

Fresh serial native pairing and eight-click diagnostics passed on both pinned
apps, with eleven observed load gaps, zero gap opens or oracle violations, and
four exact fifty-file stopped models. All 2,095 recorded CDP frames authenticated;
every command has a response. Some connection tails stop at the harness close
request rather than its later close event, explicitly recorded as a diagnostic
limitation. These diagnostics grant no release hours or full loading-certificate
credit. Their complete private backup and verification are recorded beside the
classification.

The v22 candidate gives the failed loading phase fresh labels, native output,
certificate and archive paths. Admission, actual 24-hour random clock, release
archive, the switch wrapper's release prerequisite, full qualification and
finalizer receive fresh immutable command specifications. All 29 unrelated
completed stage specifications remain unchanged; their original campaign inputs
also remain unchanged. The unstarted broad matrix outputs retain their existing
case labels and paths. Product, harness source, strict validators, qualification
thresholds and clock minimums are unchanged. The earlier product invalidation
and clock reset remain in force. The existing supervisor alone launches the
replacement full phase after the atomic retry decision. Evidence is under
`results/release-supervisor-20261111-v17/recovery-53c371b47deb6dab7b987edb-1`.

## 2026-11-12 — randomized soak wrong-row context-menu recovery

The first v22 randomized session stopped at group 167 when its native explorer
Rename changed `nd122 orbit/relay/engine editor.md` instead of the planned
`replica (skill)/résumé.md`. Authenticated CDP records the intended row hit test
and the dispatched right click; the native trace records the different actual
rename and Obsidian's three consequent link rewrites. Reversing only that native
rename and its link rewrites reproduces every original model hash for all 63
files on both frozen devices. There are no unexplained disk differences. This
is a demonstrated harness targeting fault, not a classification from the timeout
message or a passing retry. The raw failed status and evidence remain failed.

The full phase, encrypted recordings and key, both physical profiles/vaults,
XDG/runtime state, operator/recovery keys, exact unchanged product build and full
failed-unit/process and child-failure receipts were privately preserved before
retirement. GitHub size/digest and 17,989 local archived file checks verified
`linux-soak-rename-failure-20261112-v23.tar.gz`: 99,944,145 bytes, SHA-256
`7f5bd69ddfb5f0fdfc6ac86c23ed8d93f80300aa801fac46f4f5a44508ac117a`.
All twelve frozen processes were killed without resuming the wrapper or apps.
The persistent current-user sleep/idle/lid block inhibitor remains active.

`Dev.rightClickRow` now observes the actual native context-menu event's row
identity. A wrong-row menu is dismissed with Escape before any operation is
selected; only a verified intended-row menu authorizes further input. Three
misses fail closed. The permanent `exp-context-row.mjs` native regression uses
real wheel input between measurement and dispatch. Its unprotected control
hits another row on both pinned app versions; the corrected helper dismisses
eight forced wrong menus per version and commits all sixteen intended renames.
Both stopped hundred-file corpora remain exact. Separate current-product,
paired native diagnostics exercise open-peer folder and large-note operations.
Their final proof and private preservation receipt accompany the classification.

The v23 external candidate refreshes the native gate using the existing strict
checkpoint resolver against v19, rather than certifying changed inputs. It also
refreshes lint/oracle prefilters through v21 checkpoint composition, retaining
matching independent prefilters. Both affected archives, admission, actual
24-hour random clock, release archive, switch prerequisite, full qualification,
qualification archive and finalizer use fresh immutable paths. Four completed
stage receipts are invalidated; 29 unrelated completed stage specifications and
their original immutable campaign files remain unchanged. The independent v21
awake proof retains unchanged clock/experiment/supervisor inputs. Product,
strict validators, qualification requirements and release-hour checks are
unchanged. No time from the failed soak is credited. The existing supervisor
alone launches replacement full phases after the evidenced atomic retry decision
under `results/release-supervisor-20261111-v17/recovery-fb9ee2f3188189013f8e6b39-1`.

## 2026-11-12 — native gate self-resume command recovery

The v23 native wrapper completed both forced wrong-row context-menu regressions,
then passed the same path to the permanent gate's `--out` and `--resume-from`.
The unchanged freshness assertion rejected it before creating regression output
or launching any regression app. The generator had cascaded its intended v19
resume source through the later global v19-to-v23 output replacement. Executing
that exact prelaunch guard confirms rejection of the old command and acceptance
of distinct fresh v24 output with the intended v19 checkpoint source. No product,
validator, qualification or release-clock source changed.

The full failed attempt, both physical profiles/vaults/XDG/runtime states,
original fixtures, all private synthetic bench keys, exact product build, full
failed-unit/process receipts and raw child-failure manifest were backed up before
resource release. GitHub size/digest and 2,313 local file comparisons verified
`linux-native-self-resume-failure-20261112-v24.tar.gz`: 2,210,265 bytes, SHA-256
`c8dab8cef3750c7f2d82c2c786224eeb39fcade550808cc1e1ee63fc6fd4bf6a`.
The unit and apps had already exited; neither was resumed. The persistent
current-user sleep/idle/lid block inhibitor remains active.

Both completed context cases retain their sixteen dismissed wrong menus and
sixteen intended renames, with two independently rechecked stopped hundred-file
corpora. Their captures and physical bytes are pinned for explicit composition;
the failed gate receives no credit. Captured v19 dependency locks still match.
The normal strict checkpoint resolver rehashes each old native case and reruns
changed inputs. Fresh v24 specifications cover the native phase, campaign-reading
archives, admission, actual random clock, release archive, switch prerequisite,
full qualification/archive and finalizer. All 29 completed unrelated stage
specifications remain unchanged, including the standalone v21 awake projection.
The worker launches no replacement full phase; the existing supervisor owns
sequencing. Recovery evidence and the atomic decision are under
`results/release-supervisor-20261111-v17/recovery-4bf53fda77c863faf87de7fc-1`.
No release hours are credited; historical unknown failures remain unknown.

## 2026-11-12 — prefilter composition self-resume recovery

The v23 prefilter composition wrapper passed its own checkpoint output as its
resume source. The unchanged freshness assertion rejected it before creating
checkpoints or launching any prefilter. The v23 generator's global output-path
replacement had also rewritten the intended v21 resume input. Executing the
actual guard rejects the old invocation and accepts distinct fresh v25 output
with the v21 source. The normal checkpoint verifier rehashed all eight inputs
and evidence: six unaffected checks, including both simulations, remain reusable;
lint and oracle inputs changed and must run fresh. No replacement full phase
was launched by the recovery worker.

The failed raw status remains failed. Full unit/process receipts, both empty
frozen captures, raw child-failure manifest, all private synthetic bench keys,
exact build, failed output and source checkpoints were privately preserved.
GitHub size/digest and 1,383 local archived files verified
`linux-prefilter-self-resume-failure-20261112-v25.tar.gz`: 813,505 bytes, SHA-256
`c77acd333d9f67c322218bbd2b3f5f63373aa24771e934f775fa70f7887da10f`.
No stage apps or unit processes remained; no wrapper was resumed. The persistent
current-user sleep/idle/lid block inhibitor remains active and awake checks pass.

Fresh v25 immutable specifications cover composition, its archive, campaign-reading
native archive, admission, actual 24-hour random clock, release archive, switch
prerequisite, full qualification/archive and finalizer. Thirty completed stage
specifications remain unchanged, including the completed native gate and standalone
awake projection. The shared native archive receives a new command and receipt
because it reads the changed campaign. Product, strict validators, qualification
requirements and release-hour checks are unchanged. No failed phase or time is
credited. The existing supervisor alone launches the replacement phases after
the evidenced atomic decision under
`results/release-supervisor-20261111-v17/recovery-838ebe3def0948c6c45715f1-1`.

## 2026-11-12 — offline rename link-lineage oracle recovery

The third v25 random session stopped after the online device renamed a large
self-linked note while its peer was offline with a mandatory suffix. Native
Obsidian rewrote the online device's earlier local text. `World.updateLinks`
modeled only the rewrite of the newest text, including the disconnected peer's
suffix, and rejected that legitimate intermediate version. All 53 files on
both frozen devices match the original model after accounting solely for the
planned rename/link rewrites and the suffix still on the offline peer. A fresh
minimized native control reproduced the old oracle's rejection. On those same
captured bytes, the corrected transient oracle accepts the exact historical
rewrite, while the final oracle still rejects the absent mandatory suffix.
Unrelated edits, truncation and empty text remain failures.

Before retirement, the full failed phase, both physical profiles/vaults/XDG and
runtime states, all private bench keys, exact build, encrypted recordings and
full failed-unit/process and raw child-failure receipts were privately preserved.
GitHub size/digest and 5,737 local file comparisons verified
`linux-soak-offline-rename-failure-20261112-v26.tar.gz`: 29,131,850 bytes, SHA-256
`684f94a27b5c2cc7e0eb82b74ea63e4d35f355b90b9d132e8f4ea9f02dd4d250`.
All twelve frozen processes were killed without resuming apps or wrapper. The
first two completed soak sessions' existing private archives and five physical
device captures were independently reverified; no old clock credit is retained.

`fileops.mjs` now retains native link rewrites of exact earlier lineage bases
with their existing token choices. Final convergence requirements are unchanged.
The permanent `offline-self-link-rename.json` fixture drives the original
large-note/offline-peer window. Both pinned versions complete its five native
actions with zero violations and exact stopped fifty-file vaults on both peers.
The regression backup, including physical state and source provenance, verified
5,700 files: `linux-offline-link-native-regression-20261112-v26.tar.gz`,
32,910,189 bytes, SHA-256
`a0a31795fe59b6be4bc86ed8a70e38d87cbc5ac65a9cbddf0e0f0e0f742b1ffd`.

Two additional diagnostic harness faults were preserved separately: the negative
control left a proxy-port cut that blocked fresh setup, and an extra validator
expected a named function in the minified 1.14.5 native stack. The setup attempt
was backed up before retiring its driver and apps; the validator attempt already
had stopped apps and was backed up before further work. Existing proxy ownership
admission clears idle cuts before fresh diagnostics. Inspection of the exact
pinned app.js call site establishes the minified native rewrite; the corrected
extra validator retains the valid 1.14.5 case and independently checks stopped
vaults. All failed parent statuses remain failed. No unexplained native failure
is dismissed on the basis of a successful retry.

The v26 campaign retains 29 unrelated completed stage specifications. It refreshes
the native gate through the normal strict v24 checkpoint resolver, current
prefilters through strict v25 checkpoints (six unchanged checks verified reusable),
both campaign-reading archives, admission, the actual 24-hour clock, release
archive, switch prerequisite, qualification/archive and finalizer. The completed
standalone v21 awake projection has unchanged clock, test, experiment and
supervisor hashes and reads no changed campaign. The persistent current-user
sleep/idle/lid block inhibitor remains active. Product, qualification thresholds
and release-hour checks are unchanged. Recovery evidence and the atomic decision
are under `results/release-supervisor-20261111-v17/recovery-7082f65bee04ecb38ac1e979-1`.
The existing supervisor alone launches replacement full phases.

## 2026-11-12 — randomized-soak driver heap recovery

The first v26 random session aborted its Node driver while modeling the native
rename in group 119. The preserved Node core identifies an allocation failure
at its heap limit. Replaying only the recorded rename inputs through the captured
old `World.updateLinks` demonstrates the cause: eagerly expanding every optional
historical link rewrite retains 2,748 full-text entries, totaling 1,272,084,940
text characters. The old model exceeds 510 MB by group 91; the corrected model
finishes the same recorded rename sequence at about 20 MB. This is an oracle
storage fault, classified from the core, input replay and physical bytes.

The independent reconstruction uses the generated fixture, all durable dispatched
actions and checked external-write records. Both frozen devices hold precisely
the expected 58 files, including the last dispatched rename, mandatory input and
exact planned outside copies. No resulting vault text is adopted as expected
content. The aborted parent and its raw child evidence remain failed.

Before retirement, the complete failed phase, both physical profiles/vaults/XDG
and runtime states, all private bench keys, exact build, encrypted recordings,
unit/process receipts and raw child-failure manifest were privately preserved.
GitHub digest and local file verification matched 14,384 archived files:
`linux-soak-driver-abort-failure-20261112-v27.tar.gz`, 54,071,308 bytes, SHA-256
`686168e98df596992e0dde3c4d4bcd9cd8dc00dff567ea47eb62ce44f8a11669`.
The Node core has its own verified private archive, 331,837,105 bytes, SHA-256
`be5e8e561f7f884aa09aa8ffdda63ef477cc5e3ec397583cedc305e27adc85ef`.
All twelve frozen processes were killed without resuming an app or wrapper.
The persistent current-user sleep/idle/lid block inhibitor remains active.

The oracle now stores ordered optional link-rewrite choices and checks one
candidate against consistent whole-note choices, preserving repeated-link
correlation and exact non-link bytes. Mandatory final convergence is unchanged.
Exhaustive small controls include chains, cycles, converging names, aliases,
headings, partial input and corrupt alternatives; the large-note control retains
33 entries instead of expanding 2^32 alternatives. New typing extends the current
branch, not every historical alternative. Native Obsidian 1.14.5 and 1.15.0 each
complete the permanent `link-lineage-memory.json` fixture: thirteen repeated
renames including a large self-linked note with an offline mandatory suffix,
seventeen native actions, zero violations, and exact stopped fifty-file vaults
on both peers. Driver peak RSS is 345,700 / 371,128 KiB. Full oracle/recording
prefilters and lint pass; these diagnostics add no release hours.

An additional diagnostic wrapper failed before provisioning any app because
`/usr/bin/time` was absent. Its exit-127 evidence, keys and build have a verified
private backup. A fresh label/output uses Node's resource counters and passes;
the failed diagnostic remains failed.

The v28 plan refreshes every completed phase that consumed the changed module
bytes, including module importers and the randomized awake-clock validation.
Their campaign-reading archives, admission, random release clock, release archive,
switch prerequisite, qualification/archive and finalizer use fresh specifications.
Nine unrelated completed stage specifications remain unchanged. Six independent
prefilter checkpoints, including both simulations, reverify as reusable; lint and
oracle checks rerun. The permanent native gate uses its normal strict v26
checkpoint resolver. Product and dependency inputs, qualification requirements
and the actual 24-hour clock threshold are unchanged. No failed time is credited.
The existing supervisor owns replacement phase launches; the worker supplies the
private recovery evidence and atomic retry decision under
`results/release-supervisor-20261111-v17/recovery-70817e497029c24769be1573-1`.

## 2026-11-12 — native uncommitted-prefix coverage recovery

The v28 permanent gate stopped before its third worker fault, while waiting for
an acknowledged prefix with actual uncommitted recovery bytes. Its first two
faults and command-palette replacements completed. Authenticated CDP proves the
third prefix was inserted, but neither its fault suffix nor the third fault was
sent. The native trace records that exact prefix acknowledged at version four
and saved without pending input. Independent reconstruction from generate(1)
and the recorded input strings matches all fifty files on both frozen peers;
no resulting vault bytes were adopted as expected. There are no unexplained
physical differences. This is a harness coverage-window failure, not evidence
from a timeout message or a successful retry.

The complete failed phase, every physical phase device, private bench keys,
exact build, encrypted recordings, full unit/process receipts and raw child
manifest were privately preserved. GitHub size/digest and 28,559 local file
comparisons verified `linux-native-uncommitted-failure-20261112-v29.tar.gz`:
170,681,022 bytes, SHA-256
`c4d8373615d52b2ef11ce2721f896273dc34e6cae5c3321bdbd5cf12257e5e79`.
All twelve frozen processes were killed without resuming apps or wrapper.
The persistent current-user sleep/idle/lid block inhibitor remains active.

Only worker-uncommitted.json changes: six preceding prefix gaps become 350 ms
instead of 20 ms, separating earlier input from the fresh compound prefix by
more than the 300 ms open-frame cap. The old fixture is preserved separately.
All bytes, action checks, six faults/replacements and strict requirements remain.
Fresh Obsidian 1.14.5 and 1.15.0 each complete thirteen native actions with zero
violations and six risky uncommitted snapshots. All four stopped fifty-file
vaults match. This is diagnostic proof, with no release-clock credit.

The v29 candidate retains all fifteen unrelated completed stage specifications
and both completed native context cases. A composed raw checkpoint source takes
only passed checkpoints from v28 and v26; the normal strict resolver rehashes
inputs, raw evidence and stopped profiles, and reruns missing or changed cases.
The failed case receives no credit. Native gate, affected prefilters, their
campaign-reading archives, admission, actual random clock, release archive,
switch prerequisite, full qualification/archive and finalizer receive fresh
immutable specifications. The standalone awake validation consumes no changed
fixture or campaign and retains its specification. Product, dependencies,
validators, qualification and actual 24-hour thresholds remain unchanged.
The existing supervisor alone launches replacement full phases after the
atomic decision under
`results/release-supervisor-20261111-v17/recovery-ad25fe7ec30abffacf39694e-1`.

## 2026-11-12 — key-survival backend prelaunch recovery

The v28 key-survival wrapper exited before launching a native child. Its basic
backend selected the synthetic display :99 and unset the isolated-keyring marker,
then unconditionally called the KWallet-only verifier, which requires that marker
and display :100. The unit journal, empty child/device inventory and complete
frozen/quiesced receipts establish this prelaunch harness fault. A structural
negative control reproduces the exact missing-variable exception; both corrected
backend setup branches pass, including all unchanged KWallet isolation checks.

Before any resource retirement, 1,547 archived files were compared against local
bytes and the private GitHub asset digest/size verified:
`linux-keyring-prelaunch-failure-20261112-v30.tar.gz`, 1,090,484 bytes, SHA-256
`25d2c0005f395ae1de2e77577883303a24f6244c961f9f4a10d49ca8905f8825`.
This includes raw failed evidence, full unit/process receipts, child-failure
manifest, all bench keys, isolated wallet and exact build. No phase devices were
created; the failed wrapper, Node and apps already had no remaining processes.
No parked process was resumed. The persistent current-user sleep/idle/lid block
inhibitor remains active.

The fresh v30 wrapper checks the basic synthetic display and runs the unchanged
isolated KWallet verifier only for kwallet6. All twelve original native cases,
negative controls, validators, stopped filesystem oracles and recording checks
remain required. No native case or release time is credited to the failed run.
The v30 campaign/plan retains 22 unaffected completed stage specifications. The
current-campaign native archive receives a fresh immutable specification/proof;
key-survival, its dependent plugin prerequisite, archive programs, admission,
actual 24-hour random clock, downstream clock waiter, full qualification/archive
and final handover also receive fresh specifications. Standalone awake validation
and unchanged prefilters keep their inputs. Product and dependency bytes and all
release thresholds are unchanged. The existing supervisor alone launches the
replacement phase after the atomic decision under
`results/release-supervisor-20261111-v17/recovery-e3c1b8438b4756b53013906d-1`.

## 2026-11-13 — empty destination folder-move recovery

The fourth v30 random session stopped after a native folder-picker move. The
initiating peer still had an empty `façade` directory after another peer moved
its notes into `buffer/façade`. Both pinned Obsidian sources allocate an available
numbered destination; the native trace records `buffer/façade` → `façade 1`.
The action harness instead waited for unnumbered `façade`. Applying only that
recorded path change to the pre-move independent model matches every note hash
on all three frozen peers, with no text adopted from resulting vaults. This is
a demonstrated harness destination-prediction fault, not a timeout classification.

Before retirement, the failed phase, all existing physical phase profiles,
vaults, XDG/runtime states, private bench keys, exact build, encrypted recordings,
full unit/process receipts and raw child-failure manifest were privately archived.
GitHub size/digest and 8,283 local file comparisons verified
`linux-soak-folder-move-failure-20261113-v31.tar.gz`: 52,377,174 bytes, SHA-256
`163bb5235f2df0d179f7c14cea09b1ee90aa7fdda9e2e00d150ef70abd8cdfec`.
All 18 frozen processes were killed without resuming apps or wrapper. The
persistent current-user sleep/idle/lid block inhibitor remains active.

The folder-menu action now predicts the available numbered destination from
pre-input filesystem state, including empty directories. Independent content
and convergence checks are unchanged. The permanent replay
`folder-move-empty-destination.json` moves a folder through one peer and back
through the other. Obsidian 1.14.5 and 1.15.0 each perform both native moves with
zero violations, including the numbered destination. All four stopped 50-file
vaults match the independent model; complete recording checks pass. Its private
archive is 15,192,454 bytes, SHA-256
`0ca59cf39e1c0385e25b014519aa3818b202d8127a9e706ec28dfe0bc8bdc9fb`.
Full lint and oracle/recording prefilters pass. These diagnostics add no release
hours. Two diagnostic setup/input mistakes were separately preserved, privately
backed up and classified before retiring their resources; their statuses stay red.

The v31 campaign refreshes actual changed-action consumers, strict native and
independent prefilter checkpoints, dependent archives, awake projection, admission,
random clock, broad-matrix waiters, qualification and final handover. Thirteen
unaffected completed stage specifications remain. Native context cases imported
the changed module and run fresh; normal checkpoint resolvers decide all other
reuse. The three old random passes consumed the changed action module and add
no time to the fresh clock. Product/dependency bytes, qualification checks and
the actual 24-hour minimum are unchanged. The existing supervisor alone launches
the replacement full phases. Evidence and the atomic retry decision are under
`results/release-supervisor-20261111-v17/recovery-94ba4cde6cb3de8da3697a79-1`.

## 2026-11-13 — worker-quit compound-prefix coverage recovery

The v31 permanent gate stopped at the third uncommitted-prefix prerequisite,
before dispatching its third fault suffix or worker error. Authentication of
2,551 CDP frames establishes the inputs, 248 false prerequisite polls, and full
expected text in both native editors. Independent generate(1) plus the recorded
strings matches all 49 untouched notes on each frozen peer and every target
editor byte. The initiating target disk is complete; the peer target disk is an
exact earlier dispatched prefix, with the complete text still in its editor.
The earlier diagnostic disk-diff files were captured before final evidence
collection and do not describe the final physical initiating vault. No foreign,
empty or unexplained text is present. This interrupted coverage case is not
credited as a completed convergence or crash-durability gate.

The third compound prefix followed the preceding key by 211.9 ms, inside the
unchanged 300 ms open-frame maximum. Only the six preceding keyboard-prefix
gaps in worker-quit-uncommitted.json change from 20 to 350 ms. The original
fixture remains separately available. The strict read-only prerequisite, all
input bytes and oracle boundaries, six native faults/quit/relaunch cycles and
minimum-four risky-snapshot requirement remain. Fresh Obsidian 1.14.5 and 1.15.0
each pass nineteen native actions, six risky snapshots, zero violations, complete
recordings and two exact stopped fifty-file vaults. Lint and the full oracle /
recording prefilter pass. These diagnostics add no release hours.

Before retirement, 32,954 local files and the private GitHub digest/size verified
linux-native-worker-quit-prefix-failure-20261113-v33b.tar.gz: 186,762,161 bytes,
SHA-256 14ba6ade39b0ccf2aa41f6757079eea1809f7dd0a10fe7da71686733cd09a84b.
It includes every physical phase profile/vault/XDG/runtime, private bench keys,
exact build, encrypted recordings, full failed-unit process receipts and raw
child-failure manifest. The first preservation archive had a continuing proxy
journal tail; the replacement archive was verified while its two bench proxies
were stopped. All twelve failed app processes were then killed without resume;
the shared bench proxies were restored. The current-user sleep/idle/lid block
inhibitor remains active. The native regression archive also verifies privately:
22,025,477 bytes, SHA-256
68e122f1ee6b13eadf981ca01c2bc98f6ec1f6053cf4d451cac6fa5e71cf283c.

The v33 continuation rehashes and retains four standalone native cases and all
seventeen passed permanent checkpoints from v31. The failed case receives no
credit. Six independent prefilters remain reusable; lint and oracle rerun.
Current-campaign archives, including the two completed folder/reload archives,
get fresh command and output proof specifications. The native gate, affected
prefilter composition, admission, actual random clock, dependent broad matrix
waiters and campaign readers, qualification and finalizer receive fresh immutable
specifications. Fifteen unaffected completed stage specifications remain.
Standalone awake validation has unchanged clock/driver/test inputs and does not
read the changed fixture or campaign; its current-campaign archive is refreshed.
The existing supervisor alone launches replacement full phases. Recovery evidence
is under results/release-supervisor-20261111-v17/recovery-36028460ea40087294c8afbd-1.

## 2026-11-13 — aggressive recovery scheduling and executable plan gates

The owner explicitly asked for more appropriate aggressive changes and intended
to return after about 24 hours. Changes are privately pushed through `5aab7bd8`:
focused native proof can admit an unchanged-product randomized restart before
broader affected requalification; exact generated-plan checks are executable,
not only written instructions; a completed qualifying clock cannot be discarded
for downstream operational-only repairs on unchanged inputs.

The v34 fast lane authenticates the original same-product standard admission,
harness-only classification, fully verified physical failure archive, and actual
focused corrected runs on both pinned Obsidian versions. The API verifies native
module dependency hashes against captured source, complete recordings, app
versions, independent stopped models and exact build. Twelve admission tests
pass. No product or random-clock/session-runner code changed. All operation,
risk, 28-configuration, stopped-model, recording, private backup and 24 actual
random-hour thresholds remain unchanged. Failed clocks receive no carried time.

The controller's operational verifier checks shell/Python syntax, resolved output
and resume paths, predecessor waits, literal script dependencies and declared
backend assertions. Ambiguous legacy dynamic paths remain explicitly audit-only;
new/changed recovery stages need strictly supported contracts and a receipt bound
to exact plan/script bytes. It caught the actual stale release-v33 prerequisite
in the prepared v34 switch wrapper; a fresh wrapper now awaits release-v34 while
retaining the actual case outputs and labels. The final plan audits 73 scripts,
zero static errors and one explicit legacy dynamic file-operation output. Twelve
verifier and eighteen controller tests pass, including completed-clock retention,
rejection of tampered/partial clocks and genuine input-change invalidation.

The original current safety experiment continued while new dispatch was held for
installation. After safety passed, the new queue started release-v34 at 02:29:55
IST. Offline/key-survival/plugin checks, affected prefilter/awake proofs, the
264/96/60 broad matrices and genuine complete-suite qualification follow it.
A later controller restart retained the same soak unit InvocationID and MainPID;
receipt: `run/fast-recovery-controller-adoption-20261113-v34.json`.

Full qualification additionally audits actual current input hashes for all 38
permanent checkpoints, scoped native snapshots and clean-source tab contexts.
Read-only positive controls verified 38 checkpoints and 21 already completed
native contexts. A negative control rejected the original passed worker fixture
against the corrected current fixture. Partial diagnostic audits explicitly
cannot satisfy final handover. The actual finalizer also rejected the current
incomplete gate without creating an owner deliverable. Completion guards and
supporting raw/module references are included in the later qualification archive.

The revised controller, admission API, plan/campaign, queue, finalizer and guard
bootstrap are privately preserved in
`linux-fast-harness-recovery-control-20261113-v34.tar.gz`, 118,027 bytes,
SHA-256 `2bb32b5e9e55a418f1708b46a9ba41704981f69b93355936041eb2f71598fc3e`.
GitHub size/digest match. No owner action is pending; the enabled persistent
controller owns all later sequencing and classified recovery. No success or
completion of the release gate is claimed while the soak is running.

## 2026-11-13 — inline-title notice obstruction recovery

The fifth v34 random session stopped before sending a title rename. Replaying
its exact captured workload on unchanged old action-driver bytes reproduces the
same group-99 failure. Read-only native observations capture pointer-down,
pointer-up and click landing on an overlapping Obsidian notice rather than the
inline title at (783.71875, 34.796875). Authentication of 35,673 original CDP
frames confirms one click, 95 unsuccessful focus observations and no rename-name
input. Both original and reproduced stopped pairs match their independent
57-file models. Classification is based on these inputs, native receivers and
physical bytes, not the timeout message or a successful retry.

Before retirement, the full failed phase, all existing physical phase profiles,
vaults, XDG/runtime state, bench keys, exact build, recordings, failed-unit
process receipts and child-failure manifest were privately preserved. GitHub
size/digest and 12,205 local file comparisons verify
`linux-soak-title-focus-failure-20261113-v35.tar.gz`: 49,968,527 bytes, SHA-256
`54e6e9a68e5d2578c7ad35ad98aa85618a301720200fb93e8d67ddfb60ca29bd`.
All twelve original frozen processes were killed without resuming an app or
wrapper. The reproduced failure also has a verified complete private archive.
The persistent current-user sleep/idle/lid block inhibitor remains active.

The action now hit-tests the actual title point after scrolling, dismisses only
plain native notice bodies through real pointer input, and requires intended
note identity, pointer-down, pointer-up and title focus before typing. Notice
buttons and links are excluded. The focused screenshot and both pinned host
sources identify the basic-store notice as persistent (native duration zero);
neither its preference nor the authorized synthetic backend is changed.
Coverage counters retain observations across native focus retries.

On the final source `9587f165`, Obsidian 1.14.5 and 1.15.0 each pass the same
twelve-group, eighteen-action fixture: three actual notice obstructions, three
acknowledged title renames, zero violations, complete recordings and two exact
stopped fifty-file vaults. The validator's three-window requirement remains.
Earlier expression, waiting-only, fixture-coverage and counter-reporting
diagnostics remain failed, classified and privately backed up; they receive no
passing or clock credit. Lint passes. The final native proof archive verifies:
`linux-title-focus-native-regression-20261113-v39.tar.gz`, 33,809,855 bytes,
SHA-256 `258f683b28c6668ee8a07455793e741e810c36705609d5267d0e3789869dd3f8`.

The v35 continuation preserves eleven unaffected completed stage specifications
and refreshes thirty-two affected/dependent specifications. Its fresh admitted
24-hour soak runs first, with zero carried time. Broader affected native,
safety, plugin, prefilter, awake and matrix work follows, including the focused
fixture in the native gate. The normal strict checkpoint resolvers read actual
passed v33 native and v29 prefilter sources; changed cases run fresh. All
forty-three original stages and fifteen deferred essential obligations remain,
along with current-input auditing, full qualification and finalizer guards.
The product/build, independent oracle and release-hour thresholds are unchanged.
The existing supervisor alone launches the replacement full phase after the
evidenced atomic decision under
`results/release-supervisor-20261111-v17/recovery-15c792df333d7a08792b6fbb-1`.
This recovery does not claim completion of the release gate or owner trial.

## 2026-11-13 — concurrent reconnect prefix oracle recovery

The ninth v35 random session reported an unexpected 419-character editor value
while reconnecting concurrent writers. Authentication of 62,816 original CDP
frames proves the two complete native keyboard tokens. Two read-only observations
capture exactly blob(139,400), the remote prefix ` zq147`, then the complete local
token ` zq146x651279`. The captured old matcher rejects that version because it
permits a partial token only at the end. Native transactions later extend that
same remote prefix to its complete input. All 58 stopped files on both original
peers match the independently constructed final model. No resulting vault text
was adopted as expected. This establishes a harness model fault; the final
mandatory-input and independent corruption checks remain unchanged.

Before retirement, the complete failed phase, every existing physical phase
profile/vault/XDG/runtime, private bench keys, exact build, encrypted recordings,
full failed-unit process receipts and raw child manifest were privately preserved.
GitHub size/digest and 21,140 local file comparisons verify
`linux-soak-concurrent-editor-failure-20261113-v40.tar.gz`: 86,140,837 bytes,
SHA-256 `2f083b6fdfd7c91d806fd91fd783f91dac5d0b40087c15b0e6b774970204b3b8`.
All twelve frozen processes were killed without resuming any app or wrapper.
The persistent current-user sleep/idle/lid block inhibitor remains active.

The transient matcher now records explicitly concurrent tokens and permits each
proper prefix once before another concurrent token. Foreign bytes, duplicates,
interleaving and missing final mandatory tokens remain rejected. Thirteen oracle
unit tests and lint pass. The first focused workload completed cleanly but missed
the required sampled intermediate window; its strict coverage validator stays
failed. Its full private archive verifies at 12,628,556 bytes, SHA-256
`ea71c513adaa45eae674f39a17e1b5c0829b18bd23603a0c09e5dbdc6c622712`.
A recorded read-only observer adds no input, focus change or product mutation.

The fresh v41 focused proof passes on Obsidian 1.14.5 and 1.15.0: twenty groups,
seventy native actions, twelve actual prefix-before-complete-token observations,
zero violations, authenticated recordings and four exact stopped fifty-file
vaults. Both proofs also authenticate and reject the original observation with
its actual old matcher. GitHub digest/size and 8,355 local comparisons verify
`linux-concurrent-prefix-native-regression-20261113-v41.tar.gz`: 30,312,036 bytes,
SHA-256 `f24b0596e3b4706617d1ceae640f88eac2824e00df9c063e7a37f94baa45cb35`.
These diagnostics provide no release hours.

The v41 continuation retains seven unaffected completed stage specifications and
refreshes thirty-six affected/dependent specifications. Drawing and tab-close
also import the changed module and therefore receive fresh actual native runs.
The new admitted twenty-four-hour random clock comes before broader affected
checks, with zero failed-clock carry. Normal strict native and prefilter
checkpoint resolvers retain only matching passed evidence. All forty-three
mandatory stages and fifteen deferred essential obligations remain. The native
gate includes the new focused regression on both versions; qualification and
finalizer additionally recheck its current scoped source, recordings and stopped
models. The finalizer's incomplete-campaign negative control creates no owner
artifact. The exact active plan passes strict operational verification; the
actual supervisor admission functions accept the prepared decision. Only the
existing supervisor launches the replacement full phase after the atomic retry
decision under `results/release-supervisor-20261111-v17/recovery-aef902d571b72b0473bde57a-1`.
No release-gate completion or owner trial is claimed.

Final operational review replaces only the unstarted qualifier helper/wrapper
with v42 specifications. Its recheck authenticates the actual recorded prefix
windows and compares current stopped files read-only, preserving every native
capture byte, including the archived post-stop timestamp. Positive controls on
both focused captures verify twelve windows and unchanged complete evidence
trees. The v41 campaign, native proofs, admission and release-soak specification
remain unchanged; the actual supervisor accepts the final v42 plan receipt.

## 2026-11-13 — native drag destination acknowledgment recovery

The ninth v41 randomized session stopped on its group-196 drag from
`answer/loss's déjà-vu/environment benchmark.md` to `nd27 harbor`. Authentication
of 76,554 original CDP frames shows the source drag and the same destination
point reused for 210 ms through enter, hover and drop. The initiating trace
records native Obsidian moving the note into the preceding `essay` folder;
the peer separately records YAOS applying that remote move. All 62 files on
both frozen peers match independently modeled hashes after accounting for
that native move. No resulting content was adopted as expected. The original
capture lacks per-drag DOM receivers and does not establish the exact scheduling
of its row displacement; a successful retry is not used to explain it.

Before retirement, all existing physical phase profiles, vaults, XDG/runtime
state, bench keys, exact build, encrypted recordings, full failed-unit/process
receipts and raw child-failure manifest were preserved. GitHub digest/size and
25,086 local file comparisons verify
`linux-soak-drag-move-failure-20261113-v43.tar.gz`: 98,090,515 bytes, SHA-256
`bf1258db9b59d52c570ef3224dd5558248691a9e18ce396399aa2bc76d17acce`.
All twelve original processes were killed without resuming an app or wrapper.
The persistent current-user sleep/idle/lid block inhibitor remains active.

Three reduced layout/collapse diagnostics passed without reproducing the wrong
drop; their private physical archive is verified. A partial full-workload replay
was intentionally stopped, frozen, fully privately preserved and retired before
switching to a controlled native input experiment. Neither supplies release
credit or an explanation based on a passing retry.

The focused negative control sends a real wheel event during a drag. A measured
27-pixel viewport change makes the old cached point hit `essay`; authenticated
native events show the old driver dropping there and reproducing the same wrong
native destination. Its complete verified physical archive is
`linux-drag-wheel-negative-20261113-v47b.tar.gz`, 21,321,291 bytes, SHA-256
`94e6033ba35a874e277ac634444998445bd6fb6ca153bc17e9d6bec414cd9403`.
The earlier preservation snapshot omitted later append-only network tails and
is superseded. The second preservation quiesced the two isolated proxy writers,
verified every file before retiring apps, then restored the proxies.

The corrected driver reacquires destination geometry for each drag event,
requires the actual source row, checks the native hover and folder handler
before dropping, and confirms the actual drop receiver. The explicit wheel
input is replayable. Product code, final mandatory-input checks, independent
corruption checks and release-hour requirements are unchanged. An initial proof
fixture omitted an explicit open before its palette restore; the active-note
guard stopped it before sending restore input. Its failed raw capture and full
private archive remain failed. The fixture now opens the moved note natively
before the palette action; no guard was relaxed.

On source `f6eafae6`, Obsidian 1.14.5 and 1.15.0 each pass thirteen groups and
ninety native actions, including three actual stale destination points, three
acknowledged correct drops and peer edits. There are zero violations, complete
recordings and four exact stopped 62-file vaults. The strict validator also
authenticates the original and negative captures. GitHub digest/size and 5,612
local comparisons verify
`linux-drag-target-native-regression-20261113-v51.tar.gz`: 25,247,252 bytes,
SHA-256 `c0beeddcdaef1559326c4219240d59eabb0a50bb7e3fccfbd8ba45eda0f5f8dc`.
These diagnostics receive zero release hours.

The v51 continuation retains seven unaffected stage specifications and refreshes
thirty-six affected/dependent specifications. Its fresh admitted 24-hour clock
comes first, with zero failed-clock carry. All forty-three mandatory stages and
fifteen deferred essential obligations remain. The native gate includes the
new drag regression on both versions, and final qualification/finalizer guards
reauthenticate its current modules, recordings and stopped models read-only.
Normal strict checkpoint resolvers retain only matching valid passes. Strict
operational verification passes, and the finalizer rejects the incomplete
campaign without creating an owner artifact. Only the existing supervisor
launches the replacement phase after the evidenced atomic decision under
`results/release-supervisor-20261111-v17/recovery-69285fe8f46db17b31c94970-1`.
No release-gate completion or owner trial is claimed.

## 2026-11-13 — native pending-save/delete input model recovery

The v51 release soak stopped when `rollout/rd103 willow.md` reappeared after
native palette deletion. Authentication of 69,313 original CDP frames identifies
Obsidian's native save reading the exact independently modeled 13,259-character
text before trash was enqueued, followed by the host's native write. All three
original stopped vaults match the independently reconstructed model including
that native re-creation. The source of both pinned hosts confirms that a save
reads editor bytes before awaiting the adapter queue, then writes without a
post-await deleted check. This is a harness input-model omission, not a product
change. No resulting note bytes were adopted as expected.

The original complete failed phase, all thirty physical phase devices, keys,
exact build, recordings, full unit/process receipts and raw child manifest remain
in `linux-soak-delete-palette-failure-20261113-v52.tar.gz`: 100,033,296 bytes,
SHA-256 `14bdbb60be0751a8e1656de706d39a023e4fd417733bcf7c701130dd1b69130b`.
The fifth recovery turn reverified this and nineteen accumulated backup receipts
against local bytes and private GitHub asset digests. The original processes were
retired without resuming any app or wrapper. The persistent bench inhibitor is
active. Earlier unsuccessful diagnostics and their strict failed validators
remain failed; their verified private preservation receipts are retained.

The correction observes native save reads, trash/write invocation and completion
without issuing those operations. A re-creation is modeled only when native
origin, exact independent text hashes and ordered successful completions prove
it. Ordinary deletions still require absence. Foreign bytes, engine-origin
writes and incomplete operation receipts do not authorize a re-creation. Fifteen
focused oracle unit tests pass; touched modules pass Node syntax checks.

The v85 focused proof passes on Obsidian 1.14.5 and 1.15.0: each exercises three
actual native save-after-trash re-creations and three ordinary deletions, with
zero violations, authenticated complete recordings and three independently
checked stopped 47-file vaults. A Linux FIFO temporarily holds only the private
workspace configuration write while real keyboard input queues save and delete;
no application method, adapter promise, note bytes or product code is replaced.
The FIFO is removed and the actual emitted workspace configuration restored.
The old unconditional-delete model rejects all six stopped re-creations. These
controlled diagnostics receive no release-clock credit.

The v86 candidate retains seven unaffected stage specifications and refreshes
thirty-six affected or dependent stages. It keeps all forty-three stages and
all fifteen deferred essential obligations. The fresh recovery-admitted random
24-hour clock comes first, with no failed-clock carry; broader affected current
native, plugin, prefilter and matrix checks follow. The native gate includes
this fixture on both pinned hosts, and qualification/finalizer guards authenticate
its current modules, recordings and stopped models. Existing strict checkpoint
resolvers retain only matching valid cases. The existing supervisor alone
launches the replacement full phase after the evidenced atomic retry decision
under `results/release-supervisor-20261111-v17/recovery-040d96dd0649a9c5784a0ce8-5`.
This recovery does not claim a completed release gate or owner trial.
