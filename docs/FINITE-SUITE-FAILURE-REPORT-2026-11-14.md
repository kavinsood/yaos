# Audit of the 88 finite-suite failures

**Follow-up:** the fixes and focused native rechecks are complete. All 88
original failed case IDs now pass; see
[the final results](FINITE-SUITE-RESULT-2026-11-15.md). The audit below preserves
what was known before implementation.

Run: `finite-20261113-191452-manual2`. Product: `rename-binding-v18`, main bundle
SHA256 `4fedc221097155d4eae278bfcc2880fbec1982050d20e574ece45d40318ba0cc`.
Harness at launch: `ed60913a909a13fc43adeb62edade2a7261c72df`.
Pinned Obsidian versions: 1.14.5 and 1.15.0.

This is a read-only investigation by the primary agent and three subagents.
No application was launched, no scenario rerun, and no product or harness code
changed during the audit. The proposed fixes below have not been implemented.

## Findings

**The 88 failures do not establish 88 product bugs.** They collapse into seven
failure groups, with a separate connection-ownership defect that prolonged three
of them. No new YAOS content-integrity failure is established by the available
evidence. That is not a release pass: 63 failed cases never entered their intended
scenario, and the other 25 stopped partway through it.

| Primary failure | Cases | What the evidence establishes |
| --- | ---: | --- |
| Pairing transport: per-device Unix socket pathname too long | 53 | Confirmed native bind failure; pairing handoff never arrives |
| Reload erases renderer-owned pointer receipt | 17 | Confirmed actual reload followed by a false click-miss report |
| Minimal focus mode hides tabs before the helper's hover | 6 | Strong agreement between source, pinned CSS, screenshots and failing targets |
| Inline-title geometry rejection | 2 | Exact failed action known; obstructing/clipping element not recorded |
| Initial Trust-button geometry rejection | 1 | Setup fails before dispatch; exact obstruction not recorded |
| Settings remains after one Escape | 3 | Setup failure confirmed; which modal/scope consumed Escape is unknown |
| Encrypted KWallet prerequisite unavailable | 6 | The app/test never starts; underlying false-versus-query-error was not logged |
| **Total** | **88** | **Every failed row has one primary classification** |

The earlier status grouping understated pairing failures: 13 child-log errors
were hidden by generic plugin, binary-recovery and offline-history wrappers.
Their true cause raises the pairing count from 40 to 53. No cases remain
unclassified by failure stage, but some underlying UI/preflight mechanisms remain
unresolved as explicitly identified above.

The [machine-readable audit](finite-suite-audit-2026-11-14.json) contains all 88
case IDs, exact evidence paths, confidence, partial progress, timing, archive
hashes and stopped-vault checks. The appendix below provides a compact case index.

## Run outcome and useful coverage

The run lasted **14h 01m 24s**, from 00:44:52 to 14:46:16 IST on 2026-11-14.
All 514 selected steps completed: **426 passed, 88 failed**. There were no
recorded process-cleanup or archive failures.

| Family | Passed | Failed |
| --- | ---: | ---: |
| Regressions, including the two standalone large-note rename proofs | 2 | 38 |
| Note switching | 264 | 0 |
| Editing | 96 | 0 |
| File operations | 48 | 12 |
| Plugin compatibility | 2 | 10 |
| Lifecycle, drawing, recovery and history | 4 | 20 |
| Tab closing | 2 | 2 |
| Key survival | 6 | 6 |
| Three-device offline synchronization | 2 | 0 |
| **Total** | **426** | **88** |

All 38 entries from the permanent regression runner were blocked before their
intended scenarios: 37 by pairing and one by the Trust-button error. The two
standalone large-note rename/rebinding proofs passed. All-extra-plugin
compatibility passed on both versions; the ten individual-plugin attempts did
not complete setup. This pattern is explained by physical label/path lengths,
not evidence that individual plugins fail while their combination works.

The 426 passes remain useful evidence for the exact inputs and environments they
exercised. They do not substitute for the blocked crash, drawing, history,
encrypted-storage or reload assertions. The randomized soak remains suspended.

## 1. Pairing: the transport address exceeded the platform's path budget

**53 primary failures; confirmed cause.** Their intended scenarios did not run.
The split is 37 regression entries, nine individual-plugin entries and seven
lifecycle entries.

The generated labels now contain permitted characters, but that did not make
them valid transport addresses. [bench.mjs](../e2e/obsidian/bench.mjs), line 42,
sets each device's runtime directory to `ROOT/run/<entire device label>`.
Nested regression/plugin runners append another version/scenario suffix.
Both shipped Obsidian ASARs derive `.obsidian-cli.sock` from that directory.

