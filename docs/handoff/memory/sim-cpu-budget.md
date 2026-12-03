---
name: sim-cpu-budget
description: "YAOS sims on the owner's laptop — at most one sim process per agent, no fan-out; long soaks only on a controlled schedule"
metadata:
  node_type: memory
  type: feedback
  originSessionId: d5d94a98-d02a-4701-9140-dcb3e15dd200
  modified: 2026-10-21T21:23:27.856Z
---

When agents run YAOS sims on the owner's MacBook (12 cores, also used for other work), each agent gets at most **one** node sim/test process at a time:
- No custom fan-out scripts.
- No parallel shards. Set `YAOS_SIM_JOBS=1` and `YAOS_TEST_JOBS=1`.
- Keep local sweeps small, for example replay the regression plans plus about 200 seeds.
- No 20–30 minute soaks from agents. Run long soaks one at a time, deliberately.

**Why:** On 2026-10-22 I ran four fix agents in parallel, each fanning out 6+ sim processes plus soaks. Load average hit about 70 on 12 cores, and the owner was furious ("my MacBook is shitting the fan").

**How to apply:**
- Put the cap in every subagent prompt that runs sims.
- With several agents in parallel, the total must stay at about 4 processes or fewer. Otherwise run the agents sequentially.
- Check `uptime` before launching heavy work.
- `npm run check:client` and `test:client` run node --test at about 11-way concurrency, and `client-test.mjs` has no setting to limit that. Agents run typecheck, lint, check:deps and their own test files only (`node scripts/client-test.mjs <substring>`). Run the full gate once, at merge time.

Related: [[data-loss-blocks-everything]].
