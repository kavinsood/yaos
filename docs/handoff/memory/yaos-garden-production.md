---
name: yaos-garden-production
description: "~/Documents/garden + worker/bucket yaos-garden became the real-Obsidian test bench on 2026-10-23 (owner keeps their own backup); originally the owner's personal setup"
metadata:
  node_type: memory
  type: project
  originSessionId: 8ab86062-4026-48ca-88c2-379029847d3b
  modified: 2026-10-23T09:09:35.789Z
---

Set up on 2026-10-23 as the owner's personal YAOS:
- vault ~/Documents/garden;
- worker `yaos-garden` (https://yaos-garden.kavinsood.workers.dev) and R2 bucket `yaos-garden`, on kavinsood05@gmail.com;
- ~/yaos-garden: source @ 9c4a0b55, the deploy project, yaos.zip, backups, README, and evidence-20261023 (a copy of Obsidian's IndexedDB taken after the corruption).

On first real use, YAOS corrupted the vault: note contents swapped between files, two notes were emptied, and editing produced spurious conflicts. I restored the vault byte-identical from `backups/garden-20261023-132015-before-yaos.tar.gz`; the damaged state is in `backups/...-damaged-after-yaos.tar.gz`.

The owner then made it the real-Obsidian test bench: "you can go ham on this instance". They use their own copy of the backup for real work. A phone, owner-held, may also be paired to the yaos-garden server.

Later that day the owner had every laptop copy removed. ~/Documents/garden, the rest of ~/yaos-garden and the damaged tarball are gone from the laptop; archives of all of it are in /home/bench/laptop-archive on the dev box (Documents-garden.tgz, yaos-garden.tgz). The only YAOS file left on the laptop is ~/yaos-garden/backups/garden-20261023-132015-before-yaos.tar.gz. Bench runs now use synthetic vaults shaped like the garden; the garden notes are not copied around.

**Why:** they want problems found in real Obsidian over raw CDP, not with mocks.
**How to apply:**
- The yaos-garden worker/bucket may be used freely for real-Obsidian e2e work.
- Keep the pre-YAOS backup tarball untouched, since it is the owner's original data.
- Don't touch the phone.

Related: [[data-loss-blocks-everything]], [[yaos-open-work]].
