# YAOS: rules for agents

Read [docs/REAL-APP-TESTING.md](docs/REAL-APP-TESTING.md) first. It is the charter, and it overrides older habits.

- Only a run of real Obsidian proves a fix: `e2e/obsidian/`, raw CDP, real input, with a Node `fs` oracle. Sim
  and unit tests are pre-filters only.
- Data loss stops everything: root cause, fix, a real-app regression. Never park it, and never list it as a
  remaining gap.
- No feature or optimization work until the release gate in the charter is passed.
- Never weaken a check. No backcompat shims; delete dead code.
- Never touch the owner's Obsidian profile or vaults. Bench devices live under `~/yaos-bench`.
- On the laptop: at most one sim or test process (`YAOS_SIM_JOBS=1`, `YAOS_TEST_JOBS=1`) and at most two bench
  Obsidian instances.
- No real-time waits in tests. Never `npm ci` through a symlinked `node_modules`.
