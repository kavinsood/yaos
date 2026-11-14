# YAOS: rules for agents

**Completion, 2026-11-15 IST:** the owner narrowed the last recheck to the 14
remaining failures and two negative-control families. Those cases are now
green after focused corrections; the final four-case run passed. All 514
original IDs have retained or replacement passing evidence, plus two new
owner-theme baselines. See `docs/FINITE-SUITE-RESULT-2026-11-15.md`. Testing is
finished; do not start another campaign or resume the suspended soak.

**Current owner authorization, 2026-11-14:** implement the six audited harness
fixes and run the 88 failed cases plus explicit controls, retaining the 426
passes. The static selection is `e2e/obsidian/campaigns/finite-failures-20261114.txt`
(88 failures + 12 controls). Keep the single Bash architecture and one execution
per selected case; no automatic retries, recovery workers or randomized soak.

**Owner amendment, 2026-11-14: finite suite only.** The 24-hour randomized soak
is suspended indefinitely. Use `run_finite_suite.sh`: sequential cases, no
retries or recovery, archive each failure and continue independent cases, then
exit nonzero if anything failed. UI input must target actual DOM nodes. This
amendment overrides older release-gate/recovery instructions below. After the
first runner failure, the owner explicitly authorized label/cleanup corrections
and a fresh run. Each case still runs once; no automatic retry or recovery.

**Owner STOP, 2026-11-14: automatic recovery is revoked.** All testing is stopped.
Do not recreate the supervisor, queue wrappers, timers or automatic retry workers.
A failed test must preserve its logs/raw evidence, exit nonzero, and wait for a
human. Do not restart testing without a new explicit owner instruction. This
policy overrides the historical scheduling and recovery amendments below.

Taking over on the Linux machine? Start with [docs/handoff/HANDOFF.md](docs/handoff/HANDOFF.md): the premise, what is solved,
what is left, and where everything is.

Read [docs/REAL-APP-TESTING.md](docs/REAL-APP-TESTING.md) next. It is the charter, and it overrides older habits.

- Only a run of real Obsidian proves a fix: `e2e/obsidian/`, raw CDP, real input, with a Node `fs` oracle. Sim
  and unit tests are pre-filters only.
- Data loss stops dependent testing: root cause, fix, a real-app regression. Never park it, and never list it as a
  remaining gap.
- Use [docs/REAL-APP-RETRY.md](docs/REAL-APP-RETRY.md), the owner's 2026-11-08 testing-strategy amendment:
  preserve and classify failures, stop dependent testing for possible data loss, retain unaffected verified passes,
  and collect independent failures where later results remain meaningful. Do not blindly retry a failed run or
  repeat the complete suite after a harness-only correction.
  The 2026-11-13 amendment permits focused native harness-fix proof followed by
  randomized restart, with broader affected revalidation deferred to the final gate.

- No feature or optimization work until the release gate in the charter is passed.
- Never weaken a check. No backcompat shims; delete dead code.
- Never touch the owner's Obsidian profile or vaults. Bench devices live under `~/yaos-bench`.
- One experiment at a time, at most three bench Obsidian instances, and no parallel sim fan-out (`YAOS_SIM_JOBS=1`,
  `YAOS_TEST_JOBS=1` while anything else runs). Check `uptime` first.
- Push work to the private repo `kavinsood/yaos-real-app` often. Never push to the public `kavinsood/yaos` or
  `kavinsood/yaos-relay` without the owner. No Co-Authored-By trailer.
- No real-time waits in tests. Never `npm ci` through a symlinked `node_modules`.
