> **OWNER STOP — 2026-11-14:** all testing is stopped and automatic recovery
> is revoked. The supervisor and queue wrappers are deleted; launchers are
> disabled/masked. Failures preserve logs, exit nonzero and wait for a human.
> Do not resume or recreate this machinery without a new owner instruction.
> Older execution directives below are historical.

# YAOS real-app testing: handoff to the Linux machine

Written 2026-11-05 on the owner's MacBook, for the Claude Code session that takes this over on the owner's Arch
Linux machine. **You own this task now, end to end.** Finish what was set out, which is the release gate in
[docs/REAL-APP-TESTING.md](../REAL-APP-TESTING.md). Do not stop at a report of what someone else should do next.

Read, in this order:
1. this file;
2. [docs/REAL-APP-TESTING.md](../REAL-APP-TESTING.md), the charter the owner approved, and [CLAUDE.md](../../CLAUDE.md);
3. [owner-messages.md](owner-messages.md): every owner message since 2026-10-18, verbatim. Read at least everything
   from 2026-10-21 on. It is the owner's voice; this file is a summary of it;
4. [agent-reports.md](agent-reports.md): what each earlier agent was told and found, verbatim;
5. [memory/](memory/): the notes the earlier sessions kept about how the owner wants work done.

## 1. Why this exists

YAOS is the owner's Obsidian sync plugin: an end-to-end encrypted, CRDT-based relay architecture on Cloudflare. After weeks of
work and a very large amount of simulation testing, `client-remake` (9c4a0b55) was meant to be the mature build. On
2026-10-23 the owner installed it on their real vault for the first time and it corrupted it within minutes. In their
words:

> tons of conflicts when im actively using files. when im actively editing a file, its thinking that the thing is a
> conflict? when im clicking around opening files, a decently large amount of the time, the contents that i see aren't
> changing even when i click a different file. later when i open it, im finding what a file's content is supposed to
> be is swapped with a different one, and other files are becoming empty??? … either this is just a specific case of
> the 'folder note plugin' or everything is fucked beyond repair.

The vault was restored byte for byte from a backup taken before install. What actually happened: notes' contents moved
along a chain in click order (`one.md` ← `three.md`'s text, `tests.md` ← `one.md`'s, …), and two notes were emptied.

Why weeks of sim testing missed it: the simulator ran the engine against a *fake* Obsidian whose file switch is atomic.
Real Obsidian's is not. Our own backlog had that host layer marked "unverified on real devices" (OR-2), and the build was
called mature anyway.

The owner's directive, which still stands:

> i want you to reproduce everything on your own. use obsidian remote debugging and raw cdp, e2e test it. fuck every
> mock. try everything … i want you to find all the fucking problems with the actual obsidian. use your fucking brain.
> dont expect me to tell you exactly how to debug everything. this is your responsibility.

The owner then approved the charter with: *"Implement the CDP harness, build the isolated profiles, and do not touch a
single feature or optimization until that real-app test suite can run for 24 hours without a single file divergence."*
Amendment: **no swap detector** ("a stupid, expensive crutch … fix the atomic binding"). The local safety copy (a WAL
of the bytes before any overwrite) was explicitly praised and is wanted.

### The goal (from the charter)

In real Obsidian, with real plugins, YAOS never:
- shows one note's text in another note's editor;
- writes one note's text into another note's file;
- loses or empties text;
- makes a conflict copy unless two devices really edited the same note concurrently.

### Done means the release gate

1. The real-app suite is green.
2. **24 hours** of random real-app sessions across the plugin matrix with **zero** oracle violations.
3. Then the owner uses it for a week on a copy of their vault. That step is theirs; you prepare the build and
   instructions, and never touch their real vault.

No feature or optimization work until then. Phone (Android/iOS) is **out of scope** for now (owner, 2026-11-05).

## 2. How the owner wants you to work (learned the hard way)

