# Owner STOP: manual failure review only

**Subsequent 2026-11-14 amendment:** only the finite suite is in scope. The
randomized soak is suspended indefinitely. The owner requested a single manual
Bash runner: archive a failed case, continue the next independent case without
retry/recovery, and exit 1 overall if any failed. See [the finite plan](FINITE-SUITE.md).
The historical wait-for-human rule below applies to investigating/fixing failed
cases, not to halting this newly requested finite runner's independent cases.

**2026-11-14:** the owner stopped all testing and revoked automatic recovery.
The supervisor and queue wrappers are removed; automatic services are stopped
and disabled. A failed test must preserve logs/raw evidence, exit nonzero and
wait for a human. Do not recreate or restart the old execution machinery.
No testing may resume without a new explicit owner instruction.

Everything below is historical context, not current execution authorization.

---

# Preserve, classify, selectively continue

Owner-approved strategy, 2026-11-08. This amends the scheduling rule in the
real-app charter; integrity requirements, the independent oracle and the
release gate remain unchanged. The agent owns classification and execution.
Do not ask the owner to debug, classify, or approve routine retries.

1. Preserve the failed attempt, replay, trace, screenshots, IndexedDB and
   physical profiles. Verify its private backup before resuming or retiring
   frozen apps. Never overwrite failed evidence or turn its status green.
2. Classify from evidence, never from an error-message pattern. An unknown
   native failure remains a possible integrity failure. Investigate it
   immediately; stop dependent tests and preserve the shared bench resources.
3. For a demonstrated harness fault, fix the narrow cause and rerun affected
   cases in fresh directories with fresh labels. Retain unaffected valid
   passes. A failed attempt is not eligible for retention.
4. Collect independent failures where subsequent checks remain meaningful.
   Independent prefilters run serially and collect all failures automatically.
   Their failure does not make another prefilter's result invalid. Dependants
   remain blocked. A native failure stops automatic experiments until the
   agent classifies it and safely releases its preserved resources; then run
   independent cases rather than waiting for an unrelated correction.
5. A production change invalidates passes for the previous product. A harness
   change invalidates cases using that changed code/input, not unrelated
   engine simulations. A real integrity failure resets release-soak credit;
   retained regression results never substitute for 24 actual qualifying hours.

Keep `failure-classification.json` beside the failed attempt with the category
(`unknown`, `integrity`, `harness`, or `independent`), reason, supporting evidence
and verified backup reference, affected/dependent check IDs, candidate SHA,
and correction commit when applicable. This is an agent decision record, not
an owner approval request. Reclassifications get a new dated record. Never
auto-label a failure harmless because a retry passed.

## Owner-approved soak-first sequencing, 2026-11-12

The owner approved running the randomized 24-hour soak before the broad switch,
editing and file-operation matrices. Essential integrity regressions, pinned
plugin/recovery checks, current prefilters and awake-clock proof still precede
admission. The admission receipt hashes their actual passing evidence and the
exact product/build/harness; it does not claim the complete suite is green.

`soak.mjs --admission FILE` records immutable `admission.json` and marks full
qualification pending. It uses the same 24 actual random-hour minimum, 28
configurations, operation/risk coverage, independent stopped-vault oracle,
recording checks, private backups and failure behavior as suite-first runs.
Validation runs remain ineligible. A passing early soak alone authorizes no
owner trial or release. After the broad matrices pass, full qualification and
final handover must independently verify all suite checks and the completed
soak on the same unchanged exact build and harness. An integrity failure or
product change invalidates the affected clock; old evidence stays intact.

## Focused harness recovery before broad revalidation, 2026-11-13

The owner authorized more aggressive scheduling after the execution audit. A
proven harness fault no longer requires repeating the entire affected native
qualification sequence before restarting randomized testing. Preserve and verify
the full failed state first, establish the cause, fix it, and prove the focused
correction in real Obsidian on both pinned versions. If the exact product is
unchanged, `soak-first-recovery` admission can then restart the actual 24-hour
clock before broader affected checks. Unknown and integrity failures cannot use
this lane. Product changes still invalidate previous-product credit.

Recovery admission must hash an original same-product standard admission as a
historical baseline, the harness classification, verified physical backup and
focused native proof. The focused proof authenticates its actual scoped module
closure, both app versions, recordings and independent stopped models against
current inputs. All fifteen essential-check obligations are explicitly pending
final qualification; historical passes are not relabelled as current passes.
Matching valid checkpoints can satisfy those obligations after verification;
changed or missing cases must execute before full qualification and handover.
The completion certificate, full-suite qualifier and finalizer must enforce that
none of those obligations disappeared from the reordered plan.