All 53 failures have **109–149-byte socket pathnames**, with native profile logs
reporting `CLI server error: Error: listen EINVAL`. The app can still open its UI,
load plugins and create the first device's relay vault after its CLI listener
fails. Successful boot therefore did not establish pairing-transport readiness.

`pair()` launches a second Obsidian process to hand a setup link to device B.
The pinned app's secondary-instance code connects to the CLI socket. With no
listener, that handoff fails and the expected Device name modal never appears.
`openLink()`, bench lines 467–471, discards stderr and the child's exit status;
the harness consequently reports a generic 15-second missing-modal error instead
of the earlier, actionable transport failure.

The correlation is unusually strong:

- All 53 failed peer-B native logs contain zero `Received command line` records.
- All 424 passing cases with a peer-B log contain exactly one such handoff.
- No passing case has this native CLI bind error.
- The 43 available action journals among these 53 show setup failure and zero
  `action.begin` records. The remaining ten flows also stop before their scenario.

Linux's installed header defines `sun_path[108]`. The longest successful
observed pathname was 108 bytes; do not assert that 107 is the measured threshold
on this installation. A conservative explicit budget of **100 bytes or less**
avoids depending on boundary behavior.

There are **56 cases with native CLI EINVAL in total**. Three fail earlier for
other reasons: the 1.14.5 drawing-conversion regression, individual Excalidraw
compatibility, and concurrent ordinary drawing. Those retain their primary
classifications and have an additional socket blocker; they are not double-counted.

**Proposed correction:** centralize a short per-device runtime path such as
`ROOT/run/d/<stable 24-hex identity hash>`, shared by launch, relaunch and pairing.
Assert the byte length of the complete socket pathname before spawning. Keep
different peers isolated; keep descriptive names in metadata rather than socket
addresses. Also bound physical device IDs so nested runners do not keep
duplicating their caller's version/scenario suffix.

Observe secondary-launch errors and nonzero exit status, retain private stderr,
and report the original cause. Never write setup-link credentials into public
diagnostics. Exit zero alone must not replace the actual modal, correct-peer,
synced-state and filesystem checks. Verify CLI listener readiness once before
handoff; this is a prerequisite check, not a retry.

Representative evidence: the first drawing peer's native profile log at
`~/yaos-bench/profiles/finite-20261113-191452-manual2-regression-1145-drawing-1145-drawing-b.log`
and its `1.14.5-drawing/result.json`. The latter records zero drawing edits,
zero scene checks and the pairing error.

## 2. Reload: the click succeeds and destroys its own evidence

**17 failures; confirmed false click-miss diagnosis.** Six are disruptive
file-operation sessions, and eleven are dedicated dirty-reload sessions.

[ui.mjs](../e2e/obsidian/ui.mjs), lines 42–64, stores pointer events in a renderer
`window.__yaosPointerN` property, sends mouse release, then reads that property.
The command being clicked is Reload app without saving. A successful command
necessarily replaces that JavaScript world.

Every one of the 17 authenticated recordings shows native press/release, a new
Document request, cleared and recreated execution contexts, and then an
`undefined` receipt response. For `fileops-1.14.5-disrupt-s1`, the saved recording
sequence is: press 268, release 271, receipt request 281, Document request 288,
contexts cleared 292/294, new context 295, receipt response 297. This demonstrates
an actual reload, rather than merely inferring one from a missing receipt.

The helper throws before `reconnectReady()` and the post-reload integrity checks.
All eleven affected lifecycle cases complete their first action group and abort
during the second. The twelfth dedicated reload case,
`lifecycle-1.15.0-reload-d2-s2`, passed.

**Proposed correction:** retain pointer acknowledgement outside the renderer's
lifetime. Use a `Runtime.addBinding` observation bridge to send a minimal
case/action-tagged receiver receipt to Node during the actual capture event, and
persist it in the existing host journal. For explicitly declared navigation
actions, require both the correct durable receiver evidence and the expected
Document/context transition; then reconnect and run the unchanged file/editor
oracle. Keep ordinary click receiver requirements intact.

Do not broadly accept `undefined`, suppress the exception, or resend the click.
A wrong-target event, unrelated reload, or reload without the action's matching
receipt must still fail. Validate both versions and two-/three-device dirty
reloads, including a negative control where the command does not activate.

