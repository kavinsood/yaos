# Unattended real-app release controller

`obsidian-release-supervisor.py` sequences the private bench plan and starts a
non-interactive recovery worker on a failed phase. It does not classify failures
from stderr or blindly restart a native test. The worker investigates, preserves
and privately verifies full physical captures, fixes the demonstrated cause,
runs affected checks, and supplies an evidenced recovery decision.

The controller and each phase/repair worker use separate systemd user units.
`RemainAfterExit=yes` keeps phase outcomes inspectable. `KillMode=process`
preserves frozen child apps if a wrapper exits. Durable launch intents and stable
unit names allow controller restart to adopt in-flight work instead of starting
a second native experiment or repair agent. A global bench lease prevents two
release controllers. Completed original result files are never rewritten. If an affected completed
stage changes command or output inputs in the recovery plan, its old receipt is
retained as invalidated and the changed stage runs with a fresh unit/output.
Unchanged stage receipts remain eligible for retention.

The owner's explicit Nov 11 resumption permits moving past the historical
unrecorded timeout while preserving its unknown classification. New unclassified
native failures still stop dependent tests and are investigated immediately.

## Start

The plan has `schema: 1`, `ready: true` only when construction is complete, and
ordered `stages`. A stage has a unique `id`, either `command` (an argument array)
or `existingUnit` (a YAOS service to adopt), and optional `statusFile`. Native
phases must use fresh status/output paths; a successful status must be `exit 0`.
The last stages must perform the existing full qualification, real 24-hour gate,
and final validation. This controller does not weaken those checks or award time.

Run under a persistent user service with `KillMode=process`, `Restart=on-failure`,
and `RestartSec=15`, invoking:

```sh
python3 ops/obsidian-release-supervisor.py \
  --plan /home/kavin/yaos-bench/run/release-phase-commands-20261111-v17.json \
  --out /home/kavin/yaos-bench/results/release-supervisor-20261111-v17
```

State and synced event journals live in that private output directory. Phases
and repair workers survive a controller restart. After a machine reboot, a
missing in-flight unit is an uncertain failure requiring investigation; the
controller will not rerun it blindly. A partially constructed plan cannot report
completion just because its currently listed stages ended.

## Recovery decisions

The worker writes a fresh `decision.json` identifying the exact `failureId`.
Retry requires a classification of `harness`, `integrity`, or `independent`, with
reason and supporting evidence. Every failed stage with a status file, including a native validator failing
after apps already closed, requires a private full-evidence backup receipt. So
does every frozen-process capture. The local archive size and SHA-256 must still
match that receipt; cold profiles do not remove the backup requirement. All native apps must
be safely stopped before another phase is admitted. Native retries use fresh
output paths. Operational archive/certificate retries need explicit evidence
that repetition is idempotent.

An integrity fix additionally requires the fix commit, an actual passing native
regression, a whole-plan restart and release-clock reset. The worker must replace
previous-product plan inputs and qualifying evidence. Only actual owner-only
credentials, spending or product decisions may enter `needs owner action`;
ordinary native or harness errors continue through automatic investigation.
When a repair changes inputs read by a completed stage, its plan specification
must change too: use a fresh immutable script/output path for affected native
work and dependent archive, projection, qualification and clock jobs. A changed
file at the same command path does not invalidate a completed receipt. Unchanged,
unaffected stages remain retained.
Incomplete or failed worker attempts preserve their logs, freeze any surviving
new diagnostic apps, and continue with bounded transport backoff.

