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
  transitions and session configuration.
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
its receive/forward times, byte offsets, content hashes, planned/actual delays,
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

## Verification

Run the journal, CDP, proxy transport, schedule and integration tests with
Node 24. These are prefilters. Native validation then records a known failing
scenario, recovers its action script, proves that the old build still fails,
and replays on the corrected build with the independent file oracle and
post-shutdown model comparisons. Proof must include risky-window counts,
recording completeness, private archive verification and any schedule
mismatch. The release clock is never credited from recorder smoke tests.