## 3. Hidden tabs: the driver requires visibility before performing reveal

**Six failures; strong source/CSS/screenshot evidence.** Four involve focusing
preview/empty root panes, and two involve clicking a tab's X button.

The fixture enables Minimal Settings `focusMode: true`. The exact pinned theme
collapses `.workspace-tab-header-container` to height zero, hides its inner
controls, and reveals them on hover. Saved screenshots show the strip absent.
The fixture's Obsidian Hider `hideTabs` setting is false; it is not the explanation.

The new click helper performs its first geometry/hit check at ui line 38 before
its first hover at line 39. A hidden control cannot pass the precondition needed
to perform the action that makes it visible. `scrollIntoViewIfNeeded` does not
perform hover. The two animation frames after hover also do not establish that
the theme's delayed transition completed.

The affected file-operation paths are `mixed-s1` at group 28 (`back`) and
`mixed-s2` at group 12 (`nexttab`) on both versions.
[fileops-actions.mjs](../e2e/obsidian/fileops-actions.mjs), line 417, tries to focus
non-source panes through their hidden tab-title node. Both YAOS tab-close runs
complete six Mod+W attempts, then fail before their first X click; their later
palette-close attempts are never exercised.

**Proposed correction:** add an explicit reveal interaction with the actual
DOM-owned hover region, using its measured box/quad or computed pseudo-element
region. Poll passively until the intended control has stable, visible geometry
and passes the exact hit test, then send one click. A proven native keyboard
focus command is an alternative only if it selects the intended preview/empty
pane without changing the scenario.

Do not use arbitrary viewport-center clicks, CSS overrides, or disabling focus
mode. Preserve the owner's plugin/theme configuration.

The tab baseline also needs clearer experimental design. The current vanilla
fixture removes both community plugins and Minimal, so its passing tab strip is
not a controlled comparison of YAOS alone. Keep the vanilla reference, and add a
theme/plugin-matched reference with YAOS absent. Treat those as distinct controls.

## 4. Inline title and Trust button: three precise failures, incomplete diagnostics

**Two inline-title failures:** `fileops-1.14.5-rename-s2` and its 1.15.0 counterpart
stop after 15 completed groups. Authenticated CDP identifies the intended
editable `.inline-title` and a rejection at its first measurement. The failing
rename click was never sent. Screenshots show split panes and the large note's
title, but were captured later. The failed rectangle, clipping ancestors and
actual hit element were not recorded. A hidden duplicate, clipped midpoint,
animation or overlay cannot be distinguished reliably from these artifacts.

**One Trust-button failure:** `regression-1.14.5-drawing-conversion` stops in its
first `up()`, before creating the relay vault or second device. Its first
Trust-button measurement is rejected. This early boundary has neither a startup
screenshot nor a CDP command recording, so its precise obstruction is unresolved.

**Proposed correction:** first make failures diagnostic: record retained node
identity, computed display/visibility/pointer-events, rectangle, viewport and
ancestor clip rectangles, plus the actual hit element's class/role. Exclude note
contents and secrets. Select a uniquely visible editable title or active-dialog
Trust button, scroll the correct container, and observe readiness before the
single action. For clipping, use a point inside the visible DOM quad rather than
the full element's midpoint. Unknown overlays remain failures with evidence.

Do not claim a particular notice caused these errors or add arbitrary notice
dismissal. The evidence does not support that precision. Validate the preserved
rename inputs on both versions and the original Trust setup, with negative
covered-target checks that must remain failures.

## 5. Settings: Escape was sent, but its effective owner was not observed

**Three first-launch setup failures**, all on 1.14.5:
individual Excalidraw compatibility, standalone drawing, and concurrent ordinary
drawing. None reaches its intended functional scenario.

The strongest saved CDP sequence proves a successful Trust action, Settings
present, one Escape down/up, and 30 subsequent observations that Settings remains
present until the three-second deadline. It does not record the topmost modal or
keyboard scope when Escape was delivered. Excalidraw Welcome interception and a
not-yet-ready Settings keyboard scope are plausible explanations, not established
facts. The source attempts to dismiss Excalidraw Welcome only after the Settings
closure logic. The two standalone drawing failures lack this early CDP/screenshot
evidence entirely.

**Proposed correction:** inventory the topmost visible modal before acting. For
each explicitly recognized setup modal, target its actual native DOM Close
control once and await disappearance before handling the next. An unknown modal
must fail with a screenshot and structural diagnostics. Start capture before
the first `up()`, rather than after scenario bootstrap. Do not repeat Escape or
introduce an arbitrary longer sleep.