Each of these angered the owner at least once. They are rules.
- **Do not lose user data, ever.** A reproduced data-loss or data-integrity bug stops everything: find the root cause, fix it,
  add a real-app regression (and a unit test where possible). Never park one as a "known bug", "open repro",
  "remaining gap" or red nightly. "It fails on the base branch too" and "it needs an unlikely workload" are not reasons
  to wait ("The first and only commandment is Do Not Lose User Data").
- **Only real Obsidian is evidence.** Sim green, unit green and "should be fixed" are not proof. A run that never hit
  the risky timing proves nothing: count how often the risky moment was actually exercised (the bench agent's
  "load gap" counts are the model).
- **Never weaken a check** or special-case the harness to get a pass. If the oracle is wrong, fix it to match the
  documented contract and say so.
- **Prove the bench catches the bug before trusting a pass** (mutation check on the buggy build first).
- **Find all the problems, not one.** The owner had to ask "why are you only working on the one bug right now … didnt
  i mention earlier more bugs to you?"
- **Believe the owner's reports.** When the owner said the vault was different, they were right.
- **Don't make the owner micro-manage or babysit.** Decide technical questions yourself. Ask only for what only they
  can do (logins, money, product decisions), and batch those questions.
- **No hardcoded real-time waits in unit tests** (virtual clock, mock timers, or wait on the state). The e2e harness
  drives a real app, where bounded polling is fine.
