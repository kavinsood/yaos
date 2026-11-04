---
name: yaos-bench-boxes
description: "Remote CF Containers bench boxes (dev + 2 soak) for real-Obsidian testing — how to reach them, what is on them, gotchas"
metadata:
  node_type: memory
  type: reference
  originSessionId: 8ab86062-4026-48ca-88c2-379029847d3b
  modified: 2026-10-23T10:13:49.036Z
---

**PARKED 2026-11-01 21:50 UTC (owner: "stop the boxes for now").** Since about Oct 23 19:05 UTC the boxes were crash-looping: each one was SIGTERM'd (exit 143) about 20 s after every per-minute start. Cause not found. An unverified suspect is the bench agent's v5 worker (alarms, 7-day inactivity timeout); the loop may have begun before it was deployed. That cost about $30-40 estimated, on the enterprise account, not the owner's personal one. The parked worker (version e6232979) never starts a container, and its cron is a yearly no-op.
The snapshots expire about 2026-12-01, 30 days after the last restore. They hold the only copies of the 45 unpushed YAOS commits, the bench work, the frontend checkout and the laptop archive. Before then, start the boxes once (redeploy a starting worker) or copy those out.

Worker `yaos-bench-boxes` on account kavin-individual-account (e142a43bd0cd02aa1d554f727b5f0b6c), cf profile `yaos-bench`. Source is e2e/obsidian/box/ on the real-obsidian branch. Redeploy from box/worker with:
`cf deploy --profile yaos-bench`, then `./ssh.sh`

Boxes:
- dev: standard-4 (4 vCPU / 12 GB / 18 GB disk);
- soak-1, soak-2: standard-3 (2 vCPU / 8 GB each).

Each has Obsidian 1.14.5 at /opt/obsidian, node 24, Xvfb :99, tini as PID 1 and a `bench` user with a git identity.

The laptop holds no YAOS state (owner cleanup, 2026-10-23). Only the pre-YAOS vault backup remains at ~/yaos-garden/backups/, plus the ssh key and config and the cf profile. Everything else, including the repos, the frontend checkout and the vault, is in /home/bench/work and /home/bench/laptop-archive on dev.

Reaching them:
- `ssh yb-dev|yb-soak-1|yb-soak-2` (hosts in ~/.ssh/yaos-bench.config, included from ~/.ssh/config). The user is `cloudchamber` (that is root); the proxy is `cf containers ssh <instance-id> --stdio`.
- Instance ids are the boxes' Durable Object ids (idFromName), so they stay the same across restarts and redeploys. List them with `cf containers applications instances list --application-id <app>`.
- No sftp: copy with `ssh ... 'cat > f' < f` or rsync.
- The tunnel is about 170 KB/s.
- The workers.dev URL is behind account-wide Cloudflare Access (HTTP 403 "error code 1050"), so HTTP from the laptop does not work.
- Wrangler's OAuth login is the kavinsood05 account, not this one.

The boxes are home (the owner: "it should live there"). The disk persists through snapshots: the apps use the durable_object policy, every start restores the latest snapshot, and a cron (every minute) snapshots every 10 min, or within a minute of `touch /home/bench/.snapshot-now`. A post-commit hook in yaos.git requests one. Status is in /home/bench/.box-state.json. A restore loses only what came after the last snapshot (proven 2026-10-23 by killing the dev box). Snapshots are tied to the image and expire 30 days after creation or last restore. Redeploying the worker does not restart the boxes.
cf beta drops ssh for durable-object apps: run box/worker/ssh.sh after every deploy. Host keys change per container, so the ssh config doesn't pin them.

Repo on dev: /home/bench/work/yaos.git (bare, from a bundle) plus worktrees in /home/bench/work/.

Related: [[real-app-charter]], [[sim-cpu-budget]].
