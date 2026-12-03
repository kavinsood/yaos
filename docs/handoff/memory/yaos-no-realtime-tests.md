---
name: yaos-no-realtime-tests
description: "YAOS tests must not wait on hardcoded real-time ms; use VirtualClock, node:test mock timers, or a wait on the state change"
metadata:
  node_type: memory
  type: feedback
  originSessionId: d75e54a1-e23c-49b7-8091-de7514a15868
  modified: 2026-10-21T22:33:59.946Z
---

Never write a YAOS test whose outcome depends on a real-time boundary (`sleep(50)`, `setTimeout(r, 300)`, a 2-3 s `until` cap). Use, in order of preference:
- virtual time: `VirtualClock` + `drive`/`until`/`sleep(ms, clock)` from `src/engine/runtime/testHarness.ts` (suite-1 crypto under a virtual clock must go through DelayedCrypto / `realWorkFor(clock)`, or the run depends on host speed);
- `t.mock.timers` (node:test) for real-timer adapters;
- a wait on the state the sleep stood for (an event, a counter, `isIdle()`, `maintenanceTicks(e, n)`).

Real-clock `until` has a 60 s floor (`REAL_DEADLINE_FLOOR_MS`): a deadline only bounds a failing test.

**Why:** the user (2026-10-22) — fixed-ms tests fail intermittently on loaded CI (a load-70 machine ran the suite 7x slower) and waste developer hours.

**How to apply:** for every negative assert ("nothing happens"), mutation-check it: remove the guarded behaviour and confirm the test fails; a fixed sleep often hid a vacuous test (quarantine "filled before retries", holdBeforeKRead on virtual time).
