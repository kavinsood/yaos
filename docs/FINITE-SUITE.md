# Manual finite suite

**Targeted correction run authorized, 2026-11-14:** the owner requested the six
audited harness corrections and revalidation of the 88 failures plus controls.
Use the same Bash runner with a static selection, not a full-suite restart:

```bash
NODE="$HOME/yaos-bench/tools/node-v24.22.2-linux-x64/bin/node" \
  ./run_finite_suite.sh --build "$HOME/yaos-bench/builds/rename-binding-v18" \
  --relay https://yaos-relay2-obsidian-bench.kavinsood.workers.dev \
  --case-list e2e/obsidian/campaigns/finite-failures-20261114.txt
```

The manifest selects **100 steps: all 88 failures plus 12 explicit controls**.
Controls are both versions of large-note rename, all-extra plugins, vanilla tab
closing, theme/owner-plugin-matched tab closing without YAOS, basic-storage key
survival seed 1, and three-device offline synchronization. The latter tab baseline
adds two entries to the available full plan (516); the original run remains 514.
The other passing cases are not selected. Unknown/duplicate manifest IDs fail
before a display starts. The manifest is copied into the new evidence directory.

Corrections: exception-safe setup CDP ownership; short owned private runtime
addresses under `/tmp/yb-UID/` with the full CLI socket below 100 bytes; Node-side
durable native pointer receipts and explicit reload effects; DOM-derived hover
reveal and clipped-target diagnostics; recognized topmost startup-modal closure;
one private D-Bus activation and supported synthetic-wallet unlock. The wallet
uses a small Qt D-Bus client, not another daemon/supervisor; compile prerequisites
are `c++`, `pkg-config`, Qt6 Core/DBus/Network. No password or derived key is put
on argv or in logs. Its real unlock and separate-process verification passed at
`~/yaos-bench/results/wallet-proof-20261114-142943` before any Obsidian rerun.

The following sections describe the historical full run and original plan.

**Completed run, 2026-11-14 14:46 IST:** all 514 steps finished; 426 passed and
88 failed. Process-cleanup and archive-failure counts were both zero. Testing is
stopped. The owner requested a read-only investigation; see the
[full failure report](FINITE-SUITE-FAILURE-REPORT-2026-11-14.md) and its
[88-case evidence index](finite-suite-audit-2026-11-14.json). Proposed fixes have
not been applied and no failed scenario has been rerun.

**Authorized correction and fresh run, 2026-11-14:** labels now normalize both
run IDs and version strings to `[a-z0-9-]`. Native launch and pairing commands
include `--yaos-finite-marker=LABEL`. Cleanup matches that exact argv entry,
freezes its process tree, and includes descendants even if they did not inherit
the flag or environment. PID/start-time launch receipts also cover mains that
rewrite argv, without relying on environment searches or killing unrelated apps.
The owner explicitly authorized these fixes and a fresh finite run; the first
attempt below remains failed and its evidence is preserved.

Fresh full run: `finite-20261113-191452-manual2`, started 2026-11-14 00:44:52 IST
on harness commit `ed60913a`, unchanged product build `rename-binding-v18`.
Results: `~/yaos-bench/results/finite-20261113-191452-manual2/results.tsv`;
launcher log: `~/yaos-bench/run/finite-20261113-191452-manual2.log`.
All 12 focused runner/DOM checks passed before launch. The first real drawing
case failed waiting for the native pairing Device name modal. Both app mains
and the pairing handoff process exited during cleanup; log/device archives were
created and the drawing-conversion case started. The overall build is failed;
remaining independent cases continue once each. No case is automatically retried.

**First actual launch failed, 2026-11-14 00:35 IST.** Do not treat this runner as
real-app validated. Run `finite-20261113T190546Z-manual` completed 21 steps
(1 pass, 20 failures) before operator termination. Generated device labels include
uppercase timestamp letters and version dots rejected by the recording layer.
Additionally, actual Electron processes did not retain the environment marker
used for cleanup; five detached app trees accumulated. The runner was terminated
and all 30 associated app processes killed using its recorded device PIDs and
process ancestry. No automatic retry or restart occurred; no code fix was applied
during the run. The remaining 493 steps did not complete.

Evidence: `~/yaos-bench/results/finite-20261113T190546Z-manual`, including
`operator-stop.json`; archive:
`~/yaos-bench/archives/finite-20261113T190546Z-manual-runner-failure.tar.gz`, SHA256
`8305941dc476b2ad30a7a8b2a4366cfce73046f963f7551eaa6579c65f91081a`.
That attempt was stopped for human review; it was not automatically retried.

