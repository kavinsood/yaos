---
name: yaos-open-work
description: "YAOS work queue as of 2026-10-21: identity-per-store phases 1-4 landed on client-remake-next; what's left (phase 5 hygiene, UI, docs, bigger items, push)"
metadata:
  node_type: memory
  type: project
  originSessionId: c5934c2d-91b9-447d-b1a6-b0c471a9c37e
  modified: 2026-10-23T12:00:00.000Z
---

client-remake-next at 6a1fb3e5 (2026-10-21), nothing pushed. Landed: sim-pipeline port + CI/nightly, all sweep-found fixes, safety net, causal thaw, blob write backoff, adoptable settling, cleanups, doc rewrites, and identity-per-store phases 1–5 (phase 5: 90-day inactivity retirement, grant rotation/fetch, orphan store sweep, rebuild = store reset) plus soak fixes (lost create with synced record; daily-limit catch-up plans) (server grants; per-store identity + grant pairing; predecessor fence/recovery + abandoned-creator rule; removal of wall-clock floor / renumberBlind / frameNoFloor / first-allocation skip, epoch change mints a new identity, per-install data.json fields, clone notice). CLONED-ID and FRAMENO-IDB closed. Design + owner decisions: docs/client-remake/identity-per-store.md §12.1.

Left:
1. BACKLOG DATAJSON-REFETCH (a lost data.json can't be recovered: host/vaultId only live there).
2. Quarantine release control in the UI (BACKLOG QUARANTINE-UI).
3. Done: canonical-markdown.md rewritten; lint 0/0 and gated in CI. Open: possible un-canonicalized text on editor reload (src/engine/compose/boundDisk.ts reload: BOM/CRLF could enter the replica); UI copy mixes "Pair another device" vs lowercased quoted command names after sentence-case fixes.
4. Bigger: iOS spike (also mobile appId/eviction/Keychain questions); PERF-BOOT: merged 2026-10-22 (phone ~32-35 s, was ~41-50 s; one engine per pairing). Next per BACKLOG: feed-apply IDB write before first file. Phone-bench bugs fixed 2026-10-22 (on next since the 82e69809 ff): mirror recovery imported attachment blobRev verbatim so a wiped folder sent nsDelete for attachments (now blobRev 0 = unknown, DESIGN §i.5 step 3); an unpinned KeyReader with a revoked store now registers a successor. The damaged vault DhRpFEw_ was deleted from yaos-relay2-client-e2e (owner-authorized, 2026-10-22). Test real-time scrub landed (82e69809, [[yaos-no-realtime-tests]]); rollTriggerGcGate's below-trigger assert is still weak.
4b. 2026-10-23: client-remake-next @ 9c4a0b55, not pushed: integrate-3 (reclaim/generators/governance + all data-loss fixes) + fix-soak (replayed-rename and stray-bound-view data loss found by the 30-min soak) + schema-fold (one vault schema at init, identity v2–v4 migrations and pre-v2 restore-journal decoding deleted; old vaults must be re-created). Rerun 30-min soak on ec4c4e93: 235 runs, 0 failed. Worktrees left: yaos, yaos-integration, yaos-perf-boot (other session). Open: OR-3 (40k notes + tombstones > 4 MiB ns checkpoint); client-remake = next = origin.
5. Pushed client-remake (= next, 9c4a0b55) on 2026-10-23; CI green (build, client, sim x3). Nightly fires only from `main`. CI runs Node 24 (no native Uint8Array base64); local is Node 26, so test Node-version-sensitive code on 24 too.
6. Done 2026-10-21: leftover worktrees removed (branches kept). Other items are being handled in other sessions (owner, 2026-10-21).

**Why:** single queue for the cross-branch work the owner drives from one conversation.
**How to apply:** pick up from the first not-done item; re-verify against code; never npm ci through symlinked node_modules ([[yaos-worktree-node-modules]]).
