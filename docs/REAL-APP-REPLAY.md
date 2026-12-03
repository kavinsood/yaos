# Recording and replay of real-app sessions

The plan has four parts: persist the resolved actions before dispatch; record
CDP dispatch and completion; record and control the proxy's injected timing;
then verify crash recovery and replay against a captured native failure.
These are harness changes. They do not change the plugin or the independent
file oracle. Earlier results retain their original harness provenance.

A seed does not reconstruct a live session by itself. Planning reads live
state, so the durable resolved action groups are the replay input. Electron,
TLS, the relay and public internet remain live systems. This harness records
what it sent and observed; it does not claim deterministic execution of those
systems.

## Captures

Every `exp-fileops.mjs` session, including the random release sessions, creates:

- `action-journal.ndjson`: synced, hash-chained plans, dispatch/completion,
  concurrent step membership, errors, session identity, input hashes and seeds.
- `recordings/`: encrypted complete CDP command/response/event journals,
  their private encryption key, per-device proxy journals, network control
  transitions and session configuration. Native Electron NetLogs cover the
  main-process `requestUrl` path, outside page CDP network events.
- The existing harness snapshot, replay, traces, screenshots, IndexedDB and
  independent model evidence. Journals survive even when normal teardown
  never writes the aggregate replay or result files.

A dispatch record is persisted before its operation is sent. A completion
record is separate: a crash between them is explicitly uncertain. Journals
validate sequence, hashes and monotonic timestamps. A partial last line can be
reported and excluded from recovery; corruption of a completed line is an
error. Recording failures stop dispatch; evidence is never silently dropped
to keep the run green. Syncing adds overhead and changes timing; native
validation must still demonstrate the risky window was exercised.

CDP frames are encrypted at rest because setup and read-only evaluations can
contain pairing credentials and keys. Keep the recording directory and its
key together in private evidence backups. Never commit recordings or keys,
print decrypted setup frames, or upload them publicly.

## Recover action input after a crash

```sh
node e2e/obsidian/replay-journal.mjs \
  --journal ~/yaos-bench/results/FAILED/action-journal.ndjson \
  --out ~/yaos-bench/results/RECOVERED
```

Read `recovery.json`, including uncertain actions and truncated-tail evidence.
The exported `replay.json` preserves the dispatched action order and concurrent
step groups. `--include-planned` also includes undispatched planned work and
is an explicit different workload. Replay starts from a fresh synthetic bench
and a fresh namespace, using the original vault seed, app, plugins and build:

```sh
node e2e/obsidian/exp-fileops.mjs \
  --label NEW-LABEL --out ~/yaos-bench/results/NEW-ATTEMPT \
  --build ~/yaos-bench/builds/EXACT-BUILD \
  --relay https://yaos-relay2-obsidian-bench.kavinsood.workers.dev \
  --asar 1.14.5 --port 9431 --devices 2 --seed ORIGINAL-SEED \
  --vault-seed ORIGINAL-VAULT-SEED --profile ORIGINAL-PROFILE \
  --replay ~/yaos-bench/results/RECOVERED/replay.json
```

This reruns the independent oracle. It does not resume side effects in the old
failed app. Preserve and verify the old physical profiles before retiring it,
as required by [the retry policy](REAL-APP-RETRY.md).

For checked input provenance, use `--replay-journal ORIGINAL/action-journal.ndjson`
instead of `--replay`. Supply the original `--seed`, `--vault-seed`, `--asar`,
`--devices`, `--profile`, `--extra-plugins ''` (or its original list), relay,
network plan and build explicitly. The runner rejects mismatched app/resources,
ASAR, product, plugin/theme code, enabled order, harness, generated notes and
pre-start settings before executing inputs. Runtime settings are hashed again;
new pairing grants and namespace state are deliberately fresh. A corrected-build
proof requires `--replay-variant`, permitting only the changed YAOS bundle and
manifest and labelling the run a new-product variant. It cannot be combined with
`--reuse`. Plain JSON replay remains explicitly action-input-only.