The owner suspended randomized soaking indefinitely on 2026-11-14. The sole
objective is this finite suite, on the same exact prebuilt plugin bundle.

```bash
NODE="$HOME/yaos-bench/tools/node-v24.22.2-linux-x64/bin/node" \
  ./run_finite_suite.sh \
  --build "$HOME/yaos-bench/builds/rename-binding-v18" \
  --relay https://yaos-relay2-obsidian-bench.kavinsood.workers.dev
```

`--list` prints the complete case/command list without starting anything.
`--only 'switch-1.14.5-small-*'` runs a diagnostic subset; its status explicitly
says `full_suite=false`. `--out` must name a fresh directory under
`~/yaos-bench/results`. No results are resumed or credited from prior runs.

The Bash script invokes these existing files sequentially:

| Runner | Finite steps across Obsidian 1.14.5 and 1.15.0 |
| --- | --- |
| `fast-regressions.mjs` | 38: 19 named regressions on each version |
| `exp-fileops.mjs` + `check-rename-binding.mjs` | 2: native large-note rename with a self-link, the latest product regression |
| `matrix.mjs` | 264: small, 2M-character hub, CPU stress, vault-seed 3, dirty and dirty-2M switching |
| `edit-matrix.mjs` | 96: 13 scenarios, prescribed seed counts |
| `exp-fileops.mjs` | 60: 10 profiles, seeds 1–3, 30 action groups each |
| `exp-plugin-matrix.mjs` | 12: five extra plugins individually and all together |
| `exp-plugin-workflows.mjs`, `exp-excalidraw.mjs` | 4: actual plugin commands and drawing workflows |
| `exp-excalidraw.mjs` | 2: concurrent ordinary Markdown drawing, complementing the compound/conversion regressions |
| `exp-fileops.mjs` + `check-dirty-reload.mjs` | 12: fixed dirty-reload replay across two/three devices and seeds 1–3 |
| `exp-local-undo.mjs`, `exp-binary-undo.mjs`, `exp-offline-history.mjs` | 6: text/binary recovery and history beyond 512 versions |
| `exp-tab-close.mjs` | 4 runs containing 72 tab-close attempts, vanilla and YAOS |
| `exp-fileops.mjs` + `check-first-session.mjs` | 12: first-session key survival, two storage backends, three seeds |
| `exp-fileops.mjs` with `three-peer-offline.json` | 2: three-device offline synchronization |

Total: **514 Bash steps**. Some steps contain several assertions/actions. A failed
step is never rerun. There is no soak, time-based success gate, Python worker,
systemd unit, recovery state machine or background successor. A 45-minute per-step
deadline (override `CASE_TIMEOUT`, seconds) converts hangs into failed steps.

Every step gets a fresh label, profile/vault pair and result directory. The
script records the exact command and exit code, stops that step's processes
(including detached/frozen apps), archives failed logs and physical device
evidence, and advances to the next step. `results.tsv` includes execution,
cleanup and archive outcomes. Any such failure makes the script exit 1.
Interruptions exit 130/143 and terminate the current test; they never continue
running the suite. No desktop process is killed by application name.

Display setup uses Xvfb's allocated display, Xauthority, Openbox and a private
D-Bus session. KWallet setup copies only the existing synthetic fixture under
`~/yaos-bench/keyrings/session`. An unavailable or locked wallet explicitly fails
the six encrypted-backend steps; it is never replaced with basic storage.
No blind native-dialog password entry is attempted. Accepted historical negative
controls are read from `~/yaos-bench/results`; missing captures fail their steps.
`FINITE_CONTROLS_ROOT` can point to a restored copy of those controls.

Selectors/DOM-node expressions identify click targets. The driver measures and
hit-tests the retained node immediately before CDP native mouse input, then
checks actual pointer receivers. A missed action fails without retrying. Canvas
actions use fresh canvas geometry and relative positions, since drawing surfaces
have no DOM nodes for individual marks.

Fixed seeds and case inputs give a finite reproducible selection. Existing
file-operation planners also inspect live app state; this is not a promise of
identical Electron scheduling or byte-identical action plans. Recorded action
inputs remain the evidence for replay. The new runner and DOM driver require
real-app validation before anyone can claim this suite has passed.
