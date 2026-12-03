---
name: yaos-worktree-node-modules
description: YAOS worktrees share node_modules via symlinks; never run npm ci/install through a symlinked node_modules
metadata:
  node_type: memory
  type: feedback
  originSessionId: c5934c2d-91b9-447d-b1a6-b0c471a9c37e
  modified: 2026-10-20T20:21:59.754Z
---

YAOS worktrees under /Users/kavin/personal/ (yaos-integration, yaos-sim-port, triage worktrees) often have `node_modules` symlinked to another worktree's (chains like sim-port → integration → yaos). `npm ci` in a worktree with a symlinked node_modules deletes the target's contents and leaves other worktrees broken. Happened 2026-10-21; fixed by `npm ci` in each affected worktree.

**Why:** shared node_modules saves install time, but npm treats the symlink as its own directory.
**How to apply:** before `npm ci`/`npm install`/`npm uninstall` in a YAOS worktree, check `readlink node_modules`; if it's a link, `rm node_modules` (the link only) first, then install. Tell subagents the same when they change dependencies.