## 6. KWallet: six blocked prerequisites, not six key-loss experiments

All six encrypted-backend cases return with `Isolated KWallet setup unavailable`
before invoking Obsidian. There are no device launches or durable-prefix/kill/
recovery measurements for them. The six basic-backend cases passed, but they
cannot substitute for encrypted-storage coverage.

The runner copies a synthetic encrypted wallet's files into fresh private XDG
directories, starts a fresh daemon, and caches a readiness flag at startup. It
does not unlock that wallet. A copied disk image does not carry the old daemon's
unlocked in-memory state. The flag remained zero for the entire run.

The exact reason cannot be recovered: query stdout/stderr/exit codes were
discarded and `wallet.log` is empty. A locked fixture is likely; a D-Bus query
failure is also possible. Startup logs additionally prove a race between the
explicit daemon launch and the readiness query activating a second daemon. They
do not prove that race caused the final flag value.

**Proposed correction:** choose one daemon startup path. When starting explicitly,
use a nonactivating bus-name check while waiting. Persist a private preflight
receipt with service PIDs, isolated XDG paths, boolean results and query exits;
exclude passwords and keys. Require a verified unlocked synthetic encrypted
wallet before this segment, using a supported unlock interface or an explicit
owner action if necessary. Recheck the exact daemon/backend before each case.

Never use the owner's wallet/bus, downgrade to basic storage, or blind-click a
native password prompt. Rerun the six encrypted cases only after the prerequisite
passes; retain the existing isolation and encryption/backend assertions.

## 7. Cross-cutting ownership defect: 1h 54m 52s after known failures

This issue overlaps existing groups and is not another three failed cases.

| Case | Failed result already written after | Further wait before step exit |
| --- | ---: | ---: |
| 1.14.5 drawing-conversion regression | 1.98s | 24m 59.71s |
| 1.14.5 standalone drawing | 4.82s | 44m 56.25s |
| 1.14.5 concurrent ordinary drawing | 4.87s | 44m 56.21s |
| **Total known-failure wait** | | **1h 54m 52.17s** |

This is about 14% of the entire run. Overall failed-step wall time was 2h 52m 18s;
the three waits account for roughly two-thirds of it. Timing attributed to a
step includes cleanup/archive work until the next step's start.

The source has a clear resource-ownership hole: `bench.up()` opens CDP at line 227
and closes it only on the successful path at line 288. Trust/Settings exceptions
bypass that close. The drawing experiment catches the exception and sets
`process.exitCode`, but its own device collection is still empty, so its finalizer
cannot close the connection acquired inside `up()`. An open WebSocket can keep
Node alive until the existing 25-/45-minute deadline.

The source and timestamps strongly support this explanation. An active-handle
dump was not recorded, so the audit does not claim an experimentally reproduced
last-handle diagnosis. This is distinct from orphaned-app accumulation: final
process cleanup succeeded after the deadline.

**Proposed correction:** give each acquired CDP connection a `try/finally` owner,
including setup failure paths. Persist failure evidence, finalize recordings,
close transports/journals and rethrow the original error. Keep the existing hard
deadline as a last bound. No supervisor, periodic killer, retry or recovery state
machine is needed. Validate an intentional setup failure exits promptly after
durable evidence, without waiting for the deadline.

## Integrity and evidence checks

The audit did more than match error strings:

- Inspected final results and nested child errors; authenticated the relevant
  saved CDP recordings; compared native logs and shipped app code; checked pinned
  theme/plugin configuration and saved screenshots.
- Found 25 failed cases with saved independent models, covering 56 physical
  device vaults. **22 devices match exact settled models.** Another **34 devices
  across 14 cases** have explicitly unsettled `par`/`may` input. Their current
  files still conform to the saved model's mandatory-token/base-hash/optional-
  prefix constraints, with no extra or missing notes. All 56 conform; none shows
  a byte mismatch outside those constraints.
- The 23 failed file-operation/reload results report only `harness-error`, not an
  independent integrity violation. Their recorded disk-diff arrays are empty.
  The two `binary-recovery` labels are generic wrapper catches: all overwrite,
  preimage, kill and recovery counters are zero because pairing never finished.
- Found all 88 log archives and 82 device archives. The six wallet-precondition
  failures have no devices to archive. Verified all **170 gzip streams** and
  computed their SHA256 hashes (906,494,138 bytes compressed). This verifies
  stream integrity and identity, not a complete extracted-file restore test.