## Recover an interrupted switch diagnostic

`exp-switch.mjs` also writes `switch-journal.ndjson`. It persists each resolved
iteration before input and records evaluation boundaries, including the click
index and sample time. Set `YAOS_RECORD_DIR` explicitly to a fresh private
recordings directory before preparing the bench to retain encrypted CDP frames
and native network logs. On failure, partial actions, source context and both
vaults' independent filesystem evidence are written before freezing the apps;
no CDP artifact request is attempted after freezing.

```sh
node e2e/obsidian/replay-journal.mjs \
  --journal FAILED/switch-journal.ndjson --out NEW-switch-recovery
```

This produces `actions.json` and `recovery.json`. Read the incomplete iteration
indexes: the last planned click may not have been dispatched, or may already
have affected the old app. Preserve the failed pair and start a fresh synthetic
pair with the same fixture, app, plugins and build. Then use the existing
`exp-switch.mjs --replay NEW-switch-recovery/actions.json` option, supplying the
original `--orig`, `--hub`, `--start`, `--gap`, fresh `--device`/`--peer` and
fresh `--out` arguments. Switch recovery is explicitly **action-input-only**;
it does not perform the strict full-provenance checks of `--replay-journal` in
the file-operation runner. Its CDP context uses phase `switch`, so the focused
native-input playback tool does not silently substitute a partial input subset
for this scenario.

## Controlled network timing

Pass `--network-plan FILE` with a JSON policy, for example:

```json
{
  "schema": 1,
  "seed": 91,
  "delayMs": 15,
  "jitterMs": 5,
  "quantumBytes": 16384,
  "devices": {"b": {"delayMs": 40, "jitterMs": 10}}
}
```

Without a plan the proxy still records, with zero added delay. Each seeded
schedule is keyed by connection, direction and stream byte offset. Timing
units do not depend on how TCP splits a stream into chunks. The proxy records
receive times, durable forwarding intents, socket-enqueue timing brackets,
byte offsets, content hashes, planned/actual delays,
connections, cuts, restores and errors. Bounded forwarding waits for downstream
backpressure. A session's control configuration must be acknowledged before
Obsidian starts. New sessions cannot silently append to an old capture.

Compile a captured device schedule:

```sh
node e2e/obsidian/net-schedule.mjs compile \
  OLD/recordings/network-a.ndjson NEW-network-a.json
```

Or pass `--network-replay OLD/recordings` to a new action replay. This reuses
recorded injected delays. Connection order/target or stream schedule mismatches
fail closed and are recorded as divergence. Fresh TLS or application traffic
can differ; such a mismatch is not a successful deterministic replay. To
exercise the same seeded shaping policy on a different live connection
sequence, use the original `--network-plan` instead and label it a policy
replay. Neither mode reproduces uncontrolled upstream internet latency.

The proxy also observes file-based network cuts used by older scenarios. The
runner records the requested cut before changing it; the proxy separately
records when it observes and applies it. Crash captures may have an incomplete
network tail. Compilation labels that fact and never converts it into a
completed session. An unexpected proxy restart preserves a separate part
journal and is a recording discontinuity requiring inspection.

An accepted enqueue is not proof of peer receipt: `socket.write()` can accept
buffered bytes while applying backpressure. Intent and acceptance are separate,
linked records. A crash or recording failure between them leaves an explicitly
uncertain enqueue. The recorder stops further writes on a recording failure.

Main-process HTTP metadata uses Electron's explicitly awaited default-mode
NetLog API before vault provisioning or reconnection returns. An auxiliary CLI
bootstrap log is retained, but does not prove complete startup coverage on this
Electron build. The proxy records startup traffic while the native bridge is
initializing. App kills can leave partial native NetLog JSON; the quality report
states that separately from the durable proxy/CDP evidence. Native NetLog time
ticks and their clock constants are preserved without assuming they equal Node
timestamps. Default capture redacts sensitive headers, but all native logs still
belong in private evidence archives.

## CDP input playback