Worker invocation follows the [official non-interactive Codex documentation](https://learn.chatgpt.com/docs/non-interactive-mode).
It uses the owner's configured model and existing authentication; no token is
placed in the plan, prompt or native-test environment.

## Verification

Control-plane tests exercise real failed/successful child processes, restart
adoption, exclusive ownership, evidence guards and fresh retry dispatch. They do
not impersonate Obsidian or prove native data integrity:

```sh
python3 ops/obsidian-release-supervisor.test.py
```

A separate real-agent canary deliberately exits 7, invokes the actual configured
worker, validates its classified decision, and runs a harmless successful
replacement. It owns only its fresh private directory and **does not inspect,
freeze, start or stop any native apps**, so it can run alongside the one actual
native experiment:

```sh
python3 ops/obsidian-release-supervisor.py --canary \
  /home/kavin/yaos-bench/results/release-supervisor-canary-20261111-v1
```

Inspect `canary-receipt.json` and the private worker logs. A canary pass is not
release-suite or soak credit.


Structured phase and child verdicts override systemd liveness. In particular,
`mixed-validation/summary.json` or `soak/summary.json` with `status: failed`
activates recovery even if the legacy child is parked. The controller stops all
processes in that failed unit before starting the recovery worker and preserves
their lifetime identities. Dispatch and active-phase health checks also require
the bench's own sleep/idle/lid inhibitor. An active PID alone is not progress.

## Generated operational plans: prelaunch verification

`release-plan-check.py` reads the actual plan and operational scripts. It runs
only `bash -n` and Python AST parsing, resolves simple shell assignments and finite
literal loop domains, rejects `--out` equal to `--resume-from`, and checks each
`waitpass` against an existing `exit 0` status or an earlier planned status output.
Referenced literal scripts are hashed and syntax-checked recursively. It never
sources a wrapper, imports a backend, invokes Obsidian, or runs scenario commands.

```sh
python3 ops/release-plan-check.py --plan /absolute/bench/run/plan.json --mode audit
python3 ops/release-plan-check.py --plan /absolute/bench/run/plan.json \
  --mode strict --stages native-gate,switch-matrix \
  --write-receipt /absolute/bench/results/FRESH/plan-verification.json
```

Machine JSON distinguishes `verified`, `audit-only`, `unsupported` and `failed`.
Unresolved dynamic paths are **not verified**. Already-reviewed legacy stages
without a declaration get an audit at launch: definite errors block dispatch,
while unresolved legacy expressions remain explicitly audit-only. A declared
stage or any stage admitted through new recovery requires strict verification.
This adoption rule keeps the existing reviewed queue running without falsely
certifying a general shell interpreter.

For dynamic wrappers, add a structured `preflight` to the stage, for example:

```json
{
  "schema": 1,
  "scripts": {"/absolute/bench/run/wrapper.sh": "EXACT_64_HEX_SHA256"},
  "variables": {"label": ["fixture-one", "fixture-two"]},
  "paths": {"$out/${opaque_runtime_expression}": ["/absolute/bench/results/fresh-one"]},
  "prerequisites": ["/absolute/bench/results/earlier/status"],
  "outputs": [{"out": "/absolute/bench/results/fresh-one", "resumeFrom": "/absolute/bench/results/prior"}],
  "assertions": [{"kind": "jsonEquals", "path": "/absolute/bench/results/backend-proof.json", "keys": ["ready"], "value": true}]
}
```

`scripts` binds declarations to the exact wrapper and referenced shell bytes;
`variables` supplies finite string domains; `paths` supplies explicit resolved
absolute paths for otherwise unsupported expressions. Contradicting a resolvable
source assignment is an error. `outputs` and `prerequisites` express operational
contracts; `exists` and `jsonEquals` are the only backend assertions. They read
files rather than execute arbitrary preflight commands. The report retains the
scope and limitations of these declared contracts. Missing declarations or still
unresolved expressions fail strict admission.

A new recovery worker first updates the candidate plan with the exact replacement,
then verifies every replacement/changed stage and includes the fresh receipt path
as `planVerification` in its decision. The controller checks the exact plan bytes,
canonical plan fingerprint and all referenced script hashes, and recomputes the
checks before accepting it. Launch then audits again. Receipts cannot be reused
for a different plan or scripts modified after verification. Existing partial
output directories are permitted for planning/adoption; native retry freshness
remains separately enforced by the supervisor's existing status/output guard.

Additional verifier tests:

```sh
python3 ops/release-plan-check.test.py
```


A downstream failure now snapshots an already completed qualifying random clock.
When the candidate build and current harness remain identical, recovery admission
rejects replacing its release stage or changing its raw summary. Operational
metadata/archive repairs retain the clock. Failed, partial and validation runs
are never protected as release credit; integrity fixes and changed inputs still
invalidate affected evidence. This guard is exercised with real summary files
in the control-plane tests.