**Limit:** an unsettled model is not a completed convergence/durability proof.
Setup failures do not establish safety simply because their violation arrays
are empty. No new product data-loss bug is demonstrated, but the blocked checks
remain unproven and may expose product problems after the driver is corrected.

## Proposed implementation and validation order

1. Fix connection ownership so an already-failed case exits promptly with evidence.
2. Centralize compact runtime paths and physical IDs; validate the complete byte
   budget for every expanded device name before launching. Observe handoff errors.
3. Move navigation-sensitive pointer receipts to the existing Node journal and
   require actual reload/readiness evidence.
4. Add semantic hover/reveal for hidden controls. Improve clipping/hit diagnostics
   and resolve the three currently unknown geometry mechanisms without guessing.
5. Make first-launch modal handling explicit and capture it from startup.
6. Establish and record the synthetic encrypted-wallet prerequisite using one
   daemon startup path.
7. Improve result reporting to preserve child causes and stages. Setup blocked,
   driver error, timeout and independent oracle violation all remain failures;
   they must not be mislabeled as product corruption or converted into passes.

Retain the 426 completed passes and all original failures. Review which shared
helpers changed, then run only affected cases and necessary new controls. A small
static case-list option for this same Bash script can select the 88 failed IDs
once each in a single sequential run; it needs no resume state or automatic retry.
Order short pairing/reload/modal representative cases first within an explicitly
authorized run, before expensive cases depending on those prerequisites.

Add focused checks for maximum socket-path length, unique per-device transport,
renderer-context destruction during pointer acknowledgement, theme hover reveal,
and prompt failure after setup exceptions. Those checks are prefilters; real
Obsidian on both pinned versions remains the acceptance evidence. Preserve all
filesystem, identity, conflict-copy, input-survival and encryption assertions.

No full 514-case restart or product-engine patch is justified solely by this
audit. If later evidence identifies an integrity failure, preserve it and stop
dependent testing for investigation. There is no authorization here for an
automatic rerun, soak, supervisor, or silent failure repair.

## Exact failed-case index

Cause labels below correspond to the groups above. Durations come from consecutive
launcher timestamps, including cleanup and archive work. Complete individual
evidence paths and hashes are in the JSON companion.