Every restarted clock receives a fresh immutable admission and zero initial
credit. All random-hour, configuration, operation/risk, recording, model and
backup requirements remain. Failed-clock time is not accumulated. Do not turn
this scheduling change into another dependency-tracking refactor mid-run.

After a qualifying clock has passed, retain its immutable admission, raw summary
and original release-stage specification through downstream operational repairs
when the exact product and harness remain unchanged. The controller snapshots
the completed clock and rejects replacing that stage just because campaign or
archive metadata changed. Failed/partial/validation clocks receive no such
protection. Integrity failures and actual changed inputs still invalidate credit.


## Recovery plan review before retry

Before handing a replacement plan back to the supervisor, validate the generated
commands without launching another native experiment. Run shell/Python syntax
checks; resolve every output and resume-source path and assert they differ;
check every predecessor wait against an existing passed status or an earlier
stage's exact planned output. Verify backend-specific prerequisites execute only
in their corresponding backend branches. Use explicit path substitutions;
cascading global replacements have already caused two self-resume failures.
Record this review beside the classification so controller admission is based
on the generated commands, not the intent of their generator.

When a timing prerequisite fails, inspect sibling fixtures for the same measured
cause before dispatching another full phase. Change and revalidate only affected
fixtures. For each invalidated completed case, identify its changed executable
module/resource or product input. Broad shared imports can legitimately force
many cases to rerun; do not bypass their hashes, but do not invalidate independent
cases merely because a campaign filename or unrelated harness file changed.
Do not pause progressing tests to undertake a dependency-system refactor.

## Permanent native regression checkpoints

`e2e/obsidian/fast-regressions.mjs` writes a `passed-checkpoint.json` only after
the case, its strict validator, and native shutdown succeed. The checkpoint
hashes the build and manifest, pinned app binary/resources, case configuration,
negative controls, relevant modules/resources, raw evidence, and physical
stopped profiles/vaults. Code or inputs changing during a case prevent sealing.
Computed runtime inputs must be listed explicitly when adding a case.

After classifying and fixing a failure, run the normal permanent-gate command
with all its existing build/relay/control options, plus:

```sh
--out "$NEW_ATTEMPT" --label "$NEW_LABEL" --resume-from "$PREVIOUS_ATTEMPT"
```

`PREVIOUS_ATTEMPT` is the prior `fast-regressions` directory. Use a fresh output
directory and label. Unchanged passed cases are copied with provenance after
their inputs, evidence and physical roots are rehashed. Missing checkpoints,
failures, changed inputs, altered evidence or profiles, and live profiles
force a fresh run. The original attempt stays intact. Old captures without
checkpoints are not automatically certified retroactively. All 36 required
cases and the existing qualification checks still have to pass.
The locked dependency environment is a campaign prerequisite: compare the
current dependency lock with the capture's `harness-snapshot.json` Git commit
before native resume. If dependencies changed, run fresh native cases instead
of reusing their checkpoints. Keep dependencies pinned during a campaign.

## Independent prefilter checkpoints

```sh
node e2e/obsidian/prefilters.mjs --out "$NEW_ATTEMPT" \
  --resume-from "$PREVIOUS_ATTEMPT"
```

This runs the eight required prefilters serially, using full seed counts and
one test/simulation worker. It retains matching passed checks and collects
independent failures instead of exiting at the first one. Its summary remains
red if anything failed or was blocked. Scoped runs support `--tasks` with a
comma-separated list; their summaries explicitly say `fullGate: false` and
cannot supply the eight required statuses for qualification. Before repeating
expensive tests, inspect whether their actual source/dependency inputs changed.

Full existing campaign phases also remain referenced by the campaign manifest.
A new attempt replaces only the affected phase reference, with its own backup
and provenance. Keep completed phases, per-case archives and proof hashes;
never reset the entire campaign merely to obtain a clean-looking run.


## 2026-11-11 resumption instruction

After the fresh and warmed timeout diagnostics completed without a reproduced
failure, the owner explicitly directed: "resume the fucking release run! if the
run breaks, do what we had said - dont sit idle!!" Resume qualification on the
unchanged candidate and chain it into the qualifying random release clock.
Keep the historical failure and its unknown classification intact; it no longer
holds this explicitly authorized resumption. This does not classify the old
stall as harmless or credit failed runs. New unclassified integrity failures
still stop dependent inputs while the recovery worker preserves and investigates
them. Fix harness faults and rerun affected fresh cases, retain valid passes,
and continue meaningful independent checks. A stopped queue must activate
recovery work rather than wait for another owner status request.
