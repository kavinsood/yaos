---
name: real-app-charter
description: "Owner-approved charter 2026-10-23 — only real Obsidian (CDP, real input, fs oracle) proves anything; no features until 24h real-app soak is clean"
metadata:
  node_type: memory
  type: feedback
  originSessionId: 8ab86062-4026-48ca-88c2-379029847d3b
  modified: 2026-10-23T09:30:40.944Z
---

The owner approved docs/REAL-APP-TESTING.md (on branch real-obsidian) on 2026-10-23. There is a matching CLAUDE.md.

Its rules:
- Only runs of real Obsidian prove a fix: the literal Electron app, raw CDP, real input events, and a Node fs oracle that checks after every action.
- Each device is an isolated `--user-data-dir` profile under ~/yaos-bench, on its own CDP port.
- The fake-Obsidian sim layer is not evidence. The engine-only sim remains as a pre-filter.
- No feature or optimization work until:
  1. the real-app suite is green;
  2. 24h of random real-app sessions show zero file divergence;
  3. the owner has used it for a week on a copy of their vault.
- YAOS safety:
  - an identity check at the write (hold, never write, when the editor's loaded file can't be confirmed);
  - a local safety copy of bytes before any overwrite or empty;
  - NO swap detector (the owner: "stupid, expensive crutch"; fix the binding instead).
- The owner is getting a dedicated box for endless runs. On the laptop: at most two bench instances and one run at a time.

**Why:** YAOS corrupted the owner's vault on first real use. A file switch in real Obsidian sets view.file before the text loads, so YAOS bound the new note to the old note's text. Weeks of sim green missed it, because the fake's switch is atomic.

**How to apply:**
- Put the charter in every agent prompt.
- Never call something fixed without a real-app run.
- Treat the fake workspace as suspect.

Related: [[data-loss-blocks-everything]], [[sim-cpu-budget]], [[yaos-garden-production]].