The CDP recorder retains the full private protocol sequence, including
responses, errors, timeouts, target attachments and reconnect identity. The
playback tool sends only native input/focus commands marked as action-phase
commands, in recorded monotonic order. Setup commands, arbitrary evaluations
and internal engine mutations are excluded. Use the action replay above for
complete scenarios with filesystem edits, network cuts, relaunches and oracle
checks. Native input playback is a focused diagnostic, not a release gate or
proof of data integrity on its own.

See `node e2e/obsidian/cdp-replay.mjs` for its required explicit target mapping.
It must target isolated synthetic bench devices. Captured target/session IDs
are not blindly reused in a new app. Missing dispatch acknowledgments remain
uncertain, and incomplete command records are reported before playback.

CDP records separate command intent, actual `ws.send()` timing brackets, and
receive-handler entry from later serialization/journal timestamps. Playback
orders devices by recorded dispatch time, while retaining original outcomes.

`node e2e/obsidian/check-recording.mjs --dir RESULT --require-finished --out REPORT`
authenticates the evidence, source/input provenance, private paths, encrypted
payloads, proxy configuration and enqueue links. It reports incomplete streams,
uncertain inputs, native log coverage and product failures separately. After
native shutdown, supervisors finalize proxy logs and run this check before
sealing checkpoints or backing up passing random sessions. A recorder failure
cannot be converted into a passed case. There is no blind setup retry.

## Verification

The permanent sibling-pane worker-quit case uses
`replays/worker-quit-siblings-atomic.json`: each fault suffix explicitly records
`input: "insertText"` and sends the same intended bytes through native CDP
`Input.insertText` in one command. This covers atomic text insertion; keyboard
sequence replay and IME composition events are separate coverage.
The original `worker-quit-siblings.json` keyboard fixture remains available.
Synchronous recording between six keydown/keyup commands can let the worker
acknowledge the suffix before its fault snapshot. The atomic fixture removes
those extra input round trips without changing the plugin, intended text,
20 ms prefix gap, independent oracle, six fault/quit cycles, or minimum-four
uncommitted-window requirement. Ordinary typing still uses keyboard events;
`insertText` is the only supported explicit `input` mode.
The sibling fixture also adds a native prefix inside each compound fault after
observer/oracle/worker discovery. Its original separate keyboard prefixes can
become durable during those round trips (80–205 ms in the failed gate capture).
The existing read-only predicate requires the added prefix to be acknowledged
with actual uncommitted recovery bytes before the atomic suffix. Every original
action, two native sibling splits, 20 ms gap, awaitBound, after-fault edit, six
fault/quit cycles and minimum-four validator remains. The suffix-only fixture
is retained as `worker-quit-siblings-atomic-suffix.json`. This changes native
input placement, without changing product state or worker commit timing.

The permanent durable `worker-recovery.json` fixture uses atomic native insertion
for each fault suffix. Authenticated recordings of the failed keyboard case
showed 21–33 ms between its first suffix key command and fault snapshot: two
suffixes were fully acknowledged and another partly acknowledged with new
uncommitted bytes. Atomic insertion preserves all intended bytes, the original
keyboard prefix, 250 ms prefix gap, six faults/replacements and minimum-four
`saved < durable replica < dirty editor` requirement. The original keyboard
fixture remains as `worker-recovery-keyboard.json`. No product code or validator
changes accompany this fixture correction.

The permanent `worker-quit-uncommitted.json` fixture inserts each fault suffix
atomically through native CDP. Authenticated recordings of the failed keyboard
case showed 23–53 ms from its first suffix key command to the snapshot; three
suffixes were already fully acknowledged. The correction preserves every byte,
keyboard prefix, 20 ms gap, `awaitBound`, after-fault edit, six faults/native quits,
independent oracle boundary and minimum-four uncommitted-window requirement.
The original workload remains in `worker-quit-uncommitted-keyboard.json`.
No product or validator code changes accompany this correction.