- **Keep the machine healthy.** One experiment at a time; at most 3 bench Obsidian instances at once on this
  4-core/16 GB machine; check `uptime` before heavy work and keep load below about 8. No parallel sim fan-out
  (it once drove the owner's MacBook to load 70).
- **No backcompat shims, delete dead code, no hunk surgery for its own sake.** It's a pre-release rebuild.
- **Report honestly and in plain language**: what ran, how often the risky moment was hit, what failed, and what's
  unproven.

### Lessons from the sandbox attempt (why this machine)

From 2026-10-23 the work ran on Cloudflare Containers boxes, so the owner's laptop could be closed. It went badly:
- workers.dev was behind Access;
- the tunnel ran at 170 KB/s;
- the login expired mid-run and killed two agents;
- snapshots died silently;
- a nine-day crash loop cost money. The cause: `setInactivityTimeout` above its 6 h maximum throws, so boxes stopped about 20 s after each start;
- a rescue copy was left in `/tmp` and wiped on reboot.

This machine replaces all of that, and the takeaways carry over:
- **Push your work to this GitHub repo often** (it's private). Never leave the only copy of anything on one disk or in `/tmp`.
- **Long runs must not depend on your session.** Run queues under `systemd-run --user` (or `nohup` in tmux), write
  results to disk, and check them on a timer.
- **Verify that anything periodic actually fires.** Don't assume a cron or timer works.

## 3. What is solved (all real-app evidence, 2026-10-23)

| Owner's symptom | Status | Where |
|---|---|---|
| Contents swapped between notes | **Root cause found and fixed.** Obsidian sets `view.file = B` before B's text loads; workspace events fire in that gap; YAOS bound B to an editor still holding A's text and wrote it over B. A silent detach in `setViewData(clear)` left dead "bound" slots. Fix `bd2765ad`: an editor binds only the note whose text it holds; identity guard before every write; every detach reported. | `real-obsidian` |
| Notes emptied | **Fixed** in `bd2765ad`. A dirty switch or close called `save(true)` → `clear()` → `cm.setState(empty)` → collab `onReset` → rebind → attach `""`. `onReset` now unbinds. | `real-obsidian` |
| Proof of the above | **Bench catches the bug:** the buggy build 9c4a0b55 failed 9/24 normal runs, 20/20 under CPU stress, and 6/6 with a 2M-char hub. **Fix holds:** 194 runs on 6affd52a, 0 YAOS problems, about 1,830 load-gap hits, and 0 `openDoc`s sent inside a gap (on the buggy build every gap produced one). Dirty switch: 14 runs with 76 gaps, clean. One wrong-text sample was traced to harness sampling 1 ms before Obsidian finished loading a 2M note; use gap ≥ 150 with that hub. | agent-reports.md, `dev-bench.tar.gz` → `bench/results/` |
| Conflicts while editing | **Found and fixed on soak-1.** About 6 of 16 big-note runs made a spurious conflict copy on the device that only had the note open: Obsidian's 2 s save mark named a replica version the replica had moved past, so it was dropped, and the save was then merged as an outside edit. Fix `4fc123b9`: the mark carries the editor's unconfirmed changes, and the engine keeps 512 recent texts. **The final confirmation queue (read on 2026-11-05) was clean: 54 runs, 0 problems** (every scenario at 2 seeds, big at 16, folder vs pauses at 6 each). | `conflicts-while-editing` (4fc123b9, bb9c82e5, 564f5038); `soak-1-bench.tar.gz` → `bench/edit/f1,f2big,f3` |
| "Clicking doesn't change the content" | **Partly explained.** "did-not-open" is an Obsidian 1.14.5 quirk, reproduced with no plugins at all: after a note is closed with `leaf.detach()` or the palette's "Close current tab", its explorer row stays active and clicking it opens nothing until another file is opened. Mod+W does not trigger it. **Untested:** closing with the tab's X button. Also open: whether YAOS should work around it (see §4). The original binding race could also look like this symptom. | agent-reports.md |
| Folder-notes suspicion | Code reading: folder-note clicks (`openFolderNote`) await `openFile` on a non-active leaf, so they aren't exposed to the switch race. soak-1 ran folder vs plain, 6 seeds each, with no difference and no problems. Folder-note **renames** (`syncFolderName`) are untested. | |
| *New:* a deleted note came back | **Fixed on soak-2.** Type into a note and delete it within about 1 s, and YAOS recreated it on both devices: the planner treated this device's own typing as an edit the delete hadn't seen. Fix `b940a2bd` with a unit test; real-app check clean on 3 seeds. | `file-ops-lifecycle` (a4ef9e70, b940a2bd, f6028f5c) |

Also passed clean on soak-2 (near-fixed build):
- tabs: 3 seeds × 30 groups;
- edit: 3 × 30;
- move: 2 seeds;
- rename: 2 seeds;
- net: 1 seed.

Harness bugs that were found and fixed:
- Ctrl+Home was being sent as Ctrl+H, which opened search and replace;
- the tracer counted its first install as done;
- the CDP port was read once at import;
- palette matching;
- the Settings pane swallowing keys.

## 4. What is left, in order

### 4.0 Set up, and prove the bench on this machine (see §6)

Rebuild the two-device bench here. Before trusting anything, **rerun the mutation check**: the buggy build 9c4a0b55
(`client-remake-next`) must fail `exp-switch` the way it did on the dev box (use the 2M hub or `--stress` to hit the gap).
This machine's timing differs from the box, so recalibrate the gap and stress settings until the buggy build fails reliably.

### 4.1 Integrate

Merge `conflicts-while-editing` and `file-ops-lifecycle` onto `real-obsidian`. The earlier session checked that they merge
cleanly. Then run the full gate once: typecheck, lint, check:deps, the full client suite, and the sim suites. This machine is
dedicated, so the full gate is allowed, but run it one process at a time.

### 4.2 The open data-integrity bug: a conflict copy after quit and relaunch, single device

This is first priority after integration. Steps: type, quit the app, relaunch, type within about 0.7–2 s, quit again.
The result is "YAOS could not merge two versions of …" and a conflict copy holding the full text. Waiting 5 s avoids it.
- Repro: `disrupt` seed 3, about 21 groups in; minimal replay `rp1` group 3 (evidence in `soak-2-bench.tar.gz` →
  `bench/runs*`).
- Theory, unproven: the saved file and YAOS's outbox hold different prefixes of the same typing, and the line merge
  conflicts on them. Capture base, doc and disk at the merge.
- A conflict copy without a concurrent writer is a data-integrity bug until proven otherwise.

### 4.3 Re-prove everything on the combined build

The fixes were each proven on their own branch. On the integrated build, rerun all of these:
- the switch matrix: small, h2m, stress, hub3;
- dirty-switch;
- soak-1's edit scenarios (big at 16 seeds);
- soak-2's file-ops profiles.

### 4.4 Coverage that was never reached

Every item below is in the charter and was never exercised to completion:
- rename a note while it's open on the *other* device; rename folder notes (folder-notes `syncFolderName`);
- the ~470K-char note under file operations, beyond incidental opens;
- outside edits: profiles that run to completion. The oracle must classify "conflict expected by the contract"
  (an overlapping external edit on a dirty editor) versus not. A non-overlapping outside edit must merge cleanly;
- kill -9 and plugin disable/enable, run to completion;
- long offline stretches against the 512-text history in `4fc123b9`. Find the limit and what happens past it, because a
  silent loss there would be data loss;
- closing tabs with the X button, against the stuck-row quirk. Then decide on did-not-open: if YAOS can make
  it worse, fix that; if it's purely Obsidian, document it in the plugin's known-issues and move on. Only ask the owner if a
  workaround would be invasive;
- two devices typing at the same time under Xvfb with no window manager. `Page.bringToFront` was never verified to give
  real focus. Consider a minimal WM inside the Xvfb display;
- unverified hypotheses from the code investigation (agent-reports.md):
  - Obsidian's 2 s save debounce fires 2 s after the *first* change, is never reset, and survives a switch;
  - the serialized adapter I/O queue (YAOS's own reads delay Obsidian's load and save);
  - `layout-change` on rename re-opening the binding;
  - `getViewData` wrapper side effects (any call posts a save mark; while held it writes a conflict copy).

### 4.5 Charter items not built yet

- **The local safety copy** (a WAL in YAOS): before YAOS overwrites or empties a file, it keeps the previous bytes in a local
  undo store, bounded, with a way to restore. Design it, build it, and prove it in the real app.
- **The identity check at the write**: `bd2765ad` guards the editor path. Confirm *every* path that turns editor text into
  a note's content (attach/upload and disk writes) checks identity, and that it holds rather than writes when it can't
  confirm.
- **Failure artifacts**: add the IndexedDB dump (the other three exist).
- **Failures become permanent tests**: minimize each real-app failure into a fast real-app suite (a `npm run` target)
  that gates merges.
- **The random-session runner**: one seeded generator that mixes every action family across 2–3 devices, with the oracle
  after every action. This is what the 24 h gate runs.
- **The fake-Obsidian sim layer**: delete it, or keep only fakes that reproduce recorded real traces. The engine-only sim
  stays as a pre-filter.
- **The plugin matrix**: the owner's three plugins (folder-notes 1.8.26, obsidian-hider 1.7.1, minimal-settings 9.0.0, plus the
  Minimal theme), then Templater, Dataview, Excalidraw, Linter and Omnisearch.
- **The version matrix**: Obsidian **1.14.5** (the corrupting version) and **1.15.0** (released 2026-11-02, now current). The
  insider channel needs the owner's account; ask once, in a batch.

### 4.6 The 24-hour gate

Known blockers from the box runs:
- vault creation stalled once in its modal (needs a retry around `createVault`);
- results grew about 290 MB per 5 h (prune passing runs);
- every matrix creates a vault on the shared relay and nothing cleans up (add cleanup, or give each run its own relay or
  a local one);
- each run took 3–7 minutes against a tool-call limit (run queues detached);
- a kill -9 within minutes of pairing lost the E2EE key on a box with no OS keyring ("Secrets are stored without
  encryption"). This machine runs KDE with KWallet: decide deliberately which password store bench devices use, and
  test both;
- stale netproxy processes.

Then run 24 h with zero violations. Any violation goes back to §4.2-style root-causing, and the 24 h clock restarts.

### 4.7 Hand over to the owner

Write a short report: what was proven, how often each risky moment was hit, and what was fixed. Prepare the build and
instructions for the owner's week on a copy of their vault. Ask before pushing anything public.

## 5. Where everything is

**Code: this repo (`kavinsood/yaos-real-app`, private).** It holds all 50 branches and tags of the YAOS repo, as they were on the
bench boxes.

| Branch | What |
|---|---|
| `real-obsidian` (default) | The real-app work: harness `e2e/obsidian/`, fix `bd2765ad`, charter, bench on Linux, garden-shaped vault generator, matrix, tracer. Tip `0a2eea2c` plus the handoff commit |
| `conflicts-while-editing` | The soak-1 fix `4fc123b9` and harness (`exp-edit.mjs`, the Home-key fix), off `871f3bae` |
| `file-ops-lifecycle` | The soak-2 fix `b940a2bd`, harness (`exp-fileops.mjs`, `fileops*.mjs`, `netproxy.mjs`, relaunch/kill9 in `bench.mjs`), and `f6028f5c` (edits committed after the box session lost ssh), off `871f3bae` |
| `client-remake`, `client-remake-next` | 9c4a0b55, **the buggy build** (the mutation-check base) |
| others | older fix/identity/sim branches; all merged into next already |

**Public repos carry the corrupting build.** `kavinsood/yaos` (`client-remake`) and `kavinsood/yaos-relay` (`main`) are
at or near 9c4a0b55. Do not push there without the owner. When the gate passes, the owner decides what goes public.

**Data: the release [`bench-archive-2026-10-23`](https://github.com/kavinsood/yaos-real-app/releases/tag/bench-archive-2026-10-23)**
(all checksums verified on 2026-11-05):

| Asset | Contents |
|---|---|
| `dev-bench.tar.gz` | dev box `~/bench`: `results/` (every matrix run, with `summary.md` and failure evidence), `tools/table.mjs` (seed × gap tables), the `queue*.sh` runners and their logs, `vaults/` |
| `dev-yaos-bench.tar.gz` | dev box `~/yaos-bench`: **`keys/`** (the bench relay operator key and per-vault recovery keys), `builds/` (plugin builds, including `9c4a0b55-buggy`), `profiles/`, `devices/`, `vaults/`, `cache/` (pinned plugins and theme) |
| `soak-1-bench.tar.gz`, `soak-1-yaos-bench.tar.gz` | soak-1 `~/bench/edit/` (all edit runs, `final.sh`, evidence) and its devices and builds (`fix4`, `dbg`, `dbg2`) |
| `soak-2-bench.tar.gz`, `soak-2-yaos-bench.tar.gz` | soak-2 `~/bench/runs*` (file-ops runs, `rp1`), queue logs, devices |
| `dev-laptop-archive.tar` | everything removed from the laptop on 2026-10-23, with `SHA256SUMS`: `Documents-garden.tgz` (the garden vault as the bench left it), `yaos-garden.tgz` (backups, including the owner's original `…before-yaos.tar.gz` and the `…damaged-after-yaos.tar.gz` evidence; `evidence-20261023/` with the IndexedDB copy and the engine DB dump; the yaos-garden deploy project; `yaos.zip`), `obsidian-app-data.tgz`, repo bundles, every worktree's uncommitted patch and untracked files, `yaos-subscriptions-plan.md` |
| `dev-box-config.tar.gz` | the box's `start.sh`/`health.mjs` as booted, `.box-state.json`, `.gitconfig` |
| `dev-yaos-frontend-worktree.tar.gz` | the website checkout (its uncommitted edits are also on `kavinsood/yaos-frontend` branch `laptop-wip-2026-10-23`) |
| `*-tmp-scratch.tar.gz` | agents' scratch scripts from each box's `/tmp` (`gapstat.cjs`, `kp*.mjs`, proxies) |
| `laptop-obsidiansync-experiments-logs.tar.gz` | the laptop's `~/personal/obsidiansync/experiments` logs: phone profiling and local-relay e2e runs from Oct 18–23, and `client-e2e-context-*.json` (relay credentials for older test relays). Its 3 GB of local `wrangler dev` relay state was not uploaded (over GitHub's 2 GB asset limit, and not needed) |

Treat the vault archives and keys as private: they hold the owner's notes and relay credentials. Use synthetic vaults
(`e2e/obsidian/gen-vault.mjs`, garden-shaped) for testing. Use the real garden notes only if a bug needs that exact
content, and never outside this machine.

**Cloud (the owner's personal Cloudflare account, kavinsood05@gmail.com, which this machine is logged into):**
- the bench relay `https://yaos-relay2-obsidian-bench.kavinsood.workers.dev`. Every real-app run so far used it; its operator
  key is in `dev-yaos-bench.tar.gz` → `yaos-bench/keys/`. It was deployed with `scripts/relay-dev/deploy.sh
  yaos-relay2-obsidian-bench` from 9c4a0b55-era server code. Redeploy it when server code changes. The script sources
  `/Users/kavin/personal/obsidiansync/experiments/env.sh`, which only sets `EXP_ROOT`; make that path portable;
- the R2 bucket `yaos-relay2-e2e` (shared by `yaos-relay2-*` relays);
- `yaos-garden` (worker plus bucket): the owner's first personal server, now a bench server and free to use;
- `yaos-relay2-client-e2e`: an older e2e relay;
- a local relay (`scripts/relay-dev/start-local.sh`, `wrangler dev`) is fine for high-volume soak runs, so vaults don't
  pile up on the deployed relay. Keep the deployed relay for the proof runs, because the charter wants a real deployed relay.

The Cloudflare Containers bench boxes (enterprise account) have been deleted. Nothing depends on them.

## 6. Setting up this machine (Arch, KDE, 4-core i7, 16 GB, 512 GB NVMe)

- **Node 24** to match CI (`package.json` engines `>=24`, `.nvmrc` 24). Use fnm or nvm rather than Arch's
  current `nodejs`. Then `npm ci`. Never `npm ci` through a symlinked `node_modules`.
- **Obsidian, pinned; not the Arch `obsidian` package** (it uses system Electron). Extract
  `https://github.com/obsidianmd/obsidian-releases/releases/download/v1.14.5/obsidian-1.14.5.tar.gz` (and later
  `v1.15.0`) into versioned directories. Point `bench.mjs` at one with `OBSIDIAN_APP=/path/obsidian` (its Linux default is
  `/opt/obsidian/obsidian`). `bench.mjs` passes `--no-sandbox --disable-dev-shm-usage`; those were for the container
  and may not be needed here.
- **A separate display for bench devices**: `xorg-server-xvfb`, for example `Xvfb :99 -screen 0 1600x1000x24`, with its
  own `dbus-launch` session, so bench windows never appear on the KDE desktop and never take the owner's keyboard. `bench.mjs`
  uses `DISPLAY` (default `:99`) and gives each device its own `XDG_RUNTIME_DIR`.
- **Bench data** goes under `~/yaos-bench` (keys, builds, devices). Restore `keys/` from the release asset, with mode 0600.
- **Run unattended, day and night**: the owner should disable suspend on lid close and idle (KDE power settings, or
  logind `HandleLidSwitch=ignore`). Run Claude Code inside tmux so it survives a closed terminal. Run long queues as
  `systemd-run --user --unit=yaos-soak …` (or `nohup`), so they survive your session, then check them on a schedule.
- **Wrangler and cf**: log in as kavinsood05@gmail.com if needed, and check with `npx wrangler whoami`.
- **CI**: GitHub Actions is **off** on this repo (it was turned off so the bulk push of 50 branches didn't start 50 runs).
  Turn it on when you want CI here: `gh api -X PUT repos/kavinsood/yaos-real-app/actions/permissions -F enabled=true`.
- **Git**: commit freely, in the repo's plain style, with no Co-Authored-By trailer (owner rule). **Push to this private
  repo often.** Never push to `kavinsood/yaos` or `kavinsood/yaos-relay` without the owner.

## 7. Suggested first message to start the session

> Read docs/handoff/HANDOFF.md and everything it lists, then take over the YAOS real-app testing end to end. Set this
> machine up, prove the bench catches the known bug, and work through §4 until the release gate passes. Push to
> kavinsood/yaos-real-app as you go. Only ask me for things only I can do.