| Failed case | Cause | Seconds including cleanup/archive | Stage |
| --- | --- | ---: | --- |
| regression-1.14.5-drawing | pairing-socket | 32 | blocked before scenario |
| regression-1.14.5-drawing-conversion | trust-button | 1502 | blocked before scenario |
| regression-1.14.5-dirty-reload | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-first-save | pairing-socket | 29 | blocked before scenario |
| regression-1.14.5-save-read | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-explorer-panel | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-root-command | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-editor-focus | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-external-merge | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-folder-watchers | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-first-session | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-plugin | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-external | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-quit | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-worker | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-uncommitted | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-worker-quit-durable | pairing-socket | 31 | blocked before scenario |
| regression-1.14.5-worker-quit-uncommitted | pairing-socket | 30 | blocked before scenario |
| regression-1.14.5-worker-quit-siblings | pairing-socket | 31 | blocked before scenario |
| fileops-1.14.5-mixed-s1 | hidden-tabs | 162 | scenario partly exercised |
| fileops-1.14.5-mixed-s2 | hidden-tabs | 99 | scenario partly exercised |
| fileops-1.14.5-rename-s2 | inline-title | 158 | scenario partly exercised |
| fileops-1.14.5-disrupt-s1 | reload-receipt | 31 | scenario partly exercised |
| fileops-1.14.5-disrupt-s2 | reload-receipt | 106 | scenario partly exercised |
| fileops-1.14.5-disrupt-s3 | reload-receipt | 32 | scenario partly exercised |
| plugin-1.14.5-templater-obsidian | pairing-socket | 31 | blocked before scenario |
| plugin-1.14.5-dataview | pairing-socket | 31 | blocked before scenario |
| plugin-1.14.5-obsidian-excalidraw-plugin | settings-close | 6 | blocked before scenario |
| plugin-1.14.5-obsidian-linter | pairing-socket | 30 | blocked before scenario |
| plugin-1.14.5-omnisearch | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.14.5-exp-plugin-workflows | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.14.5-exp-excalidraw | settings-close | 2701 | blocked before scenario |
| lifecycle-1.14.5-exp-binary-undo | pairing-socket | 30 | blocked before scenario |
| lifecycle-1.14.5-exp-offline-history | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.14.5-concurrent-ordinary-drawing | settings-close | 2701 | blocked before scenario |
| lifecycle-1.14.5-reload-d2-s1 | reload-receipt | 40 | scenario partly exercised |
| lifecycle-1.14.5-reload-d2-s2 | reload-receipt | 38 | scenario partly exercised |
| lifecycle-1.14.5-reload-d2-s3 | reload-receipt | 38 | scenario partly exercised |
| lifecycle-1.14.5-reload-d3-s1 | reload-receipt | 51 | scenario partly exercised |
| lifecycle-1.14.5-reload-d3-s2 | reload-receipt | 54 | scenario partly exercised |
| lifecycle-1.14.5-reload-d3-s3 | reload-receipt | 52 | scenario partly exercised |
| tabs-1.14.5-yaos | hidden-tabs | 43 | scenario partly exercised |
| keys-1.14.5-kwallet6-s1 | wallet-prerequisite | 0 | blocked before scenario |
| keys-1.14.5-kwallet6-s2 | wallet-prerequisite | 1 | blocked before scenario |
| keys-1.14.5-kwallet6-s3 | wallet-prerequisite | 0 | blocked before scenario |
| regression-1.15.0-drawing | pairing-socket | 32 | blocked before scenario |
| regression-1.15.0-drawing-conversion | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-dirty-reload | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-first-save | pairing-socket | 29 | blocked before scenario |
| regression-1.15.0-save-read | pairing-socket | 30 | blocked before scenario |
| regression-1.15.0-explorer-panel | pairing-socket | 30 | blocked before scenario |
| regression-1.15.0-root-command | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-editor-focus | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-external-merge | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-folder-watchers | pairing-socket | 30 | blocked before scenario |
| regression-1.15.0-first-session | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-plugin | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-external | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-quit | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-worker | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-uncommitted | pairing-socket | 30 | blocked before scenario |
| regression-1.15.0-worker-quit-durable | pairing-socket | 31 | blocked before scenario |
| regression-1.15.0-worker-quit-uncommitted | pairing-socket | 30 | blocked before scenario |
| regression-1.15.0-worker-quit-siblings | pairing-socket | 31 | blocked before scenario |
| fileops-1.15.0-mixed-s1 | hidden-tabs | 162 | scenario partly exercised |
| fileops-1.15.0-mixed-s2 | hidden-tabs | 98 | scenario partly exercised |
| fileops-1.15.0-rename-s2 | inline-title | 161 | scenario partly exercised |
| fileops-1.15.0-disrupt-s1 | reload-receipt | 32 | scenario partly exercised |
| fileops-1.15.0-disrupt-s2 | reload-receipt | 124 | scenario partly exercised |
| fileops-1.15.0-disrupt-s3 | reload-receipt | 43 | scenario partly exercised |
| plugin-1.15.0-templater-obsidian | pairing-socket | 30 | blocked before scenario |
| plugin-1.15.0-dataview | pairing-socket | 31 | blocked before scenario |
| plugin-1.15.0-obsidian-excalidraw-plugin | pairing-socket | 33 | blocked before scenario |
| plugin-1.15.0-obsidian-linter | pairing-socket | 30 | blocked before scenario |
| plugin-1.15.0-omnisearch | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.15.0-exp-plugin-workflows | pairing-socket | 32 | blocked before scenario |
| lifecycle-1.15.0-exp-binary-undo | pairing-socket | 30 | blocked before scenario |
| lifecycle-1.15.0-exp-offline-history | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.15.0-concurrent-ordinary-drawing | pairing-socket | 31 | blocked before scenario |
| lifecycle-1.15.0-reload-d2-s1 | reload-receipt | 39 | scenario partly exercised |
| lifecycle-1.15.0-reload-d2-s3 | reload-receipt | 38 | scenario partly exercised |
| lifecycle-1.15.0-reload-d3-s1 | reload-receipt | 51 | scenario partly exercised |
| lifecycle-1.15.0-reload-d3-s2 | reload-receipt | 51 | scenario partly exercised |
| lifecycle-1.15.0-reload-d3-s3 | reload-receipt | 52 | scenario partly exercised |
| tabs-1.15.0-yaos | hidden-tabs | 43 | scenario partly exercised |
| keys-1.15.0-kwallet6-s1 | wallet-prerequisite | 0 | blocked before scenario |
| keys-1.15.0-kwallet6-s2 | wallet-prerequisite | 0 | blocked before scenario |
| keys-1.15.0-kwallet6-s3 | wallet-prerequisite | 1 | blocked before scenario |