The permanent `worker-uncommitted.json` fixture uses atomic native insertion
for its original prefix and fault suffix, and adds an explicit native prefix
inside each compound fault action. All original step boundaries and independent
oracle checks remain. After worker discovery, that extra prefix is inserted
through CDP and observed read-only until the worker has acknowledged it while
main still holds actual uncommitted recovery bytes. The suffix follows without
focus/cursor repair, then the existing independent fault snapshot is captured.
This prevents intervening tracer/oracle round trips from consuming the intended
window. It does not pause commits, mutate the engine, or change product code.

The original keyboard workload remains in `worker-uncommitted-keyboard.json`.
The original texts and 20 ms gaps remain; six new ` uqNprefix` strings are
explicit replay inputs and enter the independent text model. The strict
validator still requires six real faults/replacements and at least four
snapshots with saved < replica < dirty editor, durable < replica and actual
recovery bytes. It additionally requires all six explicit native prefixes and
twelve continued-focus checks, one per prefix and suffix. Native failing-build
and corrected-build controls must pass these coverage conditions before gate
credit. Ordinary typing elsewhere still uses keyboard input.

Run the journal, CDP, proxy transport, schedule and integration tests with
Node 24 (`npm run test:obsidian-recording`). These are prefilters. Native validation then records a known failing
scenario, recovers its action script, proves that the old build still fails,
and replays on the corrected build with the independent file oracle and
post-shutdown model comparisons. Proof must include risky-window counts,
recording completeness, private archive verification and any schedule
mismatch. The release clock is never credited from recorder smoke tests.


Native validation on this bench passed on Obsidian 1.14.5 and 1.15.0:
60 infrastructure tests; 47 replayed native keyboard commands per version;
a 10-group seeded random session; strict replay of seven recovered actions;
and 12 full worker-fault/quit cycles, hitting 11 intended uncommitted windows.
Every passing native case retained the independent file oracle and stopped-vault
checks. The old build still reproduces the known hang. Full private captures,
keys, hashes and remaining release status are recorded in
[the Linux progress log](handoff/linux-progress.md). These proofs validate the
recorder and reproduction workflow; they do not add release-soak hours.


## Durable native quit checkpoint evidence

The native tracer writes `prepareQuit` requests and responses synchronously to
`trace-live-DEVICE.quit.ndjson`, with the same request ID and process session as
the live binding trace. Each append is fsynced before returning. Electron can
detach the DevTools target before Obsidian finishes its awaited quit tasks; the
CDP binding alone therefore cannot prove that the checkpoint did not execute.
The relaunch validator requires all six process sessions to contain a request
and its successful response in the durable journal, in addition to all existing
restart, startup typing, negative-control and independent oracle checks. Missing
or incomplete journals fail closed. The ordinary live trace remains evidence
of what CDP actually delivered. No product code or quit behavior is changed.

The worker-quit uncommitted fixture also supplies an explicit native prefix in
its compound fault action, after observer and worker-discovery work. Atomic
suffix insertion alone did not preserve the prefix's uncommitted window:
authenticated failed snapshots had pending suffixes but three prefixes were
already durable with zero recovery bytes. The existing read-only prefix check
requires acknowledged editor bytes and actual uncommitted recovery bytes before
continuing native input. All original keyboard prefixes, 20 ms gaps, awaitBound,
after-fault edits, six worker faults/native quits and minimum-four risky-window
checks remain. `worker-quit-uncommitted-atomic-suffix.json` retains the previous
atomic-suffix-only input; the original keyboard fixture remains available too.

## Durable worker-quit input coverage

The durable worker-quit fixture keeps its native keyboard prefix, 250 ms gap,
post-fault typing and six native quit/relaunch cycles. Its three-character fault
suffix uses native CDP `Input.insertText`, as the uncommitted fixture already does.
Separate character key events can let the worker acknowledge that suffix before
the read-only snapshot, missing the pending-input window. The strict validator
still requires at least four snapshots with pending input, different saved and
editor text on either side of a durable replica. Neither production state nor
editor contents are assigned through evaluation. The original keyboard fixture
and failed capture remain recoverable from their source commits and private
archives.

