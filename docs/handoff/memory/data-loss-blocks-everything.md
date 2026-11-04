---
name: data-loss-blocks-everything
description: "A reproduced YAOS data-loss bug blocks merges and features until fixed; never park it as a \"known bug\"/open repro"
metadata:
  node_type: memory
  type: feedback
  originSessionId: d5d94a98-d02a-4701-9140-dcb3e15dd200
  modified: 2026-10-21T18:43:34.393Z
---

Any reproducible data-loss bug blocks everything else in YAOS. That includes lost tokens, edits sent to trash, and stale or overwritten disk. Fix its root cause before merging or fast-forwarding, and before starting any other feature. Do not merge while it's open, and do not park it as an "open repro", a "known bug", a backlog entry or a red nightly. "It also fails on the base branch" and "it needs 19,000 deletions in minutes" are not reasons to defer.

**Why:** On 2026-10-22 I parked PRUNE-STORM, PRUNE-RESTORE and the epoch-reset token loss in src/sim/open-repros/ and asked to fast-forward client-remake-next. The owner said: "The first and only commandment is Do Not Lose User Data… stop the world, isolate the race condition, and fix the damn data structure."

**How to apply:**
- When a sweep or soak finds data loss, the next step is root-cause and fix, with the minimized plan committed as a regression. Asking whether to proceed is not a step.
- A red nightly means the build is broken.
- The bar for merging into client-remake-next is a soak with zero data-loss violations.

Related: [[yaos-open-work]].
