---
name: yaos-branch-topology
description: "Which YAOS branch is the integration line (client-remake-next), which worktrees exist, as of 2026-10-21"
metadata:
  node_type: memory
  type: project
  originSessionId: 4621d9bc-ca63-42e0-8d18-bf086eaf4692
  modified: 2026-10-21T10:55:29.888Z
---

As of 2026-10-22, `client-remake-next` (worktree /Users/kavin/personal/yaos-integration, real node_modules) is the integration line at 82e69809 (2026-10-22: perf-boot fast-forwarded in, owner-approved, up to the real-time test scrub; before that 6a1fb3e5): everything from this effort (sim-pipeline port, sweep fixes, identity-per-store phases 1–5, soak fixes, lint clean + in CI, doc rewrites). 2026-10-22: owner had `client-remake` fast-forwarded to next (82e69809) and pushed to origin; client-remake is the named successor to main and equals next. next itself has no remote branch. `sim-pipeline` is superseded. origin/main has 3 legacy 2.1.1 commits (Aug 2026) not on next.

All triage/phase worktrees from this effort were removed 2026-10-21; their branches were kept (all content is on next). 2026-10-23: client-remake-next fast-forwarded to integrate-3 (4a21c93d: reclaim, generators, governance, all data-loss fixes). Worktrees left: yaos (client-remake, 82e69809, = origin), yaos-integration (next), yaos-perf-boot (merged, another session's). All fix-*/reclaim/generators/governance/integrate3 worktrees removed; their branches kept (all on next). They symlink node_modules to yaos-integration's, so never `npm ci` in yaos-integration without re-checking them.

**Why:** next is where everything converges; other work runs in parallel sessions.
**How to apply:** start new work from client-remake-next; check `git rev-list --count client-remake-next..<branch>` (or `git cherry`, since much landed by cherry-pick) before assuming something is missing. Open items: [[yaos-open-work]]. [[yaos-worktree-node-modules]].