## Uncommitted worker fixture frame separation

The permanent `worker-uncommitted.json` fixture gives each preceding `zqNprefix`
input a 350 ms gap before worker discovery and the fresh compound `uqNprefix`.
The old 20 ms gaps could overlap outstanding native framing/commit work: the
v28 capture acknowledged the third prefix and saved its exact bytes without
observing the required uncommitted window. Waiting longer in that prefix guard
cannot recreate a window after durability. The old workload remains in
`worker-uncommitted-20ms-gap.json`.

This changes only those six preceding gaps, beyond the product's 300 ms open
frame maximum. Every input byte, action/oracle boundary, native fault, engine
replacement and continued-focus check remains. The read-only prefix guard still
requires actual recovery bytes for all six prefixes; the strict validator still
requires at least four uncommitted fault snapshots. Both pinned native apps
exercise all six risky snapshots with the separated fixture. No product,
validator or qualification threshold changes accompany this correction.

## Worker-quit prefix frame separation

The permanent `worker-quit-uncommitted.json` now gives each preceding keyboard
`zqNprefix` a 350 ms gap before worker discovery and the compound native
`uqNprefix`. The v31 capture placed the third compound prefix only 211.9 ms
after its preceding key, within the unchanged 300 ms open-frame maximum. Its
strict prerequisite never observed the required acknowledged, non-durable
window; no third suffix or worker fault was dispatched. Both authenticated
native editor values contained every expected input byte. The frozen initiating
vault also contained that complete text; the peer disk retained an earlier
exact input prefix while its editor held the complete text. This incomplete
attempt provides no passing integrity or clock credit.

The original workload is retained in `worker-quit-uncommitted-20ms-gap.json`.
Only the six preceding gaps change. All keyboard and atomic input bytes,
per-action oracle boundaries, six real faults, native quit/relaunch cycles,
continued-focus checks and strict minimum-four risky snapshots remain. Both
pinned apps exercise all six risky snapshots with the separated fixture,
zero violations, complete recordings and exact stopped vaults. Product code,
validators and release-hour requirements are unchanged.

## Inline-title notice obstruction

The title rename action waits until its native click point actually hits the
intended inline title. It then requires pointer-down, pointer-up and focus
acknowledgments on that note before sending any title text. A transient notice
can consume a click even though the title's geometry is correct. The bounded
focus acquisition records blocked points and actual pointer receipts; it never
assigns focus or editor text through evaluation.
Plain notice bodies are dismissed with native pointer input before acquiring
the title again. Notice buttons and links are excluded. Obsidian pauses a
notice's auto-hide timer while it is hovered, so waiting alone is insufficient.

`replays/title-focus-split-scroll.json` reproduces this context with reload,
split panes and native typing on both peers. Three native reloads recreate the
persistent basic-store notice. The real "Copy current file path from vault
folder" command also exercises ordinary native notifications. The strict
`check-title-focus.mjs` validator requires three observed notice obstructions,
three acknowledged native title renames, complete expected input, and matching
independent stopped vaults. Its negative control authenticates the original
failed session's click, failed focus polls and absence of rename input.

## Concurrent reconnect prefixes

Native reconnect can apply a remote keyboard token in several frames before a
complete token already typed on the receiving peer. The transient file-operation
model records explicitly concurrent tokens and permits each token's proper
prefix once in that ordering. It still rejects foreign bytes, duplicates,
interleaving within tokens and partial sequential input before later tokens.
The final oracle continues to require every complete mandatory concurrent token;
a partial transient version can never satisfy convergence or the stopped model.

`replays/concurrent-prefix-reconnect.json` exercises both reconnect directions.
`observe-concurrent-prefix.mjs` samples editor values read-only through recorded
CDP, without changing focus, input, product state or network timing. The strict
`check-concurrent-prefix.mjs` validator requires an actual observed partial
remote token before another complete token, authenticates the original native
false positive against its captured old matcher, and verifies both stopped
vaults. A clean workload without that observed window remains a failed coverage
proof and receives no release-clock credit.
