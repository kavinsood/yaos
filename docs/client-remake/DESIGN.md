# YAOS client remake: design

Status: normative for the `client-remake` branch. Owner: architect. Builders implement against this document and
the type-only files it names. A change to a shape in `src/core/types.ts`, `src/core/envelope.ts`,
`src/core/limits.ts`, `src/ports/**`, `src/protocol/**` or `src/engine/store/schema.ts` needs a change here first.

- Relay contract: [relay-wire.md](relay-wire.md). The relay is an opaque, ordered, durable mailbox. The client owns
  all meaning: merging, validation, checkpoint contents, and the namespace.
- Client-side relay assumptions R1–R7 are listed in `src/ports/relay.ts`.
- Conventions:
  - MUST / NEVER are hard rules.
  - `seq` is the relay's vault-wide, contiguous commit sequence within one `vaultEpoch`.
  - `(seq, index)` is the total order of ops: `index` is the op's position inside its frame.
  - All byte layouts use lib0 primitives: `u8`, `varuint` (minimal unsigned LEB128, ≤ 2^53−1), `varstring`
    (varuint UTF-8 length + bytes, decoded with a fatal decoder), `varbytes`, and raw fixed-width bytes (`32B`).
  - "Alternative:" lines record a rejected option in one line.

Contents: [a](#a-invariants) invariants · [b](#b-streams-and-envelopes) streams and envelopes ·
[c](#c-namespace-fold) namespace fold · [d](#d-body-engine) body engine · [e](#e-indexeddb-schema-and-transactions)
IDB · [f](#f-three-trees-planner-merge) three trees · [g](#g-main--worker-protocol) protocol · [h](#h-ports) ports ·
[i](#i-runtime) runtime · [j](#j-shorter-specs) shorter specs · [k](#k-module-layout-and-build-plan) layout and
build plan · [l](#l-simulation-test-plan) simulation · [m](#m-ported-utilities-and-dropped-list) ported utilities.

---

## a. Invariants

Each invariant from report.md is enforced by named structures, not by care.

| # | Invariant | Enforced by |
|---|---|---|
| I1 | Never lose a local edit: it stays in the durable outbox until the receipt. | `outbox` store (§e.1). `T_edit` commits **before** `append` (§e.2). The record is deleted only by `T_receipt` or a late receipt found by `T_read_page`. The outbox mirror side files survive IDB loss (§e.4). Before `T_edit`, the durable copy is the disk file: Obsidian's save for bound notes, and the merge order "Y apply + `T_edit` → disk write" (§e.2) for merges. Poisoned frames are re-derived from disk, never dropped silently (§d.5). Y.Text is never wholesale-replaced (§f.3). |
| I2 | Never destroy a file on disk without a recoverable copy. | `VaultPort` exposes only `trash`, never a permanent delete. Every destructive `DiskOp` carries a CAS precondition (`WritePrecondition`). `conflictCopy` runs before any conflicting overwrite. `intents` store (§e.1). The safety brake counts deletes, trashes and overwrites that shrink a file by ≥ 50 % (§f.5). Fold losers are renamed, never deleted (§c.13). Recovery snapshots are taken before brake approval, epoch migration and IDB recovery (§j.4). |
| I3 | The same log prefix gives the same state everywhere. | Pure fold `FoldNsFrame` over `(seq, index)` (§c). `FOLD` constants in `limits.ts`. Frozen Unicode case folding (§c.2). Duplicate-frame ring plus send window (§c.3). `upgradeRules` halts instead of guessing (§c.10). Canonical `nsFoldV1` checkpoints are verified by re-encode and structural invariants (V1 + V2, §b.5). `cfg` is LWW on `(seq, index)` (§c.11). `snap` is an order-independent join (§j.4). Bodies are Yjs CRDTs. |
| I4 | One device's bad update can't corrupt others. | One ingest gate: verify → decode in scratch → check → apply, or quarantine (§d.6). `quarantine` store; per-doc `frozen`. Body checkpoints are UNIONed into local state, never replace it (§d.7); ns, cfg and snap checkpoints pass V1 + V2 at the gate before they replace a fold (§b.5). A malformed ns frame folds as empty, deterministically. Merges run only against a caught-up CRDT (§f.3). The brake holds mass destruction (§f.5). |
| I5 | Bounded resources per device class (memory, CPU, battery, rows written). | `BUDGETS[deviceClass]` (§i.2). Clean-only LRU residency (§d.1). Frame builder caps (§d.4). Store bounds (§e.3). Send ranks, disk lanes and slices (§i.1). Token bucket and daily soft budget (§i.6). Compaction thresholds (§d.8). No O(document) work per keystroke: frames are `Y.mergeUpdates` of small batches, never `encodeStateAsUpdate`, and nothing rewrites a full doc per edit. |
| I6 | Disk events are hints; a periodic full reconcile is the truth check. | `VaultEvent`s only mark paths dirty. The `LocalEntry` stat cache is confirmed by hash (§f.6). A full reconcile runs every `fullReconcileIntervalMs` and on resume. The planner is a pure function of the three trees (§f.2). Echo suppression only drops events; it never decides anything (§f.4). |

---

## b. Streams and envelopes

### b.1 Envelope

Every relay payload, frames and checkpoints alike, is one envelope (`src/core/envelope.ts`).

```
outer (plaintext)
  u8      formatVersion   = 1
  u8      cryptoSuite     0 = none; 1 = AES-256-GCM (e2ee-design.md; src/core/envelope.ts:23-28)
  varuint keyEpoch        0 when suite = 0
  bytes   sealed          rest of payload; suite 0: inner verbatim
inner (CryptoPort.open(suite, keyEpoch, aad, sealed), then unpad when suite ≠ 0)
  u8      kind            EnvelopeKindCode
  varuint authorNsSeq     author's committed ns coversSeq when the frame was sealed
  varuint flags           initial | adopted | deflate | fromDisk
  varuint frameNo         nsOps/cfgOps: per-(device, stream) counter ≥ 1 (§c.3); every other kind 0
  bytes   content         rest; deflate-raw (fflate) iff flags & deflate
```

- **AAD** (UTF-8 prefix, then the outer header `u8 formatVersion ‖ u8 suite ‖ varuint keyEpoch`, then lib0
  varstrings; `src/core/codec/envelope.ts:174-182`, e2ee-design §7.2):
  - frames: `"yaos/f2" ‖ header ‖ vaultId ‖ stream ‖ deviceId ‖ clientFrameId`;
  - checkpoints: `"yaos/c2" ‖ header ‖ vaultId ‖ stream ‖ varuint coversSeq`.
- **frameNo** must be ≥ 1 for nsOps/cfgOps and 0 for every other kind; anything else is malformed
  (`checkFrameNo`, `src/core/codec/envelope.ts:101-103`, `:157`).
- **Padding.** Suite ≠ 0: Padmé (`data ‖ 0x80 ‖ 0x00*`) inside the AEAD, floor `PADME_FLOOR_BYTES` = 256 B
  (`src/core/codec/padme.ts:1-20`, `src/core/limits.ts:78`, e2ee-design §7.3). Bad padding under a valid tag is
  `bad-padding` (`src/core/codec/envelope.ts:251-252`). Suite 0 never pads.
- **Binding checks** run even with suite 0, where the AAD is unused:
  - the kind must be in `ALLOWED_KINDS[streamClass]`;
  - for a checkpoint, the inner `CheckpointContent.coversSeq` MUST equal the relay's `coversSeq`, else quarantine.
- **Compression.** Deflate the content when it is ≥ 4096 B and deflating saves ≥ 10 %.
- **E2EE.** Suite 1 is specified in e2ee-design.md. Blob addresses are `hex(HMAC-SHA-256(kAddr, sha256))` (`src/ports/crypto.ts:13`, e2ee-design §10.1).
- **Unknown values.** An unknown `formatVersion`, `cryptoSuite` or `keyEpoch` is *non-deterministic* (it depends on
  the reader's version and keys): see §d.6 for what each stream does with it.

### b.2 Streams

| Stream | Class | Frame kinds (plus `checkpoint` for checkpoint envelopes) | Checkpoint encoding | Broadcast | Writers |
|---|---|---|---|---|---|
| `ns` | ns | `nsOps` | `nsFoldV1` | commit-only | every device (planner) |
| `cfg` | cfg | `cfgOps` | `cfgFoldV1` | commit-only | devices with settings sync on |
| `snap` | snap | `snapOps` | `snapFoldV1` | commit-only | devices that upload or delete snapshots (§j.4) |
| `b:<docId>` | body | `bodyUpdate`, `bodyUpdateRef` | `yjsStateV1` / `retired` | provisional + notice | any editor of the note |
| `c:<docId>` | canvas | `canvasUpdate`, `bodyUpdateRef` | `yjsStateV1` / `retired` | provisional + notice | any editor of the canvas |
| `k` | keyring | k records, no envelope (e2ee-design §11.2, `src/engine/keyring/record.ts:93`) | none (read with `preferCheckpoint = false`, `src/engine/runtime/sessionLoop.ts:380`) | commit-only | key-holding or joining devices (`src/engine/keyring/keyringRuntime.ts:248`, `src/engine/compose/keyReader.ts:259`) |

- No stream carries blob bytes. Attachments, oversized updates and snapshot parts go to the `BlobPort` only; the
  log carries only their small records (ns / cfg / snap ops, `bodyUpdateRef`) (§j.1).
- `docId` and `clientFrameId` are 16 random bytes encoded as base64url without padding (22 chars).
  - A `clientFrameId` is never reused, on any stream, ever. The relay does not detect reuse across streams.
- Streams of any other class (`streamClass` "other", `src/core/types.ts:76-84`, the retired `x:` names included)
  are ignored: the cursor still advances and nothing is stored (`src/engine/ingest/gate.ts:117`).
- `k` rows skip the envelope gate (`gate.ts:116-117`) and are stored as key-record rows for the keyring
  (`src/engine/sync/ingestRow.ts:57`, `src/engine/runtime/context.ts:408`).
- Every socket receives every vault-global stream (ns, cfg, snap, `k`). For `b:`/`c:` it receives payloads only for
  the streams it subscribed to, and for rows of its own device; any other `b:`/`c:` row arrives as a skipped
  `(stream, seq)` and is read later (§d.7 "Subscriptions", relay-wire §5.6). A socket that has not subscribed yet
  has the empty set. The cost of a pushed row for a non-resident doc is
  bounded at gate stage 1–2 plus one tail put (§d.6); a skipped row costs one stale mark.

### b.3 `nsOps` content

```
varuint opCount (1..512)
opCount × { u8 tag, varuint bodyLen, body[bodyLen] }
  create(1):       varstring docId, u8 kindCode(1 md, 2 canvas, 3 blob), varstring path, 32B contentHash, varuint size
  rename(2):       varstring docId, varstring path
  delete(3):       varstring docId, varuint baseBodySeq
  restore(4):      varstring docId, varstring path, varuint againstDeleteSeq
  setBlob(5):      varstring docId, 32B hash, varuint size, varuint baseRev
  upgradeRules(6): varuint version
```

- **Malformed frame.** The frame is malformed if any of these hold:
  - truncation, trailing bytes after the last op, or a varuint > 2^53−1;
  - invalid UTF-8;
  - opCount = 0 or > 512;
  - a docId that is not a 22-char base64url string;
  - an unknown tag or kindCode.
  - A malformed frame folds as an **empty frame**: it enters the dedupe ring and changes nothing else.
- **Forward-compatible fields.** Bytes after the known fields *inside* an op body are ignored. They are reserved
  for optional fields that never affect the fold.
- **Op-level problems are not malformation.** An invalid path, for example, makes only that op `ignored`.
- **Op identity.** An op's identity is `(deviceId, clientFrameId, index)`. Frame-level dedupe (§c.3) makes every op
  idempotent, even when the relay re-commits a resend at a new seq.

### b.4 Other contents

- **`bodyUpdate`, `canvasUpdate`.** Yjs update v1 bytes. A frame is `Y.mergeUpdates` of a small batch (§d.4).
- **`cfgOps`.** `varuint opCount (1..512)`, then `{u8 tag, varuint bodyLen, body}` per op:
  - `jsonSet(1)`: `varstring file, varstring key, varstring valueJson`
  - `jsonDel(2)`: `varstring file, varstring key`
  - `filePut(3)`: `varstring file, u8 contentTag`, then `varbytes bytes` (tag 1, inline) or `32B hash, varuint size`
    (tag 2, blob), then `varstring pluginVersion` (`""` = null)
  - `fileDel(4)`: `varstring file`
  - `pluginSet(5)`: `varstring pluginId, u8 enabled`
  - `pluginDel(6)`: `varstring pluginId`
  - Malformation rules are the same as `nsOps`.
- **`snapOps`** (`src/core/snap/record.ts`). `varuint opCount (1..16)`, then `{u8 tag, varuint bodyLen, body}` per op:
  - `put(1)`: `u8 recordVersion`; version 1 is `varstring snapshotId, varuint createdAtMs, varstring deviceLabel,
    varstring reason, u8 format, varuint fileCount, varuint totalBytes, 32B bundleDigest, varuint partCount
    (1..512)`, then per part `32B address, varuint size, 32B sha256`. At most 48 KiB per record;
  - `del(2)`: `varstring deviceId, varstring snapshotId`;
  - `floor(3)`: `varuint createdAtMs` (the author's snapshots created before it are deleted).
  - Malformation rules are the same as `nsOps`, plus every bound in §j.4. A put with an unknown `recordVersion` is
    not malformed: the fold ignores it and reports it.
- **`bodyUpdateRef`.** `32B sha256(update bytes), varuint size`.
  - The update bytes live only in the `BlobPort` (sealed, at `CryptoPort.blobAddress(sha256)`), never on the log.
  - The ref frame is built after the blob put (`buildBodyFrames`, `src/engine/body/frames.ts:87-95`). A failed put
    still emits the ref: the sender's R3 gate re-PUTs from the outbox record's content before it sends the ref (§j.1).
- **Kind code 6** is retired (it was the log blob carrier) and never reused; a row of kind 6 is malformed
  (`src/core/envelope.ts:36`).

### b.5 Checkpoints

Checkpoint envelope content: `u8 encoding, varuint coversSeq, varuint foldRulesVersion, bytes state`, sealed with
the checkpoint AAD and written with `putCheckpoint` (an HTTP CAS, ≤ `maxCheckpointBytes` = 4 MiB). Correctness
never depends on a checkpoint existing: a stream without one just costs more rows to read.

**Body and canvas (`yjsStateV1`).**
- The state is `Y.encodeStateAsUpdate(scratch)`, where `scratch` is a fresh `Y.Doc({gc: true})` loaded with exactly
  the committed rows of the stream with seq ≤ coversSeq: the local snapshot, then tail rows ≤ coversSeq (§d.8).
  Outbox frames and adoptables are never included.
- Verification on receipt: gate stages 1–2 and the coversSeq binding.
- The checkpoint is then **unioned** with local state (§d.7), so it can never remove content a reader already has.
- Alternative: verify body checkpoints by digest. Rejected: the union already protects every caught-up reader, and
  a digest needs the rows the checkpoint exists to replace.

**Namespace (`nsFoldV1`).** The state is the canonical encoding of `NsFoldState`. The envelope deflates it.

```
varuint formatVersion (= 1)
varuint foldRulesVersion
varuint coversSeq
varuint entryCount
entryCount × (ascending docId, UTF-16 code-unit order)
  varstring docId
  u8  kindCode            1 markdown, 2 canvas, 3 blob
  u8  state               1 live, 2 deleted, 3 merged
  varstring path
  varuint createdSeq
  varstring createdBy
  varuint lastTouchSeq
  varuint deletedSeq      0 unless deleted
  varuint deleteBaseBodySeq  0 unless deleted
  32B createHash
  varuint createSize
  u8  hasBlob             1 iff kind = blob and state != merged; then 32B hash, varuint size, varuint rev
  u8  hasAlias            1 iff state = merged; then varstring aliasOf
varuint deviceCount
deviceCount × (ascending deviceId)
  varstring deviceId
  varuint n (1..64)
  n × varstring clientFrameId   oldest first
(frameNo replay windows, e2ee-design §8.2)
varuint stubCount             pruned-delete stubs (§c.9 "Pruned docs"), at most PRUNED_STUB_CAP
stubCount × (ascending (prunedSeq, docId))
  varstring docId
  varuint prunedSeq − previous stub's prunedSeq (first: prunedSeq)   prunedSeq: the frame whose fold pruned it
  varuint zigzag(prunedSeq − deleteBaseBodySeq)                      2d if d >= 0, else −2d − 1
```

`pathKey`, `byPathKey`, `folderRefs` and `tombstones` are derived (`NsFoldIndex`) and never encoded.

A peer **verifies** an ns checkpoint before using it. The ingest gate runs both checks on every remote ns
checkpoint (`gateCheckpoint`, `src/engine/ingest/gate.ts`, via `verifyNsCheckpoint`, `src/core/ns/verify.ts`), and
catch-up reads (`src/engine/sync/catchUp.ts`) are the only place a remote checkpoint is adopted:

1. **V1, canonical form.** Decode, re-encode, and compare byte-for-byte. This rejects non-minimal varints, unsorted
   entries, duplicate docIds and trailing bytes.
2. **V2, structural invariants.** All of these must hold:
   - every docId is valid;
   - live and deleted entries satisfy `kindAllowedAtPath(kind, path)`, and every path is valid (§c.2);
   - state-specific fields are consistent;
   - every `aliasOf` exists and is not itself merged;
   - all seqs ≤ coversSeq, and `createdSeq ≤ lastTouchSeq`;
   - live pathKeys are unique, and no live file key equals a live folder prefix key;
   - all live entries under one folder key share its display casing;
   - tombstones ≤ `TOMBSTONE_CAP`, and each ring holds 1–64 unique non-empty ids (not necessarily 22-char ids: a
     malformed or gate-failed row enters the ring with whatever `clientFrameId` the relay committed, §b.3, §c.3);
   - `foldRulesVersion` ≤ the reader's known rules (`FOLD_RULES_VERSION`), else the gate fails as a newer writer
     (below), and the header's `foldRulesVersion` equals the state's;
   - inner coversSeq equals the relay's coversSeq.

A failure is a gate failure, of one of two kinds (`GateFail.newer`, `src/engine/ingest/gate.ts`):

- **Newer writer** (reason `envelope-version`, reader-dependent, `newer`): the checkpoint holds what only a newer
  client reads. For every checkpoint: an encoding byte above the known `CheckpointEncoding`s (an encoding this
  build knows but the wrong one for the stream is still `kind-not-allowed`). For ns, cfg and snap: a state
  `formatVersion` above 1 (checked before any decode) or a `foldRulesVersion` above the reader's known rules
  (`KnownRules`: `FOLD_RULES_VERSION`, `CFG_FOLD_RULES_VERSION`, `SNAP_FOLD_RULES_VERSION`; tests raise them through
  `EngineTuning.knownRules` to play an upgraded client), in the header or in the ns state. Catch-up halts the fold
  at the checkpoint in `upgrade-required` (§c.10, §d.7). It is never disputed.
- **Bad bytes** from a writer of this version: `decode-failed` (V1), `checkpoint-mismatch` (coversSeq) or
  `checkpoint-invariant` (the rest of V2). Catch-up treats any of them as a disputed checkpoint: it re-reads the page
  without the checkpoint, and if the rows below it are gone it freezes the stream `checkpoint-disputed` (`readStream`,
  catchUp.ts).

A checkpoint that fails the envelope stage for a reader-dependent reason other than a newer writer (a key, a pin,
`k` not judged yet) is neither: it waits (§d.7). On a 40k-entry (4.2 MiB) state the gate takes about 285 ms, against
about 200 ms for V1 alone; both are linear.

No device compares fold digests with another: a checkpoint that passes V1 + V2 but is not the fold of its rows (a
buggy writer, or a hostile one holding the vault key) is adopted by every device that reads it, and nothing raises
an alarm. A fresh device could not check it anyway: the relay GCs the rows below it.

A writer's checkpoint header carries the `foldRulesVersion` of the state it encodes (`FoldCandidate.rulesVersion`;
for ns the state's own version, which `upgradeRules` moves), not the build's constant: a newer build on a vault
still at rules 1 writes rules 1, which every reader adopts.

Checkpoints are written only at **candidate** seqs (§d.9). An ns row `s` is a candidate iff
`floor(s / 1000) > floor(prev / 1000)`, where `prev` is the fold's coversSeq before `s` (`isCandidateSeq`,
`src/core/ns/candidate.ts`). Every device that folds `s` evaluates this the same way.

**Settings (`cfgFoldV1`).** Same shape as `nsFoldV1`:
- header `varuint formatVersion, varuint coversSeq`;
- the device ring section;
- `json` registers sorted by key;
- `files` sorted by path;
- `plugins` sorted by id.

Each register is `value? (u8 present + bytes), varuint seq, varuint index, varstring deviceId`. Verification is
V1 + V2 at the gate (`verifyCfgCheckpoint`, `src/core/cfg/verify.ts`): rings as in ns; every register key and value
valid; every version `1 ≤ seq ≤ coversSeq`, `index < 512`, unique across registers, one deviceId per seq; header
`foldRulesVersion` from `CFG_FOLD_RULES_VERSION` to the reader's known cfg rules (above: a newer writer; below: bad
bytes).

**Snapshot index (`snapFoldV1`, encoding 5).** Header `varuint formatVersion, varuint coversSeq`, then floors
sorted by deviceId, dels sorted by key and records sorted by key (key = `deviceId/snapshotId`; a record is
`varstring deviceId, varbytes put body`). Verification: strict decode (every id, record and bound), then the
canonical re-encode must be byte-identical; `foldRulesVersion` ≤ the reader's known snap rules (`SNAP_FOLD_RULES_VERSION`
= 1; above: a newer writer), and the inner coversSeq equals the relay's.
There is no separate invariant checker: the strict decoder is the snap index's V2.

**`retired`**. An empty state at coversSeq = the stream's `lastSeq`: a checkpoint at `lastSeq` retires the relay
stream (server H7: every segment and the open rows go, gcSeq = lastSeq; the head row and the small checkpoint stay).
It is written only for the `b:`/`c:` stream of a **dead** doc, on positive evidence (`src/engine/body/retire.ts`
`deadReason`):
- **merged**: the committed entry is a merged alias (final; ops on it are redirected);
- **pruned**: no committed entry but a record of its deleted entry's prune: the committed state's pruned-delete stub
  (§c.9, `NsFoldState.pruned`), or the delete base this device's own fold kept when it removed the entry
  (`StreamRecord.prunedDeleteBase`; docIds are never reused and a restore of a pruned docId is ignored, so nothing
  revives it); and the fold provably saw every ns row up to the stream's last row: the ns stream is caught up and
  not frozen, the fold has no gap (`FoldRuntime.gap`), the vault cursor accounts for every seq up to that row, and
  no own create of the doc is pending.

Absence is not evidence: a doc with no entry and no record of a prune is never retired. Its create may not be folded
yet (a body row can commit before its create's ns row, e.g. a create refused and re-sent: sim suite-1 seed 264
retired such a canvas body and lost the canvas), its stub may have aged out of `PRUNED_STUB_CAP` on a device that
never folded the prune, or it was a merged alias pruned (they leave no stub). Such a stream stays on the relay and
the device: a cost, never a loss.

A deleted doc is not dead: its body stays for a restore (§c.7) and its stream is checkpointed like any other.
The ingest gate takes a `retired` checkpoint only on `b:`/`c:` and only with an empty state (`kind-not-allowed` /
`decode-failed` otherwise, `src/engine/ingest/gate.ts:220`). Catch-up adopts nothing from one: the reader's replica
stays as it is, rows above coversSeq (a late writer's) still apply, and it counts `diag checkpoint-retired`
(`src/engine/sync/catchUp.ts:181`). Writer, duty, batched refresh, grace and local drop: §d.9.

### b.6 Size rules and splitting

| Item | Limit | Rule |
|---|---|---|
| Sealed envelope | `maxFrameBytes` (1 MiB; larger closes the socket with 1009) | Content ≤ `MAX_FRAME_CONTENT_BYTES` (1 MiB − 32 KiB, `src/core/limits.ts:60`, leaving room for padding, the headers and AEAD). |
| ns frame | ≤ 512 ops, ≤ 256 KiB content | The planner splits; ops for one doc stay in plan order across frames. |
| cfg frame | ≤ 512 ops, ≤ 256 KiB | `filePut` content > 64 KiB goes as a blob ref (§j.3). |
| snap frame | ≤ 16 ops, records ≤ 48 KiB | One upload is one frame: `put` plus an optional `floor` (§j.4). |
| Body frame | soft 256 updates / 64 KiB | Holds whole updates. A single update may exceed 64 KiB. |
| Initial content of a new note | `INITIAL_INSERT_CHUNK_CHARS` = 192 Ki UTF-16 units | Inserted as consecutive transactions of ≤ 192 Ki units: one update, one frame (flag `initial`) each, so ≤ 576 KiB UTF-8. |
| Any single update > content limit after deflate | `MAX_INLINE_UPDATE_BYTES` = `MAX_FRAME_CONTENT_BYTES` | `bodyUpdateRef`: the bytes go to the `BlobPort` only, the log carries the 32 B sha256 + size. No blob store, or larger than its cap (`storePlaintextCap`): the doc is frozen `oversize-local` (`src/engine/body/frames.ts:87`, `src/engine/runtime/docRuntime.ts:153-159`), the disk file is left untouched, and a notice is shown. |
| Checkpoint | `maxCheckpointBytes` (4 MiB) | Larger: skip. The stream keeps its rows. An ns state > 4 MiB (roughly 40k entries) is open risk OR-3. |
| Attachment | min(`settings.maxAttachmentBytes`, `storePlaintextCap`): `BlobPort.maxBlobBytes` is the relay's `maxBlobUploadBytes` (100 MB); under suite 1 what fits once sealed (98566143); 0 without a blob store | Larger: not synced, never deleted, notice. A PUT answered 413 refuses that blob (notice, no retry). No store: no attachment is synced, silently (§j.1). |
| Snapshot part | `min(8 MiB, ⌊maxBlobBytes × 7/8⌋)`; ≤ 512 parts, zip ≤ 320 MiB | Parts go to the `BlobPort` only, never to the log (§j.4). |

---

## c. Namespace fold

The namespace is a replicated state machine: `NsFoldState` is the fold of every committed `ns` row in `(seq,
index)` order. A writer is never rejected. Conflicts resolve deterministically inside the fold, and each device's
planner reacts to the outcome for its own ops (§c.13). WP-A implements `FoldNsFrame` in `src/core/ns/fold.ts`. It
is pure and total: it never throws on a decoded `NsFrame` and never reads clocks, randomness or Map insertion order.

### c.1 State

- `NsFoldState`: `formatVersion`, `foldRulesVersion`, `coversSeq`, `entries: Map<DocId, NsEntry>`, `recentFrames:
  Map<DeviceId, ClientFrameId[]>`, `replay`, `pruned: Map<DocId, NsPrunedStub>` (§c.9 "Pruned docs").
- `coversSeq` is the seq of the last folded ns row, or of the checkpoint the state came from. It is never advanced by
  feed pages or by rows of other streams.
- **Entry states.**
  - `live`: occupies its pathKey.
  - `deleted`: keeps its last path, `deletedSeq` and `deleteBaseBodySeq`, and is restorable.
  - `merged`: an alias of `aliasOf` (an identical duplicate create, §c.5). Ops on it are redirected.
- `lastTouchSeq` is the seq of the last effective op on the entry (create, rename, restore/revive, setBlob or delete).
  Precondition ops compare it with their `authorNsSeq`.
- **`NsFoldIndex`** is rebuilt from `entries`:
  - `byPathKey`: live entries only;
  - `folderRefs`: for every folder prefix of a live path, the shared display casing and the count of live entries
    beneath it;
  - `tombstones`: count of deleted + merged entries.
- **Determinism rule.** Any iteration over entries that can affect the result MUST be in ascending docId order.

### c.2 Paths

A path in an op is **valid** iff all of these hold:

- `path === path.normalize("NFC")`;
- every code point is assigned in Unicode 15.1 (a frozen range table), which makes NFC and case folding stable
  across JS engines;
- it has 1..n segments separated by `/`, with no leading or trailing `/`;
- no segment is empty, `.` or `..`, and no segment starts with `.` (dot-folders and the config dir are not
  indexed by Obsidian; settings ride `cfg`);
- no character from `FORBIDDEN_PATH_CHARS` (`\ * " < > : | ?`), no C0 control and no DEL;
- every segment is ≤ 255 UTF-8 bytes and the whole path is ≤ 1024 bytes;
- no segment's stem (the text before the first dot) case-insensitively equals a `RESERVED_STEMS` entry;
- no segment ends with `.` or a space.

`pathKey(p) = NFC(caseFold15_1(NFC(p)))`, using the full case folding of Unicode 15.1 CaseFolding.txt (status C+F),
frozen as a generated table in `src/core/paths/pathKey.ts`. It is always case-folded, even on case-sensitive
filesystems, so a vault stays portable.
- Alternative: per-device case sensitivity. Rejected: the fold must be identical everywhere.
- Alternative: `String.prototype.toLowerCase`. Rejected: its results vary with the engine's Unicode version.

`kindOfPath(p)`: `.excalidraw.md` → blob, other `.md` → markdown, `.canvas` → canvas, anything else → blob, matching the extension
ASCII-case-insensitively. Changing a file's extension in a way that changes its kind is planned as delete + create.
The Excalidraw compound extension is preserved when suffixing names (including conflict copies).
Its Markdown container holds an encoded scene, so saves sync as exact whole-file versions through blob CAS / keep-both,
never as character CRDT updates. Concurrent saves keep both complete native files.
Ordinary `.md` names with an `excalidraw-plugin` YAML frontmatter key are also
classified as blob from their bytes in the worker, including when making and
verifying snapshots. Namespace rules v2 permit blob entries at Markdown paths;
other kind/path mismatches remain invalid. Frontmatter parsing runs off main.
Changing an existing file's content classification replaces its namespace identity
before publishing the new format. Pending local body frames drain first. A change
in the old text body's `remoteSeq` (other devices only), or the old blob's revision,
retains the old document under a conflict name; otherwise the old identity is
deleted. The new file is created with its new kind. A content-job read that finds
an opaque drawing after its plan was made refuses the text merge and re-scans.
For an opaque replacement, `prepareBlob` uploads and confirms the bytes before
the old identity's retirement and the replacement create submit in one namespace
batch. Both identities remain blocked while preparation or editor handoff waits.
Peers carry the old Markdown file's exact fingerprint into the new blob's synced
baseline (`rebind.opaqueReplacement`), retaining the file until a fingerprint-CAS
overwrite can land. A concurrent old-format branch keeps its own file kind.
Native `bodyReload` and bind uploads that discover opaque content detach from
character collaboration (`docRetarget/opaque`, host protocol v7). Saved conversion
input produces no conflict; unabsorbed editor text is kept before retiring it.

### c.3 Frame-level rules

For each committed ns row, in seq order:

1. **Open and decode.**
   - Envelope failures that depend on the reader (unknown suite/keyEpoch, auth failure, unsupported
     `formatVersion`) **halt** the ns fold at this row, with the rows kept in `tail` (stored unopened,
     `LOCAL_FLAG_UNOPENED`). A `formatVersion` or suite byte this build does not know is a newer writer: the halt
     is an upgrade halt (`FoldHalt.upgrade`, phase `upgrade-required`, §c.10). The rest wait for keys or `k`
     (phase `key-missing` when the write gate says so). Unopened rows are re-gated on every session start and after
     every keyring change (`regateUnopened`, `src/engine/runtime/quarantineRelease.ts`), so an upgraded client or
     new keys lift the halt.
   - Deterministic decode failures make the frame malformed (§b.3), which folds as an empty frame.
2. **Dedupe.** If `clientFrameId ∈ recentFrames[deviceId]`, emit one frame-level event `ignored/duplicate-frame`
   and stop. Otherwise append the id and trim the ring to `NS_DEDUPE_RING` (64), oldest out.
   - **Replay window** (ns and cfg, e2ee-design §8.2), checked after the ring hit test and before the append, for
     frameNo `f` ≥ 1 only (`src/core/ns/fold.ts:277-286`, `src/core/cfg/fold.ts:210-219`). Per device: right edge R and
     a `REPLAY_WINDOW` (64)-bit bitmap (`src/core/replayWindow.ts:30-35`). `f ≤ R − 64` → `ignored/replay-stale`;
     a set bit → `ignored/replay-duplicate`; either sets `coversSeq = seq` and changes neither ring nor window.
     An accepted frame updates both. frameNo 0 on an nsOps/cfgOps envelope is a decode failure (§b.1); a row that
     failed the gate is stored with frameNo 0 (`src/engine/sync/ingestRow.ts:79-81`), folds as empty and never
     touches the window.
3. **Fold.** Fold each op in index order (§c.5–§c.10). Each op emits one `NsFoldEvent`.
4. **Prune** if needed (§c.9).
5. Set `coversSeq = seq`.

**Why the ring is exact.** The relay dedupes resends only within a recent window (relay-wire §5.4, §12). The
writer-side **send window** closes the gap:
- an own ns frame with frameNo `f` may be sent only when every own frame of the stream with frameNo ≤
  `f − NS_SEND_WINDOW` (32) is receipted (`src/engine/body/sender.ts:353-369`, `src/core/limits.ts:32`);
- so a resend of `k` can only happen while fewer than 32 later own frames exist, and `k` is still among the device's
  newest 64 ids;
- after a receipt a frame is never resent.

The same ring and window apply to `cfg`. `snap` needs no ring: its fold is a join, so a duplicate row changes
nothing (§j.4). On reconnect the engine first catches up `ns`, `cfg` and `snap`; own frames found there are late
receipts. Only then does it resend what remains (§d.7), so duplicates are rare even before the ring.

### c.4 Placement (create, rename, restore, revive)

`place(requested, entry, mode)` computes the final path for an entry that has already been removed from the
index. `mode` is one of `create`, `rename`, `caseOnlyRename` or `revive`. Steps:

1. **Ancestors**, left to right. For segment `i` (excluding the leaf), let `k = pathKey(out[0..i])`:
   1. **Ancestor is a live file** (`byPathKey.has(k)`): replace `out[i]` with `${seg} (${n})` for the smallest
      n ≥ 2 whose prefix key is not a live file. Folders get no extension split.
   2. **Folder exists with different casing** (`folderRefs.get(k)` has a display whose last segment ≠ `out[i]`):
      - `caseOnlyRename` → **recase**: rewrite the display prefix of every live entry under `k` (in docId order;
        `lastTouchSeq` is unchanged) and update `folderRefs`;
      - any other mode → set `out[i]` to the existing casing.
      - This is the casing rule: all live entries under one folder key share one display casing; the newest
        case-only rename sets it.
      - Alternative: never recase. Rejected: Obsidian folder case renames would revert on every device.
2. **Leaf.** Let `k = pathKey(out)`. There is a collision if `byPathKey` holds another doc at `k`, or `folderRefs`
   holds `k` (a folder with live children).
   - **create only, identical duplicate.** If `byPathKey.get(k) = W` with `W.kind = kind` and `contentHash ∈
     {W.createHash, W.blob?.hash}`, return `merged(W)`.
   - **Otherwise suffix the leaf.** Let `ext` be the leaf's last `.xxx` (when the dot is not at position 0), and
     `stem` the rest. Try, in order:
     - `${stem} (${n})${ext}` for n = 2..`MAX_SUFFIX_N` (10000);
     - `${stem} (${docId.slice(0, 8)})${ext}`;
     - `${stem} (${docId})${ext}`.
     - The first candidate whose key is neither a live entry nor a live folder wins.
     - If the segment or the path is over its byte limit, drop code points from the end of `stem`, then strip
       trailing dots and spaces. If the stem becomes empty, move to the next candidate form.
   - If every candidate fails, the op is `ignored/invalid-path`.
3. **Outcome.**
   - `applied` if `out = requested`;
   - `suffixed{requestedPath, finalPath}` otherwise, including casing-only adjustments;
   - `revived{finalPath}` for revive and restore;
   - `merged{into}` for an identical duplicate.

First-in-seq wins: whoever occupies a key first keeps it, and later ops get suffixed. No op ever displaces a live
entry.

### c.5 create

Checks, in order:
1. The docId already exists, in any state → `ignored/duplicate-docid`.
2. The path is invalid → `invalid-path`. `!kindAllowedAtPath(kind, path)` → `kind-mismatch`.
3. Call `place(path, mode=create)`.

Results:
- **New entry** (applied or suffixed): `{state: live, createdSeq: seq, createdBy: deviceId, lastTouchSeq: seq,
  createHash, createSize, blob: kind = blob ? {hash, size, rev: seq} : null}`.
- **Merged into W**: a new entry `{state: merged, aliasOf: W.docId, path: W.path, lastTouchSeq: seq, blob: null}`.
  W is unchanged.

**Identical duplicate creates** are the onboarding case: two devices import the same vault concurrently. Each
identical file merges, so there are no conflict copies, no extra body rows (held initial body frames of merged docs
are never sent, §d.4: onboarding creates hold their frames, live ones do not) and no disk ops. The merged doc's own
frames stay in the outbox (I1): an edit typed into the loser after its create is held with them, and when the
editor's save died with the app they are its only copy. The planner first merges a loser whose replica moved past
its sync point into its file (`reconcileContent` of the loser), then rebinds; the frames leave with the loser's stream
(`T_drop_stream`, §d.9), which waits until no synced record or intent names the doc (sim suite-1 seed 1). Only files that really
differ are suffixed. When W was edited after its create, the loser may still match W's *current* body; the planner's
identical-loser collapse handles that (§c.13).

### c.6 rename

1. Redirect if the entry is merged (target = `aliasOf`).
2. The docId is unknown → `unknown-docid`.
3. The path is invalid → `invalid-path`. `!kindAllowedAtPath(kind, path)` → `kind-mismatch`.
4. **Target is deleted.**
   - If `authorNsSeq < deletedSeq`, the author had not seen the delete, so the rename wins: **revive** with `place(path,
     revive)`. Set `state = live`, `deletedSeq = deleteBaseBodySeq = 0`, `lastTouchSeq = seq`. Outcome `revived`.
   - Otherwise → `stale-revive`.
5. `path === entry.path` → `noop`.
6. Otherwise remove the entry from the index and call `place(path, pathKey(path) = entry.pathKey ? caseOnlyRename :
   rename)`. Set `lastTouchSeq = seq`.

Concurrent renames of one doc are LWW in seq order. Renames are never merged with other entries; collisions suffix.

### c.7 delete, restore, edit-beats-delete

**delete.**
1. Redirect.
2. Unknown → `unknown-docid`.
3. Already deleted → `already-deleted`.
4. `authorNsSeq < lastTouchSeq` → `stale-delete`: the author did not see the latest create, rename, restore or
   setBlob, so the rename wins.
5. Otherwise set `state = deleted`, `deletedSeq = seq`, `deleteBaseBodySeq = op.baseBodySeq`, `lastTouchSeq = seq`,
   and remove the entry from the index. Outcome `deleted`.

**restore.**
1. Redirect.
2. Unknown → `unknown-docid`.
3. Not deleted → `not-deleted`.
4. `deletedSeq ≠ againstDeleteSeq` → `restore-not-current`.
5. Otherwise revive with `place(op.path, revive)` and set `lastTouchSeq = seq`.

The first valid restore wins; later restores are no-ops by rule 3.

**Edit beats delete.**
- Every body and canvas frame carries `authorNsSeq`. Body rows of a deleted doc are still ingested, so a restore
  brings back the latest content.
- The **restore condition** for a deleted doc D holds when some body row of D has `seq > D.deleteBaseBodySeq` and
  `authorNsSeq < D.deletedSeq`: an edit the deleter had not seen.
- **Primary duty.** The author of such a row emits `restore{D, D.path, againstDeleteSeq: D.deletedSeq}` as soon as it
  folds the delete, provided its `streams[b:D].lastOwnSeq > deleteBaseBodySeq` or it has pending body frames for D.
- **Fallback duty.** Any other device that sees the condition, at fold time or at row ingest, schedules a check after
  30 s plus `hash(deviceId, D) mod 30 s`. If D is still deleted with the same `deletedSeq`, it emits the restore.
- Detection is cheap: the feed's per-stream `lastSeq` is compared with `deleteBaseBodySeq`.
- Locally, the planner also rematerializes when the remote content changed since the sync point and the local file is
  missing (§f.2).
- **Pruned before the restore.** A delete pruned (§c.9) before its restore commits leaves `unknown-docid` for the
  restore. The duty then outlives the entry on the author's device and re-creates the doc from its file under a
  fresh docId (§c.9 "Pruned docs").

### c.8 setBlob

1. Redirect.
2. Unknown → `unknown-docid`.
3. `kind ≠ blob` → `not-blob`.
4. **Deleted.** If `authorNsSeq < deletedSeq`, revive at `entry.path` via `place(revive)`, set the blob
   unconditionally to `{hash, size, rev: seq}` and the outcome to `revived`. Otherwise → `stale-revive`.
5. **Live.**
   - `hash = blob.hash` → `noop`;
   - `baseRev ≠ blob.rev` → `rev-mismatch`;
   - otherwise set `blob = {hash, size, rev: seq}` and `lastTouchSeq = seq`.

Concurrent attachment changes **keep both**. The loser sees `rev-mismatch` on its own op. Its planner then
conflict-copies its local bytes to a new name and creates that doc, and fetches the winner's bytes into the original
path (example E8).

### c.9 Tombstones and pruning

- After each frame, if `tombstones > TOMBSTONE_CAP` (20000), remove deleted and merged entries in ascending
  `(lastTouchSeq, docId)` order until `tombstones = TOMBSTONE_CAP − TOMBSTONE_PRUNE_HYSTERESIS` (19000).
- Before removing a deleted entry, every merged alias pointing at it is pruned first, in the same pass, so aliases
  never dangle.
- One frame-level event `pruned{docIds, entries}` is emitted; `entries` are the removed entries as they were (a
  deleted one keeps its `deleteBaseBodySeq` there, "Pruned docs" below).
- Each removed deleted entry leaves a **stub** in the state, `pruned[docId] = {deleteBaseBodySeq, prunedSeq}`
  (encoded in `nsFoldV1` with both seqs as small deltas: ~21 bytes deflated, nearly all the docId's entropy). Merged
  aliases leave none. When there are more than `PRUNED_STUB_CAP` (20000) stubs, the oldest by `(prunedSeq, docId)`
  go. A stub is not an entry: ops on its docId stay `unknown-docid`.
  - Size: the cap keeps the stubs at <= 448 KiB of the 4 MiB checkpoint cap (§b.6). A 20000-note vault with
    `TOMBSTONE_CAP` tombstones is 3.04 MiB deflated, 3.44 MiB with a full stub pool (`src/core/codec/folds.test.ts`
    asserts <= 3.75 MiB). A 40000-note vault is over the cap without any stubs (OR-3).
  - With `TOMBSTONE_CAP`, a device behind by up to ~40000 prunes still finds every base: in an entry or a stub.
- Later ops on pruned docIds are `unknown-docid`.
- The pruned deleted docs' `b:`/`c:` streams are retired (§b.5, §d.9): the device whose frame pruned them puts the
  `retired` checkpoint (any other after a short grace), every device that folded the prune or holds the stub learns
  it by a batched refresh and drops their local records. A
  pruned merged alias (no stub) keeps its stream unless it was retired while its merged entry stood.
- `TOMBSTONE_CAP` and `TOMBSTONE_PRUNE_HYSTERESIS` are fold rules: every device folds with the same values.
  `EngineTuning.nsPrune` (`src/engine/runtime/options.ts:57`) carries them for the sim only (one draw per run for
  every device and the oracle, `src/sim/run.ts` `pruneWorld`); production never passes engine tuning.
- A long-offline device that still holds a pruned doc is handled by the planner row "absent/pruned" (§f.2). An
  absent doc this device never saw committed (`S.nsTouchSeq = 0`) is not taken for pruned (§f.2).
- **Pruned docs keep their restore duty.** Pruning removes what edit-beats-delete needs: a restore names the
  docId and `againstDeleteSeq`, and the fold answers `unknown-docid` once the entry is gone. A delete can be pruned
  before any restore commits: in the frame that made it (a mass delete larger than `CAP − HYSTERESIS`, an epoch reset
  whose migrated losers collapse by `nsDelete`, §c.12), or before a device that was offline or backgrounded folds it.
  No fold rule can hold the prune until every restore is in: the restore condition reads body rows the ns fold never
  sees, and a device with uncovered rows can come back after any number of seqs. So the duty moves to the device:
  - the fold keeps each pruned entry's delete base in its stub (above), so the base travels in every ns checkpoint:
    a reader that adopts a checkpoint past the delete and its prune (it had the doc live, or never folded it) reads
    the base there;
  - when this device's committed fold removes a deleted entry (a `pruned` event, or an ns checkpoint adopted past it:
    the deleted entries of the state before that the state after lacks), the removed entry is kept in memory in the
    same step (`NsRuntime.removedDeletes`), so no view sees the doc gone without its base. Its `deleteBaseBodySeq`
    then goes onto the doc's `b:`/`c:` stream record (`StreamRecord.prunedDeleteBase`, made if this device has none
    yet; `src/engine/runtime/context.ts` `keepRemovedDeletes`) before the fold is reported, queued ahead of any later
    snapshot of the fold (a crash in between refolds the rows and keeps it again). The record lives while a synced
    record names the doc (`Repo.tDropStream` refuses), which is as long as the planner can still trash the file, so
    a device that folded the prune keeps the base after its stub aged out;
  - the view (`src/engine/compose/logPort.ts`) gives a doc it no longer holds a **restore duty** by §c.7's
    condition against that base, as for a deleted entry: rows past it, own (`lastOwnSeq`) or any (`remoteHeadSeq`:
    the fallback duty; it covers rows whose author is gone, e.g. own rows of an earlier store of this install after
    an IndexedDB loss, which are not `lastOwnSeq`), or own body frames still to send (`src/core/ns/pruned.ts`
    `prunedRestoreDuty`). The base comes from, first match: the committed entry (a doc only the optimistic view
    pruned, an own pending frame's prune), the kept base, the stub. A committed merged entry has no base: own rows
    only, all of them (the winner holds the rest). Nothing known (a pruned merged alias, whose only synced record is
    its creator's, with its create's own rows; or a stub aged out and this device never folded the prune): any row is
    a duty, and the file is re-created;
  - the planner's pruned row never trashes a file with a restore duty: it re-creates it under a fresh docId with
    the file's content (§f.2). The doc comes back as edit-beats-delete would have brought it back, under a new id.
    The file holds this device's rows only once it is synced at the replica's body version: the view hands the
    replica's version of each such doc (`RemoteView.prunedBody`), and while it differs from `S.bodyVersion` (an edit
    a bound editor never saved before a crash, rows from elsewhere) the row runs `reconcileContent` under the old id
    first (`acquireBody` opens a pruned doc's replica for it), and the re-create follows from the merged file.
  - **Invariant.** Body rows of a doc that the doc's delete did not cover (seq > `deleteBaseBodySeq`, or not yet
    committed) are never trashed on their author's device because the delete was pruned, and a device that saw such
    rows re-creates from its file too. Every device with the duty re-creates: copies of the same text fold
    `merged` into the first (§c.5); a device whose file lacks rows it had not read yet makes a suffixed copy. The
    worst cases are such a copy and a resurrection (a merged alias's author whose file the winner does not own; a
    doc a device knows nothing of: more than ~40000 deletes pruned while it was away), never a loss.
    The rule needs no author to come back: whoever holds the doc's synced record and its rows judges them against
    a base it always has (entry, kept base or stub) or, lacking all three, keeps the file.
  - Alternative: hold a deleted entry from pruning for some ns-seq horizon. Rejected: no horizon bounds an offline
    device, and the sim's goal-0 caps (every delete pruned in its own frame) need the device rule anyway.
  - Alternative: keep stubs forever, or 100000 of them. Rejected: the state would grow with every delete (100000
    stubs are ~2 MiB, enough to push a 20000-note vault over the checkpoint cap); past the stub cap the "nothing
    known" rule is never a loss, only a rare resurrection. Short docId fingerprints instead of docIds: rejected, a
    collision would hand an unrelated doc a base.
- Alternative: age-based pruning. Rejected: it needs wall clocks, which the fold never reads.

### c.10 Rules versioning (`upgradeRules`)

- Every constant marked `FOLD` in `limits.ts`, the placement algorithm and the case-fold table are fold rules
  version 1.
- `upgradeRules{version}`:
  - `version ≤ foldRulesVersion` → `noop`;
  - `version > FOLD_RULES_VERSION` (the reader does not know the rules) → **halt** the ns fold *before this frame*:
    - the fold pre-scans each frame for such an op, so the frame is either folded whole or not at all. One event
      `ignored/rules-version` is emitted, the state is unchanged, and `coversSeq` stays at the previous row;
    - phase `upgrade-required`;
    - body streams keep syncing;
    - the planner emits no ns ops and no ns-derived destructive disk ops (remote deletes, moves, loser renames).
  - Otherwise set `foldRulesVersion = version`; it governs every later `(seq, index)`.
- v2 writers prepend `upgradeRules(2)` to each namespace submission before
  chunking, so a v1 reader halts before applying any new operation. Checkpoints
  record the matching fold rules version. v1 clients never emit `upgradeRules`.

**Every upgrade halt** (`FoldHalt.upgrade`, `src/engine/sync/foldRuntime.ts`) has one of three causes, and is
handled the same way:

| Cause | Halts | Where |
|---|---|---|
| ns `upgradeRules` above the known version | ns, before that frame (`rules-version`) | the fold |
| A row whose envelope `formatVersion` or suite byte this build does not know | ns / cfg / snap, before that row (`reader-dependent`, `upgrade`) | the fold, from the unopened row |
| A checkpoint of newer rules or format (§b.5) | ns / cfg / snap, at the checkpoint (`newer-checkpoint`) | catch-up (§d.7) |

- **No guessing.** Nothing past the halt is folded on this reader's rules: not the rows past an `upgradeRules`
  frame, and not the rows below a newer checkpoint (even where the relay still has them).
- **Nothing persists.** The halt lives in the fold runtime only. A checkpoint halt stores nothing: no row of its
  page, no snapshot, no cursor or `appliedSeq` move (the stream stays stale), no `disputedCheckpointCoversSeq`, no
  freeze, no quarantine. Row halts keep their rows in `tail`, as always.
- **Phase and notice.** While any fold has an upgrade halt the phase of a caught-up session is `upgrade-required`
  (`EngineCtx.livePhase`, after `key-missing`); the session stays up. Each halted fold raises the error notice
  `upgrade-required:<fold>` (ns, cfg, snap; `noteHalts`) and, once per engine, a popup. The status bar shows
  "update required"; its tooltip and the settings tab say "This vault was written by a newer YAOS. Update the
  plugin to keep syncing." and what stopped (`VAULT_UPGRADE_TEXT`, `VAULT_UPGRADE_STOPPED`,
  `src/protocol/status.ts`). Phase `upgrade-required` without these notices is the server's (§i.6).
- **What stops.** Only the halted fold's feature:
  - ns: the planner (nsReady false: no ns ops, no ns-derived destructive disk ops), ns checkpoints, blob GC (the
    committed folds are incomplete);
  - cfg: settings sync (no pass: no ops on old rules, no writes from the stopped view, `CfgSyncDeps.upgradeRequired`);
  - snap: the snapshot index is not ready (`snapView().caughtUp` false), so snapshots wait.
  - Body streams, and the other folds, keep syncing. Remote checkpoints and key rolls run in phase `live` only, so
    they wait too.
- **Recovery.** An upgraded client (known rules ≥ the vault's) starts from the same store: a checkpoint halt reads
  the checkpoint again and adopts it (§d.7); a row halt refolds the stored rows (`upgradeRules` now folds) or
  re-gates the unopened rows at session start. Nothing to release by hand. A read that completes clears a
  checkpoint halt (`clearCheckpointHalt`).

### c.11 Settings fold (`cfg`)

- `CfgFoldState` is LWW registers ordered by `(seq, index)`, with the same duplicate-frame ring and send window as
  ns (§c.3).
- **Registers:**
  - `json[file ⧺ "\0" ⧺ topLevelKey]` for allowlisted JSON files (`jsonSet` / `jsonDel`);
  - `files[file]` for whole files under the allowlist (`filePut` / `fileDel`). Binary or > 64 KiB content is a
    blob ref;
  - `plugins[pluginId]` for `community-plugins.json` membership (`pluginSet` / `pluginDel`). The file itself is
    projected from this map in sorted id order.
- A deletion keeps a tombstone (`value: null`). The key space is bounded by the allowlist.
- The fold has **no gates**. Application gates run at projection (§j.3):
  - `plugins/yaos/**` is never synced or applied;
  - `plugins/<id>/data.json` applies only when the local plugin version equals the op's `pluginVersion`
    (`canApplyPluginData`);
  - a per-file denylist of device-local top-level keys is never emitted.

### c.12 vaultEpoch change

The epoch is `VAULT_READY.vaultEpoch` (the relay's `vaultGeneration` string). Seqs are not comparable across epochs.
4409 is never sent on streams sockets.

The engine detects a change when `session.vaultEpoch ≠ identity.vaultEpoch`, or when the relay answers HTTP 409
`vault_generation_mismatch`. It then:

1. Enters phase `epoch-migrating`, saves bound views (`saveViews`) and takes a local snapshot (§j.4).
2. Writes `intent{epoch-migration}`.
3. Reads the old DB's `synced` and `baseText` as **path-keyed bases**: the base text of every markdown doc and canvas
   with one (a canvas's is its merge text, §j.2). Blobs have none. Old docIds are meaningless in the new epoch.
4. Creates the new DB `yaos3:<vaultId>:<newEpoch>:<installKey>` under a **new store identity** (identity-per-store §4,
   decision 2: a new DB is a new store, so a new deviceId): the old store's identity opens no DB but its own, so the
   connect that names the new epoch ends that start (`StoreEpochError`), and the composed engine mints and registers
   the new identity with the grant and starts again on the new epoch. Nothing is fenced or inherited from the old store
   (its outbox goes with step 5, its mirrors are of the old epoch); its local snapshots, the step 1 one among them, move
   into the new store's dir. The new identity names the old store (`MetaIdentity.supersedes`): a start that finds both
   DBs opens the new one, never by creation time (a wall-clock value). It then onboards against the new epoch as in §j.5. Path-keyed
   bases turn the "no-base" merges into 3-way merges where the paths match, for markdown and canvases alike:
   - **No synced record.** A doc with no synced record merges against the base at its path.
   - **Migrated loser.** Every device re-creates its files, so a device's own create can lose the path race (§c.13
     S1). A differing loser at a path with a base then merges into the winner instead of taking a loser rename:
     `rebind{adopt}`, then `nsDelete` of the loser, then `reconcileContent{pathBase}`. The collapse conditions are in
     §c.13.
   - **Trust.** A base is trusted only while the new epoch's text still contains it: as a character subsequence for
     markdown whose words are also a subsequence of the text's words, and as a subsequence of whole record lines of
     the merge text for a canvas. A base ahead of the new epoch would read as deletions. Characters alone are not
     enough: a short base is a character subsequence of almost any long text, so an unrelated doc re-created at the
     path read as having kept it, and its text replaced the note there (soak 979386157 #156). Without trust, the
     no-base merge keeps the disk side as a conflict copy.
   - **Stored.** The bases are written to the new DB's `meta` (`pathBase:<pathKey>`, the old `baseText` row's bytes,
     with the old doc's deletes) in the transaction that creates its identity, so a crash or restart before the
     merges keeps them (`src/engine/compose/epochBases.ts`). A base is dropped once its path is settled: the
     committed ns winner there is the one doc synced at it, or nothing is left at the path. No `DB_SCHEMA_VERSION`
     bump: a reader without the keys behaves as before (as for `blobPut:`).
   - **Deletes.** A restored relay state may predate a delete, step 5 drops an unsent delete, and a peer's file may
     never have received it, so the new epoch can hold content the old one deleted. The base alone cannot tell it
     from content added in the new epoch, so step 3 also stores what each old doc deleted, by docId
     (`docDeletes:<docId>`): a canvas's record keys (`n:<id>`, `e:<id>`) whose Y.Map entry is deleted, a note's
     delete set.
     - *By doc.* A restore keeps doc ids, record ids and Yjs item ids. Right after this device acquires a doc of such
       an id for its first merge or materialize in the new epoch, it makes the deletes again as own edits: the
       records under the keys, the characters whose items are in the set (`reconcile/oldDeletes.ts`). Wherever the
       doc is now: a rename may have gone with the old outbox, or another device's rename been restored (sim suite-1
       seeds 164, 139). Retired once applied, once the doc has a synced record, or when no live doc has the id.
     - *By path* (canvas). After a reset the ids are new, but record ids are in the file: a peer's re-create holds
       them. The path base keeps the keys too; a record under such a key that both the base and the disk lack joins
       the base with the CRDT's line, and the merge deletes it again (`canvasMerge.withEpochDeletes`).
     - *Not carried*: markdown text after a reset. GC keeps only the deleted items' ids and lengths, the re-created
       doc has new item ids, and the base holds only the text after the delete. Nothing tells deleted text a peer's
       file still had from text typed in the new epoch, so it comes back. Nor a delete in a doc this device adopts
       without a job (its file already equal to the new epoch's text).
   - **Renames.** The user's renames the old store had not published (observed ones in memory, and those a synced
     record kept, `renamedTo`) have no record to stay on in the new epoch, and the runtime restart drops memory. Step
     3 stores them too (`pathMove:<pathKey of from>`: from, to, atMs). The new epoch's planner reads them as observed
     renames (`ReconcilerDeps.epochRenames`), so the doc at the old path moves with the file (§f.6 `movedUntracked`)
     and is not put back there beside it (sim suite-1 wipe/revoke/roll seed 40). The synced mirror carries them
     (v2 `moves`), so a store lost before the move recovers them; a store lost before it migrated leaves them in its
     old epoch's mirror, which the new store reads for them alone (`runtime/inherit.ts`, `otherEpochMoves`). A rename
     the new epoch observes off a path with no synced record (off a remote doc's path, or any while ns is not ready)
     is stored the same way (`ReconcilerDeps.keepUnrecordedRenames`): memory alone had it, and a store lost before ns
     was ready put the doc back beside its file. Retired as a base is (the one doc synced at the source is its
     committed winner), or once the source holds no remote doc and no synced record.
5. Drops the old outbox. Its edits are on disk, so the scan re-derives them. Before step 3 reads the bases, every doc
   with own outbox body records is merged into its file against the replica as it is
   (`Reconciler.mergeStrandedEdits`): an edit typed into an editor that died before its save is in the replica only,
   and the planner may hold that doc for a body read (`body-not-caught-up`, e.g. a skipped row deferred, then
   offline) that the old epoch can no longer serve. The old replica is final, so the caught-up rule (I4) has nothing
   left to wait for (sim seed 383, randomized tuning). The doc's file is where the planner would find it: at its
   synced path, or where the user moved it, by rename inference (§f.6) over the observed renames, the one a `fileGone`
   record kept, then (kind, hash) on a complete listing. An unpublished rename observed before an app crash is gone
   from memory, and the restart's first pass (ns not ready, inference off) marks the doc's file gone (sim relay seed
   134). A merged alias's own frames count too (its replica is its own).
6. Retires and deletes the old DB once the new one reaches `live`: every DB of this vault and install under another
   epoch, so one that a crash left behind after the new DB was created goes too (a restart then opens the newest DB
   without migrating; two DBs would block every offline start, §e.1). Each is first retired by its retire key (the
   self-retire, `POST /auth/device/retire`; already gone counts), so the server's device list does not keep the old
   epoch's store; a retire without an answer keeps that DB until the next time the store goes live
   (`runtimeOps.retireOldEpochs`).

### c.13 Fold outcomes → planner duties

The planner consumes `NsFoldEvent`s for its own frames (matched on `deviceId`) and the resulting `RemoteEntry`
changes.

- **S1, synced update.** When an own op folds as `applied`, `suffixed` or `revived`, the `synced` record is updated
  to what the disk reflects. For `suffixed`, `synced.path = requestedPath`, and `nsTouchSeq` keeps its previous value
  (0 for a create). The planner then sees "remote moved" and performs the **loser rename** with a plain
  `vault.rename`. Links are not rewritten. A notice lists the renamed losers.
- **Identical-loser collapse.** Before a loser rename of an own *create*, if the loser's disk hash equals the
  winner's caught-up content hash, the planner instead:
  - rebinds `synced` to the winner;
  - emits `nsDelete(loser, baseBodySeq)`;
  - performs no disk op.
  - This removes the residual conflict copies of concurrent onboarding.
- **Collapse conditions.** These apply to the identical-loser collapse and to the migrated loser (§c.12).
  - The loser's remote text must still be what this device synced: caught up, with its text hash known here. A loser
    another device has written to (it materialized the loser under its suffixed name and edited it) is a doc of its
    own: deleting it would drop that edit, so it keeps the loser rename. A loser that is not caught up waits.
  - A caught-up text whose hash is not known (not resident, as after a restart), the loser's or the winner's when the
    identical test needs it, is loaded first (`wait{text-hash}`: the runner acquires the replica and hashes it) and
    the next pass decides. A loser rename for want of the hash would leave a duplicate.
  - The loser's own create frames must be acked. Otherwise the delete's base would sit below them, and the restore
    duty (§c.7) would bring the loser back under a suffixed name. The collapse waits, as a user delete does.
- **Merged.** A `rebind(loser → winner)` follows. Held initial body frames of the loser are dropped (§e.2).
- **Ignored precondition ops** (`stale-delete`, `rev-mismatch`, `stale-revive`): the planner re-evaluates from the
  three trees, and nothing destructive follows from the ignored op. A `rev-mismatch` keeps both (§c.8).
- **Precondition ops** (delete, restore, setBlob) are emitted only when the doc has no pending own ns op, so a device
  never makes its own delete stale. Creates and renames pipeline freely.
- **Pruned**: the doc's streams are retired (§b.5, §d.9). A bound doc the fold pruned is retargeted by path
  (`docRetarget{renamed}`, `src/engine/compose/foldBridge.ts`): its views re-bind to whatever doc owns the path, so
  its replica can be dropped. A reload (an adopted ns checkpoint, a refold) names no pruned docs: every bound doc
  the new committed state lacks (other than an own create still in the outbox) is retargeted the same way, and a
  merged one into its winner. **Restore duty**: see §c.7.

### c.14 Worked examples

`h*` are content hashes. "A@19" means device A with `authorNsSeq` 19. Paths are shown as display paths.

- **E1, simple create.** A@4 seq 5 `create d1 md "Notes/a.md" h1`.
  - Result: `applied`; `d1 {live, "Notes/a.md", createdSeq 5, lastTouch 5}`; `folderRefs[notes] = {"Notes", 1}`.
  - During onboarding A then releases its held initial body frames for d1. A live create sent them with the create
    (§d.4). S1 sets `synced[d1].nsTouchSeq = 5`.
- **E2, collision suffix and casing.** B@4 seq 7 `create d2 md "notes/A.md" h2`.
  - The ancestor `notes` exists as `"Notes"`, so it is recased to `"Notes"`.
  - The leaf key `notes/a.md` is held by d1 and `h2 ∉ {h1}`, so the leaf is suffixed.
  - Result: `suffixed{"notes/A.md" → "Notes/A (2).md"}`.
  - B's planner (S1: `synced[d2].path = "notes/A.md"`):
    1. `diskRename("notes/A.md" → "Notes/A (2).md")`;
    2. then `diskMaterialize(d1, "Notes/a.md", expect absent)`.
    - Renames run before materializes, so a case-insensitive disk never collides.
- **E3, identical onboarding.** A seq 10 `create d3 md "Inbox/x.md" hX`; B seq 11 `create d4 md "Inbox/x.md" hX`.
  - Result: d4 is `merged{into d3}`; `d4 {merged, aliasOf d3}`.
  - B rebinds `synced` d4 → d3 and runs `syncedPut(d3)` once d3's body is caught up and hashes to hX; d4's held body
    frame is never sent and leaves with d4's stream (`T_drop_stream`).
  - Zero disk ops and zero conflict copies.
  - With 5000 identical files there are 5000 merges, still zero copies.
  - If B's file had `hY ≠ hX`: `suffixed "Inbox/x (2).md"`, B renames its file, and A materializes `x (2).md`.
- **E4, ancestor is a file.** `d5 {live, blob, "Projects"}` exists. C seq 20 `create d6 md "Projects/plan.md"`.
  - Ancestor key `projects` is a live file, so the segment becomes `"Projects (2)"`.
  - Result: `suffixed "Projects (2)/plan.md"`.
  - C's planner:
    1. `diskRename("Projects/plan.md" → "Projects (2)/plan.md")`;
    2. `removeEmptyFolder("Projects")`;
    3. `diskMaterialize(d5, "Projects")`.
- **E5, rename vs rename.** d1 at `"a.md"`, `lastTouch 19`. A@19 seq 20 `rename d1 "b.md"`; B@19 seq 21 `rename d1
  "c.md"`.
  - Both are `applied`: LWW gives `"c.md"`. A's planner moves `b.md → c.md`.
  - Different docs to one target: seq 22 `rename d1 "z.md"` is `applied`; seq 23 `rename d2 "Z.md"` is
    `suffixed "Z (2).md"`.
- **E6, rename vs delete, both orders.** `d7 {live, "r.md", lastTouch 30}`, last body row seq 28.
  - Rename first: A@30 seq 31 `rename d7 "s.md"` is `applied` (lastTouch 31). Then B@30 seq 32 `delete d7
    baseBodySeq 28`: 30 < 31, so `stale-delete`. B's planner (R moved, L missing) rematerializes at `"s.md"`.
  - Delete first: B@30 seq 31 `delete d7` gives `deleted, deletedSeq 31`. Then A@30 seq 32 `rename d7 "s.md"`: 30 <
    31, so `revived "s.md"`. B rematerializes.
  - The rename wins in both orders, and nothing is lost.
- **E7, edit vs delete.**
  - d8's body rows go up to seq 40. B@40 seq 41 `delete d8 baseBodySeq 40`. A, which had not seen the delete, appends
    a body frame at seq 42 with `authorNsSeq 39`.
  - A folds seq 41 and finds `lastOwnSeq 42 > 40`, so it emits seq 43 `restore{d8, path, againstDeleteSeq 41}`:
    `revived`.
  - B's planner (R live, S dropped, L absent) materializes the content, including A's edit.
  - C saw the condition at row 42 and scheduled a fallback check. At 30 s+ d8 is live, so C emits nothing.
  - Variant: if A's frame was sealed after A folded 41 (`authorNsSeq ≥ 41`), others have no duty. A's planner sees
    "deleted + L changed" and emits `nsRestore` + `reconcileContent`.
- **E8, setBlob keep-both.** `d9 {blob, "img.png", blob h0 rev 50}`.
  - A@50 seq 51 `setBlob h1 baseRev 50` is `applied` (rev 51). B@50 seq 52 `setBlob h2 baseRev 50` is `rev-mismatch`.
  - B's planner:
    1. `conflictCopy("img.png" → "img (conflict B 2026-10-05 1412).png")`;
    2. `fetchBlob(d9, h1)` into `"img.png"`, expecting h2;
    3. `pushBlob` + `nsCreate` for the copy.
  - Both versions survive.
- **E9, dedupe ring.**
  - A's frame `f1` commits at seq 60. A's socket closes before the receipt, and A reconnects after the relay's dedupe
    window has passed.
  - A catches up ns first and finds row 60 from (A, f1), a late receipt, so normally nothing is resent.
  - If the resend raced and committed again at seq 75, the fold sees `f1 ∈ recentFrames[A]` and records
    `duplicate-frame`, with no state change.
- **E10, case-only renames.**
  - Leaf: A seq 80 `rename d10 "Notes/TODO.md"` (was `"Notes/todo.md"`): same key, caseOnly, the self entry has been
    removed, so it is `applied`. Others `diskRename` (`VaultPort` uses a temp name on case-insensitive FS).
  - Folder: A renames folder `Notes → notes`, producing one frame at seq 81: `rename d10 "notes/TODO.md"`, `rename
    d11 "notes/x.md"`.
    - Op 0 recases `folderRefs[notes]` to `"notes"` and rewrites d11 to `"notes/x.md"`.
    - Op 1 is a `noop`.
    - B's concurrent seq 82 `create d12 "Notes/new.md"` becomes `suffixed "notes/new.md"` (casing).
- **E11, prune.**
  - After seq 9000, tombstones = 20001. The 1001 oldest by `(lastTouchSeq, docId)` are pruned, leaving 19000, and
    event `pruned{…}` is emitted.
  - A later `rename` of a pruned id is `unknown-docid`.
  - An offline device with `synced` for a pruned doc: L unchanged → `diskTrash` (braked); L changed → `nsCreate` of a
    fresh doc and `syncedDrop` of the old. Not when L is a live doc's file (`syncedDrop` only), and an S that never
    saw the doc committed (`nsTouchSeq = 0`) re-creates instead of trashing (§f.2).
- **E12, upgradeRules halt.** A v1 device folds seq 9100 `upgradeRules{2}`.
  - The ns fold halts with `coversSeq 9099` and phase `upgrade-required`, notice `upgrade-required:ns`. Rows ≥ 9100
    stay in `tail` until the client is upgraded; the upgraded client refolds them on its next start.
  - Bodies keep syncing. No ns ops are emitted and no remote moves or deletes are applied locally.

---

## d. Body engine

The body engine lives in the engine (the worker). It owns one **worker replica** `Y.Doc` per resident doc,
and that is the only replica: the main thread holds no CRDT, including for docs bound to an open editor (§d.2). Yjs is
pure JS, and every doc uses `gc: true`.

- **Root types.**
  - Markdown: exactly one `Y.Text` named `"text"`.
  - Canvas: see §j.2.
- **Origins.** Origin tags are module-level symbols:
  - `MAIN`: editor changes pushed by a bound view (`bodyPush`, §d.3);
  - `REMOTE`: committed or provisional rows;
  - `MERGE`: worker-side merge engine output;
  - `LOAD`: building a replica from storage.

### d.1 Handle lifecycle and residency

```
cold ──load──▶ resident ──bind──▶ bound
  ▲               │  ▲              │
  └──evict(clean)─┘  └────unbind────┘
```

- **cold.** Only IDB records exist: `streams`, `snapshots`, `tail`, `outbox`. Rows for cold docs are gated (§d.6
  stages 1–2) and stored without building a `Y.Doc`.
- **load**, in one `Y.transact(doc, …, LOAD)`:
  1. apply the `snapshot`;
  2. apply every `tail` row of the stream in seq order, resolving `bodyUpdateRef` rows (§d.6);
  3. apply the `content` of every own outbox record of the stream (held, pending, adoptable) in `order`.
  - Poisoned records are skipped.
  - Cost is O(doc) and happens once per residency, never per edit.
- **resident.** The replica is in memory, and the frame builder and merge jobs may use it.
  - Estimated heap: `3 × (snapshot bytes + tail bytes + applied update bytes)`.
- **bound.** Resident, with one or more editor views attached as clients (§d.2). A bound doc is pinned and never evicted.
- **evict.** LRU (the handle's in-memory `lastAccessMono`, `src/engine/body/handles.ts`) over **clean** handles only. A handle is clean when:
  - its frame builder is empty (flushed through `T_edit`);
  - no merge, projection, catch-up or compaction job holds it;
  - it is not bound.
  - Eviction just drops the `Y.Doc`. Everything it holds is already in IDB.
- **Budgets.** `maxResidentDocs` and `maxResidentBytes` per device class (§i.2).
  - A load never waits: it first evicts clean handles, LRU first, and goes over budget when none is clean
    (`HandleCache.enforceBudget`, `src/engine/body/handles.ts`). Once loaded it evicts again for the doc's bytes
    (never the doc just loaded). Applied rows that grow resident replicas evict after the apply; unpin, unbind and
    every maintenance tick evict too.
  - Eviction can run at any await, so no path holds a handle across one unpinned: merge jobs, remote-row applies
    and ref retries pin it (`acquire`, `pins`), a bind takes it in the same turn the load is checked resident
    (`withResident`: a load evicted before its waiter resumes is loaded again), and the rest re-check residency
    after the await (provisional adopt, thaw, `warmTextHashes`, retire's drop). Sim and engine-test builds turn on a
    guard (`setEvictedHandleGuard`): an evicted handle's `doc`, or `grow` on it, throws, and the sim reports every
    such use as a violation even when the engine caught the throw.
  - While the write gate is shut (e2ee-design §9.3) a merge job edits nothing: `BodyHandle.assertWritable` throws
    before the first edit (the commit would be refused anyway, and the file still holds the change for the pass after
    the gate opens). Otherwise every file merged while key-missing would leave an unframed edit in its builder and
    its replica unevictable, past the budget.
  - `memory-pressure` is declared (`src/ports/platform.ts:26`) but no host source raises it, and
    `HandleCache.evictAllClean` (`src/engine/body/handles.ts:199-200`) is called only by tests. Nothing runs.

### d.2 Bound views: the worker replica is the only replica

- **No CRDT on main.** A bound note has exactly one `Y.Doc`, and it lives in the worker. Each open editor is a client
  of that replica in the @codemirror/collab model (split views of one file are two clients). Main holds only
  CodeMirror values and an opaque recovery journal:
  - the editor's own `Text`;
  - a `DocMirror` per bound doc: the replica's text at the last version main applied (immutable `Text`, O(change ·
    log N) per entry) and the text of the last durable version;
  - per view, its unconfirmed `ChangeSet`s (host/bodyClient.ts).
  - per doc, opaque CRDT update bytes for confirmed versions not yet acknowledged durable. Main never imports
    a CRDT library or interprets these bytes. Text delta and recovery bytes arrive together in the same `entry`,
    after Yjs's update event. A durable acknowledgement releases the corresponding prefix even when its text
    has rolled out of the 512-version text history. Across all docs, a 16 MiB journal limit stops the carrier
    after retaining the last applied event; editors and recovery bytes survive that stop.
  - check-deps forbids `yjs`, `y-protocols`, `lib0` and `y-codemirror.next` anywhere under `src/host`. That covers
    direct, type-only, test and transitive imports (through core/ports/protocol), and it guards whole-document
    reads on main (§k.2).
  - There is no exception: the engine and its Yjs never run on main (§g.5). check-deps also fails any product
    host/** module that reaches `protocol/inlineTransport`, or any `engine/**` module but `host/entry.ts` →
    `engine/workerMain` (§k.2).
- **No hashing or whole-file decoding on main.** The host reads and writes raw bytes. Every fingerprint and content
  hash it needs (write preconditions, config writes) comes from the engine through `HashOracle` (§h, `hashRequest`
  in §g.2). What that costs in the precondition window is in §f.2.
- **Opening a note.**
  - The host sends `openDoc{path, viewId}` and the engine answers `bind{docId, kind, frozen}`. Resolution is as
    before (`remoteByPathKey`, optimistic remote). The engine answers `notBindable` for excluded, untracked and
    non-markdown paths, and while the file at the path is another doc's, or the doc's own file is elsewhere (the
    planner's L lookup, following the user's observed renames: `bindTarget`); a later `bindable{path}` makes the
    host retry. No answer carries text or CRDT state.
  - Main uploads the editor text as `textChunk{uploadId, bytes, last}`:
    - UTF-16 slices of `TEXT_CHUNK_UNITS` (65 536) units, each buffer transferred;
    - one macrotask per chunk, with a `setTimer(0)` yield between chunks.
  - This is the only whole-editor read on main, and it never runs per keystroke or per workspace event. It happens
    at the first bind and at a re-bind after a resync.
    - At a resync re-bind, main also uploads the resync base: the mirror's last durable text.
    - When an engine stops while its editors survive, main retains each view's last confirmed replica as an
      immutable `Text` reference and its uncommitted recovery bytes under a weak view key. A replacement manager
      uses them only for the same doc ID and loaded path. `bodyAttach.recovery` transfers copies, retaining the
      originals across another failure during attachment. The worker replays the original CRDT updates and
      commits them before the text merge; existing IDs make replay idempotent and preserve deletions. An attaching
      sibling has not applied the shared mirror yet, so it keeps its earlier ancestry until its own `bound` arrives.
    - At every bind of a dirty view, it also uploads the text Obsidian last saved (`saved`). A new engine (the
      user's restart after the engine died, §g.4) has no disk text for the doc; taking the editor's unsaved text
      for it would turn a sibling view's older disk text into an edit that reverts the unsaved one (sim seed 62,
      sim/device.test.ts).
  - `bodyAttach{docId, viewId, editor, base, saved, recovery}` names the uploads and opaque recovery tail. The user keeps typing meanwhile. Edits made
    after the upload stay in the view client as `pre`.
- **Bind-time merge, in the worker** (boundBody.attach). If the upload differs from the replica's text, the worker
  separates live startup changes from the disk merge. With no uploaded ancestry, `saved` for a dirty startup
  view identifies the snapshot before those live changes. With uploaded ancestry (resync, engine restart, or
  retarget), the full editor is the disk side merged against that base. In particular, a carried base from another
  doc never licenses applying its unsaved changes to the new file. Without either, the editor upload is the disk side.
  - The disk snapshot is merged with the replica using the one merge engine (§f.3). Its base is the snapshot
    itself when already absorbed (last disk text or a save candidate), otherwise the uploaded resync base,
    the doc's last disk text, or the persisted synced base, in that order.
  - After a successful disk merge, changes from that snapshot to the dirty editor are mapped over the result
    with the same ChangeSet ordering as ViewClient. The pure ChangeSet/Text primitives are bundled in the worker;
    host CodeMirror imports still use Obsidian's classes. A disk conflict preserves the full editor as its copy.
  - The result enters the replica as one MERGE transaction, which reaches the doc's other views as an entry.
  - The view gets `bound{viewId, attach, version, changes, length}`: the ChangeSet that turns its upload into the
    replica's text at `version`. Main applies it behind `pre` (§d.3). When this initial state is not known durable,
    `bound.recovery` also carries an opaque snapshot, generated only at attachment, to cover a crash before the
    attach merge commits. Failed frames retain this snapshot conservatively. It replaces the previous recovery
    cache only after `bound` reaches main. Protocol version 6 marks these ownership-bearing fields `[T]`.
  - Disk content reconcile waits through this handoff. `openDoc` registers an unready view; main sends `bodyReady`
    only after applying `bound` and receiving acknowledgements for its initial buffered edits. Until all registered
    views are ready, content merge jobs defer before reading/applying a merge, rechecking readiness after I/O and
    yields. Ready or close wakes the deferred doc. Otherwise a pass could conflict-copy a newer native editor save
    while attach recovery was awaiting its frame commit, even though attachment then merged it cleanly.
    The initial listing starts only after engine readiness has registered the open views; a visibility event during
    worker initialization cannot race that ordering with an unbound listing.
  - On a conflict, the worker writes the conflict copy itself (boundDisk: precondition `absent`, retried on I/O
    errors, notice `conflict-copy`).
  - **A conflict copy not yet written exists only in worker memory and is lost if the worker dies.** The sim device
    counts these as `crashLost`.
- **While bound:**
  - The editor buffer **is** the Local-tree content of the file. Obsidian's own save writes it (2 s debounce, or
    `saveViews`), and the projection never writes a bound file.
  - When Obsidian reads the editor for a save (`getViewData` with dirty cleared, `onSaveRead`), main pushes what it
    has buffered and posts `bodySaveMark{version, seq}`. The worker keeps that replica text as a save candidate.
  - A vault event on a bound file schedules `checkSaved` in the worker. It reads the file, stats it, and checks the
    file did not change in between.
    - Only text the replica has absorbed (its last disk text, a save candidate, or the replica's current text)
      becomes `boundSaved`, the synced base.
    - The reconcile merge does not count a bound editor's own save as an external edit (`boundSavedText`).
    - Main never hashes or compares texts on this path.
- **Content Obsidian pushes into a bound view** with `setViewData(data, false)`: an external reload, a properties
  edit, or the quick-preview copy from a sibling view. The per-view interceptor, installed from `opening` onward,
  routes it:
  - **Quick preview from a sibling of the same file that is attaching or bound: dropped** (`"handled"`). The sibling's
    edit reaches this view as an entry. "Same file" means the same doc, or the same path while the receiving view is
    still opening.
    - A preview from a sibling that is only opening goes through the reload route below.
    - Views that cannot bind (idle, waiting) get Obsidian's default.
  - **Otherwise, while attaching or bound: a reload.**
    1. Main holds the view's saves: `getViewData` answers `lastSavedData`, so Obsidian's save compares equal and
       skips.
    2. Main uploads the incoming text as it came (chunks) and sends `bodyReload{reload, text}`.
    3. The worker merges it (boundDisk.reload: `base` is the incoming text if the replica absorbed it, else the last
       disk text) and applies the result as MERGE. The entry carries the result to the editor. On a conflict the
       worker writes a conflict copy.
    4. The worker answers `reloaded{viewId, reload, save}`. Main releases the hold, and saves if told to or if a save
       was skipped meanwhile.
  - If interception is unavailable (risk OR-2), the periodic reconcile catches the change: `saveViews`, then
    `reconcileContent` against the replica.
- **Unbind** (`closeDoc{docId, viewId}`, on `file-changed`, view close, or `EditorView.setState` via `onReset`): the
  binding detaches. The worker replica stays resident (clean, LRU).
- **`docRetarget`** (renamed, merged, frozen, resync) works as before.
  - For `renamed`, `merged` and `frozen`, the host re-opens the doc. `frozen` binds read-only.
  - For `resync`, every view of the doc re-binds: upload, then `bodyAttach` with the mirror's durable text as the
    base.
  - A bound doc whose views show another file than its synced path gets `renamed{stray}` (`retargetStrayViews`,
    `vaultRuntime.ts`). A bound doc's merge never writes its file, and a save only reaches the views' file, so the
    doc's own file would wait for good. Views on a file another doc is synced at re-open at once, at a pass end or
    right after the vault rename that moved them. Otherwise they re-open at the second pass end that sees the same
    pair, because a user rename of an open note moves the views one pass before the doc.
  - A doc's views share one file (`BoundDoc.path`). `openDoc` at the doc's file while its views are bound at
    another path gives those views `renamed{stray}` first (`retargetStray`): bound with them, the doc's path became
    the new view's, no check saw the old views again, and their saves wrote the doc's text over another doc's file
    (soak seed 63846271).
  - On `stray` the host holds the views' saves until they bind again or stay unbound. A save meanwhile would write
    the old doc's text over the file. The bind merges against the old doc's text (its mirror), so the file's doc
    keeps its content, and edits not yet pushed apply on top or go to a conflict copy. With the file's doc's own
    base, the editor read as an edit replacing that doc's text.
  - Held text never depends on the engine, and a release never writes it over a file that is another doc's.
    The hold lasts until the view binds again. A bind ends a hold, so the host holds again right after it. Each
    save skipped meanwhile, including Obsidian's `onUnloadFile` save at a close or file switch, hands its editor
    text to the host (`holdSaves(hold, onSkipped)`). Unless that text is the old doc's, or the last one kept, the
    host writes it to a conflict copy of the file through the vault, named like the engine's (`keepHeld`). The
    engine takes the copy as a new file.
  - Release: bound, or `notBindable` untracked/excluded (no doc's file), runs the skipped save. A close or file
    switch drops it, since it is in a copy. An open that fails (engine dead) keeps holding. On host stop the editor
    text goes to a copy, the view shows its file's disk text (`loadFileText`), and the hold ends without a save.
  - Merged and pruned re-opens hold nothing: a save meanwhile writes the view's own file, whose synced base is the
    old doc's text, so the engine reads it as an ordinary edit.
- **Engine death** (§g.4): the runtime stops, and `stop` flushes and unbinds every view; the edits stay in the
  editors. The user's restart is a new runtime, which binds every view as at a first open. Text the dead engine took
  but never committed is still in the editor: the bind merge brings it back, or keeps the editor side as a conflict
  copy when the replica moved meanwhile (sim/device.test.ts "engine killed mid-typing").

**Desktop quit durability.** `Plugin.onunload` is not awaited. YAOS registers an awaited workspace `quit` task and
holds the desktop native close event until it finishes: real Obsidian otherwise destroys the renderer after
three seconds, even with an unfinished quit task. The native listener also identifies a pending close so repeated
renderer unloads can be held; a reload without native close retains Obsidian's own behavior. Both listeners are
removed on plugin unload (`host/desktopQuitGuard.ts`).

The task saves views, drains opening/attaching bindings and their buffered client changes, saves any rebased
startup text, drains again, and flushes host events before requesting `prepareQuit`. The worker stops admitting
background work, disconnects the relay, drains the running reconcile/config/blob work, and commits pending body
frames. For each bound doc it reads the actual saved bytes, verifies stat after the read and the synced path
identity, and records a recovery base only for a text the replica has absorbed (current text, last disk text, or
a known save candidate). An outside edit is left for recovery merge. An older known save gets no current body
version. It then flushes mirrors and stops storage before releasing the close guard. Failure leaves the window
open with a notice; it must not acknowledge a successful checkpoint. These are terminal shutdown operations,
not a reusable flush while the runtime keeps accepting edits.

The real-app regression closes via the actual titlebar button and waits for every profile process to exit before
relaunch. `check-relaunch.mjs` requires a completed worker checkpoint for each restart in addition to the disk/editor
oracle and early-typing coverage. The old-build negative control and both public-version timing matrix are recorded
in `docs/handoff/linux-progress.md`.

### d.3 Two-way flow without double apply

```
editor ─CM tx─▶ onLocal(ChangeSet) ─▶ view client buffer ─≤16 ms─▶ bodyPush{seq, base|after, changes} ─▶ worker Y.Doc (MAIN)
   ▲                                                                                                        │
   └─ applyRemote(F′) ◀─ rebase over unconfirmed ◀─ DocMirror.apply ◀─ body{entry|bound|reject|durable|reloaded} ◀┘
                                                     (FIFO per doc, docCredit window)          frame builder (MAIN, MERGE)
```

- **Versions and entries.** Every change of a bound replica bumps the doc's version and becomes one `entry{from, to,
  changes, length, origin, author}`.
  - `changes` is CodeMirror ChangeSet JSON over the text at version `from`: a number retains, `[n]` deletes,
    `[n, ...lines]` replaces. The worker computes it from the Y transaction's delta.
  - `author` is `{viewId, seq}` of the push the entry applies, or null for remote, provisional and merge changes.
- **Typing (main → worker).**
  - The collab ViewPlugin reports each local transaction's ChangeSet (O(change)), and the view client composes it
    into its buffer.
  - `MAIN_UPDATE_COALESCE_MS` later, main sends `bodyPush{seq, base, after, changes}`. A push is either against the
    mirror's version (`after = null`) or chained after the view's newest push still in flight (`after = seq`).
  - Only changed ranges and inserted text cross. No message on the typing path carries the document.
- **Worker.**
  - A push fits when `after === null ? base === version : lastAuthor = {viewId, after}`, meaning nothing else came in
    between.
  - A push that fits applies as one MAIN Y transaction (`applyEditorChanges`, O(change)). Its update bytes go to the
    frame builder unchanged. Its entry, with `author` set, goes to every attached view.
  - Otherwise the worker answers `reject{viewId, seq, version}`.
- **Main applies each body event in order:**
  - **entry:** `DocMirror.apply` refuses a version gap or a length mismatch (→ resync).
    - The author view confirms its oldest push in flight. Any other order → resync.
    - Every other bound view rebases the foreign change F over its unconfirmed changes:
      - for each push I in flight: `I′ = I.map(F)`, then `F = F.map(I, true)`;
      - then for the buffer B: `B′ = B.map(F)`, then `F = F.map(B, true)`.
    - The editor applies the final F with `addToHistory = false`, `remote = true` and filters off.
    - On both sides the replica's change goes first at equal positions (the worker applies I′ after F), so every
      editor converges with the replica.
  - **reject:** `version` must equal the mirror's. Main composes everything unconfirmed into the buffer and pushes
    it again at the newer version; the entries before the reject have already rebased it. Rejects of the pushes
    chained behind it are stale and are ignored.
  - **bound:** the editor applies `c.map(pre, true)`, and the buffer becomes `pre.map(c)`.
  - **durable{version}:** the mirror keeps that version's text as the resync base. The worker sends this
    when everything up to `version` is committed.
  - **reloaded:** see §d.2.
- **Liveness.** A push lands only if no foreign entry arrives within its round trip. When foreign entries arrive
  faster than 1/RTT, the client keeps rebasing and re-pushing: nothing is lost, only delayed. The seeded fuzz
  (host/bindingFuzz.test.ts: split views, remote edits, delays up to 300 ms) converges with about 93 % of pushes
  rejected.
- **No double apply.**
  - Editors apply only foreign entries; their own entries are confirmations.
  - The worker applies each push at most once (seq plus the fit rule).
  - Remote changes never go back to the worker, and bind and reload merges run only in the worker.
- **Undo** is CodeMirror's own history (Obsidian's `editor:undo`).
  - Local transactions are recorded. Remote dispatches carry `addToHistory = false`, which the history maps instead
    of recording (obsidian.asar 1.14.4 app.js@1889598; Obsidian's bundled @codemirror/collab `receiveUpdates`,
    app.js@2759543, does the same).
  - An undo is a local transaction and is pushed like typing.
  - Remote cursors stay null (§m.2).
- **Backpressure.** Body events go out within a per-doc credit window (`docUpdateWindowBytes`; weight = event size).
  Main returns `docCredit{bytes}` after applying an event. If a doc's queue exceeds 4× the window, the worker drops
  it and sends `docRetarget{resync}`, and the views re-bind.
- **Main-thread cost on a 1 MB note** (e2e/client/mainThreadBench.ts):
  - **Per keystroke:** one compose, one `toJSON` of the changed ranges, one post. About 11 µs, flat in note size and
    history. Before: 22–90 µs, growing with the Yjs item count.
  - **Per remote update:** `fromJSON`, a `Text` replace, a map over unconfirmed changes, one dispatch. About 7 µs.
    Before: 73–400 µs, because y-codemirror's observer reads `event.delta`, which walks every item
    (`node_modules/yjs/src/types/YText.js:655-839`, yjs 13.6.29: the `delta` getter, whose loop at :721-824 visits every item).
- **Unbound docs → disk.** A remote change marks the doc `bodyVersion`-dirty. The planner (§f.2) emits
  `reconcileContent`, which writes the CRDT text with a CAS precondition (§f, preconditions hashed by the engine).
  Disk changes flow back the same way. Echo suppression is in §f.4.

### d.4 Batching into outbox frames

- **One frame builder per stream.** It holds raw update buffers: `MAIN` updates from the editor pushes the worker
  applies (`bodyPush` → `applyEditorChanges`, §d.3), and `MERGE` updates from `doc.on("update")` during a merge job.
- **Closing.**
  - **Bound docs:** after `OPEN_FRAME_IDLE_MS` (100 ms) idle or `OPEN_FRAME_MAX_MS` (300 ms) age, or at
    `FRAME_MAX_UPDATES` / `FRAME_MAX_BYTES`.
  - **Merge jobs:** close immediately when the job ends.
  - On `hidden`, `pagehide` or `freeze`: close all builders at once (§i.4).
  - When the daily soft budget is exceeded, the timers stretch 4× (`frameStretch`, src/engine/runtime/context.ts:559, §i.6).
  - While the write gate is shut (e2ee-design §9.3) a builder cannot close: its updates stay in memory until the gate
    opens (keyringRuntime closes every builder then). Every `FRAME_MAX_UPDATES` held updates are merged into one
    (`FrameBuilder.coalesce`, src/engine/runtime/docRuntime.ts `closeFrame`), so a long shut costs the bytes typed,
    not one buffer per keystroke. Their durable copy meanwhile is the bound file, as in the window below.
- **Building a frame:**
  1. `content = n === 1 ? u[0] : Y.mergeUpdates(u)`. This is O(batch), never O(doc). Large state never goes through
     `mergeUpdates`.
  2. If `content` exceeds `MAX_INLINE_UPDATE_BYTES` after deflate, use `bodyUpdateRef` (§b.6). Sources of such an update:
     a huge paste, or an initial insert with no chunking.
  3. Envelope: `authorNsSeq = ns.coversSeq` (committed fold), flags `initial` / `fromDisk`, deflate per §b.1. Seal
     with a fresh `clientFrameId` (`RandomPort`).
  4. `T_edit`: put the outbox record (`pending`, or `held` with `dependsOn`) and bump `outboxOrder`.
  5. Hand the record to the sender.
- **Durability window.** From keystroke to `T_edit` commit is ≤ 16 + 300 ms plus IDB commit time.
  - During that window the edit is durable only through Obsidian's save of the bound file. The window is ≤ 16 + 1200 ms
    when stretched, and lasts as long as the write gate stays shut (above).
  - After a crash, startup bind or reconcile finds disk ≠ CRDT and merges the disk text in with base = synced (§f.3).
  - Alternative: one `T_edit` per `bodyPush`. Rejected: about 60 IDB transactions per second while typing.
- **Initial content of a new markdown/canvas doc** (planner `nsCreate` + `reconcileContent`, or the first bind):
  - inserted in `INITIAL_INSERT_CHUNK_CHARS` transactions, one frame each, flag `initial`;
  - every frame of the doc built before its create folds carries `dependsOn` = the ns create frame
    (`Ctx.pendingCreates`, docRuntime closeFrame).
- **Live creates** (every pass after the reconciler's first full pass with ns ready and the local scan complete,
  `Ctx.liveCreates`, reconciler.ts:199):
  - the frames are `pending`, not `held` (frames.ts `sendAfter`);
  - the pass corks the ns stream (`Sender.corkNs`, at most `NS_CORK_MAX_MS` = 2 s) from `submitNs` until the last
    `reconcileContent` of the docs it created (runner.ts), so the creates and their body frames reach the relay
    back to back and normally land in one group commit. Without the cork the create goes out alone on the next
    tick, takes the leading-edge commit, and the body waits `minIntervalMs` for the next one;
  - the sender never puts a frame on the wire before its create (`blockedBy`, sender.ts pump). While the create is in
    the outbox, its body frame waits until the create is inflight on the same session, and holds the stream's later
    frames behind it. This applies to resends after a reconnect too. In the send order (§i.1), a frame ranks no
    earlier than its create.
- **Onboarding** (the passes before that, against a remote that may already hold the same files; and the first full
  pass after every engine start): the frames are `held` and are released when the create folds `applied` /
  `suffixed`. Identical concurrent imports merge (§c.5), and holding keeps them at zero body rows. A restart also
  turns un-folded live creates back into held ones: `pendingCreates` is rebuilt from the outbox with `live: false`
  (engine.ts:163), so frames built after the restart are held.
- **Create folds `merged`** (nsRuntime.reconcileHeld):
  - its held, pending and sent-but-unreceipted frames are deleted, and the doc is rebound to the winner (§c.13);
  - the winner already has the create's content (a merge needs the same create hash, place.ts). Edits made after
    the create reach the winner from disk, through the rebind's merge from the winner's create (`restartAtCreate`);
  - frames the relay already committed (sent with the create, or in flight when the merge was seen) stay as junk
    rows on the loser's stream;
  - no device materializes those rows: the planner projects only live entries and follows `aliasOf`, and open
    docs, `diskMaterialize` and `acquireBody` are keyed by `docStream(kind, docId)` of the entry they act on. Rows of
    a docId the fold does not know are stored in the tail and never applied.
- **Create ignored as `duplicate-docid`**: this needs a docId collision, and every `nsCreate` takes 16 fresh random
  bytes (`Reconciler.freshIds`). If it did happen, the frames go to that doc like any edit of it: held frames are
  released, pending ones stay pending. The file stays bound to that doc, so devices converge on one doc with both
  texts. Earlier text here said "deleted and re-planned"; nothing implemented that.
- **Create ignored as `invalid-path` / `kind-mismatch`** (the planner checks paths first): a live create's frames are
  sent anyway, as rows on a stream with no entry.
- **Trade-off.** A live create costs one commit cycle to peers instead of two: a lone create rides the leading-edge
  commit with its body, and sustained creates pace at one `minIntervalMs` instead of two. The price is junk rows
  on the loser's stream when a create folds merged outside onboarding, i.e. two devices creating the same path with
  the same content within one round trip. The cork also delays the pass's other ns ops by up to the time it takes
  to frame the new bodies, capped at 2 s.
- **Alternative:** hold every create's frames until it folds, the earlier rule. Rejected for live creates: every
  create→peer takes two group commits. Kept for onboarding, where merged duplicates are the common case.
- **Sender.**
  - Picks `pending` records by rank (§i.1), then by `order`. A live create's body frame waits for its create (above).
  - Respects all of: the token bucket (`APPEND_BYTES_PER_SEC`, burst ≤ `limits.burstBytes`), `maxInflightAppendBytes`
    of sent-unreceipted bytes, `session.bufferedBytes()`, and the ns/cfg send window (§c.3).
  - What is in flight is the sender's memory only (`Sender.isInflight`); a record stays `pending` until its receipt.
    After any restart every `pending` record is "maybe sent" and is resent. Correctness relies only on idempotence
    (R4).

### d.5 Provisional vs committed

- **Provisionals.** `b:`/`c:` frames from other devices arrive first as `provisional`; the adapter joins
  PROVISIONAL + COMMIT_NOTICE into `committed`.
  - A provisional is applied **only to bound docs**, and only when `settings.provisionalBroadcast` is on. All other
    provisionals are ignored, because the committed event brings the payload.
- **Applying one.**
  1. Gate stages 1–3 (§d.6).
  2. Apply with origin `REMOTE` and forward to main.
  3. `T_adopt` puts an **adoptable** outbox record: a fresh own `clientFrameId`, `adoptOf = {deviceId, clientFrameId,
     receivedAtMs}`, the content re-sealed under the own AAD, flag `adopted`.
  - Frames the builder seals for that stream while an adoptable exists are plain `pending` records, with no
    `dependsOn` on the adoptable, and rank hot like it (§i.1). They need no hold. The relay broadcasts a PROVISIONAL
    only after the author's append is in its buffer (relay-wire §5.2), so the provisional structs commit no later
    than an own frame appended after seeing them. If the author's frame is dropped or orphaned, the adoptable is
    re-sent (below). Own frames that committed ahead of it then leave peers a causal hole only until it commits,
    well inside the §d.6 re-read window (3 tries over ≥ 3 min, ≥ 2 × `PROVISIONAL_ADOPT_MS`).
  - **Alternative:** hold own frames behind the newest adoptable until its commit or receipt, the earlier rule.
    Rejected: typing in a co-edited note waited on the peer's commit, and on a dropped peer frame it waited for the
    adopted copy, which then ranked below background bodies and could sit behind a bulk import for minutes.
- **Settling an adoptable:**
  - **commit observed** (`committed` with matching `(deviceId, clientFrameId)`, live or in a read page): store the
    row in `tail` and delete the adoptable without re-applying (same transaction);
  - **checkpoint holds it** (a read page adopts a `b:`/`c:` checkpoint, fresh or union, §d.7): every adoptable of
    the stream whose content the checkpoint state already holds (applying it to a scratch doc of the checkpoint
    changes neither the state vector nor the delete set, and leaves nothing pending) is deleted in that page's
    `T_read_page`. Checkpoints fold committed rows only (§d.9), so the content is on the relay, whoever committed
    it. This covers a commit the device never sees as a row: the live batch carrying it was lost to a crash and
    the relay GC'd the rows under the checkpoint the next read starts from. Without it the adoptable waited out
    `PROVISIONAL_ADOPT_MS` and re-appended a redundant row. Partly held content keeps the adoptable;
  - **`provisionalDropped`, or `PROVISIONAL_ADOPT_MS` (60 s) passes without a commit:** the adoptable becomes
    `pending`, is re-appended, and its receipt settles it like an own frame.
  - A duplicate (the original also commits later) is harmless (CRDT).
- **`resendUnreceipted`:**
  - The adapter has discarded un-noticed provisionals.
  - Adoptables keep their timers, because the author resends its own frames after the same STREAM_RESEND.
  - Every own `pending` record is resent in `order`, body frames immediately. For ns/cfg, the late-receipt
    pass runs first (§d.7).
- **Older-seq notices (R7).** A `committed` or receipt with `seq ≤ streams[stream].appliedSeq` is a **settle**: delete
  the matching outbox or adoptable record and put the tail row idempotently. Nothing advances.
- **Never.** Provisionals are never stored in `tail`, never advance a cursor, and never feed a checkpoint.

### d.6 Ingest gate

Everything that changes a replica or the fold passes through one function, `gate(stream, row | checkpoint |
provisional)`: live commits, read rows, checkpoints, provisionals and resolved refs.

1. **Verify the envelope.**
   - Parse the header.
   - `CryptoPort.open` with the binding AAD.
   - Decode the inner envelope.
   - Check the kind against `ALLOWED_KINDS[class]`, and the checkpoint coversSeq binding.
2. **Decode and bound** (no doc needed).
   - **ns / cfg / snap:** the full op decode (§b.3, §b.4). For snap that includes every record bound (§j.4).
   - **ns / cfg / snap checkpoints:** V1 + V2 on the fold state (§b.5); snap's V2 is its strict decoder.
   - **body / canvas:** `Y.decodeUpdate` (structural). Then all of:
     - root parent names ⊆ the allowed roots of the class;
     - content types limited to strings, deletes, `ContentType` (`Y.Text`/`Y.Map` per §j.2), `ContentAny` and
       `ContentDeleted`, with no subdocs, embeds, formats or binary;
     - total inserted UTF-16 units ≤ `MAX_DOC_TEXT_CHARS`;
     - content ≤ `MAX_FRAME_CONTENT_BYTES`.
   - **`bodyUpdateRef`:** fetch from the `BlobPort` only and open it, check the size and the sha256, then gate stage 2
     on the bytes (`resolveRef`, `src/engine/body/refs.ts:37-55`).
     - If they are unavailable yet, the ref row is stored and retried with backoff, and the doc shows
       `wait/blob-unavailable`. Under the §j.1 quarantine rule (deterministic failures only) the doc is frozen
       `blob-corrupt` (`src/engine/runtime/docRuntime.ts:201-221`); `releaseQuarantine` unfreezes it and retries.
     - Without a blob store the row stays unresolved and arms no retry timer (`docRuntime.ts:223-229`); a store found
       on a later connect restarts the runtime (§j.1).
     - Once resolved, the tail row is rewritten as `bodyUpdate` (a local cache only).
   - Cold docs stop here: the row is stored in `tail` (§e.2 `T_ingest`), and nothing is loaded.
3. **Check** (resident docs, at apply time):
   - **Causal hole:** after apply, `doc.store.pendingStructs` or `pendingDs` is non-null while the stream is caught up.
     Re-read the stream up to 3 times over ≥ 3 min (≥ 2 × `PROVISIONAL_ADOPT_MS`, because the missing structs may be
     an adoption in flight), then freeze `causal-hole`. A retry that finds no session re-arms without counting
     (`causalRetry`, src/engine/runtime/docRuntime.ts): no read can run offline, so time offline never uses up the
     re-reads.
     - **The freeze lifts by itself once the hole is gone.** A hole is not quarantine: every row stays in `tail` and
       keeps being applied to the replica while frozen, and pending Yjs structs integrate as soon as their
       dependency arrives. So `checkDoc` thaws a doc frozen `causal-hole` (with no quarantined rows) whenever an
       apply leaves it without pending structs (`EngineCtx.thaw`; diag `doc-thawed`, the notice clears, the planner
       projects and a waiting view re-binds). Triggers, all events, no timer: a new row on the stream (the author's
       resend, a late commit), the reconnect's catch-up, and one re-read from `snapshotCoversSeq` per frozen stream
       on session starts 1, 2, 4, 8, … since the engine saw it frozen (`rereadFrozenHoles`, for a row this device
       holds no copy of). A cold frozen doc that gets rows is loaded for the check (`afterStored`).
     - **Alternative:** freeze until `releaseQuarantine`, the earlier rule. Rejected: an honest hole (a dropped
       frame that is resent, a commit that lands after the re-read window) left the doc frozen for good although
       nothing was wrong with it. Lifting the freeze only when the hole is closed protects as much: a frame whose
       dependency never comes (a malformed or malicious one) keeps the doc frozen, and a closed hole means the
       replica is exactly the fold of its rows. Quarantine, `oversize-remote`, `canvas-invalid`, `blob-corrupt` and
       `checkpoint-disputed` freezes are unchanged.
   - **Size:** a post-apply text length > `MAX_DOC_TEXT_CHARS` freezes the doc as `oversize-remote`. This is not
     quarantine: the row is valid and stays in tail. The doc just stops projecting.
   - **Canvas:** the projection validates the JSON canvas (§j.2). Invalid → freeze `canvas-invalid`.
4. **Apply or quarantine.**
   - Apply: `Y.applyUpdate(doc, update, REMOTE)`, or fold the ns/cfg/snap frame.
   - Quarantine: put a `quarantine` record and set `streams.frozen = 1` for the doc.

**Failures by stream class:**

| Failure | ns / cfg / snap | body / canvas |
|---|---|---|
| Deterministic malformation (bytes, decode) | Fold as empty frame (§c.3); diagnostics event | Quarantine, freeze doc |
| Reader-dependent, newer writer (`GateFail.newer`: unknown `formatVersion` or suite byte) | **Halt** the fold at the row, an upgrade halt (§c.10: phase `upgrade-required`); rows wait in `tail` | Quarantine with the whole row, freeze doc (retried on upgrade) |
| Reader-dependent, waiting (a known suite this port cannot open, unknown key; auth failure under an unverified key) | **Halt** the fold at the row (`key-missing` when the gate says so); rows wait in `tail`, re-gated at session start and on keyring change | Quarantine with the whole row, freeze doc (retried on new keys) |
| Kind not allowed | Fold as empty | Quarantine, freeze |
| `suite-downgrade`, `bad-padding`; `auth-failed` under a verified key (`CryptoPort.keyState(e).verified`) | Deterministic: as malformation | As malformation |
| `auth-failed` under an unverified key | Reader-dependent: halt | Reader-dependent: quarantine |
| Stale epoch (e2ee-design §14.3, decided from the header's keyEpoch before opening) | ns/cfg/snap: stored flagged stale-epoch, fold as empty (the fold covers the row; an own frame that committed stale is stored so too) | Accounted, not stored, not quarantined |
| Stale epoch not yet decidable (`hold`: `k` not judged) | Reader-dependent (`keyring-hold`) | Reader-dependent (`keyring-hold`) |

- **Checkpoints** (§b.5, §d.7) are never quarantined:

  | Checkpoint failure | ns / cfg / snap | body / canvas |
  |---|---|---|
  | Newer writer (rules, encoding, state format, envelope version or suite byte) | Upgrade halt at the checkpoint (§c.10); nothing of the page stored | As waiting (Yjs rows are not rules: re-reading them is not guessing) |
  | Waiting (key, pin, `keyring-hold`, unverified-key auth) | Re-read without it if the read preferred it; rows gone → held | same |
  | Bad bytes (deterministic) | Disputed: re-read without it; rows gone → frozen `checkpoint-disputed` | same |

- Verified-key split: `src/engine/ingest/gate.ts:124-131`, `src/engine/ingest/envelope.ts:58-71` (e2ee-design §9.2,
  §9.3). Stale verdict: `staleVerdict`, `gate.ts:163-172`; row handling `src/engine/sync/ingestRow.ts:64-66`. A
  stale provisional is ignored; a stale checkpoint fails `stale-epoch` (`gate.ts:169`, `:171`).

- **The cursor always advances.** Quarantined, stored-cold, stale-recorded and halted rows are all *accounted*.
- **Frozen docs:**
  - no projection writes and no frames from disk;
  - a bound view goes read-only with a banner;
  - the disk file is left alone, so its bytes stay recoverable.
- **`releaseQuarantine{stream}`** re-runs the gate on the quarantined rows. Rows that pass are applied. The rest are
  marked dismissed and stay in the store for diagnostics. The doc is unfrozen, and from then on disk edits merge
  normally.
  - **No user control yet.** The command is in the protocol (`UserCommand`, `src/protocol/messages.ts`) and the
    engine handles it (`src/engine/compose/runtimeOps.ts`), but nothing in `src/host` sends it: there is no command
    or button. Only the sim sends it (`src/sim/e2eeFaults.ts`). In the product a quarantined or `blob-corrupt` doc
    is released only by the automatic retry at session start for reader-dependent rows
    (`retryReaderQuarantine`, `src/engine/runtime/quarantineRelease.ts`) or by **Rebuild local cache**. Tracked as
    [BACKLOG](../BACKLOG.md) QUARANTINE-UI.
- **Own poisoned frames.**
  - After a close 1008 (malformed APPEND) or 1009 (oversize), the sender **probes**: it resends unreceipted frames one
    at a time. A frame that triggers the close again becomes `poisoned` and is never resent.
  - Its doc is rebuilt without it: `saveViews` first if bound, then `docRetarget{frozen, "rebuilding"}`, reload
    without the poisoned record, then `reconcileContent` from disk (which holds the edit). The doc then re-binds via
    `bindable`.

### d.7 Catch-up and the cursor

**State.**
- `meta.cursor.vaultSeq` (V): every commit ≤ V is accounted. One of: ingested, receipted, stored-cold,
  stale-recorded, quarantined, or own-in-outbox.
- Per stream: `appliedSeq` (watermark: every committed row of the stream ≤ it is in snapshot/tail), `remoteHeadSeq`,
  and `stale`.

**Session start.** `VAULT_READY` gives `head H` and `vaultEpoch`.

1. **Epoch.** `vaultEpoch ≠ identity.vaultEpoch` → §c.12.
2. **Live queue.** Attach the event listener at once. The adapter buffers until then (port contract), so every seq > H
   is captured.
   - Live events go to an in-memory **live queue**.
   - Rows are processed in arrival order, committed rows in batches (one `tLive` per batch), provisionals one at a
     time (`src/engine/runtime/liveIngest.ts:1-7`); no rank decides the order. Stored body rows are applied only
     to a resident (or loading) replica; the rest stay in the tail (`src/engine/runtime/context.ts:419-430`).
   - **Overflow** (> 4 MiB or > 1000 queued rows): drop payloads of rows for non-resident docs. Record those streams
     as stale with `remoteHeadSeq = max(…, seq)`. The seq counts as accounted, and the rows are read later.
   - **Skipped** rows (`skipped` events, one queue entry per row, batched with committed rows, never dropped by the
     overflow) take the same path: stale with `remoteHeadSeq = max(…, seq)`, the seq accounted. A skipped row is
     always another device's, so a seq past `lastOwnSeq` hands the checkpoint duty on, as a row would (§d.9).
3. **Feed.** If V < H: run `feed(V)` pages. Each page runs `T_feed_page`:
   - for each `{stream, lastSeq}`: set `remoteHeadSeq` to the max and `stale = appliedSeq < remoteHeadSeq`;
   - unknown stream classes are skipped;
   - set V to `throughSeq`.
   - V reaches H after about `streams / 1000` pages, with no row reads.
3a. **Keyring.** Live ingest is enabled, then `k` is read to head if stale, and the keyring settles
   (`keyring.afterKRead`) before any other stream is read; a `k` still stale after the read fails the session
   (`src/engine/runtime/sessionLoop.ts:156-162`, e2ee-design §11.3). If the keyring allows reading only `k`, the
   phase becomes `key-missing` and catch-up stops there (`sessionLoop.ts:164-168`). Then ns, cfg, snap are read in
   that order (`sessionLoop.ts:173`).
4. **Reads.** Catch-up jobs take stale streams in priority order (§j.6; `staleOrder` over the in-memory stream cache,
   `src/engine/sync/catchUp.ts`, nothing stored), up to `catchUpConcurrency` at once. Bound docs go first; ns, cfg
   and snap were read in step 3a.
   - Each job calls `read(stream, appliedSeq, preferCheckpoint = appliedSeq === 0)` and gates each page.
   - **`T_read_page`:** put tail rows. An own row (`deviceId` = self) whose `clientFrameId` is in the outbox is a
     **late receipt**, handled exactly like `T_receipt`. An own row without an outbox record is a plain row.
   - **Checkpoint** `coversSeq > snapshotCoversSeq`:
     - fresh stream: store it as the snapshot after the gate (ns and cfg: V1 + V2; snap: strict decode + V1);
     - otherwise: **union job**: scratch doc = local snapshot + every local tail row ≤ coversSeq + the checkpoint →
       `T_snapshot`. For ns: verify, then replace the fold state, and own pending ops re-overlay (§f.1).
   - **Checkpoint gate failures** (`readStream`, `src/engine/sync/catchUp.ts`; table in §d.6):
     - *newer writer* on ns/cfg/snap: the read ends `held` (upgrade) at once, before any row of the page is
       stored. The session loop halts the fold at the checkpoint (`haltAtCheckpoint`) and does not read the stream
       again in this session; the stream stays stale. The next session reads it again (and halts again); an
       upgraded client adopts it;
     - *waiting* (or a newer body checkpoint): if the read preferred the checkpoint, the page is re-read without
       it and the rows gate on their own (an unopened fold row halts the fold, a body row is quarantined, as live).
       If it comes back the rows below it are gone: the read ends `held`, the stream stays stale, nothing is
       marked. A keyring change (`regateUnopened` → `SessionLoop.releaseHeld`) or the next session reads it again;
     - *bad bytes*: disputed (§b.5); a disputed checkpoint is remembered (`disputedCheckpointCoversSeq`) and not
       gated again.
     - A held stream does not keep the engine from idle (`isIdle`), like a frozen `checkpoint-disputed` one.
   - **Caught up:** when a read completes (`more = false`) in the current session, every row of the stream ≤
     `max(H, lastSeq)` is known, because the read started after `VAULT_READY` and everything ≤ H was committed then.
     Every row > H arrives live (R2), with its payload or as a skip. A skip of a seq the read already covered changes
     nothing; one above it makes the stream stale again. So `appliedSeq := remoteHeadSeq` and `stale := 0`.
   - Reads may lag live delivery (relay-wire §12): the group-commit buffer is not flushed. This is harmless, because
     tail puts are idempotent and rows above the read arrive live.
5. **Live rows for a stale stream:**
   - **body/canvas:** stored, and applied at once if resident. Yjs is order-independent, so latency stays low while
     catching up.
   - **ns/cfg/snap:** stored and **not folded** until the stream is caught up. After that, rows arrive live in order (R2)
     and fold immediately.

**Subscriptions** (`src/engine/runtime/subscriptions.ts`, relay-wire §5.6).
- The set: bound streams, then streams with own outbox records, then the 8 most recently unbound docs for 10 min,
  capped at `limits.maxSubscriptions`. It is sent right after
  `VAULT_READY`, before the feed; later changes are debounced (250 ms) and sent only when the set changed, except
  that a bind is sent at once. The adapter resends the set on `STREAM_RESEND`; the relay keeps a set that fits the
  socket attachment (≤ 1024 B) across a restart; a larger one is empty until the resend (its rows are skipped).
- Any set is correct. It only moves rows between "pushed now" and "skipped, read later"; nothing assumes
  "subscribed ⇒ current", and a freshly subscribed stream is read like any stale one.
- **Deferred read.** A stream made stale by skips is read once no skip arrived for `skipSettleMs`, or `skipMaxDeferMs`
  after the first (desktop 5 s / 30 s, phone and tablet 150 s / 10 min, constrained 150 s / 15 min: `SKIP_DEFER`).
  The longer mobile wait outlasts the author's checkpoint settle rule (2 min), so a read after a burst usually
  returns one checkpoint, batched with every other quiet stream. The maintenance tick re-runs catch-up scheduling,
  so an expired deferral needs no timer. Skip times live in memory: after a restart a stale stream is read under the
  normal rules.
- **Never deferred:** a bound stream; a stream with own outbox records (its adoptables settle and its frames
  sequence through what it reads); a doc the disk side waits for (a plan's `body-not-caught-up` / `body-empty`
  wait calls `wantFresh`, which holds until a read leaves the stream caught up).
- `isIdle()` counts a deferred stream as stale (not converged); status `staleStreams` does not (nothing is being
  fetched). Tests that wait for quiescence run with `skipSettleMs = 0`.

**Cursor advance.**
- V advances while V+1 is accounted. Accounted seqs above V are tracked in memory.
- V is persisted only inside the transaction that accounts the seq (`T_ingest`, `T_receipt`, `T_feed_page`,
  `T_stale`).
- **Gap:** V+1 is unaccounted for > 5 s while higher seqs are, or a `head` hint is above V. Run `feed(V)`. The page
  marks the affected streams stale.
- **`committed` with `payload: null`:** stale, read.
- **`skipped`:** stale, read after the deferral above.

**Reconnect order:**
1. feed;
2. ns, cfg and snap reads (their late receipts remove outbox records);
3. resend the remaining ns/cfg frames under the send window, then snap frames. They wait until both reads
   completed in this session (a held or failed read keeps them back until a later one completes), and own frames
   numbered at or below the committed edge are numbered again first (e2ee-design §8.2, a store that lost IDB).
   Until then the phase stays catching-up (key-missing and upgrade-required still show): the planner takes a live
   phase for ns caught up, and an unread ns after IDB loss would read as every synced file deleted remotely;
4. body frames are resent right after `VAULT_READY`, because CRDT idempotence makes duplicates harmless.

The planner does no destructive work until ns is caught up (§f.2).

### d.8 Local compaction

- **The maintenance tick** (`src/engine/runtime/maintenance.ts`) runs the gap feed, compaction, checkpoint duty, the
  daily-limit release, the keyring tick, the residency budget, unbind expiry and catch-up scheduling. It ticks every
  `maintenanceMs` (1 s) while work is pending: an open frame, an edit, read or feed in flight, rows above V or a stale
  stream to read. While nothing is pending and a tick did no work, the interval doubles up to
  `MAINTENANCE_IDLE_MAX_MS` (30 s). Activity snaps it back: every `scheduleStatus` outside the tick (phase, notice,
  outbox, ingest and keyring changes) and a background change. Its deadline work (settle at 2 min, the fallback,
  unbind expiry, the daily-limit release) runs at most 30 s late. An idle device wakes for it twice a minute
  instead of every second (src/sim/idleCost.test.ts).
- **Trigger:** `tailRows > LOCAL_COMPACT_ROWS` or `tailBytes > LOCAL_COMPACT_BYTES`, run by the maintenance tick. It
  is background work and waits while the app is backgrounded (§i.4), except at `tailRows > TAIL_HARD_ROWS`
  (`src/engine/runtime/maintenance.ts`).
- **Preconditions:**
  - the stream is not stale;
  - no own outbox record of the stream is `pending` or `held`. A late receipt could otherwise land at a seq ≤
    the new snapshot. It would still be loaded, since load applies all tail rows, but the snapshot would no longer be
    exact.
- **Job:**
  1. `C = appliedSeq`.
  2. Scratch `Y.Doc({gc: true})`: apply the snapshot, then every tail row with seq ≤ C (including any below the old
     coversSeq).
  3. `bytes = Y.encodeStateAsUpdate(scratch)`.
  4. `T_compact`: CAS on `snapshotCoversSeq` unchanged; put the snapshot `{coversSeq: C}`; delete exactly the loaded
     tail keys; update the counters.
  - ns, cfg and snap compact the same way. Their "replay" is the fold, and their snapshot is the `nsFoldV1` /
    `cfgFoldV1` / `snapFoldV1` bytes at `coversSeq`.
- **The resident replica is not touched.** Compaction never runs `Y.mergeUpdates` over stored arrays.
- **Cost:** O(doc) per ≥ 200 rows or 256 KiB of tail.
- Alternative: compaction by `Y.mergeUpdates(snapshot, ...tail)`. Rejected: memory spikes and no GC (a fixed
  decision).

### d.9 Remote checkpoints (CAS)

- **Body/canvas duty** (`bodyCheckpointDue`, src/engine/body/checkpoints.ts:148). Two triggers:
  - *Hot:* `rowsSinceRemoteCheckpoint ≥ REMOTE_CHECKPOINT_ROWS` (256) or `bytesSinceRemoteCheckpoint ≥
    REMOTE_CHECKPOINT_BYTES` (1 MiB), and the stream has been idle for `REMOTE_CHECKPOINT_IDLE_MS` (30 s)
    (src/core/limits.ts:116-118).
  - *Hard cap:* `REMOTE_CHECKPOINT_HARD_ROWS` (4 × 256) or `REMOTE_CHECKPOINT_HARD_BYTES` (4 MiB) behind, the hot rule
    is due without the idle gate, and activity no longer restarts the fallback clock. A stream written at least every
    30 s (a plugin rewriting a note, two devices taking turns) never idles; without the cap it never checkpoints.
  - *Settle:* a fresh device would open more than one envelope for the stream (`settleWanted`, checkpoints.ts:129: a
    row above the remote checkpoint, or ≥ 2 rows and no checkpoint), and the stream has been idle for
    `REMOTE_CHECKPOINT_SETTLE_MS` (2 min, limits.ts:124). A stream whose only row is its first frame is left alone:
    a checkpoint would replace one open with one open (an import of 10k notes costs no checkpoints).
  - *Idle* means no live row and no own frame on the stream for that long (`lastActivity`, set in
    src/engine/runtime/docRuntime.ts:148 and context.ts:420). Activity also restarts the fallback clock
    (checkpoints.ts:134), so below the hard cap neither rule writes while a note is being typed in, on any device.
    Activity before this engine run is unknown (a restart can come in the middle of an edit session), so a stream with
    no activity seen counts as active at the run's first live maintenance tick (`markLive`, checkpoints.ts:104, called at
    maintenance.ts:147). After a restart no settle put comes before S, and no hot put before 30 s.
  - A device that sees a stream through skips (§d.7) sees its rows late. Skipped and stale seqs and read pages count
    as activity too, and a stale stream is never due and restarts its fallback clock, so a reader never falls back
    on a stream it has not caught up on. The duty moves on a skipped seq (always another device's) or a read row of
    another device past `lastOwnSeq`, as it does on a live row.
  - Primary: the author of the stream's newest row (`meta.ckptDuty`). Fallback: any other device, once the
    condition, idle included, has held for `CHECKPOINT_FALLBACK_MS` (10 min, checkpoints.ts:34) plus a per-stream
    jitter in [0, 10 min) (src/engine/runtime/maintenance.ts:128).
    Due streams are put in order of due time (the duty device's first, then condSince + fallbackMs + jitter): with
    a short fallback every device sweeping a backlog in store order put each stream (one ok, the rest CAS conflicts;
    sim SOAK-FLOOD-RETIRE-BACKLOG, a 31 ms fallback after a flood: 4,206 body put conflicts in store order, 483 in due order with the batched retire refresh).
  - A fallback device first re-reads the stream's checkpoint seq with `read(stream, appliedSeq, false)`
    (`refreshRemote`, checkpoints.ts:175; maintenance.ts:157). Relay checkpoints are not broadcast, and the duty
    device has usually written one. If it covers `appliedSeq`, the counters reset and nothing is compacted, sealed
    or written. Streams past `fallbackMs` (jitter not counted: it spreads puts, not reads) share one `readBatch`
    per tick, as wide as catch-up batches (`refreshRemoteBatch`, `Maintenance.refreshFallbacks`); a stream it
    served is then put at its jittered time without a second read for 60 s (the put is a CAS anyway). After a wave
    of writes to N streams a device learns of the duty device's checkpoints in about N / width requests, not N.
  - Only streams this device has caught up on (`stale = 0`) and that are not frozen. Catch-up is eager, so every
    device can stand in for every stream. The doc does not have to be open (compaction reads the store).
  - Settle puts are capped at `REMOTE_CHECKPOINT_SETTLE_DAILY` (1000) per device per 24 h, every put counting
    (limits.ts:131, `CheckpointState.settleOpen` checkpoints.ts:114). The hot rule is not capped.
  - *Bound.* With its duty device in the foreground, a doc idle for 30 s carries fewer than 256 rows. A doc still
    being typed in carries the rows since its last 30 s pause (the idle gate), at most `REMOTE_CHECKPOINT_HARD_ROWS`
    (the hard cap: about 5 min of non-stop typing). In a quiescent vault every stream costs a fresh device one open
    (its checkpoint, or its single first frame), S = 2 min after the last edit.
    Without the duty device both rules wait for the fallback: at worst S + 10 + 10 min ≈ 22 min (bootstrap numbers:
    e2ee-design §16.2). `TAIL_HARD_ROWS` stays the local hard cap.
  - *Why 256 (was 512):* take a pessimistic steady state of 32 docs, each just under the hot cap. 32 is the number
    of docs a heavy user (about 1 edit session a minute) leaves unsettled for the worst-case 22 min. At 255 rows per
    doc the crypto of a fresh device's opens over the 10k-doc vault takes 279 ms (batches of 48) or 230 ms (8 lanes),
    within the 300 ms crypto budget (`scripts/bench-e2ee.mjs` scenario S, Node on a laptop, crypto only: not the
    bootstrap, which on a phone is dominated by local work, integration-notes §7.3; e2ee-design §16.2). At 511 it takes 429 ms or 300 ms (measured
    under load average 4.8, where S took 281 ms or 221 ms). 128 would buy about 70 ms more margin for about 310 more
    rows written a day.
- **No refire.**
  - After `ok`, `conflict` or `not-advancing`, and after a refresh, `coveredTo` (checkpoints.ts:165) sets the counters
    to 0, or to 1 when rows were applied above the covered seq meanwhile, which keeps the stream settle-due.
  - `not-advancing-local` clears stale counters (checkpoints.ts:190).
  - A `too-large` stream is not due again until a new row arrives (`tooLarge.seq`, checkpoints.ts:82).
  - Skipped outcomes back off 60 s (maintenance.ts:18). At most 2 body checkpoints run per maintenance tick
    (maintenance.ts:16).
- **Preconditions:** the local compaction preconditions, plus a fresh local compaction so that `snapshotCoversSeq =
  appliedSeq = C`, and a sealed size ≤ `limits.maxCheckpointBytes`.
- **Write.** `putCheckpoint(stream, C, remoteCheckpointCoversSeq, sealed)` (checkpoint AAD, §b.1).

| Result | Action |
|---|---|
| `ok` | `remoteCheckpointCoversSeq = C`; reset counters |
| `conflict{current}` | Record `current`. Retry later only if `current < C`. |
| `refused not-advancing` | Refresh with `read(stream, C, false)` |
| `refused ahead-of-stream` | Bug: diagnostics, skip |
| `refused stream-not-found` | Skip |
| `refused too-large` | Mark the stream `no-checkpoint` until its snapshot shrinks by 25 % |
| `refused daily-limit` | Hold all checkpoints until `retryAfterMs` |
| `refused forbidden` | Treat as `canWrite = false` |

- **ns.**
  - Only candidate seqs (§b.5). The device keeps the `nsFoldV1` bytes of its newest candidate in memory.
  - Duty: the author of the candidate row (`foldCheckpointDue`, checkpoints.ts:301).
    - Hot: ≥ `NS_CHECKPOINT_ROWS` (1000) ns rows or ≥ `NS_CHECKPOINT_BYTES` have accumulated since the last
      checkpoint. No idle gate.
    - Settle: `settleWanted`, and the stream has been idle for `REMOTE_CHECKPOINT_SETTLE_MS`. ns, cfg and snap rows
      mark activity in src/engine/runtime/context.ts:413.
    - Others take over after 10 min plus jitter, with the same refresh read first (maintenance.ts:174).
  - A settle checkpoint covers the newest candidate. The rows after it stay: fewer than one candidate interval (1000
    vault seqs). There is at most one settle put per candidate.
  - cfg and snap use the same candidate rule.
- **`retired`** (§b.5; the maintenance step `retire`, `Maintenance.retire` in `src/engine/runtime/maintenance.ts`, after checkpoint duty).
  - For the caught-up `b:`/`c:` streams of dead docs (merged aliases, pruned docs with a stub; `deadStreams`)
    that hold rows beyond the relay's checkpoint (`remoteCheckpointCoversSeq < remoteHeadSeq`).
  - `coversSeq` = the caught-up record's `remoteHeadSeq` (its `lastSeq`); CAS on the known checkpoint seq
    (`writeRetired`, retire.ts). Outcomes follow the checkpoint table (`applyOutcome`), but a retire does not
    count against the settle cap.
  - Duty: the device whose own ns frame pruned the doc or folded its create as merged (`RetireState.noteFold`, in
    memory), or the author of the stream's newest row (a merged loser's junk rows, a long-offline device's late edit
    of a pruned doc). The duty device puts on its next tick.
  - *Batched refresh* (`refreshRetiredBatch`, `Maintenance.refreshDead`). Relay checkpoints are not broadcast, so a
    device re-reads the checkpoint seq and last seq of its dead streams with rows to retire: one `readBatch` per tick,
    as wide as catch-up batches (128), `every` = max(grace / 4, 1 s) after it first saw the stream dead and then every
    `every`, least recently read first. A stream found covered at its last seq drops at once (below). The duty
    device's own streams are read too: at 4 puts a tick, a flood's backlog past the first `every` is mostly retired by
    the others meanwhile. Reads only: it runs without write permission (a read-only device learns retirements too),
    behind the write gate or a checkpoint hold, not in background. After a pruning flood a device learns N
    retirements in about N / 128 requests, not N puts' refreshes or conflicts at 4 per tick (sim
    SOAK-FLOOD-RETIRE-BACKLOG: 1,400 to 2,400 dead streams per device outlasted the 600 s heal).
  - *Grace.* A non-duty device puts the `retired` checkpoint itself once the stream has been dead with rows for
    `grace` = min(`fallbackMs`, `RETIRE_GRACE_MS` 60 s) plus a jitter in [0, grace) (the checkpoint jitter, scaled),
    with no refresh read of its own when a batched refresh read it within `every`, else with one first. Due puts go
    in order of due time (duty first, then since + grace + jitter), so the devices' sweeps of a backlog differ. Not
    the body checkpoint's 10 min: a retire put by a second device costs the relay nothing (a CAS conflict or a
    non-advancing put writes no row), and a stream still not retired a minute after the prune has lost its duty
    device (restarted, background, offline).
  - *Duty after a restart.* The duty set is not persisted. An engine start refolds the ns tail above the ns
    snapshot (`ns.load`), so a pruning frame not yet compacted hands the duty back; once compacted, the restarted
    device is a non-duty device and retires within grace + jitter (at most 2 min), not the 10–20 min checkpoint
    fallback. Persisting it would cost a write per pruning fold to save at most that.
  - At most `RETIRES_PER_TICK` (4) puts per tick; not while the session cannot write, in background, behind the
    write gate or a checkpoint hold.
  - A row committed after the retirement (a late writer) leaves the stream above its checkpoint again: the next
    pass retires it again (server: a put at the new lastSeq with CAS on the old one).
  - **Local drop**: once nothing lies beyond the relay checkpoint, the dead streams leave the store in one
    transaction per tick (`Repo.tDropStreams`, `T_drop_stream` for each, §e.2): up to `DROPS_PER_TICK` (128) streams
    holding up to `DROP_TAIL_ROWS_PER_TICK` (4,096) tail rows together, the first stream always (its tail is at most
    `TAIL_HARD_ROWS`). I5: whatever the backlog, a tick's drop is one bounded IDB transaction; deleting records is
    local work only, so the bound is the transaction's size, not the relay's budget (was 16 transactions of one stream).
    Not while a read of it runs, the outbox holds an own
    frame of it (a merged alias's held frames, never sent, go with the drop instead: they may be the only copy of an
    edit, I1, §c.5), or its replica is pinned, bound, loading or has an open frame; the transaction refuses a stream
    (and keeps the others) if its record moved, the outbox holds another record, or a synced record or an intent still
    names the doc.
  - A stream already covered at lastSeq by a `yjsStateV1` settle checkpoint keeps that checkpoint's bytes: a retired
    put there would be non-advancing. Its rows are reclaimed all the same (H7), and the local drop runs.
- **Budget** (Free plan: 100k rows written a day).
  - Relay cost (docs/server-rewrite/DECISIONS.md §6.2; server/src/streams/store.ts:12-15, :534):
    - A commit writes 2 rows per touched stream, plus 1 per sealed segment.
    - A put writes k₀ + k₁ + g + 1: old chunks, new 1 MB chunks, collected segments, and the head. That is about 3–4
      for a doc (2 for its first checkpoint). A put at `lastSeq` also drops the open segment at no extra row (H7).
    - A CAS conflict writes nothing, and the fallback refresh is a read.
  - A heavy desktop day:
    - Frames: ≤ 20k (soft budget, limits.ts:256; frames are 4× slower beyond it, src/engine/runtime/context.ts:553-555) ×
      ≤ 2 rows = ≤ 40k.
    - Settle: 500 edit sessions × ≤ 4 = 2k. One put per session: a pause of 2 min or more ends one.
    - Hot: 20k / 256 × 4 ≈ 310.
    - ns, cfg and snap settle: at most 1 per candidate interval per stream, ≈ 20 × 3 × 4 ≈ 240.
    - Total ≈ 42.5k. Checkpoints are ≈ 2.5k of it (2.5 % of the plan); before the settle rule they were ≈ 160 (1 per
      512 rows).
  - A vault-wide scripted edit (one frame in each of 10k notes) wants 10k settle puts, 30–40k rows. The daily cap
    keeps that to ≤ 1000 puts (≈ 4k rows) per device per day. The rest keep one row each (2 opens per doc, inside
    the bootstrap budget) and settle on later days.

---

## e. IndexedDB schema and transactions

One database per `(vaultId, vaultEpoch, installKey)`: `dbName()` gives `yaos3:<vaultId>:<vaultEpoch>:<installKey>`
(identity-per-store §2). The install key is per vault registration (the install record in `App.saveLocalStorage`,
`src/host/installRecord.ts`), so two vaults of one machine, which share one IndexedDB origin, never share a store.

**Store identity** (identity-per-store §2, §4: one deviceId per store, ever). `meta.identity` holds the store's
`deviceId`, its device token and its retire key (SECRET). The engine's `self` is the store's id, never data.json's:
data.json holds only the pairing grant (`relay.grantSecret`). With no store, the composed engine mints the next
store's identity (16-byte id, 32-byte token and retire key), registers it under the grant (`POST /vault/:id/auth/device`,
`Authorization: Grant`; relay-wire §2.4.1) and keeps it in a pending DB `yaos3-pending:<vaultId>:<installKey>` until
the store exists: LogEngine deletes the pending DB right before it creates the store, so a pending identity serves at
most one store (`src/engine/compose/storeIdentity.ts`). Refusals: `device_exists` / `device_retired` mint again (3 a
start); `grant_revoked`, unknown grant, `grant_required` and no grant stop the start (phase `revoked`, re-pair); the
20-a-day limit waits out its Retry-After (00:00 UTC); the 50-device limit is phase `error` with a notice and retries.
The install record keeps the lineage (the current store, with its retire key, and up to 8 before it), which the engine
uses for predecessor recovery and `lostCreateBody` (§i.5). On start the client deletes the identity-less `yaos2:<vaultId>:*` DBs (§13 of
identity-per-store).

IDB is a **rebuildable cache**: everything can be rebuilt from relay + disk + side files (§i.5). The engine opens it
through `StoragePort`. The same semantics hold for the in-memory simulation implementation, including "a crash keeps
exactly the committed transactions". Types are in `src/engine/store/schema.ts`.

### e.1 Stores

| Store | Key path | Indexes | Value | Bound |
|---|---|---|---|---|
| `meta` | `key` | — | Singletons `identity`, `cursor`, `outboxOrder`, `daily`, `ckptDuty`, `keyring`, `keyringRecords` (e2ee-design §6.1); one `blobPut:<address>` per blob address this device PUT (e2ee-design §10.4); one `pathBase:<pathKey>` per old-epoch base (§c.12) | 7 singletons + `pathBase:*` (dropped as paths settle) + `blobPut:*`, which is **unbounded** between prunes: each blob GC pass drops entries older than `blobGcGraceMs / 2` (`src/engine/runtime/blobGc.ts:95`) |
| `streams` | `stream` | — | `StreamRecord` | 1 per live doc / retained tombstone with rows, + ns, cfg, snap, keyring; dead docs' (pruned, merged aliases) dropped by `T_drop_stream` once their relay stream is retired (§d.9) |
| `snapshots` | `stream` | — | `SnapshotRecord` (EXACT: committed rows ≤ coversSeq) | 1 per stream; ≤ about 3 × doc text |
| `tail` | `[stream, seq]` | — | `TailRecord` (opened inner content) | Compaction keeps ≤ 200 rows / 256 KiB typical, hard 2000 rows per stream |
| `outbox` | `clientFrameId` | `byOrder order` (unique), `byStreamOrder [stream, order]` (unique), `byStateOrder [state, order]` (unique) | `OutboxRecord` | No size limit is enforced (a soft limit with stretching and a notice was planned, not built). **Never dropped** |
| `quarantine` | `[stream, seq]` | `byAt atMs` | `QuarantineRecord` (bytes + hash: ≤ 256 KiB for a deterministic failure, whole for a reader-dependent one so it can be re-gated) | `QUARANTINE_MAX_RECORDS` (500), by count only (no byte bound); oldest evicted (the doc stays frozen) |
| `synced` | `docId` | — | `SyncedRecord` | 1 per synced doc (a held edit keeps only its hash and its texts' size here) |
| `heldText` | `docId` | — | `HeldTextRecord` (held edit's text and base, §f.6) | 1 per synced record whose `held.bytes` is set, written and deleted with it; ≤ `HELD_TEXT_MAX_CHARS` (8 Mi) a text, ≤ `HELD_TEXT_MAX_BYTES` (32 MiB, the outbox mirror's scale) UTF-8 over all; past either a held edit keeps its hash only. Never cached in memory: read to publish (and at start, to write a missing held-text file, §e.4) |
| `baseText` | `docId` | — | `BaseTextRecord` (deflated, ≤ `MAX_BASE_TEXT_CHARS`) | markdown/canvas synced docs |
| `localTree` | `pathKey` | — | `LocalTreeRecord` | 1 per vault file |
| `intents` | `id` | — | `IntentRecord` | In-flight multi-step disk ops (< 1000); deleted on completion |
| `cfgBase` | `file` | — | `CfgBaseRecord` | Allowlisted config files |
| `blobQueue` | `hash` | — | `BlobQueueRecord` | 1 per failed transfer backing off; a running transfer has none, success deletes it (`src/engine/blobs/blobQueue.ts:285-297`) |

- **`dependsOn` rule.** A `held` record waits for the doc's ns create, during onboarding, and is released
  (`held → pending`) when that create folds (§d.4, `NsRuntime.reconcileHeld`). Adoptables hold nothing (§d.5). A
  store written before that rule can still have frames held behind an adopted record; `reconcileHeld` treats
  those as dependency-gone.
- **`pending` with `dependsOn`** is a live create's body frame (§d.4). It is sent only after that create: while the
  create is in the outbox, the frame goes only once the create is inflight on the same session. When the create
  folds `merged` it stays to its receipt (I1): it commits as a junk row on the loser's stream (§c.5). When the create's record is replaced under a new `clientFrameId` (own stale-epoch copy,
  repo.ts `rename`), the frame is re-pointed like a held one.
- **IDB booleans.** `stale` and `frozen` are stored as `0 | 1` (IDB cannot index booleans); no index uses them.
- **Schema version.** `DB_SCHEMA_VERSION` (`src/engine/store/schema.ts`) changes with any store, index or record
  shape. A DB whose `identity.schemaVersion` differs fails the identity check and is rebuilt (§i.5). Version 2 dropped
  the unused indexes `streams.byStalePriority` / `byAccess`, `synced.byPathKey` and `blobQueue.byActiveDue`, the
  fields only they read (`priority`, `lastAccessMs`, `active`), and the outbox `sent` state with `attempts` /
  `lastSentAtMs`. Version 3: `SyncedRecord.heldHash` became `held` (hash, texts' size) and the `heldText` store holds the texts (§f.6 "Held edits").

### e.2 Transactions

Rules:
- A transaction awaits only its own requests (`StorageTx` contract).
- Rows are gated **before** the transaction. CPU work is never done inside one.
- The cursor advances only in the transaction that makes the seq accounted.
- Replicas are updated optimistically right after the gate. A crash before commit loses only memory: the seq stays
  unaccounted, so it is fetched again, and union is idempotent.

| Tx | Stores | Writes | Crash reasoning |
|---|---|---|---|
| `T_edit` (frame close) | outbox, meta, streams | Outbox record (`pending` / `held`); `outboxOrder.next++`; `bodyVersion.localOrder` | **Commits before `append`.** Before commit: the edit is on disk via the editor save (§d.4). After commit: resent at startup. |
| `T_receipt` (one per `STREAM_RECEIPTS` batch) | outbox, tail, streams, meta | Per receipt: tail put `(stream, seq)` with outbox content; outbox delete; `lastOwnSeq`, `remoteHeadSeq`, `appliedSeq` (if not stale), checkpoint counters, `ckptDuty`; `daily.framesSent`; cursor | A missing outbox record is a no-op (idempotent). Before commit: re-delivered as a late receipt via read, or resent and then deduped (relay window, fold ring, or CRDT). |
| `T_ingest` (batch ≤ 64 rows / 1 MiB per slice) | tail, quarantine, streams, outbox, meta | Tail or quarantine puts; adoptable deletes; `remoteHeadSeq`, `appliedSeq`, `bodyVersion.remoteSeq`, counters; cursor | Before commit: the rows are unaccounted and re-fetched. Replica already applied: idempotent. |
| `T_stale` | streams, meta | `remoteHeadSeq`, `stale = 1`; cursor | Overflow or null payload: the row is read later. |
| `T_feed_page` | streams, meta | Stream heads, stale; cursor = `throughSeq` | Before commit: the page is re-fetched. |
| `T_read_page` | tail, quarantine, outbox, streams, snapshots | Rows; late receipts; fresh-stream checkpoint snapshot + exact-key deletes of tail ≤ coversSeq; `appliedSeq` / `stale` when complete | Idempotent puts. The page is re-read from `appliedSeq`. |
| `T_snapshot` (checkpoint union) / `T_compact` | snapshots, tail, streams | CAS on `snapshotCoversSeq`; snapshot put; exact-key tail deletes | Old snapshot + tail and new snapshot + less tail reconstruct the same state. |
| `T_drop_stream` (retire, §d.9; a tick's drops share one transaction, `Repo.tDropStreams`, each stream checked on its own) | streams, snapshots, tail, quarantine, outbox, meta, synced, intents | Refuses (no write) if the record's `remoteHeadSeq` / `remoteCheckpointCoversSeq` moved, the outbox holds a record of the stream other than a merged alias's held frames named by the caller, or a synced record or an intent names its doc; else deletes the stream record, its snapshot, tail and quarantine rows, those held frames, and its `ckptDuty` entry (`src/engine/store/repo.ts`). The cursor is untouched | Before commit: nothing changed, the next tick drops it. After: the doc loads as an empty replica; a later row of the stream (a late writer) re-creates the record and the stream is retired again. |
| `T_adopt` | outbox, meta | Adoptable record | Before commit: the provisional was applied to the bound replica only. The edit reaches disk through the editor and is re-merged. The commit or the author's resend brings it anyway. |
| `T_intent_begin` / `T_intent_end` | intents | Put / delete the intent | §f.7: startup completes or rolls back each intent from disk state. |
| `T_synced` (after a disk-op batch) | synced, baseText, heldText, localTree, intents | Synced put/drop, base put, held texts put / dropped with their record, stat cache, intent end | Before commit: the next reconcile sees L = R ≠ S, which is the "identical" path. Only S advances. |
| `T_cfg` | cfgBase | Settings sync base after projection (`src/engine/settings/cfgSync.ts:235`) | As `T_synced`. |

- **Compaction and remote checkpoint gate.** They require "no own unreceipted frames of the stream". This is the only
  coupling between outbox and snapshots.
- **ns fold persistence.** The fold state lives in memory. On disk it is the ns `snapshot` (`nsFoldV1`) plus ns
  `tail` rows. Load = decode, then fold the tail. Halted rows stay in tail.

### e.3 Bounds and eviction summary

- Tail is bounded by compaction (§d.8). If compaction is blocked by unreceipted frames for long (offline), the tail
  stays bounded by what this device received.
- Quarantine is bounded with oldest-first eviction.
- The outbox is never evicted; it is bounded only by user activity while offline. No soft limit is enforced (the
  planned notice plus frame stretching was not built).
- `streams` / `snapshots` / `tail` / `quarantine` of dead docs (pruned, merged aliases) leave in `T_drop_stream`
  once their relay stream holds nothing beyond its checkpoint (§d.9). A deleted doc keeps them (restore, §c.7).
- **Quota error:**
  1. evict `quarantine` bytes;
  2. compact everything eligible;
  3. drop snapshots/tail of cold docs whose disk file equals `synced`. They are refetched on demand, because the relay
     has them;
  4. as a last resort, phase `error` + notice. The outbox is untouched.

### e.4 Side files

Side files live in `<configDir>/plugins/yaos/state/<deviceId>/` (`SideFilePort`), one dir per store identity: a
copied or synced vault folder carries other installs' dirs, and a store only ever reads, writes or removes its own
(the adapter refuses other shapes and never lists or deletes a dir as a whole). The flat files of the old layout
(`state/outbox-*.bin`, `state/synced-*.bin`) are deleted on start. The host reads the store's dir at startup and passes
it in `EngineInitConfig.sideState`. The engine asks for writes with `sideFileWrite`.

**Outbox mirror** (`outbox-a.bin` / `outbox-b.bin`, A/B by generation):

```
8B  magic "YAOSOBX1"
u8  formatVersion (2; version 1, without the origins field, still decodes)
varstring vaultId, varstring vaultEpoch, varstring deviceId
varuint generation, varuint writtenAtMs
varuint frameCount
frameCount × {
  varstring clientFrameId, varstring stream, varuint order,
  u8 state (1 held, 2 pending, 3 sent (written before DB schema 2; read as pending), 4 poisoned, 5 adoptable),
  varuint authorNsSeq,
  u8 hasDep [varstring dependsOn],
  u8 hasAdopt [varstring deviceId, varstring clientFrameId],
  varuint originCount, originCount × { varstring deviceId, varstring clientFrameId, varuint frameNo },   (v2)
  varbytes sealed
}
varuint unmirroredCount, unmirroredCount × varstring docId   (v3)
32B sha256(all preceding bytes)
```

- **Write:**
  - debounce `OUTBOX_MIRROR_DEBOUNCE_MS` after any outbox change (puts, receipts, state changes);
  - immediately on `hidden` / `pagehide`;
  - the target is the slot with the lower or invalid generation.
- **Size limit.** Over `OUTBOX_MIRROR_MAX_BYTES`, the mirror keeps all ns/cfg/snap frames first, then body frames by
  `order` until full. Unmirrored body edits are still on disk and are re-derived by reconcile.
- **Unmirrored docs** (v3). The docs with an own outbox record the mirror leaves out (over the size limit, or an
  unsealed copy of an own stale commit, e2ee-design §14.2 step 4): a body / canvas record names its doc, an ns record
  every doc its ops touch (`src/engine/runtime/mirrors.ts` `unmirroredDocs`). Their synced records may rest on those
  records (a merge that absorbed a disk edit records the disk as synced once its frame is in the outbox). After IDB
  loss the frames are gone, and a synced mirror entry that still says so makes the planner take the disk as the merge
  base and write the remote text over the edit (sim suite 1 seed 197). Recovery therefore imports these docs' synced
  records with no trusted content hash (§i.5 step 3): "re-derived by reconcile" holds only then. Written in the same
  file as the frames, so the list and the frames it describes cannot disagree.
- **Why it exists.** It preserves **frame identity** (`clientFrameId`) across IDB loss:
  - a resent ns frame is deduped by the relay window or the fold ring instead of creating duplicate docs;
  - body frames would converge anyway.
- **Reader.** Takes the valid file (magic, checksum, identity match) with the highest generation.
- **Origins** (v2): an ns / cfg frame a store re-issued from a lost predecessor's mirror (§i.5 "Predecessor
  recovery") keeps the identities it had there, newest first: the commit check needs them if this store is lost in
  turn before the frame is acked.
- **Predecessors' dirs.** A store reads another dir only to recover from its own install's lineage (§i.5), and removes
  the lineage dirs' mirror and snapshot files once its own outbox and synced mirrors are written.

**Synced mirror** (`synced-a.bin` / `synced-b.bin`, written `SYNCED_MIRROR_DEBOUNCE_MS` (2 s,
src/engine/compose/syncedMirror.ts) after the first change; a fixed delay, not reset by later changes):

```
8B magic "YAOSSYN1", u8 version, varstring vaultId, varstring vaultEpoch, varstring deviceId,
varuint generation, varuint writtenAtMs, varuint nsCoversSeq, varuint count,
count × { varstring docId, varstring path, u8 kindCode, 32B contentHash, varuint nsTouchSeq, varuint bodyRemoteSeq, varuint blobRev,
          u8 flags (bit0 fileGone, bit1 renamedTo, bit2 held, bit3 held.bytes; bit3 needs bit2),
          [bit1] varstring renamedTo.to, varuint renamedTo.atMs, [bit2] 32B held.hash, [bit3] varuint held.bytes },
varuint moveCount, moveCount × { varstring from, varstring to, varuint atMs },
32B sha256
```

- Lets recovery tell "unchanged since sync" (hash equal) from "edited offline", so an IDB loss does not produce
  conflict copies.
- Base texts are not mirrored. Recovered docs merge without a base only when both sides changed.
- **Version** 3 only: an older mirror reads as none (pre-release, no fallback).
- **Marks**: a record's decided delete (`fileGone`), the user's rename that took the file away (`renamedTo`) and
  the edit a content merge the write gate refused left (`held`, §f.6 "Held edits": its hash, and its text and base
  while the store keeps them). They are what the store alone knows of a file this device could not publish yet;
  recovered without them, the moved file read as a new doc and the old one came back at its path, without the held
  edit (sim suite-1 wipe/revoke/roll seeds 40 and 112). A held edit rides as its hash and its texts' size only: the
  texts are in its held-text file (below), so a mirror write costs nothing per held text.
- **Moves**: the previous epoch's renames this store has not published (§c.12 "Renames", `pathMove:` meta
  records). Recovery stores them again; written at once when a runtime starts with any, and when one is retired.
- **Written at once**, not a debounce later, when a pass changes a record's marks (src/engine/compose/vaultRuntime.ts
  `runPass`, also when the write gate stopped the pass), and when the outbox mirror newly lists a doc as unmirrored
  (`MirrorWriter.onUnmirrored`): that doc's record is then all recovery has of it here.

**Held-text files** (`held/<docId>.<hash>.bin`, src/engine/compose/heldMirror.ts): the text and base of one held
edit (§f.6 "Held edits"), one file each:

```
8B magic "YAOSHLD1", u8 version (1), varstring vaultId, varstring vaultEpoch, varstring deviceId,
varstring docId, 32B hash, varstring text, varstring base, 32B sha256
```

- **Written once** when the edit is kept (the commit that puts its `heldText` row, `ReconcileStore.onHeld`), and
  **removed** when it is cleared (published, merged, its record dropped). Never rewritten: the synced mirror's writes
  touch no held text. Writes run one at a time in commit order.
- **At start** (`HeldTextMirror.sync`) the dir is brought to the store: files of kept texts that have none are written
  (inherited from a lineage dir, a crash between a commit and its write), files no record keeps are removed.
- **Recovery** (§i.5 step 3, predecessor inherit) reads the file each mirrored held edit with a size names, from the
  dir the synced mirror came from; one missing, undecodable, or naming another store, doc or hash leaves that record
  the held hash alone. The lineage dirs' held files go with their other files, after this store's are written.
- **Bound:** `HELD_TEXT_MAX_BYTES` (32 MiB, the outbox mirror's scale) over all files, as for the `heldText` store.

**Snapshots** (`snapshots/`): each snapshot's parts and its descriptor, plus the download cache for one remote
snapshot (§j.4). A snapshot exists iff its descriptor decodes; parts without one are swept.

---

## f. Three trees, planner, merge

Sync is a pure function of three trees, recomputed for a scope. Events only choose the scope.

- **Remote (R):** what the log says.
- **Local (L):** what the disk says.
- **Synced (S):** the last state known equal on both, i.e. the merge base.

### f.1 Entry shapes

All are in `src/core/types.ts`.

- **`RemoteEntry`** = **OptimisticRemote**(committed `NsFoldState` + own pending ns frames) joined with
  `RemoteBodyInfo`.
  - The overlay re-folds own `pending` / `held` ns frames, in outbox order, on a copy-on-write view of the
    committed state, with pseudo-seqs above `coversSeq`.
  - Entries touched by the overlay have `pendingLocal = true`. The planner never moves, deletes or replaces local
    files for them, so local state stays pinned until the fold confirms or rejects.
  - The overlay is a prediction. Only the committed fold decides (§c.13).
  - `body` comes from `streams`: `version = bodyVersion`; `caughtUp = !stale && no causal hole`; `hasContent`;
    `frozen`.
- **`LocalEntry`**: a git-index-style stat cache (`localTree` store) with hash confirmation.
  - `hash = null` means the stat changed since the last hash.
  - **Racy-clean rule:** an entry whose `mtimeMs ≥ hashedAtMs − RACY_WINDOW_MS` is re-hashed on the next pass even
    if the stat is equal.
  - `bound = true` while an editor owns the file.
- **`SyncedEntry`**: per docId, holding `path`, `contentHash` (logical), `fingerprint` (exact bytes), stat,
  `bodyVersion` / `blobRev` / `nsTouchSeq` at the sync point, and `hasBase` (`baseText` stored).
- **Hashes.**
  - `ContentHash` is the logical hash: markdown-lf-v1 canonical bytes for markdown, canonical JSON for canvas, raw
    bytes for blobs.
  - `DiskFingerprint` is the exact-bytes hash: the "fingerprint" write precondition (CAS) and refreshing a synced record whose bytes changed but whose content did not. Echo suppression goes by size and mtime (`echo.ts`).
  - Both are SHA-256 hex, digested in the engine through `HashPort` (WebCrypto; `digestHex`,
    `src/core/hash/digest.ts:11`), like every other digest: blobs, canvas, config, snapshots, mirrors, brake ids.
    Core's pure-JS SHA-256 throws a `RangeError` above `SYNC_HASH_MAX_BYTES` (4096 B, `src/core/limits.ts:100`,
    `src/core/hash/sha256.ts:23-24`), in production too. It takes only bounded inputs: the
    empty-content hash (`src/core/plan/planner.ts:67`), cfg's `H_TRUE` (4 B, `src/engine/settings/cfgPlan.ts:98`)
    and the resident-text fallback below. The recovery key's checksum is a `hashRequest` (`rkChecksum`,
    `src/host/pluginController.ts:368`).
  - `streams.textHash` of a resident replica (the planner's remote hash for a caught-up markdown/canvas doc) is
    digested through `HashPort` before each pass reads the view (`warmTextHashes`,
    `src/engine/compose/logPort.ts:128-144`, called at `src/engine/reconcile/reconciler.ts:152`). A replica that
    changed after the warm is hashed by the view only if its input fits `SYNC_HASH_MAX_BYTES`; otherwise the view
    has no `textHash` for it and the planner's remote hash is unknown (`logPort.ts:102-124`,
    `src/core/plan/planner.ts:201-207`). A replica evicted after its hash was taken keeps it while its body version
    is the one hashed. The planner's `wait "text-hash"` loads the doc and hashes it while the handle is still pinned
    (`loadTextHash`, `src/engine/reconcile/runner.ts:213`): with the residency budget full of handles that cannot be
    evicted, the release evicts the replica at once, and a hash taken after it was never there (sim seeds 86, 163 of
    the randomized-tuning matrix: the collapse waited forever).

### f.2 Planner

`PlanFn(PlannerInput) → Plan` is pure (WP-B, `src/core/plan/planner.ts`).

- **Scope:** `docs` (hint-driven: the docIds and pathKeys touched) or `full` (periodic every
  `fullReconcileIntervalMs`, on resume, after catch-up and after recovery). The periodic one backs off while idle:
  each full pass with nothing actionable (engine) or scan that finds the listing unchanged (host: path, size, mtime)
  doubles the interval up to `FULL_RECONCILE_IDLE_MAX_MS` (60 min); a docs request or vault event resets it. Resume
  and `visible` still scan at once, so the backoff only stretches the watcher-miss safety net while nothing happens.
- **Gates:**
  - no ns ops until ns has been caught up once in this session, and none while ns is halted;
  - destructive local decisions (local delete, rename inference) need `localComplete`;
  - content decisions need `body.caughtUp`.
- **Join.** By docId for R ⋈ S. L is looked up by `pathKey` (S.pathKey for synced docs, R.pathKey otherwise).
  Leftover L entries are new local files, after rename inference (§f.6).
- **Notation.** `Lc` = L hash ≠ S.contentHash. `Rc` = R.body.version ≠ S.bodyVersion (markdown/canvas) or
  R.blob.rev ≠ S.blobRev (blob). `Rm` = R.path ≠ S.path.

| R | S | L at key | Ops |
|---|---|---|---|
| live | present | present | 1. If `Rm` and not `pendingLocal`: `diskRename(S.path → R.path, expect hash)` (remote move; plain rename; case-only via temp on case-insensitive FS; folder-casing-only differences tolerated there). 2. Content: neither changed → `syncedPut` if the stat moved; `Rc` only → `reconcileContent` (crdt-only write) / blob `fetchBlob`; `Lc` only → `reconcileContent` (disk-only, frames) / blob `pushBlob` + `nsSetBlob(baseRev = R.blob.rev)`; both → `reconcileContent` (3-way) / blob keep-both (`conflictCopy`, `fetchBlob`, `nsCreate` for the copy). |
| live | present | absent | Inferred or observed rename to a leftover L entry → `nsRename` (+ content step at the new path). Else, with a held edit's text on S (§f.6 "Held edits") → `reconcileContent(held)` (the held text merged against its base into the doc, no disk I/O); the rest is the next pass's. Else if `Rc` (remote edited since sync) → `diskMaterialize(R.path, expect absent)` (edit beats delete). Else → `nsDelete(baseBodySeq = streams.appliedSeq)` (brake: mass-delete-local). |
| deleted | present | absent | Observed rename (not hash inference) to a leftover L entry → `nsRestore(path = L.path, againstDeleteSeq = R.deletedSeq)` (the unseen rename wins, as in E6) + `reconcileContent` if L hash ≠ S.contentHash, else `syncedPut` at L.path. Else, with restore duty (§c.7: own rows the delete did not cover) → `nsRestore(R.path)`, S kept: the next pass is live/present/absent, so the local delete goes out again with a base covering the own rows (or edit beats delete). Dropping S left the restore to the no-S row, which brought the doc back for good. Else → `syncedDrop` (kept while ns is not ready). |
| deleted | present | present, ¬`Lc` | If the doc has own pending body frames and the restore condition holds → `nsRestore`. Else → `diskTrash(S.path, expect hash = S.contentHash)` + `syncedDrop` (brake: mass-delete-remote). |
| deleted | present | present, `Lc` | Local edit beats remote delete: `nsRestore(path = S.path, againstDeleteSeq = R.deletedSeq)` + `reconcileContent`. |
| merged → W | present | any | `rebind(S.docId → W)`, then plan as W. |
| absent (pruned) | present | present, owned by a live doc | The live doc at S.path has its own S there, or its create / blob bytes equal L: `syncedDrop` only. No trash (the owner's row would read the file as a user delete: `nsDelete`), no create (a duplicate). An unsynced owner adopts the file next pass. |
| absent (pruned) | present | ¬`Lc`, `S.nsTouchSeq > 0`, no restore duty / absent | `diskTrash` (braked) + `syncedDrop` / `syncedDrop`. |
| absent (pruned) | present | `Lc`, or `S.nsTouchSeq = 0`, or restore duty | `nsCreate` (fresh docId) + `reconcileContent` / `pushBlob`; `syncedDrop(old)`. `nsTouchSeq = 0`: this device never saw the doc committed (S1 stamps an own create's fold seq), so the absence is an own create the fold ignored (`replay-duplicate`, ...), not a prune (below). Restore duty (§c.9 "Pruned docs"): own rows the pruned delete did not cover, or own body frames still to send; the file holds them, and the restore can no longer name the pruned id. With a duty and the replica's version (`prunedBody`) ≠ `S.bodyVersion`: `reconcileContent(old)` first, the re-create next pass. |
| live | absent | absent | `diskMaterialize(R.path, expect absent)` once `body.caughtUp && (hasContent ∨ createSize = 0)`, else `wait(body-empty / body-not-caught-up)`. Blob: `fetchBlob`. |
| live | absent | present | L hash = remote hash (`streams.textHash` / `blob.hash` / `createHash` at initial version) → `syncedPut` (adopt, no I/O). Else `reconcileContent(hasBase: false)`, which gives a no-base conflict copy unless identical. Path-keyed bases from recovery or epoch migration supply a base when present. |
| absent | absent | present | Portable and not excluded → `nsCreate(freshDocId, path, hash, size)` + initial `reconcileContent` / `pushBlob`. Not portable (§c.2 validity) → notice, skip. |
| frozen body | any | any | `wait(frozen)`. No disk write and no frames from disk. |

- **Absent is not always pruned.** A prune (§c.9) removes only an entry the fold held: created, then deleted or
  merged, then past the tombstone cap. A device holding S for it saw it committed: S1 stamped its own create's seq
  into `nsTouchSeq`, and every S written from the remote tree carries `lastTouchSeq` (> 0). An S with `nsTouchSeq = 0`
  whose doc is absent and not `pendingLocal` is an own create whose frame committed and folded as ignored
  (`duplicate-docid`, a refused or poisoned create; once `replay-duplicate` after an IDB loss reused a frameNo, which
  identities per store rule out, identity-per-store decision 8 keeps the rule as a safety net): it never existed in any fold, so no
  device holds it and it can never fold later. Its file is created anew rather than trashed. The worst case of the
  rule is the reverse mistake (an own create that folded, was deleted elsewhere and pruned before S1 ran here): a
  resurrection, never a loss. Independently, a file owned by a live doc at the same path (its S there, or its bytes)
  is never trashed for an absent doc: in sim seed 222 (before identities per store, frameNo floor reverted) the create from before the wipe folded
  as d2 at the same path, S1 gave d2 an S, and trashing the file for the ignored d1 made d2's row read it as a user
  delete. Both rules keep the bytes and converge; a re-create at a path whose live doc holds the same bytes folds as
  `merged` (§c.5) or collapses (§c.13).
- **Precondition ops** (`nsDelete`, `nsRestore`, `nsSetBlob`) are emitted only if the doc has no pending own ns op
  (§c.13). Otherwise the result is `wait(pending-ns)`.
- **Plan order:**
  1. ns ops, in dependency order, split into frames;
  2. `diskRename`, topologically sorted, with cycles broken through temp names;
  3. `removeEmptyFolder`;
  4. `diskMaterialize` and writes;
  5. `conflictCopy` before the overwrite it protects;
  6. `diskTrash`;
  7. content ops;
  8. bookkeeping.
- **Disk ops** become `DiskOp`s with `WritePrecondition`s (`expect hash` → `{t: "hash"}`; for fresh writes, `{t:
  "fingerprint"}` with the fingerprint read by the job). They are sent in `diskOps` batches of ≤ `diskOpsPerBatch`,
  in the `background` lane (§i.1).
- **Failed precondition:** that doc is re-planned in the next scoped pass. Nothing is retried blindly.
- **Bound docs.** `reconcileContent` merges into the worker replica (origin `MERGE` → body `entry` → editor), and
  Obsidian's save writes the disk. The projection never writes a bound file (§d.2).
- **Precondition checks run without hashing on main** (host/obsidianVault.ts header, host/hashOracle.ts).
  - Obsidian has no compare-and-swap. For a `fingerprint` / `hash` precondition over an existing file, the host
    reads the raw bytes at t0 (`adapter.readBinary`) and transfers them in `hashRequest`. The engine answers the
    hash and the UTF-16 length of the decoded text (BOM kept) at t1. The host writes at t2.
    `absent` goes through `vault.create`, which throws if the file exists, so it is atomic.
  - **Caught:**
    - Any change visible in `TFile.stat` (size or mtime differs from the snapshot taken before the t0 read): the
      host rechecks it right before the write, with no `await` in between.
    - For text, any change of the UTF-16 length up to the write. `vault.process` reads the file inside Obsidian's
      adapter queue, and the host's callback throws (nothing is written) unless `cur.length` equals the engine's
      `textLength` (obsidian.asar 1.14.4: desktop `adapter.process` app.js@552301; `Vault.process`
      app.js@1426847; Capacitor app.js@1350128).
  - **Missed (accepted gap):** a same-length text change, or any binary change, that is not yet in `TFile.stat` at
    the recheck. That covers a change the watcher has not delivered yet, one that kept size and mtime, and one that
    lands between the recheck and the `process` read or `modifyBinary`.
    - Base 6f7129b closed the text part of this gap by decoding and comparing the full text inside `process`, at
      O(N) main-thread cost (obsidianVault.ts:108-109, 157, 173 at base). §d.2 forbids that.
    - The engine fingerprints what it asked to write (`WriteOutcome` carries no fingerprint) and re-reads the
      disk on the next modify event. A change lost this way is the narrow race of any non-atomic writer, never a
      silent loop.
  - **Spurious failures** are in the safe direction: if Obsidian's decode ever disagreed with the engine's WHATWG
    UTF-8 decode on invalid bytes, the length guard fails and the op is re-planned.
  - Config writes (`diskExecutor.writeConfig`) read the bytes and hash them through the same oracle.

### f.3 The merge engine (one)

**Decision: M2 = diff3 over texts + minimal `Y.Text` diff applied with a CAS.** `MergeFn` lives in
`src/core/merge/merge.ts`. It is pure and bounded by `MergeLimits`.

- **Justification.** M1 (branch a `Y.Doc` at the sync point, apply the disk diff to the branch, merge the branches)
  needs Yjs history at the sync point. `gc: true` destroys it. Keeping `gc: false` grows docs without bound, and IDB
  loss loses the branch point anyway. M2 needs only the base text (`baseText`, deflated), the disk text and the CRDT
  text. It runs only in the worker, bind and external-reload merges included (§d.2; `src/engine/compose/boundBody.ts:110`,
  `src/engine/compose/boundDisk.ts:80`).
  - Alternative: M1 with gc-off snapshots. Rejected for the reasons above.
- **Algorithm:**
  1. `disk === crdt` → `identical`.
  2. `base === null` → `conflict(no-base)`: the CRDT keeps its text, and the full disk text goes to a conflict copy.
  3. `crdt === base` → `disk-only`. `disk === base` → `crdt-only`.
  4. If either input > `maxInputChars` → `conflict(too-large)`.
  5. Otherwise run a line-level diff3: Myers diff of base→disk and base→crdt, each capped at `maxEditsPerSide`, with
     a common prefix/suffix trim first.
     - Non-overlapping hunks, and identical changes on both sides, merge cleanly → `clean`.
     - Overlapping, differing hunks → `conflict(both-edited)`: `text` = CRDT text plus the disk hunks that do not
       overlap, and `conflictCopy` = the full disk text.
     - Exceeding the edit cap → `too-large`.
- **Canvas** uses the same `MergeFn` over canonical canvas text: one node or edge record per line, with stable key
  order (§j.2). The merged text must parse and validate, else `conflict(both-edited)`.
- **Applying to the CRDT** (in the worker, §d.2):
  1. Read `crdt0 = ytext.toString()`.
  2. Merge.
  3. Within one synchronous section: **CAS** `ytext.toString() === crdt0`, compute the minimal diff `crdt0 → text`
     (prefix/suffix trim, then a bounded char-level Myers, falling back to line granularity), and apply it as
     `delete` / `insert` ops in one transaction (origin `MERGE`).
  - On a CAS miss (a remote update arrived during an async gap), re-run up to 3 times, then re-plan.
  - `Y.Text` is **never** wholesale-replaced. Canvas applies record-level changes (§j.2).
- **Order** in a merge job (the invariant I1 ordering):
  1. read disk (text D, fingerprint F);
  2. `MergeFn(B, D, C) → M`;
  3. apply M to the CRDT, and `T_edit` the frames;
  4. if conflict: `T_intent_begin(conflict-copy)`, then write the copy (precondition `absent`);
  5. write M to the path (precondition `fingerprint F`);
  6. `T_synced` (base = M, hashes, bodyVersion) + `T_intent_end`.
  - If step 5's precondition fails, the user edited again. S stays at B, the next round merges (B, D′, M), and diff3
    treats the already-applied identical hunks as non-conflicting.
- **Bounded time.** Inputs above the caps never run diff (`too-large`). Merge jobs write in the `background` disk
  lane (§i.1) and yield between docs.

### f.4 Echo suppression

- For every completed host write, rename or trash (`DiskOpResult` with the stat; the engine fingerprints the bytes
  it asked to write), record `echo[pathKey] =
  {kind, size, mtimeMs, fingerprint, expiresAt: now + ECHO_TTL_MS}`. Writes also update `localTree` directly with the
  known hash.
- A matching `VaultEvent` is dropped: modify/create with equal size + mtime, or the exact expected rename or delete.
  Each echo entry is consumed once.
- A non-matching event marks the path dirty (`hash = null`), and the scoped plan re-hashes.
- Echo suppression only drops hints. The full reconcile re-checks stats, with racy-clean re-hashing, so a wrongly
  dropped event costs latency, never correctness.
- Saves of bound files are found by the worker's `checkSaved` on the modify event (§d.2) and become `boundSaved`;
  that event otherwise only refreshes the stat cache.

### f.5 Safety brake

`BrakeConfig` defaults come from `limits.ts` (`BRAKE_*`). The brake evaluates every `Plan` before execution:

| Reason | Counts | Holds when |
|---|---|---|
| `listing-shrank` | Live L entries vs synced docs | `|L| < BRAKE_LISTING_FLOOR_RATIO × |S|` (vault not mounted, sync folder moved): **every** destructive op |
| `mass-delete-local` | `nsDelete` | `> max(BRAKE_MIN_COUNT, BRAKE_RATIO × |S|)` |
| `mass-delete-remote` | `diskTrash` | same |
| `mass-overwrite` | Writes over a file ≥ `BRAKE_OVERWRITE_MIN_BYTES` leaving < `BRAKE_OVERWRITE_SHRINK_RATIO` of its size | same |
| `conflict-flood` | `conflictCopy` | `> BRAKE_MAX_CONFLICT_COPIES` |

- **Held ops** go to `Plan.held`. The rest of the plan runs.
- **Report.** The brake's identity is the sorted brake keys (`kind|docId|path|expect`) of its held ops, one per line
  (`brakeKey`, `brakeIdentity`, `src/core/plan/brake.ts:82-89`). `BrakeReport.id` is the identity's sha256 through
  `HashPort` (`brakeId`, `brake.ts:92-94`): the planner returns the identity, and the reconciler digests it and the
  engine posts a `brake` event (`src/engine/reconcile/reconciler.ts:177-182`).
- **Approval.** `approveBrake{id}` maps the id back to the identity of the report it names and sets `brakeApproval`
  to that identity (`reconciler.ts:83-90`; an id no report of this runtime has is ignored). The next plan releases
  the held set only if its held ops have the same identity (`brake.ts:126-127`). A recovery snapshot (reason
  `brake`, with snapshots enabled, §j.4) is taken first (`src/engine/compose/runtimeOps.ts:79-82`). `rejectBrake`
  converts held remote deletes into nothing (the files stay; `syncedDrop`) and held local deletes into re-creates.
- Counting is per plan **and** per rolling 10-minute window, so slow drips also trip it.

### f.6 Startup scan and rename inference

- **Scan.**
  - The host sends `observations` (the full `list()`) in chunks, flow-controlled by `rid`.
  - The engine diffs them against `localTree`. Entries whose stat is unchanged and not racy keep their hash.
  - Others need a hash: they are batched into `readRequest`s within `maxDiskIoBytesInFlight`, then hashed in the
    engine (`HashPort`; markdown is canonicalized first).
  - `localComplete = true` after the last chunk and its hashes.
  - Excluded and non-portable files are kept with `excluded = true`, so they are never planned.
- **Rename inference** runs only when `localComplete`, and **by hash only**:
  - *Missing* = synced docs whose `S.pathKey` has no L entry. *New* = L entries with no R or S match.
  - Pair by `(kind, contentHash)`. A unique pair is a rename. Several equal hashes are paired by score (same leaf
    name, then same parent folder), with ties broken by path code-unit order. Unpaired ones become delete + create.
  - A missing doc also pairs by `SyncedEntry.held.hash`: the disk content of a content merge the write gate refused
    (key missing). S stays the merge base while the file moved on; without it a file edited and then renamed before
    this device could write (or while the app was down) read as a new doc.
  - **Held edits** (`SyncedEntry.held`, src/engine/reconcile/heldJob.ts). The merge job a write gate refuses records
    on S, before the KeyMissingError goes on, the disk content's hash and, within the bounds, its text and the base it
    was merged against (markdown: canonical text and base; canvas: file text and base merge text). The texts go to the
    `heldText` store in the record's transaction, and to a held-text file of their own (§e.4); the record keeps only
    their UTF-8 size (`held.bytes`), so nothing of them stays in memory (read to publish). An IDB loss with the side
    files kept recovers them from the file, base included, although recovered records have no stored base. Bounds: each
    text ≤ `HELD_TEXT_MAX_CHARS` (= `MAX_DOC_TEXT_CHARS`, the largest doc text the engine merges; a markdown text
    above `MERGE_MAX_INPUT_CHARS` publishes as a too-large conflict, its text a conflict copy) and all records' texts
    ≤ `HELD_TEXT_MAX_BYTES` (32 MiB, the outbox mirror's scale).
    - *Published* when the doc's file is gone and pairs with nothing (renamed and edited again unobserved, deleted):
      the planner emits only `reconcileContent(held)` for the doc; the job merges the held text against its base into
      the doc as the user's edit (no disk read or write; a conflict writes the held text as a conflict copy) and puts
      S at the held content (base = held text). bodyVersion is the new version when the replica ends at the held
      text, else null (a peer's edit: the remote side reads as changed). The next pass decides the absence against a
      doc that holds the edit: a delete, or edit beats delete with it. Otherwise a peer's edit restored the doc
      without it, with the canvas records the user had deleted (sim suite-1 wipe/revoke/roll seed 112). While the gate
      is still shut the publish is refused like any merge, and nothing about the file is decided.
    - With the file present nothing is published separately: the ordinary merge takes the disk, which supersedes
      the held text, against S's base.
    - *Cleared* with the next sync point (reconcile/store.ts commit: a record with another content hash, or the held
      one), so by the publish or the ordinary merge; its `heldText` row goes in the same transaction, as with a
      dropped record.
    - *Past the bound*, or with no base known (a refusal right after recovery with both sides changed), the hash
      alone: an unchanged renamed file still pairs by it; one renamed and edited again unobserved reads as a delete +
      a create, every text still on disk (no loss; removals in the doc may come back, as before held texts).
  - Observed `rename` events that the scan verified (the target exists) win over inference, and may carry a content
    change (rename + edit).
  - Observed renames live in memory. One that took a synced doc's file away while inference was off (ns not ready),
    or whose `nsRename` the write gate refused, is kept in the doc's `fileGone` mark (`SyncedEntry.renamedTo`) and
    replayed after an engine restart (and, through the synced mirror, after an IDB loss). Without it a new file at
    the old path merged into the doc as an edit (edit beats delete), deleting the old content. A gated pass commits
    the plan's marks before it throws, as they wait for nothing. While such a rename is known, a file at the doc's
    remote path is not the doc's (planner `localFor`): the file is where the rename took it.
  - A new runtime (a restart in the same worker) gets the last listing and the vault events since replayed. A rename
    is observed once, by the runtime that got it: the stopped runtime's unused renames carry over (an epoch
    migration keeps them as `MetaPathMove`), and so do the rename events that came while no runtime ran. Every other
    rename replays as a delete and a create: it was used already, or it was the engine's own disk rename. Observed
    again, the old renames moved whatever doc is at their source now (soak seed 63846271).
  - An observed rename wins even when the source path is re-occupied. If the file there holds exactly S's bytes, the
    engine re-materialized the doc there before the event arrived, so S describes that file and not the moved one.
    The moved file then merges with no base (`reconcileContent.noBase`): neither S's stored base nor its
    contentHash. Otherwise its older bytes merge against the projection, and every record or line a peer added
    since reads as a local delete.
  - Folder renames arrive as per-child events, and become one `nsRename` per child, packed into frames.
  - Alternative: similarity-based inference. Rejected: non-deterministic and expensive.

### f.7 Conflict copies and intents

- **Name:** `${stem} (conflict ${label} ${YYYY-MM-DD HHmm})${ext}` in the same folder.
  - `label` = `deviceLabel` with forbidden characters removed, ≤ 32 chars. The time is local, from `ClockPort.now()`.
  - If the name is taken, append ` 2`, ` 3`, … inside the parentheses.
  - If the result is not a valid fold path (§c.2), fall back to `${stem} (conflict ${docId8})${ext}`.
  - Blob keep-both uses the same pattern.
- **Intents.** Multi-step ops (`conflict-copy`, `loser-rename`, `rebind`, `keep-both-blob`, `epoch-migration`) write
  an `IntentRecord` (`subjectHash`, from, to, step) before step 1 and delete it after the last step.
  - At startup each intent is resumed by checking disk. Example: the copy exists with `subjectHash` → continue with
    the overwrite under its precondition. Otherwise restart from step 1.
  - A resumed step never runs a destructive op without its precondition.

### f.8 Planner–fold interaction summary

- Loser renames, merged rebinds, identical-loser collapse and restore duty: §c.13.
- Blob `rev-mismatch` keep-both: §c.8.
- Pruned docs: rows "absent (pruned)" above.

---

## g. Main ↔ worker protocol

Types are in `src/protocol/*.ts`. `PROTOCOL_VERSION = 3` (2: the body protocol of §d.3 replaced Yjs updates on the
binding path, and hashing moved to the engine; 3: `init.crypto`, the key commands and `keyringChanged` of
e2ee-design §18.4).

### g.1 Carriers

- **Worker: the plugin's only carrier.** There is no separate engine build: `main.js` is one esbuild bundle of
  `src/host/entry.ts`, wrapped in a function named `__yaosBundle` (`esbuild.config.mjs:27-31`). The worker's script
  is that function's source text (`Function.prototype.toString`) called with the worker's scope (`workerScriptFrom`,
  `src/host/bundleSource.ts:24-27`), so the engine is in `main.js` once, and in the worker `host/entry.ts` starts
  only the engine (`src/host/entry.ts:22-29`; integration-notes §4 D2). The host starts it with
  `new Worker(URL.createObjectURL(new Blob([script], {type: "text/javascript"})))` (`src/host/plugin.ts:46-47`).
  - Startup: construct the worker, `ping`, and expect a `pong` within `STARTUP_PING_TIMEOUT_MS` (5 s); a miss sends
    another ping with twice the deadline, `STARTUP_PING_ATTEMPTS` (4) pings in all (5 + 10 + 20 + 40 s); then `init`.
    A worker that throws while loading is a transport failure, reported at once; a silent one is still loading (a
    phone parsing `main.js`, a debugger attached).
  - IDB is opened inside the worker. If it is unavailable there (risk OR-1), init answers `storage-lost` and the
    engine stops (§g.4).
  - `PlatformInfo.workerSupported` is the platform fact (`Worker` and Blob URLs exist). Nothing probes or overrides it.
- **In-process pair** (`InlineTransport`, carrier kind `"inline"`). The same engine behind the same protocol in one
  thread: structured clone, FIFO, delivery on a macrotask. Tests, the simulation and harnesses only: no product
  host/** module may reach it (check-deps, §k.2), and the engine never runs on the UI thread.
- **No `SharedArrayBuffer`.** Data crosses only as messages and transferables.

### g.2 Messages

`rid` is a per-sender increasing u32. Each request gets exactly one `result` or `error` with `re = rid`. `[T]` marks
transferred buffers.

**Main → engine:**

| Message | rid | Purpose | Answer |
|---|---|---|---|
| `init{config}` | yes | Identity, device class, settings, relay URL + credential (secret), side files `[T]` | `ready{protocolVersion, vaultEpoch, recovered}` / `error(version-mismatch)` |
| `shutdown` | yes | Flush builders, `T_edit`, mirror, close relay and IDB | `ok` |
| `lifecycle{event}` | — | visible / hidden / pagehide / freeze / resume / online / offline / memory-pressure (declared, never raised; §i.4) | — |
| `ping` | yes | Liveness every `PING_INTERVAL_MS` (10 s); each pong in a quiet link doubles the gap up to `PING_IDLE_MAX_MS` (60 s), any other main → worker message resets it, and engine traffic counts as a pong (a ping is sent only after `PING_INTERVAL_MS` with nothing received) | `pong` (no pong within `PING_TIMEOUT_MS` → one more ping at once; `PING_MISSES_FATAL` (2) misses in a row → the engine stopped, §g.4) |
| `observations{chunk, complete}` | yes | Listing chunks (≤ 2000 stats) | `ok` (the host sends the next chunk after it) |
| `vaultEvents{events}` | — | Hints, batched ≤ 50 ms / 256 | — |
| `openDoc{path, viewId}` | yes | Bind request | `bind{docId, kind, frozen}` / `notBindable{reason}` |
| `closeDoc{docId, viewId}` | — | Unbind | — |
| `textChunk{uploadId, bytes [T], last}` | — | UTF-16 units of a whole-text upload (editor text, resync base, saved text, reload), ≤ 64 Ki units per chunk, one macrotask each. Bind, re-bind and reload only (§d.2) | — |
| `bodyAttach{docId, viewId, editor, base, saved}` | — | Merge the uploaded editor text into the replica; `base` / `saved` name optional uploads | body `bound` |
| `bodyPush{docId, viewId, seq, base, after, changes}` | — | Editor ChangeSet JSON, coalesced ≤ 16 ms: against version `base`, or chained after this view's push `after`. Never dropped | body `entry` (author set) / `reject` |
| `bodyReload{docId, viewId, reload, text}` | — | Obsidian pushed text into a bound view (`setViewData`): merge upload `text` | body `reloaded` |
| `bodySaveMark{docId, viewId, version, seq}` | — | Obsidian read the view for a save at replica `version` (after push `seq`): a save candidate | — |
| `docCredit{bytes}` | — | Body event flow control (returns the event `weight`) | — |
| `hashRequest{items[{path, want, bytes [T]}]}` | yes | Hash bytes the host read (write preconditions, config writes); ≤ 64 items / 8 MiB per batch | `hashes{values[{hash, textLength}]}` |
| `command{UserCommand}` | yes | pause, resume, reconcileNow, approve/rejectBrake, snapshots, diagnostics, rebuildLocalCache, updateSettings, releaseQuarantine, cleanUpAttachments (§j.1 GC) | `ok` / `snapshots` / `diagnostics` / `attachmentsCleaned` |
| `result` / `error` `{re}` | — | Answers to engine requests | — |

**Engine → main:**

| Message | rid | Purpose | Answer |
|---|---|---|---|
| `body{docId, event, weight}` | — | Body event of a bound doc (`entry` / `bound` / `reject` / `durable` / `reloaded`, §d.3), FIFO per doc, within credit | `docCredit{weight}` |
| `docRetarget{docId, change}` | — | renamed / merged / frozen: the host unbinds and re-opens; `resync`: the host re-binds every view of the doc (§d.2) | — |
| `bindable{path}` | — | A path became bindable | Host `openDoc` |
| `readRequest{reads}` | yes | Disk reads (area vault/config, maxBytes) | `reads{DiskReadResult[] [T]}` |
| `diskOps{lane, ops}` | yes | Ordered ops with preconditions. A failed op does not stop independent later ones; dependents report `skipped` | `diskOps{DiskOpResult[]}` |
| `saveViews{docIds}` | yes | Force Obsidian saves (before hidden, before rebuild) | `viewSaved{saved}` |
| `sideFileWrite{name, bytes [T]}` / `sideFileRead{name}` | yes | Mirrors and snapshots | `sideFileWritten` / `sideFile{bytes [T]}` |
| `status{StatusSnapshot}` | — | Throttled to ≤ 4/s and sent on phase change; a snapshot equal to the last one sent is dropped (`HostLink.post`), so an idle engine sends none. The status bar recomputes its relative times on hover | — |
| `brake{BrakeReport}` | — | User approval needed | Host shows UI → `command` |
| `notice{level, code, message}` | — | User-facing notice | — |
| `result` / `error` `{re}` | — | Answers to main requests | — |

### g.3 Ids

- **`rid`** is per sender, starts at 1 and increases. Ids are never reused within one transport instance.
- **`opId`** is unique per engine instance across all `diskOps` batches, and is used in diagnostics and intents.
- **`viewId`** is assigned by the host per editor leaf.
- **`docId`** is the fold docId.

### g.4 Transferables, backpressure, errors

- **Transferables.** Every `[T]` buffer must be exclusively owned (`byteOffset 0`, `byteLength = buffer.byteLength`).
  The sender copies with `slice()` otherwise (Yjs encoders usually return owned buffers), and never touches it after
  `post`.
- **Backpressure:**
  - body events use a credit window per doc (§d.3);
  - `hashRequest` batches are ≤ `MAX_BATCH_ITEMS` (64) items and `MAX_BATCH_BYTES` (8 MiB), with the bytes
    transferred (host/hashOracle.ts);
  - `observations` are chunked and acknowledged;
  - `readRequest` is bounded by `maxDiskIoBytesInFlight`;
  - `diskOps` batches are ≤ `diskOpsPerBatch`, and the host runs `openNote` batches before `background` ones
    (§i.1), within `mainSliceMs` slices;
  - `vaultEvents` and `bodyPush` are small and unbounded by design. Main never drops them.
- **Timeouts.** Engine→main requests (disk I/O, side files) have no fixed timeout: a slow mobile disk is still
  progressing. They end with the engine (`aborted`, engine/compose/hostLink.ts `close`), and the engine re-plans
  the scope; nothing is assumed done. Main→engine requests time out after `DEFAULT_REQUEST_TIMEOUT_MS` (60 s,
  host/engineHost.ts) → `error(timeout)`; liveness is the ping (`PING_TIMEOUT_MS`). The engine's own network calls
  all end (§j.1 Liveness): relay feed / read / readBatch when no response headers arrive within 15 s or no body
  chunk within 10 s (`watched`, `src/core/deadline.ts`), with a backstop proportional to their byte bound; other
  relay HTTP calls at a deadline proportional to their byte bound (`relayHttpDeadlineMs`); blob bodies (GET over fetch, PUT over XMLHttpRequest) at no
  fixed deadline but after `BLOB_TRANSFER_IDLE_MS` (60 s) without a byte moving (`src/engine/adapters/httpBlob.ts:28-44`);
  and every blob store call at once when the session loop declares the relay link dead
  (`src/engine/blobs/transferLink.ts`).
- **Errors.** `ProtocolError{code, message, retryable}`. `message` never contains credentials or file contents.
  An error answering `init` stops the host (below); `content_corrupt` (a snapshot failed verification, §j.4) is
  never retryable.
- **Worker failure is terminal** (host/engineHost.ts). Each of these stops the engine for that runtime:
  - the worker cannot be constructed (no `Worker` or Blob URLs, `main.js` is not the bundle, the constructor throws);
  - no answer to any of the `STARTUP_PING_ATTEMPTS` startup pings (75 s in all);
  - a worker `error` / `messageerror` event, or any other transport failure;
  - no liveness `pong` to `PING_MISSES_FATAL` (2) pings in a row, `PING_TIMEOUT_MS` (15 s) each. One miss only sends
    the next ping at once: after the app was frozen in the background, the overdue timeout can fire before the engine
    has run, and that next ping is answered (src/host/engineHost.ts `schedulePing`);
  - `init` answers an error (`storage-lost` included, OR-1).
  - The host terminates the worker, rejects every pending request (`aborted`) and reports one fatal: the runtime
    stops, its views unbind (their edits stay in the editors, §d.2), and the UI shows "YAOS stopped: …" and a
    failed status. Nothing restarts it in the background and nothing runs the engine on main. A new engine is the
    user's: "Restart sync engine" in settings (a new runtime) or reloading the app.
  - A crash loses only conflict copies the worker had not written yet (§d.2).

### g.5 One carrier

- The plugin runs the engine in the worker only. There is no UI-thread fallback: a device whose worker cannot run
  (or cannot open IndexedDB in it) does not sync, and says so.
- The in-process pair keeps the same protocol, messages and ordering; it exists so tests, the simulation and
  harnesses run the real engine without a worker.

---

## h. Ports

The port files in `src/ports/*.ts` are normative, including their doc comments with semantics. These are their
exact signatures.

```ts
// common.ts
type Unsubscribe = () => void;
interface PortError { readonly code: string; readonly message: string; readonly retryable: boolean }

// clock.ts — virtual in simulation
interface ClockPort {
  now(): number;                 // wall clock: names, diagnostics, daily budget only
  monotonic(): number;           // timers, backoff, racy windows
  setTimer(delayMs: number, fn: () => void): TimerHandle;
  clearTimer(handle: TimerHandle): void;
  yieldNow(): Promise<void>;
}

// random.ts — seeded in simulation
interface RandomPort { bytes(length: number): Uint8Array; float(): number }

// crypto.ts — suite 0 = identity; suite 1 (AES-256-GCM, WebCrypto): e2ee-design §18.1
type BlobAddress = Brand<string, "BlobAddress">;
type SealedBlobParts = readonly Uint8Array[];   // the stored object is their concatenation
type SealPurpose = "frame" | "checkpoint";
type OpenFailure = "unknown-key" | "auth-failed" | "unsupported-suite" | "suite-downgrade" | "malformed";
type OpenResult = { ok: true; plaintext: Uint8Array } | { ok: false; reason: OpenFailure };
interface KeyState { readonly held: boolean; readonly verified: boolean }
interface CryptoPort {
  readonly suite: CryptoSuite;
  sealEpoch(): number;
  keyState(keyEpoch: number): KeyState;
  seal(input: { purpose: SealPurpose; keyEpoch: number; aad: Uint8Array; plaintext: Uint8Array }): Promise<Uint8Array>;
  open(input: { purpose: SealPurpose; suite: CryptoSuite; keyEpoch: number; aad: Uint8Array; sealed: Uint8Array }): Promise<OpenResult>;
  sealBlob(input: { address: BlobAddress; plaintext: Uint8Array }): Promise<SealedBlobParts>;
  openBlob(input: { address: BlobAddress; sealed: Uint8Array }): Promise<OpenResult>;
  blobAddress(hash: ContentHash): Promise<BlobAddress>;
  diagHash(bytes: Uint8Array): Promise<string>;   // diagnostics pseudonyms (§j.7)
}
interface HashPort { sha256(bytes: Uint8Array): Promise<Uint8Array> }   // WebCrypto; every content digest (§f.1)

// blob.ts — engine receives BlobPort | null
interface BlobPort {
  readonly maxBlobBytes: number;
  has(addresses: readonly BlobAddress[], signal?: AbortSignal): Promise<ReadonlySet<BlobAddress>>;
  put(address: BlobAddress, parts: SealedBlobParts, signal?: AbortSignal): Promise<void>;   // BlobTooLargeError = refused by size
  get(address: BlobAddress, signal?: AbortSignal): Promise<Uint8Array | null>;
  // GC (e2ee-design §10.4, relay-wire §11.3.1): pages of {address, uploadedAt}; batches of 1..100, per-address
  // deleted | newer | absent.
  list(cursor: BlobAddress | null, signal?: AbortSignal): Promise<BlobListPage>;
  deleteIfUploadedBefore(addresses: readonly BlobAddress[], cutoffMs: number, signal?: AbortSignal): Promise<readonly BlobDeleteResult[]>;
}

// platform.ts
interface PlatformInfo {
  readonly os: PlatformOs; readonly isMobile: boolean; readonly isTablet: boolean;
  readonly hardwareConcurrency: number; readonly deviceMemoryGiB: number | null; readonly workerSupported: boolean;
}
type LifecycleEvent = "visible" | "hidden" | "pagehide" | "freeze" | "resume" | "online" | "offline" | "memory-pressure";
// "memory-pressure" is declared only: no host source raises it (§i.4).
interface PlatformPort {
  readonly info: PlatformInfo;
  isVisible(): boolean;
  isOnline(): boolean;
  onLifecycle(listener: (event: LifecycleEvent) => void): Unsubscribe;
}

// vault.ts — main thread only
type WritePrecondition = { t: "absent" } | { t: "fingerprint"; fingerprint: DiskFingerprint }
  | { t: "hash"; hash: ContentHash } | { t: "any" };
// "follow-obsidian" (default): the host reads trashOption from <configDir>/app.json at each delete. "system" or absent
// → system trash; "local" and "none" (Permanently delete) → the vault's .trash folder, never a permanent delete.
type TrashMode = "follow-obsidian" | "obsidian-trash" | "system-trash";
interface VaultPort {
  readonly configDir: string;
  readonly caseInsensitive: boolean;
  list(): Promise<readonly VaultStat[]>;
  stat(path: string): Promise<VaultStat | null>;
  readBytes(path: string): Promise<Uint8Array>;   // raw bytes, transferred to the engine; main never decodes text
  write(path: VaultPath, data: string | Uint8Array, precondition: WritePrecondition): Promise<WriteOutcome>;
  rename(from: string, to: VaultPath, precondition: WritePrecondition): Promise<RenameOutcome>;   // vault.rename, never fileManager.renameFile
  trash(path: string, mode: TrashMode, precondition: WritePrecondition): Promise<RenameOutcome>;  // no permanent delete
  removeEmptyFolder(path: VaultPath): Promise<void>;
  onEvent(listener: (event: VaultEvent) => void): Unsubscribe;
}
interface ConfigDirPort {
  list(dir: string): Promise<readonly { path: string; size: number; mtimeMs: number; isFolder: boolean }[]>;
  readBytes(path: string): Promise<Uint8Array | null>;
  writeBytes(path: string, bytes: Uint8Array): Promise<void>;   // atomic replace
  remove(path: string): Promise<void>;
}
interface SideFilePort {
  read(name: SideFileName): Promise<Uint8Array | null>;
  write(name: SideFileName, bytes: Uint8Array): Promise<void>;
  remove(name: SideFileName): Promise<void>;
  list(prefix: "snapshots/"): Promise<readonly SideFileName[]>;
}

// workspace.ts — main thread only. Only @codemirror/state types cross (type-only); every call is O(1) or O(change)
interface EditorBindingSpec {
  onLocal(changes: ChangeSet): void;   // one local transaction's changes, in order (typing, undo, paste)
  onReset(): void;                     // EditorView.setState replaced the state: the binding is void
  onSaveRead(): void;                  // Obsidian reads the editor for a save (getViewData, dirty cleared)
}
interface EditorBinding {
  doc(): Text;                                 // immutable CodeMirror Text, O(1)
  applyRemote(changes: ChangeSet): void;       // addToHistory=false, remote, filters off; never reported to onLocal
  detach(): void;
}
type ExternalReloadHandler = (incoming: string, from: number | null) => "handled" | "default"; // from = sibling viewId
interface EditorViewRef {
  readonly viewId: number; readonly path: VaultPath | null;
  hasEditor(): boolean;
  editorDoc(): Text | null;                    // O(1)
  isDirty(): boolean;                          // TextFileView.dirty
  lastSavedText(): string | null;              // TextFileView.lastSavedData: read, never compared, on main
  bind(spec: EditorBindingSpec): EditorBinding;                     // collab ViewPlugin listener (host/collab.ts)
  interceptExternalReload(handler: ExternalReloadHandler): Unsubscribe; // per-instance setViewData wrap
  holdSaves(hold: boolean): boolean;           // getViewData answers lastSavedData; returns "a save was skipped"
  save(): Promise<void>;
}
interface WorkspacePort {
  listMarkdownViews(): readonly EditorViewRef[];
  onViewEvent(listener: (event: ViewEvent) => void): Unsubscribe;
}

// storage.ts — IndexedDB / in-memory
interface StorageTx<S> {
  get(store, key): Promise<record | undefined>;
  getAll(store, range?, limit?): Promise<record[]>;
  getAllKeys(store, range?, limit?): Promise<key[]>;
  getAllByIndex(store, index, range?, limit?): Promise<record[]>;
  count(store, range?): Promise<number>;
  countByIndex(store, index, range?): Promise<number>;
  put(store, record): void; delete(store, key): void; deleteRange(store, range): void; abort(): void;
}
interface StorageDb<S> {
  readonly name: string;
  tx<T>(stores: readonly StoreName<S>[], mode: "readonly" | "readwrite", body: (tx: StorageTx<S>) => Promise<T>): Promise<T>;
  close(): void;
  onLost(listener: (failure: StorageFailure) => void): Unsubscribe;
}
interface StoragePort {
  open<S>(name: string, version: number, stores: Record<StoreName<S>, StoreSpec>): Promise<StorageDb<S>>;
  deleteDatabase(name: string): Promise<void>;
  listDatabases(): Promise<readonly string[]>;
  requestPersistence(): Promise<boolean>;
}

// relay.ts — contract R1–R7 in the file header
interface RelaySession {
  readonly vaultEpoch: VaultEpoch; readonly headSeq: Seq; readonly canWrite: boolean; readonly limits: RelayLimits;
  append(frame: AppendFrame): void;
  bufferedBytes(): number;
  feed(afterSeq: Seq): Promise<FeedPage>;
  read(stream: StreamName, afterSeq: Seq, preferCheckpoint: boolean): Promise<ReadPage>;
  readBatch(reqs: readonly ReadRequest[]): Promise<readonly ReadPage[]>;   // ReadRequest = read()'s arguments
  putCheckpoint(stream: StreamName, coversSeq: Seq, expectedPrevCoversSeq: Seq, bytes: Uint8Array): Promise<PutCheckpointResult>;
  onEvent(listener: (event: RelayEvent) => void): Unsubscribe;   // buffers until the first listener
  close(code: number, reason: string): void;
}
interface RelayPort { connect(params: { vaultId: VaultId; deviceId: DeviceId }): Promise<RelayConnectResult> }

// index.ts — the engine's bundle. The host takes its ports one by one and is given no HashPort: main never hashes (§d.2)
interface EnginePorts { relay; storage; clock; random; crypto; hash; blob: BlobPort | null; probeBlob?: () => Promise<BlobPort | null> }
```

- **Not a port: `HashOracle`** (host/hashOracle.ts). The host's only hashing entry point:
  `hash(items: {path, want: "fingerprint" | "contentHash", bytes}[]) → {hash, textLength}[]`, served by the engine
  through `hashRequest` (bytes transferred, §g.2). It rejects while the engine is not running, and callers fail the op
  instead of guessing. The simulation uses an in-process oracle (sim/hash.ts).
- **Production adapters:**
  - `ObsidianVaultPort`, `ObsidianWorkspacePort`, `SideFilePort`, `ConfigDirPort` and `PlatformPort` in `src/host/`
    (WP-D);
  - `IdbStoragePort`, `WsRelayPort` (+ HTTP), `HttpBlobPort` and `NoopCryptoPort` in `src/engine/adapters/` (WP-C);
  - WebCrypto `HashPort`.
- **Simulation adapters** (`src/sim/`, WP-A): `MemStoragePort` (crash = keep committed transactions), `SimRelay`
  (implements relay-wire semantics including the dedupe window, restarts, provisional/notice and group commit),
  `SimVault` (case-insensitive or case-sensitive profile), `SimWorkspace`, and virtual `ClockPort` / seeded
  `RandomPort`.

---

## i. Runtime

### i.1 Priorities

Two small priority scales, each applied in exactly one place. There is no engine scheduler: no queue the engine
drains, no slice loop, no aging.

**Send ranks** (`RANK`, `sendRank`, `src/engine/body/sender.ts`). The sender sends `pending` / `sent` records by
rank, then by outbox `order` (`Sender.order`). A frame waiting for its create sorts at the create's rank or later,
so a body never sorts ahead of its create (§d.4).

| Rank | `RANK` | Frames |
|---|---|---|
| 0 | `hot` | Body frames of bound docs, and every adopted frame (§d.5) |
| 1 | `nsCfg` | ns and cfg frames |
| 2 | `background` | snap frames, and every other body frame (imports, merges, initial content of docs that are not open) |

- Adopted frames are hot even after their note closes: they exist only for bound docs (`DocRuntime.onProvisional`)
  and are few. Ranked below background bodies, a peer's dropped edit could sit behind a bulk import that the token
  bucket (§i.6) meters out over minutes.

**Disk lanes** (`LANE`, `src/protocol/messages.ts`). Every `diskOps` batch carries one. The host `DiskExecutor`
runs the next op of the oldest `openNote` batch, else of the oldest `background` batch, keeps order inside a
batch, and yields a macrotask every `mainSliceMs` (`src/host/diskExecutor.ts`).

| Lane | `LANE` | Batches |
|---|---|---|
| 0 | `openNote` | Writes for an open note that the user waits on: a bound doc's conflict copy (`src/engine/compose/boundDisk.ts`) |
| 1 | `background` | Everything else: reconcile and merge writes, materialization, renames, trashes, snapshot restores, settings |

- `readRequest` has no lane: reads go to the vault in arrival order. Bound docs merge into the worker replica, not
  through disk writes (§f.2).
- **Blob transfers** are not ranked. They run in the blob queue within its byte budget (§j.1); their disk writes
  are `background` batches.

**Background work** is what waits while the app is backgrounded (§i.4, `EngineCtx.background`,
`VaultRuntime.background`): reconcile passes, new blob transfers, stale-stream reads, local compaction below
`TAIL_HARD_ROWS` (§d.8) and remote checkpoints.

- Long engine loops yield a macrotask through `ClockPort.yieldNow` (e.g. `src/engine/reconcile/mergeJob.ts:108`,
  `src/engine/reconcile/canvasJob.ts:78`, `src/engine/compose/hashService.ts:102`, `src/engine/blobs/gc.ts:109`).
- Relay events are queued at once (`src/engine/runtime/liveIngest.ts:66-67`) and processed in arrival order:
  committed/receipt events in batches of ≤ `liveBatchRows`, provisionals one at a time (`liveIngest.ts:4-7`,
  `:143`). Not by rank.

### i.2 Device classes and budgets

The host picks the class and passes it in `EngineInitConfig.deviceClass`:

| Class | Selected when |
|---|---|
| `desktop` | not mobile |
| `tablet` | `isTablet` |
| `phone` | mobile and not a tablet |
| `constrained` | mobile with `deviceMemoryGiB` < 3 or `hardwareConcurrency` ≤ 2 |

Budgets (`BUDGETS` in `limits.ts`).

| | desktop | tablet | phone | constrained |
|---|---|---|---|---|
| Resident docs / bytes | 400 / 256 MiB | 120 / 96 MiB | 60 / 48 MiB | 24 / 24 MiB |
| Main-thread disk slice (`mainSliceMs`, §i.1) | 8 ms | 6 ms | 5 ms | 4 ms |
| Catch-up concurrency / blob bytes in flight (`blobBytesInFlight`, §j.1) | 8 / 64 MiB | 4 / 32 MiB | 3 / 16 MiB | 2 / 8 MiB |
| In-flight append bytes | 1 MiB | 512 KiB | 512 KiB | 256 KiB |
| Disk I/O in flight / ops per batch | 8 MiB / 32 | 4 MiB / 16 | 2 MiB / 16 | 1 MiB / 8 |
| Full reconcile interval (idle: doubling to 60 min) | 5 min | 10 min | 10 min | 15 min |
| Daily frame soft budget | 20 000 | 10 000 | 6 000 | 4 000 |
| Body event credit window (`docUpdateWindowBytes`) | 512 KiB | 256 KiB | 256 KiB | 128 KiB |

Further caps:
- live queue: 4 MiB / 1000 rows;
- merge inputs: `MERGE_MAX_INPUT_CHARS`;
- doc text: `MAX_DOC_TEXT_CHARS`;
- base text: `MAX_BASE_TEXT_CHARS`.

### i.3 Residency

- Clean-only LRU, described in §d.1.
- Bound docs are pinned. Docs with an open frame builder or a running job are pinned until done.
- Catch-up of cold docs never loads a `Y.Doc`. Rows are stored after gate stages 1–2.
- A doc is loaded only for:
  - bind;
  - a merge or projection (planner `reconcileContent` / `diskMaterialize`);
  - a union or compaction job;
  - a causal-hole check.

### i.4 Lifecycle

| Event | Action |
|---|---|
| `hidden` | Close all frame builders (`T_edit`); `saveViews` for bound docs; write the outbox and synced mirrors. Desktop and tablet stop there: they keep the socket and background work, because an occluded or minimized desktop window also reports `hidden` and must keep writing remote edits to disk; tablets get the same treatment. Phone and constrained devices pause background work at once (hard-cap compaction still runs; no new blob transfer starts, `src/engine/compose/vaultRuntime.ts:239`) and close the socket (1000) after 30 s hidden, which also ends the blob transfers in flight (§j.1). A background close shows no offline or error phase and arms no backoff. |
| `pagehide` / `freeze` | Same flush, then pause background work and close the socket on every device class (ending the blob transfers in flight). Expect to be killed: nothing is held in memory only, beyond the ≤ 316 ms builder window that disk covers. The flush is not synchronous and nothing awaits it: main posts `lifecycle` to the worker, and each builder is sealed (async crypto) before its `T_edit` starts, so the IDB transactions begin several async hops after the event returns. Whether they finish before the OS suspends or kills the app is unmeasured (docs/client-remake/timer-audit.md F5). |
| `resume` / `visible` | Reconnect at once (reset backoff), feed, full reconcile. With a session still open: one `VAULT_PING`, and no pong within `RESUME_PROBE_TIMEOUT_MS` (5 s) closes it as dead (4000) and reconnects at once (a suspended app's socket can die without a close). This tries once even after `offline`, so a missed `online` cannot strand the device; while offline a failure arms no backoff. The user's pause wins over this and over `online`. Check the IDB connection: `onLost` → §i.5. |
| `online` / `offline` | Connect at once / stop reconnect attempts (an open socket stays until it fails). The outbox keeps accumulating. |
| `memory-pressure` | None. Declared in `LifecycleEvent` (`src/ports/platform.ts:26`) but never raised by the host; nothing handles it (§d.1). |

### i.5 IDB loss and recovery

**Detection.** Any one of:
- `open` fails;
- `StorageFailure` is `connection-lost` and the reopened DB lacks `meta.identity`;
- the identity mismatches;
- the DB is empty while the side-file mirrors have generation > 0.

**Procedure** (phase `recovering`):
1. Open a fresh DB under the same name. On a WebKit connection loss, try reopening first.
2. Import the outbox mirror: same `clientFrameId`s, `order`s and states (a legacy `sent` → pending), and `outboxOrder.next =
   max + 1`.
3. Import the synced mirror as `SyncedEntry` with `hasBase = false`, `bodyVersion = null` and `blobRev = 0` (marks and
   held edits, with their texts, as mirrored; §f.6 "Held edits"). With `bodyVersion = null` the planner compares
   content instead: `Rc := streams.textHash ≠ S.contentHash`. `blobRev = 0` is the same for an attachment (rev
   unknown; committed revs are ≥ 1): the store never saw these files on its own disk, so a missing one is
   re-materialized, never read as a user delete (an imported rev matched the relay's and sent `nsDelete` for every
   device: a wiped folder recovered against an old mirror lost 8 attachments, 2026-10-21). A doc the outbox mirror
   lists as unmirrored (§e.4) gets `contentHash = UNTRUSTED_CONTENT_HASH` (all zeros, no text's hash): its file reads
   as changed, neither side matches the synced content, and the merge keeps the replica's text with the disk text as
   a no-base conflict copy. Never the remote text over a disk edit whose frames died with the store.
4. `identity.recoveredFromMirror = true` and cursor 0.
5. Full catch-up: feed from 0, ns first, then reads with `preferCheckpoint`.
6. Full scan, with every file hashed.
7. Plan:
   - L = S → adopt;
   - only L changed → disk-only;
   - both changed → no-base conflict copy.
   - Nothing is destroyed.

**Without mirrors**, recovery is the fresh-device onboarding path (§j.5): identical files are adopted and differing
ones get conflict copies.

**Predecessor recovery (identity-per-store §5.2).** A lost store is gone with its identity: the next store mints a new
one. If the install record names earlier stores of this install (its lineage), the new store recovers from their
dirs `state/<predecessor>/` instead of taking the "without mirrors" path. The new deviceId also gives the new store a
replay window of its own: a frame the lost store still had in flight commits under the lost store's id and window, so
no frameNo of the two can collide (e2ee-design §8.2; no floor, skip or renumbering):
1. **Fence.** Before its first connect, the new store retires its predecessors by retire key (`POST
   /auth/device/retire`; the install record keeps the newest one's key). From that server turn on no frame of the
   predecessor can commit: its sessions close and its buffered frames are dropped. Already gone counts as done.
2. **Inherit**, in one transaction with the store's creation marker `meta.identity.inherit` (a crash re-runs it):
   - the newest lineage dir with a valid outbox mirror is the source (a store mirrors the frames it inherited before it
     sends any, and removes its predecessors' dirs only after that, so a newer dir supersedes the older ones). Its
     frames are opened as the predecessor's (the AAD binds its deviceId) and re-issued as this store's: a new
     `clientFrameId`, a new ns / cfg frameNo from this store's allocator, sealed under this store, in the same order,
     `dependsOn` mapped. ns / cfg frames keep their old identities (`origins`). Snap-index and keyring frames are not
     inherited (the snapshot job uploads again; the keyring flow restarts from `k`);
   - the newest valid synced mirror is imported as in step 3 above (`hasBase = false`, `bodyVersion = null`; a doc
     any lineage dir's outbox mirror lists as unmirrored without a trusted content hash);
   - local snapshots are copied into this store's dir.
3. **Commit check**, at every session start while inherited frames wait, after both streams are read and before ns /
   cfg sends open: an inherited frame whose origin committed (its `clientFrameId` in the origin's recent-frames ring,
   its frameNo covered by the origin's replay window, or its row in the tail above the fold) is dropped, never sent
   twice. Body and canvas frames go out whatever their state (Yjs updates are idempotent). **Without the fence** (no
   retire key, a wrong one, no answer) the check waits `inheritUnfencedWaitMs` (10 s) after the start, past the relay's
   hold cap (`STREAM_HOLD_MAX_MS`, 5 s) for a frame still in its buffer.
4. **Snapshots.** The lineage's uploads count as this store's: an upload of a moved snapshot is "present", retention
   counts them with its own and prunes them with `del`.
5. **Cleanup.** The lineage dirs' mirror and snapshot files are removed once this store's outbox and synced mirrors are
   written. Nothing is destroyed before its replacement exists.

Without a lineage (both web storages evicted, a clone opened as a new vault) the store takes the "without mirrors"
path. A live doc whose initial body was lost with an earlier store of this install (`createdBy` in the lineage, no
row, nothing pending) is `lostCreateBody` (below).

**Store revoked by the server** (removed in the console, retired; phase `revoked` from a 401). With a valid grant the
install registers a successor first; then the runtime stops (its outbox goes to its mirror), the store is deleted and
the successor starts and recovers from the old store's dir as above (the fence finds it gone). An unpinned device
(gate closed: only the key reader runs, §12.4) whose store is refused is replaced the same way, then reads `k` as the
successor. A refusal keeps the
store: a revoked grant needs a re-pair (phase `revoked`, its notice), a passing one (network, daily limit) is
retried after a minute or the server's Retry-After.

**Key roll after a removal** (e2ee-design §14.5). The other devices learn about an operator's blocking removal
from the relay (`VAULT_READY.rekey`, `VAULT_REKEY`; relay-wire §3.2, §4.3), which the engine puts in
`StatusSnapshot.rekey`. An encrypted device holding the current key asks once per removal count per plugin start to
make a new vault key (`src/host/ui/rekeyPrompt.ts`, opened from `registerUi.ts`); the button opens "Re-key after
revoking a device". A won revoke record acks the count (`VAULT_REKEYED`), and the relay's broadcast quiets the
prompt on every device. Nothing is stored locally.

**Abandoned creates.** A live doc whose create committed and whose initial body never did waits for its creator
(planner `body-empty`). Two creators never supply it: a store of this install's lineage (lost with its store) and a
store the server reports **retired**: a retired store never sends again (its sessions are closed and its buffered
frames dropped; it cannot register or connect). A store nobody will start again (a deleted clone, a profile lost
with its lineage, so nothing fenced it) turns retired by the console's "Remove device" or, unattended, by the
server's inactivity retirement after 90 days without a ticket, which these status queries themselves trigger
(identity-per-store §12.2 phase 5). A device asks `POST /auth/device/status` (bearer, at most 32 ids a
request, one in flight; one entry per creator, whatever the number of docs) about the creators of the body-less docs
it waits on. A creator that read live is asked again after `creatorStatusRecheckMs` (5 min), doubling per live answer
up to `creatorStatusRecheckMaxMs` (60 min); one timer serves every recheck and grace, and none is armed while no doc
waits on a foreign creator (timer-audit.md). A creator that reads retired for `abandonedCreateGraceMs` (30 s) makes
its body-less docs `lostCreateBody` too; the grace lets a successor's re-issued body (an inherited frame) land first.
"unknown" is never abandoned and not asked about again in that runtime (a committed create's author was registered,
so it turns retired only through a tombstone, which reads "retired"). For a
`lostCreateBody` doc the planner deletes the empty doc (`baseBodySeq` 0); a device that holds a file at the path keeps
it (claimed, not braked) and creates it again as a new doc once the delete folds. Never a push into the empty doc:
several devices may hold the file, and each push would insert the text again. Holders' re-creates race as concurrent
creates (identical texts merge, others take a suffix or a conflict copy). With no file there the delete is braked like
a local delete. A successor store offline from right after its fence until past the grace sends its re-issued body
into a deleted doc: it restores the doc (restore duty), and it sits next to the holders' re-creates (a duplicate,
nothing lost).

**`rebuildLocalCache`:** a store reset (identity-per-store §4, §12.2 phase 5). A new identity is registered under the
pairing grant first; if that is refused (offline, a revoked pairing, the daily limit), the store keeps running and the
command fails with the reason. Then the runtime stops (its outbox goes to its mirror), this install's store DBs are
deleted and a new runtime starts on the new identity: it fences the old store by its retire key and inherits its unsent
frames from its mirror (Predecessor recovery above), so nothing unsent is lost. The same path replaces a store the
server revoked (`ProtocolEngine.replaceStore`).

**Orphan stores** (identity-per-store §6.4, phase 5): at live, after the other-epoch self-retire, the store DBs of this
vault under another install key (an install key lost with Obsidian's local storage while IndexedDB stayed) are
deleted once `POST /auth/device/status` reads their identity retired; live and unknown ones are kept. No side-file dir
is touched (`sweepOrphanStores`, no timer).

**`StorageFailure: quota`:** §e.3.

### i.6 Relay conditions

| Condition (relay-wire) | Engine response |
|---|---|
| `refused daily-limit` (VAULT_ERROR `cf_daily_limit`, `resetAt`) / connect `daily-limit` | Phase `daily-limit`. Hold all appends and checkpoint puts until `retryAfterMs` + jitter (first probe 2 min after reset). Reads continue. Local edits keep filling the outbox. Notice (ported `dailyLimit` strings). |
| Daily soft budget (per device, local day) | At 80 %: notice. Above 100 %: frame timers ×4, background merges coalesced to ≥ 10 s per doc, onboarding creates throttled (§j.5). |
| `backpressure` (VAULT_BACKPRESSURE), then 1013 | Stop sending at once. Reconnect after ≥ 5 s. Client token bucket at 50 % for 10 min. |
| 1009 oversize / 1008 malformed APPEND | Probe mode, poison (§d.6). |
| 1008 + upgrade error `unauthorized` | Re-ticket once. Connect `unauthorized` (ticket 401) → phase `revoked`, stop, "re-pair device" notice. |
| `update_required` / connect `update-required` | Phase `upgrade-required` (notice `upgrade-required`: "The server needs a newer YAOS plugin"), no reconnect until the plugin updates. The vault's own demand (a fold halted, §c.10) keeps the session and has notices `upgrade-required:<fold>`. |
| `unclaimed` / `not-found` | Phase `error` with notice, retry hourly. |
| 4403 `authority_superseded` / connect `superseded` | Re-ticket and reconnect. Repeated: phase `superseded`, retry every `SUPERSEDED_RETRY_MS`. |
| 4409 | Not sent on streams sockets. If seen: reconnect and compare `VAULT_READY.vaultEpoch` (§c.12). |
| HTTP 409 `vault_generation_mismatch` | Epoch change (§c.12). |
| `refused durability` | Resend the same frame (same id) after 1 s backoff. |
| `refused frame-id-conflict` | Poison it. Body: rebuild from disk. ns/cfg: re-plan the ops under a fresh frame id. Diagnostics. |
| `refused forbidden` / `canWrite = false` | Read-only: no appends or checkpoints. Outbox kept. Notice. |
| `resendUnreceipted` (STREAM_RESEND) | §d.5. |
| 1001 / 1006 / network | Reconnect with full-jitter exponential backoff `RECONNECT_BASE_MS` → `RECONNECT_MAX_MS`. Immediate on `online` / `visible`. The attempt count resets when a session that was live for `SESSION_STABLE_MS` (60 s) closes, not on reaching live, so a relay that drops each socket soon after accepting it is retried with growing delays. |
| A relay HTTP call ends from this side (§j.1 Liveness): feed / read / readBatch as `timeout` without response headers in 15 s or past their backstop (79 s for the largest read page), as `stalled` after 10 s without a body chunk; checkpoint as `timeout` at 15 s plus its body at 64 KiB/s; any of them as `aborted` when its session closes | A failure like any network error: a failed read backs its streams off `readBackoffMs` (5 s, `src/engine/runtime/sessionLoop.ts:379-382`, `:404-409`); a failed session-start feed closes the session and reconnects with backoff (`:197-205`); a failed checkpoint put backs that stream off 60 s (`src/engine/runtime/maintenance.ts:191-195`, `:213-216`). |
| Ticket TTL 5 min | The adapter fetches a fresh ticket for every connect. |

---

## j. Shorter specs

### j.1 Blobs

- **Blobs never ride the relay log.** Attachment bytes, the bytes behind a `bodyUpdateRef` and snapshot parts go
  only to the blob store (`BlobPort`: R2 over HTTP `PUT /vault/:id/blobs/<address>`), out of band. The log carries
  only the small record: `nsCreate` / `nsSetBlob` (hash + size) once the upload finished, or the `bodyUpdateRef`
  (32 B sha256 + varuint size). There is no log carrier (envelope kind 6 is retired, §b.4).
- **With a blob store** (`BlobPort`):
  - **Upload** (`blobQueue up`): read the file once → its sha256 through `HashPort`, checked against the planned
    hash (one read and one digest per transfer; changed bytes re-plan: `src/engine/blobs/blobQueue.ts:527`,
    `:534-537`) → `crypto.blobAddress(hash)` → `has` → `put(sealBlob(bytes))` (`putSealed`,
    `src/engine/blobs/blobStore.ts:44-49`). Only **after** the put succeeds is the planned `nsCreate` / `nsSetBlob`
    for that hash submitted (`pushBlob`, `src/engine/reconcile/blobJobs.ts:120-131`), so readers can always fetch
    what ns references. A `has` hit skips
    the put only if the committed folds reference the hash or this device put it less than grace/2 ago. Otherwise it
    puts again, which refreshes the upload time another device's GC sweep checks (e2ee-design §10.4 R2).
  - **Download:** `get` → `openBlob` → verify sha256 → write with precondition (`getOpened`,
    `src/engine/blobs/blobStore.ts:90-102`). Every failure (absent, transport, open failure, hash mismatch) is
    unavailable and retried with backoff (`wait(blob-unavailable)`). Only a failure under a verified key (or with an
    unparseable header) is deterministic; once the initial attempt and 3 retries spanning ≥ 3 min all failed
    deterministically, the referencing row is quarantined (e2ee-design §10.2). Absent blobs and failures under an
    unverified key never are.
  - **In the background** (`src/engine/blobs/blobQueue.ts` header). A plan job never awaits a transfer: `pushBlob`
    / `fetchBlob` / `diskMaterialize` claim it (start it, or join the one running for that hash) and answer
    `inflight`; the runner skips that doc's later ops for the pass (`RunReport.transferring`, not actionable), and
    every other doc goes on. When the transfer settles, the queue wakes a pass over its docs, whose jobs take the
    outcome: `stored` (then the deferred `nsCreate` / `nsSetBlob` goes out), the verified bytes (written by that
    pass, from its own plan: a doc that moved on never takes bytes for its old hash; `endPass` drops them), or
    unavailable (backoff). Crash safety needs no new state: until the ns op goes out the synced record is
    untouched (L ≠ S), so the next start plans the same upload again; the PUT is idempotent and `has` skips a
    stored blob. Concurrency is a byte budget (`Budgets.blobBytesInFlight`, 64 MiB on a desktop; each transfer
    counts at least `BLOB_TRANSFER_MIN_COST`, 4 MiB; ready bytes count until taken): bytes held stay within
    max(budget, one blob), and a transfer larger than the budget runs alone once nothing else is in flight.
  - **A download whose disk write fails** (ENOSPC, EIO, a folder or file in the way, an invalid name; not a CAS
    miss, which the re-scan re-plans at once) loses its bytes: kept, they would pin their share of the byte budget
    for as long as the disk stays broken. The job tells the queue (`blobWriteOk`, `src/engine/reconcile/diskJobs.ts`),
    which then backs the re-download of that (doc, hash) off (`writeBackoffMs`, `src/engine/blobs/blobQueue.ts`): the
    first failure retries at once (a transient error costs no latency), then 1 min doubling to a cap scaled by size
    (`BLOB_WRITE_RETRY_BYTES_PER_HOUR`, 16 MiB/h, clamped to 10–60 min). Meanwhile the claim answers `write-backoff`
    and the job holds (no pass retry); the queue's next due time arms the pass, so nothing wakes in between. A
    100 MB attachment on a full disk: 7 GETs (700 MB) in the first hour, then one an hour (was one per 60 s pass
    retry, ~6.5 GB an hour). Joining a running download or taking ready bytes of the hash is free and still allowed.
    The backoff ends when the write succeeds, when the doc wants another hash or path, when a full pass no longer
    plans it (`retain`), or on restart (in memory). A user delete or rename in the vault (`Scanner.onEvents` →
    `diskFreed`: space freed, a blocking file moved) makes it due at once and wakes its doc, failure count kept, so
    a signal that did not help costs one download. Other writes succeeding do not end it: small writes succeed on a
    nearly full disk, and frequent edits would undo the backoff. From the second failure in a row it is listed in
    `queued()` (`write-failed`, counted in `StatusSnapshot` pending blobs), with one `blob-write-failed` notice and a
    diagnostics line per failure.
  - **Liveness.** Every store call carries a signal that the session loop aborts when it declares the relay link
    dead (close 1006 / 4000, pause, park, stop: `src/engine/blobs/transferLink.ts`,
    `src/engine/runtime/sessionLoop.ts` `abortTransfers`). The HTTP adapter ends a transfer that moves no byte for
    `BLOB_TRANSFER_IDLE_MS` (60 s; the download body is read chunk by chunk into a buffer sized from
    Content-Length, the upload is an XHR whose `upload.onprogress` feeds the same idle check). No fixed deadline
    ends a transfer that is still moving. An aborted or stalled transfer fails like any transport error and is
    retried with backoff. Every other network call ends too, through one mechanism (`src/core/deadline.ts`
    `watched` / `bounded` / `untilAborted`, which hold even when the transport ignores its signal). Relay feed /
    read / readBatch run on the engine's fetch and read the reply body chunk by chunk, so a dead connection is
    seen in seconds, not at a deadline sized to the largest page: 15 s to the response headers
    (`RELAY_HTTP_BASE_MS`), then 10 s without a body chunk ends the call `stalled` (`RELAY_HTTP_IDLE_MS`: three TCP
    retransmissions in a row), and a backstop of 15 s plus the reply's byte bound at 64 KiB/s ends a reply that
    trickles. The client asks for at most 2 MiB per read page (`RELAY_READ_CLIENT_MAX_BYTES`), so every page is
    bounded by one 4 MiB checkpoint and its backstop is 79 s (`readPageBound`). A slow link that keeps moving is
    never cut before the backstop. Calls whose transport reports no progress get one deadline of 15 s plus their
    byte bound at 64 KiB/s (`relayHttpDeadlineMs`; the checkpoint PUT, whose fetch upload reports nothing: up to
    79 s for a 4 MiB checkpoint, background duty on no read path; blob GC list
    17 s and delete 15.5 s, pairing / claim / operator calls 15 s, the capabilities probe 10 s, connect's
    ticket + upgrade + `VAULT_READY` 15 s), and the caller's signal (the session's close, the link, a GC sweep's
    stop). A pairing call that ends so fails "Could not reach the server: no answer within 15 s."
  - Files larger than the store path's plaintext cap (`storePlaintextCap`: `BlobPort.maxBlobBytes`, the server's
    `maxBlobUploadBytes`, `MAX_BLOB_UPLOAD_BYTES` = 100 MB when it sends none or the capabilities probe fails; under
    suite 1 what still fits once sealed, `maxSealedBlobPlaintext`, 98566143 at 100 MB) or
    `settings.maxAttachmentBytes` are not synced (notice) and never deleted.
  - A PUT answered 413 (the relay's JSON, or the HTML page Cloudflare's edge answers above its plan's body limit)
    throws `BlobTooLargeError`. The queue refuses that hash until the engine restarts: one notice, the outage record
    dropped, no backoff; `pushBlob` holds the doc (`held`, no pass retry). Changed bytes are a new hash and are tried
    (`src/engine/blobs/blobQueue.ts` `upload`, `src/engine/reconcile/blobJobs.ts`).
    `StatusSnapshot.maxBlobBytes` reports that cap (`src/engine/compose/vaultRuntime.ts:652`); the attachment size
    setting then reads "This server accepts attachments up to N MB." and offers at most N (`attachmentLimitMb`,
    `src/host/ui/settingsModel.ts`; 93 MB, what fits 100 MB once sealed, until a vault reports its own). The
    setting can only lower the server's limit: its default (1 GiB, the most there is) follows it, and choosing
    the maximum stores the default again.
  - **GC** (e2ee-design §10.4). The command "Clean up unused server attachments" runs one client mark-and-sweep in
    the worker and shows one notice. There is no schedule or status row.
    - Preconditions fail closed: any doubt about the live set deletes nothing.
    - The live set is ns entries (tombstones included), cfg blobs, `snap` record parts, body refs the relay still
      serves, the outbox and the blob queue.
    - It deletes, in batches of ≤ 100, unreferenced blobs uploaded more than `blobGcGraceMs` (7 days) before a
      cutoff on the store's clock.
    - Before the sender sends a frame that references a blob, the hash must be committed or freshly put by this
      device; else it is put again first (R3).
    - Scale caveat: the sweep holds O(N) addresses on whatever device runs it. It is acceptable only as a cold,
      manual path.
- **Without a blob store** (`blob = null`: the relay has no R2 binding, capabilities `attachments: false`, the blob
  routes answer 503 `attachments_unavailable`): **fail closed**.
  - `BlobQueue.maxBlobBytes` is 0 (`src/engine/blobs/blobQueue.ts:220-221`), and so is `StatusSnapshot.maxBlobBytes`
    (the setting then names no server limit).
  - Reconcile excludes every blob file, reason `no-blob-store` (`src/engine/reconcile/localState.ts:71`, `:87`). The
    reason is silent: no skip notice (`src/engine/reconcile/skipNotice.ts:57`). Attachments are not synced; the
    local file stays and is never deleted.
  - Blob jobs return `held`, which arms no retry timer (`blobJobs.ts:71-72`, `:118-119`;
    `src/engine/reconcile/diskJobs.ts:38-45`, `:173`). `upload` / `download` / the claims answer at once
    (false / null / unavailable) without persisting a queue record (`blobQueue.ts:392`, `:407`, `:343`, `:359`), so
    nothing is queued.
  - No ns op for a blob is ever emitted unless the blob is durably stored.
  - An update > `MAX_INLINE_UPDATE_BYTES` (1 MiB − 32 KiB) freezes its doc `oversize-local` (§b.6).
  - The sender's R3 gate holds a `bodyUpdateRef` frame and passes every other frame
    (`src/engine/blobs/touch.ts:170-171`).
  - A reader leaves a `bodyUpdateRef` row unresolved and arms no retry timer (§d.6).
  - There is no UI row, notice, banner or setting about server blob storage (no server-metadata UI); only a log line.
- **A store found on a later connect.** `EnginePorts.probeBlob` (`src/ports/index.ts:30`) asks the relay again. The
  session loop calls it once per session that reaches live, only while `ports.blob` is null
  (`src/engine/runtime/sessionLoop.ts:180`, `:459-472`). A store found → `EngineOptions.onBlobStore`
  (`src/engine/runtime/options.ts:164-168`) → `VaultRuntime` (`src/engine/compose/vaultRuntime.ts:64-65`, `:173`) →
  `ComposedEngine.onBlobStore` sets `ports.blob`, logs "blob store available -> restarting" and restarts the runtime
  with `RestartReason` `"blob-store"` (`src/engine/compose/protocolEngine.ts:527-532`). The restarted runtime's full
  pass uploads what is pending through the normal path. No polling, no new timers.
- **Production ports** (`src/engine/adapters/webEngine.ts:42-54`): `blob = startupBlob(…)`
  (`src/engine/adapters/httpBlob.ts:518-525`): `probeHttpBlob`'s answer, the HTTP store when the relay advertises
  attachments, else null. Capabilities unreachable at startup (offline), or not answered within
  `CAPABILITIES_TIMEOUT_MS` (10 s, `httpBlob.ts:76`; init awaits this probe, so it is bounded): assume the store
  (`createHttpBlob`) and let the blob queue retry (integration-notes D4). `probeBlob = probeHttpBlob`.
- `syncAttachments = false` excludes blobs entirely: no ns ops, and remote blobs are not fetched.

### j.2 Canvas

- **CRDT.** Stream `c:<docId>`. Roots:
  - `Y.Map "nodes"`: id → `Y.Map` of fields. Values are JSON (`ContentAny`), except a text node's `text`, which is a
    `Y.Text`. Each node also has `"rank"`, a fractional order key (ported `canvasOrdering`).
  - `Y.Map "edges"`: same shape, keyed by id.
  - `Y.Map "doc"`: other top-level keys, as JSON values.
  - The gate rejects any other root or type.
- **Projection.** Nodes and edges are sorted by `(rank, id)`. Disk bytes use Obsidian's formatting
  (`JSON.stringify(_, null, "\t")`, ported `formatCanvasBytes`). The logical hash uses `canonicalCanvasBytes`.
  - **Validation:** unique string ids; node `type ∈ {text, file, link, group}`; numeric `x / y / width / height`;
    edges reference existing nodes (dangling edges are dropped from the projection, kept in the CRDT). Invalid →
    freeze `canvas-invalid`.
- **Merge.** The ONE `MergeFn` runs over the canonical record-per-line text (`canvasToMergeText`: one node or edge and its rank per line),
  so concurrent edits to different nodes merge, and the same node conflicts. When all three texts differ, its
  both-edited step resolves record by record, keyed by id (`mergeRecordLines`): a line diff3 joins adjacent changed
  lines into one hunk, so one record's conflict would swallow the disk's edit of the record on the next line.
  - The CRDT apply is record-level: changed fields are set, and the `text` field gets a minimal `Y.Text` diff. Node
    maps are never replaced wholesale.
  - A record new to the replica is a new map, so two devices that merge the same file into a doc lacking its records
    (an epoch reset onto a peer's empty create, a copied vault) create competing maps and one survives whole. A merge
    therefore drops from its base every field whose key has no item at all in the record's live map (a map keeps a
    deleted item per key, so a peer's removal still shows): the loser's fields are then its disk's changes and are set
    in the surviving map, per field (`baseSeenBy`, sim seed 971197958).
  - Canvas views are not bound. Every user edit reaches the CRDT through a disk save and merge.
  - *Subscriptions* (§d.7): an unbound canvas is never in the set unless it has own outbox records, so other
    devices' rows reach it as skips. A save to it while it is stale waits for the read (`body-not-caught-up`, which
    calls `wantFresh`: no deferral), as for markdown; merges never run against a stale replica (I4). Until the read
    lands the save lives only on disk: a file delete in that window deletes what the CRDT holds, and an unseen edit
    restores that (§c.7), without the save. A save that conflicts because the replica was stale goes to a conflict
    copy like any other.
- **Merge semantics** (what the simulator's canvas invariant tests, `src/sim/invariants.ts` `checkCanvas`):
  - *Convergence is canonical, not byte-identical.* After the heal every device's file, its resident replica's
    projection and a fresh device's read of the stream (checkpoint plus tail) are equal as canonical JSON (keys
    sorted, records in file order). A file that differs from the projection only in formatting (key order, indent,
    CRLF, BOM, trailing newline) is never rewritten. The empty file is the empty canvas (Obsidian's "New canvas"
    writes 0 bytes).
  - *Across devices* (the CRDT): fields are last-writer-wins per field, unknown fields included (root, node and edge
    keys the client does not know survive and sync like known ones). A text node's text merges character-wise, and
    concurrent edits keep both. A record delete beats a concurrent edit inside the record, which goes with it.
    `rank` is a last-writer-wins register. A "bring to front / send to back" that nobody contests holds, but
    concurrent reorders of the same node keep one.
  - *Disk against CRDT on one device* (the line merge): different records merge. The same record changed on both
    sides, or changed on one and deleted on the other, conflicts: the CRDT keeps its side and the exact disk bytes go
    to a conflict copy. A record's rank merges on its own: a reorder re-ranks whichever records the order
    reconciliation moves (the longest already-ordered run keeps its ranks), often not the one the user moved, so a
    record whose rank changed on one side and whose fields changed on the other takes both, and a record conflict
    keeps the side's rank that changed it (soak seed 1025898366). Without a base (store lost, or the synced record describes another file) a differing disk
    file is a conflict copy too. A user's deletion of a record is never undone except by a concurrent unseen edit, a
    conflict copy, or a store wipe that lost the unsent delete.
  - *No silent loss:* a field write is never undone back to a value it replaced, a created record survives unless a
    user deleted it, and typed text survives, except as the rules above discard it. Discarded data is either in a
    conflict copy or lost to a concurrent record delete.
  - *Broken files* (truncated, not JSON, duplicate ids, bad types or numbers, an edge to a missing node) are never merged and
    never written over. The job fails with `canvas-invalid` until a valid save arrives, which then merges normally.
    The engine never writes an invalid canvas.
  - *Dangling edges in the CRDT* (a peer deleted the endpoint) are dropped from the projection and kept in the CRDT. They return with their node.

### j.3 Settings sync (`cfg`)

- **Allowlist:**
  - Root JSON (the legacy set): `app.json`, `appearance.json`, `hotkeys.json`, `core-plugins.json`,
    `core-plugins-migration.json`, `graph.json`, `daily-notes.json`, `templates.json`, `backlink.json`,
    `page-preview.json`, `note-composer.json`, `switcher.json`, `bookmarks.json`, `workspaces.json`: `jsonSet` /
    `jsonDel` per top-level key, canonical JSON. A device-local key denylist per file is never emitted
    (`appearance.json` `nativeMenus` / `translucency`, `workspaces.json` `active`).
  - `community-plugins.json`: projected from `plugins` (`pluginSet` / `pluginDel`).
  - `plugins/<id>/data.json`: `filePut` with `pluginVersion`, applied only on an equal local version.
  - `snippets/*.css`, `themes/<name>/{theme.css, manifest.json}`: `filePut`. Content > 64 KiB or binary goes as a
    blob ref.
- **Never synced:** `plugins/yaos/**`, `workspace.json`, `workspace-mobile.json` (open-pane layout),
  `file-recovery.json`, `publish.json`, `types.json`, plugin code (`main.js`, `styles.css` of plugins), caches.
- **Detection.** On full reconcile and focus, `ConfigDirPort.list` / `readBytes` are compared with `cfgBase`. Changed
  keys or files become cfg ops, sent through the send window.
- **Projection.** For each register whose fold value ≠ local:
  - local = `cfgBase` → write (`ConfigDirPort.writeBytes`, atomic);
  - local changed too → emit the local op first. The fold then orders the two, and the later seq wins.
  - `T_cfg` updates `cfgBase`.
- **Ops cover only settings changes**, never whole-file rewrites. Each key holds a single value, so a register cannot
  grow.
- **Reload notice.** When applied settings need an Obsidian reload, show a notice. YAOS never reloads Obsidian itself.
- **Size caps** (`CFG_MAX_*`, legacy values). A file over 1 MB is not sent and not written. Going through files in
  path order, the first one that would take the synced set past 256 files or 4 MB is held, and so is every file after
  it. This applies on both sides, using the size after the pass. A held file gets no op and no write, and its
  `cfgBase` is left alone, so it is never deleted elsewhere. Removals never count toward the caps.
- **Skip notices.** These skips each show one warn notice per category: a `data.json` held for a plugin version
  mismatch, a plugin enabled elsewhere but not installed here, local JSON that is not valid, and files past the caps.
  The notice names the files and plugins (a count once there are many) and says what to do. A category is shown
  again only when it gains an item, so a steady hold is shown once.
- **Clash pause.** While Obsidian Sync (`core-plugins.json` `sync`) or a known community sync plugin (Remotely Save,
  Self-hosted LiveSync, Relay) is enabled, cfg sync emits and applies nothing. It shows one warn naming the clashing
  plugin and resumes on its own once that plugin is off. Note sync is not affected.
- **Desktop-only plugins.** On mobile (`PlatformInfo.isMobile`), a plugin enabled elsewhere whose installed manifest
  says `isDesktopOnly` is not enabled here. This hold is silent, and the device never disables the plugin elsewhere.
- **First-enable seed.** Turning the settings toggle on asks "Use the vault's settings" or "Use this device's
  settings" (`EngineSettings.syncSettingsSeed`, absent = vault). Closing the dialog leaves sync off.
  - The answer only applies while `cfgBase` is empty, which means the first pass on this device or the first pass after a
    cache rebuild. Later passes, including after turning sync off and on again, are normal 3-way merges.
  - With no base, vault: the vault's register wins over the local value. Device: the local value wins.
  - In both cases, what only one side has is taken and nothing is deleted.
  - While `cfgBase` is empty, a pass waits until the cfg stream has been read to the relay head in this runtime
    (`CfgSyncDeps.remoteReady`, the log reached `live`). An empty view would otherwise let local win whatever the seed.
- Port the legacy `settingsSync/{allowlist, dataJsonGate, configDirKey, clash, lwwReconcile(json canonicalization
  only)}`.

### j.4 Client snapshots and recovery

Snapshots are the recovery path. Each one is a file-level copy of the vault. It is kept on the device, and it can be
uploaded as an opaque, verifiable backup that any paired device can list and restore. The relay never parses a
snapshot: its parts are ordinary blobs (relay-wire §11.3) and its index is an ordinary commit-only stream. Zipping,
hashing and verification run in the worker (`src/core/snap/*`, `src/engine/snapshots/*`).

- **Content.** Markdown and canvas files plus blobs ≤ 1 MiB (`SNAP_MAX_BLOB_BYTES`), from the reconciler's local tree.
  Excluded paths are left out.
  - Bounds: at most 256 MiB of file bytes (`SNAP_MAX_TOTAL_BYTES`) and 65,000 files. Above that the snapshot is
    skipped with notice `snapshot-too-large`.
  - A file that would fail restore verification is left out and listed as skipped `invalid`. That covers a bad path,
    markdown that is not UTF-8, and a canvas `parseCanvasBytes` rejects. One bad file must not make the whole
    snapshot unrestorable.
- **Files, not CRDT state.** Bundles hold files, and Yjs state is not added:
  - a restore is a plain local edit through conflict copies and CAS writes, and that flow consumes bytes;
  - Yjs state only means something under the doc's stream identity, and a restore deliberately does not reuse it;
  - it is up to 3 × the text (§e.1) and would put Yjs decoding of untrusted bytes on the restore path;
  - all it would add is edit history, and a snapshot is a point in time.
- **Format zip-v1** (`src/core/snap/zip.ts`, `bundle.ts`, `export.ts`):
  - **Entries:** `files/<path>` in manifest order, then `manifest.json`: `{formatVersion: 1, id, createdAtMs,
    reason, files: [{path, kind, hash, size}], skipped: [{path, reason}]}`. `hash` is `exactFingerprint`, the sha256
    of the exact bytes.
  - **Zip:** every local header carries crc32 and both sizes (no data descriptor, no extra field, UTF-8 flag, fixed
    1980-01-01 date). Entries are deflated when that is smaller, else stored. There is no zip64. Standard unzip tools
    read it.
  - **Parts:** the zip byte stream is cut into parts of exactly `partSize` bytes; only the last may be shorter.
    `partSize = min(8 MiB, ⌊maxBlobBytes × 7/8⌋)` (headroom for sealing), or 8 MiB without a blob store. The limits
    are ≤ 512 parts of ≤ 16 MiB and a zip ≤ 320 MiB.
  - **Hashing:** each part is hashed (SHA-256, through `HashPort`) as it is cut, before the next one fills
    (`PartCutter`, `src/core/snap/bundle.ts:170-176`). The bundle digest binds the parts and the manifest:
    `bundleDigest = SHA-256("yaos/snap-bundle/1" ‖ varstring id ‖ varuint n ‖ n × (varuint size ‖ 32B sha256(part)) ‖ 32B sha256(manifest.json))`.
  - **Export** (`exporter.ts`) reads files in small batches and adds them one at a time. Each finished part goes
    straight to its side file. Peak memory is one part buffer, one read batch with its deflated copy, the central
    directory and the manifest list.
  - **Memory**, measured with `e2e/client/snapshotMemory.ts` (peak live-heap growth):

    | Vault | Before (whole zip in memory) | Streaming |
    |---|---|---|
    | 50 MiB, 1,556 files | 82 MiB | 21–23 MiB |
    | 157 MiB, 4,667 files | — | 27 MiB |

    The peak follows the part size, not the vault size.
- **Side files** (`localStore.ts`, under `state/snapshots/`):
  - `<id>-p<NNN>.part`: the parts;
  - `<id>.snap`: the descriptor, which is the encoded index record, written last. A snapshot exists iff its
    descriptor decodes, and the sweep removes parts without one;
  - `dl-p<NNN>.part`: the download cache, holding one remote snapshot.
  - Ids are `<createdAtMs, 9 base-36 chars>-<reason>`. A remote one appears to the host as `<id>@<deviceId>`. Host
    ids are parsed strictly; anything else is `bad-request`.
- **When taken:**
  - daily, keeping `keepDaily` (with snapshots enabled);
  - before a brake approval, an epoch migration and an IDB recovery (with snapshots enabled);
  - on `createSnapshot` and before every `restoreSnapshot`, even with snapshots disabled (user actions);
  - the newest 10 non-daily snapshots are kept.
- **Upload** (`remote.ts`; needs `uploadToBlobStore` and a `BlobPort`):
  - **Cadence:** a manual snapshot is uploaded at once. After a full pass, `maybeDaily` takes the daily snapshot
    when the last one is 24 h old, then uploads the newest local daily or manual snapshot that is not in the index
    yet. That is at most one background upload a day, plus the manual ones. Event snapshots stay local.
  - **Blob path:** parts go through the attachments' one blob path (`putSealed`). The address is
    `CryptoPort.blobAddress(sha256(part))` and the body is `sealBlob(part)`, so E2EE applies unchanged.
  - **Idempotent and resumable:**
    - `has` runs first, and present parts are neither read nor sent;
    - a missing part is re-checked against the descriptor before it is sent;
    - the index record is appended only after every part is stored, and only if the index lacks it, so there are no
      duplicate records.
  - **Failures and readiness:**
    - nothing uploads until the `snap` stream is caught up;
    - a failed background upload backs off 1 h and only logs a diagnostic;
    - a failed manual one raises notice `snapshot-upload-failed`.
- **Index: stream `snap`** (`src/core/snap/record.ts`, `fold.ts`; §b.2, §b.4):
  - **Records:** one small record per uploaded snapshot (≤ 48 KiB): id, createdAtMs, device label, reason, format,
    file count, total bytes, bundle digest, and per part `{address, size, sha256}`.
  - **Untrusted input:**
    - decoding enforces every bound, the reason set, the id shape and 64-hex addresses and hashes (the relay's blob
      routes take 64-hex addresses);
    - a violation makes the frame malformed, so it folds as empty;
    - a put with an unknown record version is ignored and reported (`snap-unknown-version` diagnostic).
  - **Fold:** a join, independent of row order and duplicates, so it needs no dedupe ring. Per device, the floor is
    the max of its floor ops. A del is kept at or above the target's floor. Per key (row deviceId/snapshotId) the put
    with the smallest canonical body wins. A device can add only its own snapshots, and any device can delete any.
    Rows whose deviceId the relay could not have issued are ignored. A seeded fuzz test (`snap.test.ts`) checks that
    permutations and duplicates give the same state.
  - **Live set:** records not deleted and not below their device's floor, at most the newest 100 per device.
  - **Retention:** each upload appends `floor = createdAtMs` of this device's `keepDaily`-th newest upload, so every
    reader drops older ones. Dels below a floor are pruned, so the state stays bounded by retention.
  - **Wiring, like `cfg`:** read after `ns` and `cfg` in catch-up, folded by a FoldRuntime, sent at the background
    rank (§i.1), compacted, and checkpointed as `snapFoldV1` (strict decode plus canonical re-encode, §b.5). The
    record adds no crypto of its own; the envelope seals it like any frame.
- **Restore and verification** (`verify.ts`, `snapshotJob.ts`). The relay is trusted for neither content nor paths,
  so every check runs on the client.
  1. **Resolve** the id: a local descriptor, else this device's uploaded record, else `<id>@<deviceId>` in the live
     set.
  2. **Pass 1, verify; nothing is written.** Parts are read in order: local parts from side files, a remote snapshot
     downloaded one part at a time through `getOpened`. Each part enters the download cache only after it passes its
     own check. Fail closed: the first failed check refuses the whole snapshot. The checks, in order:
     - part present (`part-missing`), size (`part-size`), sha256 (`part-hash`);
     - zip structure, bounded inflate, sizes and crc32 (`zip-decode` / `truncated`);
     - each entry's path under the ns path rules, §c.2 (`path-invalid`);
     - content: canvas through `parseCanvasBytes`, markdown through fatal UTF-8 decoding (`content-invalid`);
     - `manifest.json` strict schema (`manifest-invalid`), and its id, counts and file list (path, kind, size,
       sha256) equal to the record and to the entries (`manifest-mismatch`);
     - the bundle digest (`bundle-digest`).
  3. **Safety snapshot:** take a `restore` snapshot.
  4. **Pass 2, write.** Re-read the verified parts from side files (no new download) and run the same checks, with
     each entry also compared to the verified manifest (`file-hash`). Each entry goes through the restore flow:
     - a differing current file is conflict-copied first;
     - the write has precondition fingerprint(current) or absent, so a file edited meanwhile is reported failed, not
       clobbered;
     - written files sync normally, and the brake applies.

     Pass 2 can only fail if a side file changed between the passes. Files written before the failure then stay;
     each write was CAS-guarded, and the safety snapshot holds the prior state.
  - **`content_corrupt`:** every failed check is reported three ways:
    - notice `content_corrupt`: "Snapshot X is damaged (check); nothing was restored." (pass 2 says "the restore
      stopped.");
    - a diagnostic line `content_corrupt snapshot=<id> check=<check>`. Part checks add the index and sizes; vault
      paths are never added;
    - the request fails with `ProtocolError` code `content_corrupt`, not retryable.

    A store or transport error is not corruption: the request fails without that notice.
  - **Download cache:** removed after the restore, on any failure, when another remote snapshot is verified, and by
    the sweep. It never holds more than one bundle (≤ 320 MiB).
- **Blob lifetime (e2ee-design §10.4).** Parts of superseded snapshots (below a floor, or deleted) stay in R2 until
  a "Clean up unused server attachments" sweep deletes them.
  - The sweep's live set has every part of every record in the `snap` fold, named by `blobAddress(sha256)`. That is
    how restore names parts too: it never takes the record's `address` (`src/engine/snapshots/remote.ts:47`, `:83`).
  - The 7-day grace covers the gap between the part puts and the index record.
  - A resumed upload skips a part that `has` reports present only if the committed folds reference it (a live
    `snap` record, for example), or this device put it less than grace/2 ago. Otherwise it puts the part again, which refreshes the upload time (R2,
    `src/engine/snapshots/remote.ts:51`). So unchanged parts of a live snapshot are not re-sent, and an old orphan
    is not relied on.
  - The `snap` put is gated before sending like any blob reference (R3).
  - A part swept anyway fails a restore as `part-missing`, never silently.
- **Commands** (`src/protocol/messages.ts`):
  - `listSnapshots` → `snapshots` (id, time, reason, file count, bytes). Also `where` (`local` / `remote` / `both`)
    and the uploading device's label (`device`);
  - `snapshotFiles{id}` → the manifest's files (path, kind, size) and `skipped` entries (too large, unreadable,
    invalid). The whole snapshot is verified first (a remote one is downloaded): damaged is `content_corrupt`;
  - `restoreSnapshot{id, paths|null}` → `restored` (counts, conflict copies, failed paths);
  - `deleteSnapshot{id}` removes the local copy, plus the index record if it was uploaded; for a remote snapshot it
    appends a `del`.
  - Unknown ids are `bad-request`.
  - Without a running vault runtime these commands, `createSnapshot` and `exportDiagnostics` fail with `not-ready`.
- **Host UI** (`src/host/ui/snapshotsModal.ts`; copy and logic in the pure `snapshotsModel.ts`):
  - **Snapshots dialog** (settings "Browse snapshots" or the command palette): "Create snapshot now", then one row
    per local or uploaded snapshot, newest first (local time, reason, file count, size, plus "· uploaded" or
    "· from <device>"). Each row has "Browse files…", "Restore all…" and "Delete…":
    - restore and delete ask first;
    - the restore confirm says differing files become conflict copies and a safety snapshot is taken first;
    - opening a remote snapshot says it is being downloaded and checked.
  - **Files dialog:** a path filter, checkboxes (at most 500 rendered; "Select all matching" includes the rest),
    "Restore selected…" with a confirm, and a warning listing the manifest's skipped files.
  - **After a restore,** a notice summarises the restored, unchanged, conflict-copy and failed counts.
  - **Upload toggle:** "Upload snapshots to attachment storage" sets `uploadToBlobStore`. Its copy says you can
    restore the snapshots from any of your devices, and that the upload needs attachment storage on the server.
  - **Nothing else:** no status rows and no polling. The list reads the folded index when the dialog opens.
- **Tests:**
  - unit: codec bounds, fold fuzz, and one test per verification failure (`src/core/snap/*.test.ts`);
  - job tests: a faulting `BlobPort` (`src/engine/snapshots/*.test.ts`);
  - `e2e/client/snapshots.ts`, on a local relay with R2: device a uploads, a fresh device b lists, restores and
    matches, and a part flipped at rest in R2 is refused as `content_corrupt`.

### j.5 Onboarding and import

- **Pairing** yields `vaultId`, the host and a pairing grant (identity-per-store §3): the client mints the grant secret,
  sends it with the pairing code (`POST /enroll {pairingCode, enrollmentRequestId, grantSecret, grantName}`) and keeps
  it in data.json. No device identity comes from pairing: each store mints and registers its own (§e). Pairing codes
  for another device are minted with `Authorization: Grant <secret>`.
- **First engine start against a vault:**
  1. ns catch-up (§j.6);
  2. full scan;
  3. plan:
     - `R live, S absent, L present` → equal hash: adopt, with no frames. Different: a no-base conflict copy of the
       local file, and the remote content takes the path.
     - L-only files → `nsCreate` (+ held initial body frames).
- **Concurrent onboarding.** Two devices importing the same files into an empty vault converge through the fold:
  - identical files → `merged`: no copies, no body rows;
  - differing files → suffixed;
  - identical-loser collapse removes the rest (§c.5, §c.13).
- **Row budget.** About 1 ns row per 512 creates, plus ≥ 1 body row per note (`ceil(chars / 192 Ki)`). An attachment
  costs only its ns op: its bytes go to the blob store (§j.1).
  - A 10k-note vault is about 10k rows/day of the 100k free-plan rows.
  - Larger imports are paced by the daily soft budget, in order: most recently modified first, then small before
    large. Status shows progress. The daily-limit hold (§i.6) is the backstop.
- **Legacy YAOS vault data is not migrated.** A new client connects to a new vault epoch, and existing files import
  as local files.
  - Alternative: migrating legacy CRDT state. Rejected: a different log, and disk is the source of truth at import.

### j.6 Fresh-device bootstrap

1. **Connect, then feed from 0.** All streams are recorded stale with priorities. There are about streams/1000 pages.
2. **ns first.** `read("ns", 0, true)`: verify the checkpoint (V1 + V2), then fold the rows. The Remote tree is now
   complete, and status shows `bootstrap {docsTotal}`.
3. **Bodies lazily, by priority.** Bound or opened docs first, then live docs by `lastTouchSeq` descending,
   small first within a bucket (`priority = bucket(lastTouchSeq) × 4 + sizeClass`). Blobs have no stream: the pass
   that plans a blob's materialization claims its download, which runs in the background within the blob byte
   budget (§j.1).
   - Reads use `preferCheckpoint = true`, so a body costs about one checkpoint plus few rows.
4. **Progressive disk writes.** Each doc is materialized as soon as its body is caught up (`diskMaterialize`, expect
   absent), so `docsMaterialized` rises steadily. Folders are created implicitly by writes.
5. **Afterwards.** A full reconcile runs, then `live`. Files present locally before bootstrap follow §j.5.

### j.7 Status and diagnostics

- **`StatusSnapshot`** (`src/protocol/status.ts`): phase, transport, epoch, seqs, relay connection, counts (stale
  streams, outbox, unreceipted, resident, pending disk ops and blobs, quarantined rows, frozen docs, conflict copies
  today), bootstrap progress, brake, last reconcile and sync times, daily frames, the blob store's attachment limit
  (`maxBlobBytes`, null until a vault is open, 0 without a blob store), the relay's key-roll signal (`rekey`,
  `{removals, rekeyed}`; never a status row: main prompts from it, below), notices.
  - Posted on phase change, and otherwise at most 4/s.
  - The status bar shows phase + unsynced count.
  - Phase `upgrade-required`: the tooltip (and the settings tab's "Update required" row) is the vault's message when
    a `upgrade-required:<fold>` notice is present (§c.10), else the server's.
- **`DiagnosticsBundle`** (`exportDiagnostics{includePaths}`, built in `src/engine/compose/diagnosticsBundle.ts`):
  - the whole 2000-entry ring of `DiagnosticsEvent`, oldest first (numbers, booleans, stream classes, error
    messages). The whole ring, not a tail: the window before an incident is what support needs;
  - quarantine summary (at most 200 rows), frozen doc streams, per-store counts, status;
  - never credentials, tickets or file contents. `error` fields are error messages as thrown, not scrubbed;
  - never key material, recovery keys or setup links: the bundle type has no field for them, and the host redacts
    `recoverykey`/`secret`-like keys as a backstop (`src/host/ui/diagnostics.ts:19-38`). The at-rest test exports the
    bundle of a key-holding suite-1 runtime and scans it, raw and formatted, for every key and recovery-key encoding
    (`src/host/keys/atRest.test.ts:227-280`).
- **Pseudonyms.** Every stream and path is replaced by the first 12 hex chars of `CryptoPort.diagHash` (a SHA-256
  prefix under suite 0, HMAC under `kDiag` under suite 1, e2ee-design §6.4) over a fresh random per-bundle salt and
  the file's vault path, or its stream name when the path is unknown (`src/engine/compose/diagnosticsBundle.ts:40-51`).
  - The salt is not exported, so pseudonyms cannot be matched across bundles or tested against guessed paths.
  - Within one bundle a file has one pseudonym everywhere: doc streams read `b:`/`c:` + pseudonym, and brake
    `samplePaths` hold the same pseudonym. `ns`, `cfg`, `snap` and `k` keep their names (`diagnosticsBundle.ts:57`).
- **`paths`** is null unless the user opted in. With opt-in it maps each pseudonym whose path the engine knows to
  that vault path, sorted by path. The command "Export diagnostics (include file names)" asks for confirmation
  first; the file name ends in `-with-file-names`.
- **Host additions** (`src/host/ui/diagnostics.ts`):
  - a `settings` section: plugin version, transport, host URL, vaultId, deviceId, device label, engine settings.
    Identity fields are picked one by one, never the device token. Exclude patterns appear only with opt-in (they
    name folders); otherwise only their count.
  - Secret-looking keys are redacted at any depth as a backstop.
  - The host writes the file under `<configDir>/plugins/yaos/diagnostics/` and copies it to the clipboard.

---

## k. Module layout and build plan

### k.1 Layout

As built (file names without `.ts`; tests and testkits left out).

```
src/
  core/                      PURE: no I/O, timers, Date, Math.random, yjs, DOM
    types.ts envelope.ts limits.ts            [architect, frozen]; deadline (network deadlines), replayWindow
    codec/   lib0, ids, envelope, contents, nsOps, cfgOps, nsFoldV1, cfgFoldV1, snapFoldV1, mirrors     [WP-A];
             sealedBlob, padme, recoveryKey                                                    [E2EE]
    paths/   pathKey (+ generated casefold15_1, assigned15_1), validate, segments              [WP-A]
    ns/      fold, index, place, overlay, verify (V1/V2), candidate (checkpoint seqs, §d.9)   [WP-A]
    cfg/     fold, json, projection (pure JSON register → file bytes), verify                 [WP-A]
    snap/    record (snapOps), fold, zip, bundle (parts, digest, manifest), export, verify (§j.4)
    hash/    markdownLf (ported markdownCodec), canvasCanonical + canvasOrdering (ported canvasCodec/Ordering),
             utf8, digest (HashPort), sha256 (pure JS, ≤ SYNC_HASH_MAX_BYTES)                 [WP-B]
    merge/   merge (MergeFn), myers, diff3, minimalDiff                                        [WP-B]
    plan/    planner (PlanFn), brake, renames, conflictName, order, pathRules                 [WP-B]
  ports/                     [architect, frozen]
  protocol/                  messages/errors/status/transport types [architect]; workerTransport, inlineTransport (tests/sim) [WP-D]
  engine/                    in the worker (in-process in tests/sim); yjs allowed; no obsidian, no DOM except adapters/
    store/   schema.ts [architect]; repo.ts (all §e.2 transactions)                           [WP-C]
    adapters/ idbStorage, wsRelay, relayHttp (feed/read/checkpoint), relayFrames, httpBlob, noopCrypto, webHash,
             webClock, webRandom, webEngine [WP-C]; webCryptoSuite1, suite1Primitives      [E2EE]
    ingest/  gate, envelope, yjsCheck                                                         [WP-C]
    body/    handles, frameBuilder, frames, refs, sender, compaction, checkpoints, textChanges, yjsCounters [WP-C]
    sync/    cursor, catchUp, foldRuntime, nsRuntime (fold host, overlay, duties), cfgRuntime, snapRuntime, ingestRow [WP-C]
    runtime/ engine (createEngine), context, sessionLoop, liveIngest, docRuntime, logApi, maintenance, mirrors,
             mirrorIo, outboxCache, quarantineRelease, relayPolicy, dailyLimit, reseal, status, blobGc, options [WP-C]
    reconcile/ reconciler, scan, localState, store, runner, contentSteps, mergeJob, canvasDoc, canvasJob,
             canvasMerge, diskJobs, blobJobs, echo, intents, ownFold, tempRecovery, skipNotice  [WP-B]
    blobs/   blobQueue (the BlobPort is the only carrier), blobStore, transferLink (abort on link loss), gc,
             touch, bodyRefs                                                                  [WP-B]
    settings/ cfgSync, cfgPlan, allowlist, clash, cfgNotices                                  [WP-B]
    snapshots/ snapshotJob, exporter, localStore, remote (upload, parts), restore, snapIndex  [WP-B]
    keyring/ keyring, book, record, build, evaluate, keyringRuntime, writeGate (e2ee-design §11)  [E2EE]
    compose/ protocolEngine, vaultRuntime, passScheduler, logPort, foldBridge, boundDocs, boundBody, boundDisk,
             hostLink, hashService, syncedMirror, runtimeOps, statusMerge, diagnosticsBundle, key glue [integration]
    workerMain.ts            worker entry glue                                                [WP-D]
  host/                      Obsidian main thread; obsidian, @codemirror/*; no yjs / lib0 / y-protocols (§k.2)
    entry.ts bundleSource.ts (the one bundle, §g.1) plugin.ts pluginController.ts hostRuntime.ts
    engineHost.ts (worker carrier, terminal failures) runtimeSupport.ts diskExecutor.ts binding.ts bodyClient.ts
    collab.ts hashOracle.ts obsidianApi.ts obsidianVault.ts obsidianWorkspace.ts configDir.ts sideFiles.ts
    platform.ts ui/                                                                           [WP-D]; keys/ [E2EE]
  sim/                       tests only, never bundled
    relay.ts a-relay-*.ts storage.ts clock.ts random.ts                                       [WP-A]
    vault.ts workspace.ts device.ts actors.ts faults.ts invariants.ts run.ts                  [WP-D]
    net.ts blobStore.ts e2ee.ts fakeObsidian.ts and the rest                                  [integration and later]
```

### k.2 Dependency rules

These are enforced by `scripts/check-deps.mjs` (WP-D), a regex import scan run in CI.

- `core/**` imports only `core/**`, `lib0`, `fflate`, and type-only `ports/**`,
  with pure `js-yaml` parsing allowed only in `core/fileKind.ts` for drawing metadata.
- `ports/**` and `protocol/**` (types) import only `core/**` types (plus type-only `@codemirror/state` in
  ports/workspace.ts).
- `engine/**` imports `core`, `ports`, `protocol`, `yjs`, `lib0` and `fflate`.
  - Never `obsidian` or `host/**`.
  - Browser globals (`indexedDB`, `WebSocket`, `fetch`, `crypto.subtle`) only in `engine/adapters/**`.
- `host/**` imports `core`, `ports`, `protocol`, `obsidian`, `@codemirror/*` and `qrcode` (the pairing QR). From
  `engine/` only `host/entry.ts` imports, and only `engine/workerMain.ts` (the worker's entry, §g.1).
- **No engine on the main thread (§g.5).** The plugin's one carrier is the worker.
  - No product `host/**` file may import `protocol/inlineTransport.ts` (the in-process pair), type-only included.
  - `mainReach` (below) also fails if a product `host/**` module reaches `protocol/inlineTransport.ts` or any
    `engine/**` module through other `host`, `core`, `ports` or `protocol` modules; the one allowed edge is host/entry.ts →
    engine/workerMain.ts, the worker's entry (`main.js` is also the worker's script, integration-notes D2).
  - Host tests, `sim/**` and e2e harnesses build in-process engines; they are not main-thread code.
- **Main-thread rules (§d.2).** The main thread holds CodeMirror state and raw disk I/O only.
  - `MAIN_FORBIDDEN` = `yjs`, `y-codemirror.next`, `y-protocols`, `lib0`. No `host/**` file may import them: not
    tests, not type-only imports.
  - **No hashing on main.** `MAIN_FORBIDDEN_DIRS` = `core/hash`. No product `host/**` file may import `core/hash/**`,
    type-only imports included. The host is given no HashPort (§h); every fingerprint, and the SecretStorage id
    (e2ee-design §6.1, the vaultId's bytes in hex), is computed without one. Host tests may import it to compute
    expected values: they are not main-thread code.
  - `mainReach` follows every product `host/**` module's relative imports through `host`, `core`, `ports` and
    `protocol` (never into `engine/`) and fails if a forbidden package or `core/hash/**` is reachable.
  - **Whole-document reads.** `FULL_READS` counts `.getValue(`, `.toString()`, `.sliceDoc(`, `.sliceString(`,
    `.getViewData(` and `Text.of(` per `host/**` file. Each occurrence must be listed in `FULL_READ_ALLOW` with the
    reason it is off the per-keystroke, per-remote-update and per-workspace-event paths, so a new one fails CI.
    Today the list is the bind upload's `sliceString` (binding.ts) plus three `toString()` calls on non-documents
    in host/ui.
- `sim/**` may import anything. Nothing imports `sim/**` except tests.
- Test-only support code (`testkit/` dirs, `*/testkit.ts`, `engine/runtime/testHarness.ts`) counts as test code.
  Only tests and `sim/**` may import `testkit/**`.
- Shared shapes change only through the architect files plus this document.

### k.3 Build plan (4 parallel work packages)

The only shared files are the frozen architect files. Each WP owns its directories. WPs integrate through ports, the
`PlanFn` / `MergeFn` / `FoldNsFrame` signatures, `YaosSchema` and the protocol.

| WP | Owns | Acceptance tests |
|---|---|---|
| **WP-A: fold, codecs, paths, sim log** | `src/core/{codec,paths,ns,cfg}/**`, `src/sim/{relay,storage,clock,random}.ts` | (1) Every codec round-trips. Canonical re-encode rejects non-minimal input. Malformed ns/cfg frames fold as empty. (2) E1–E12 (§c.14) as unit tests. (3) 10k-op fold fuzz (§l.4) passes 1000 seeds. (4) pathKey: ß/ss, Σ/σ/ς, İ, NFC/NFD, unassigned code points rejected. Table generator reproducible from UCD 15.1. (5) `SimRelay` conformance with relay-wire: contiguous seqs, receipts after broadcasts, dedupe window expiry, older-seq notice, STREAM_RESEND loss, provisional/notice/dropped, feed/read paging, checkpoint CAS + GC, 1 MiB close, rate close, daily limit. (6) `MemStoragePort` crash semantics and tx-inactive detection. |
| **WP-B: planner, merge, disk side** | `src/core/{hash,merge,plan}/**`, `src/engine/{reconcile,blobs,settings,snapshots}/**` | (1) MergeFn properties: no line of disk or crdt is lost (each appears in `text` or `conflictCopy`); identical/one-sided cases exact; bounded on 2M-char inputs. (2) `minimalDiff` applied to crdt0 equals the target, and its edit size is ≤ the line-diff size. (3) One test per planner table row. Brake thresholds and approval id stability. (4) Rename inference determinism (shuffle-invariant). (5) Conflict names always valid. (6) Reconcile job against `SimVault` + `MemStorage` + a stub log: CAS failures re-plan, echo suppression, intents resume at every crash point. (7) Settings projection gates (yaos dir, data.json version). |
| **WP-C: log-side engine** | `src/engine/{store/repo.ts,adapters,ingest,body,sync,runtime}/**` | (1) Crash at every transaction boundary (§e.2): the state reconstructs, no outbox frame is lost, and the cursor never passes an unaccounted seq. (2) Gate: malformed, disallowed types, oversize, causal hole → re-read → freeze; `releaseQuarantine`. (3) Frame builder: per-keystroke cost independent of doc size (benchmark: 5 MB doc, 1000 keystrokes, no `encodeStateAsUpdate` calls), size caps, initial chunking, `bodyUpdateRef`. (4) Provisional adopt/settle/drop, R7 settle, STREAM_RESEND resend, send window. (5) Catch-up with GC'd rows → checkpoint union. Compaction exactness: snapshot = fold of rows ≤ C. Checkpoint CAS outcomes. (6) Smoke against the local relay (`scripts/relay-dev`, e2e/relay/smoke.ts scenarios through `WsRelayPort`). |
| **WP-D: host, protocol carriers, worker, sim runner** | `src/protocol/{workerTransport,inlineTransport}.ts`, `src/engine/workerMain.ts`, `src/host/**`, `src/sim/{vault,workspace,actors,faults,invariants,run}.ts`, `scripts/check-deps.mjs`, esbuild config (one bundle, §g.1) | (1) Worker and inline transport parity on recorded message traces; transfer ownership asserted. (2) Disk executor honours every `WritePrecondition`; rename uses `vault.rename`; trash only. (3) Binding: bind-time merge, no echo loop (update counts), external-reload interception, `docCredit` resync, worker kill mid-typing stops the runtime and loses nothing (the user's restart binds the editor text, §g.4). (4) Lifecycle flush on `pagehide`. (5) Full simulation suite (§l) green on 200 CI seeds. (6) Obsidian smoke on desktop + iOS: the worker starts and IDB opens in the worker (or the engine stops and says why, §g.4). |

- **Sequencing.** All four start at once against the frozen types.
  - WP-B and WP-C use stubs of each other's functions until the integration week.
  - WP-D's simulation runner integrates last.
  - The first integration milestone is 2 simulated devices, markdown only, with no faults.
  - Spikes on day 1 (WP-D): Blob-URL worker plus IDB-in-worker on Obsidian iOS/Android (OR-1), and `setViewData`
    interception (OR-2).

---

## l. Simulation test plan

### l.1 Actors

All actors run in one Node process with a virtual `ClockPort` and a seeded `RandomPort`.

- **`SimRelay`**: relay-wire semantics. Group commit (300 ms idle / 1500 ms max / 64 KiB), per-stream dedupe window,
  provisional + notice for `b:`/`c:`, receipts after broadcasts, feed/read/checkpoint with GC, limits, daily-limit
  latch, restarts.
- **Device × N (2–5).** Each is engine (inline transport) + host + `SimVault` (case-insensitive or case-sensitive
  profile, Obsidian-like event semantics including per-child folder rename events) + `SimWorkspace` (views,
  a CodeMirror `Text` per view with a ChangeSet undo stack that maps remote changes like CodeMirror's history,
  bound as in §d.3; 2 s save debounce; `setViewData` reloads) + `MemStoragePort` + `SideFilePort`.
- **User actors**, per device: type into open notes (unique tokens), open/close/switch views, create/edit/rename/
  delete files and folders, case-only renames, paste large text, import a folder of files, attachments, settings
  edits. They act only on a running app in the foreground. While a device is down or backgrounded (`hidden`,
  `pagehide`, `freeze`), its user actions are recorded as skips.
- **External-writer actor:** another app modifying files on disk, including files open in editors. It also writes
  while the app is backgrounded. The engine then takes those writes in on resume (§i.4), as one change per file.

### l.2 Seeded faults

- Socket close at random points: before append, after commit before receipt, between provisional and notice. This
  produces drop, duplicate (resend), and cross-device reorder through independent socket delays. The relay keeps
  per-socket order.
- Relay restart → STREAM_RESEND, with unreceipted frames lost.
- Dedupe window expiry before a resend.
- **Crash** at every persistence step: before and after each `StorageTx` commit, between `T_edit` and `append`,
  between a disk write and `T_synced`, inside intents.
- **IDB wipe:** with mirrors, with stale mirrors, without mirrors.
- Offline for long periods, including past ns pruning (> 20k tombstones).
- Clock skew and jumps (wall clock ± days, monotonic intact).
- **Storms:** 2000 renames (folder moves), mass delete (must trip the brake), mass overwrite, 10k-file import.
- **Two devices onboarding** the same vault concurrently: identical, partially different, and case-different paths.
- Vault epoch change mid-session. 4403. Daily limit hit mid-onboarding. 1 MiB oversize injected (poison path).
- Malicious peer frames: malformed, disallowed Yjs types, oversize text, bad checkpoint (must quarantine or be
  rejected without spreading).

### l.3 Quiescence invariants

After healing (all faults off, all online, run until every queue is idle and no timer is pending inside the horizon):

1. **Convergence.** All devices hold the same file set, compared by `(pathKey, leaf display)` on case-insensitive
   profiles and by exact path otherwise.
   - Contents are **byte-for-byte equal**. Generated content is LF-only. A separate CRDT-vs-CRLF test asserts logical
     equality.
   - Every `NsFoldState` encodes to identical bytes, and every body CRDT has the same text.
2. **No lost acknowledged or local edit.** Every token typed into an editor, or written by a user actor to disk, and
   not deleted by a later user action, appears in the converged vault or in a conflict copy. "Acknowledged" means the
   editor buffer was saved, or `T_edit` committed.
3. **Nothing destroyed without a copy.** Every file version that existed on any disk and was not superseded by a user
   edit containing it is present in the vault, in the trash, in a conflict copy, or in a snapshot. Every trash
   happened with a passing precondition.
4. **Fold determinism.** Folding from any checkpoint plus the rest equals the full fold, and every checkpoint an
   honest device writes passes V1 + V2.
5. **Clean state.** Outbox empty, no `held` or `adoptable` records, cursors at head, no frozen docs unless a malicious
   frame was injected, no open intents.
6. **Resource bounds held throughout** (sampled after every step and heal tick, `checkBounds`):
   - Unpinned resident docs/bytes ≤ budget (+1 doc). Bound and pinned replicas are never evicted (§d.1) and may go
     past the budget, so they are counted apart.
   - Evictions happen: while the device is over either budget (pinned replicas included) no clean replica is
     resident.
   - Tail ≤ hard rows, live queue ≤ bound, no `encodeStateAsUpdate` on the keystroke path (instrumented counter).
7. **No blobs on the log** (`checkLogCarriesNoBlobs`, `src/sim/invariants.ts:124-132`, run by `src/sim/run.ts:251`):
   no foreign stream on the relay log, no ns / cfg / snap / k row over `MAX_NS_FRAME_BYTES`, no `b:`/`c:` stream for
   an attachment doc. Sim devices get the net's `SimBlobStore` (`SimNet.blobs`, `blobsAvailable`, `blobPort()`,
   `src/sim/net.ts:59-86`) and its probe by default (`src/sim/device.ts:202-203`).

### l.4 10k-op fold fuzz (WP-A)

- **Generator:** 3–8 devices emitting random op frames (1–20 ops) against their own lagged view of the fold, with
  random `authorNsSeq` lag.
  - Paths are drawn from a small adversarial alphabet: case variants, ß/SS, NFC/NFD forms, a file vs folder of the
    same name, reserved stems, over-long segments, dots and spaces.
  - It also produces duplicates/resends of past frames at new seqs (inside and outside the ring), malformed frames,
    and `upgradeRules` (rare).
- **Per seed:** 10k ops. After every frame, check every V2 invariant on the state.
  - At 50 random cut points: `decode(encode(state))` folding the rest gives byte-identical final bytes.
  - Folding the same row sequence twice gives identical bytes and identical event streams.
- **Seeds.** CI runs 1000. Nightly runs 100k. A failure reproduces from the seed and minimizes by delta-debugging
  frames.

---

## m. Ported utilities and dropped list

### m.1 Port

Port means copying the logic with tests, adapted to the new types. No runtime coupling to legacy code.
The old client was deleted once the port was done, and the legacy server's shared modules are gone too;
`adfa7a7:<path>` names such a file at that commit (`git show adfa7a7:<path>`).

| Legacy | New location | Notes |
|---|---|---|
| `adfa7a7:server/src/shared/markdownCodec.ts` | `src/core/hash/markdownLf.ts` | markdown-lf-v1 canonicalization, logical hash, exact fingerprint |
| `adfa7a7:server/src/shared/vaultPath.ts`, `adfa7a7:src/paths/canonicalPath.ts` | `src/core/paths/validate.ts` | Reworked to §c.2 rules (frozen Unicode, reserved stems) |
| `adfa7a7:src/paths/pathCollision.ts` | `src/core/paths/pathKey.ts` (tests) | Collision fixtures only. The key function is new (frozen case fold) |
| `adfa7a7:src/paths/pathCategory.ts`, `adfa7a7:src/sync/exclude.ts` | `src/engine/reconcile/localState.ts` | Exclude patterns, kind classification |
| `adfa7a7:server/src/shared/canvasCodec.ts`, `canvasOrdering.ts`, `canvasTypes.ts`, `canvasLimits.ts` | `src/core/hash/canvasCanonical.ts`, `src/engine/reconcile/canvasDoc.ts` | Canonical bytes, Obsidian formatting, ranks, validation |
| `adfa7a7:src/sync/lineMerge.ts`, `threeWayMerge.ts` | `src/core/merge/{myers,diff3}.ts` | Line diff3 core and limits. Policy wrappers dropped |
| `adfa7a7:src/sync/boundedTextDiff.ts`, `diff.ts` (`tryApplyDiffToYText` only) | `src/core/merge/minimalDiff.ts`, `src/engine/reconcile/mergeJob.ts` | Minimal diff + CAS apply. `forceReplaceYText` is **dropped** |
| `adfa7a7:src/sync/dailyLimit.ts` | `src/engine/adapters/relayHttp.ts` (`dailyResetDelayMs`), `src/engine/runtime/relayPolicy.ts` (retry), `src/engine/runtime/dailyLimit.ts` (notice gate + text) | `resetAt` parsing, probe schedule, notice gate |
| `server/src/shared/socketCloseCodes.ts` | `src/engine/adapters/wsRelay.ts` | Mapped onto `RELAY_CLOSE` / `RelayEvent.closed` |
| `adfa7a7:src/sync/settingsSync/{allowlist,dataJsonGate,configDirKey}.ts`, `lwwReconcile.ts` (canonical JSON) | `src/engine/settings/*` | Allowlist, plugin version gate, canonical JSON |
| `adfa7a7:src/utils/{randomId,sha256,semver,defaultDeviceName,format}.ts` | `src/core/codec/ids.ts`, `src/engine/adapters/webHash.ts`, `src/host/*` | Ids become 16-byte base64url |
| `adfa7a7:src/snapshots/{snapshotService,vaultExport}.ts` | `src/engine/snapshots/snapshotJob.ts` | Zip writing only |
| `adfa7a7:src/onboarding/{provisioningClient,localVaultImport}.ts` | `src/host/ui/pairing.ts`, §j.5 | Pairing HTTP calls. Import is now just "plan L-only files" |
| `adfa7a7:src/settings/{settingsTab,PairDeviceModal,DeviceCredentialsModal}.ts` | `src/host/ui/*` | UI shells only |
| `adfa7a7:src/status/statusBarController.ts` | `src/host/ui/statusBar.ts` | Render `StatusSnapshot` |

### m.2 Deliberately dropped

- **`adfa7a7:src/main.ts`, `VaultSync`, the runtime coordinators** (`runtime/*`: admission, residency, overdue-work
  kernels, connection controllers). Replaced by send ranks, disk lanes, budgets, the pure planner and ports.
- **Server-side CRDT and WASM engine** (`@yaos/crdt-engine`, ywasm). Pure JS Yjs only, client-side.
- **Semantic epochs, fenced WebSocket, legacy receipts, bootstrap client** (`semanticEpochTransition`,
  `fencedWebSocket`, `relayReceipts`, `bootstrapClient`, `serverCapabilities`). Replaced by the streams relay
  (relay-wire.md), `vaultEpoch` and the sequence cursor.
- **Frontmatter guard/projection/quarantine family** (`frontmatter*`). Frontmatter is plain text under the one merge
  engine and the ingest gate.
- **Multiple merge/divergence policies** (`bindDivergencePolicy`, `closedFileConflict`, `externalEditPolicy`,
  `preservedUnresolved`, `runtime/reconcile/*` policies, `ThreeWayConflictModal`). One `MergeFn` + conflict copies,
  and no interactive merge UI.
  - `adfa7a7:server/src/shared/canvasMerge.ts` is also dropped: canvas uses the same `MergeFn` (§j.2).
- **`forceReplaceYText`** and any whole-text replacement.
- **Full-doc IDB persistence** (`vaultIndexedDb`, `vaultPersistence`, `diskMirror`). Replaced by the snapshot + tail
  + outbox schema.
- **`fileManager.renameFile`** for remote moves.
- **Awareness/cursor presence** (`ownAwarenessProvider`, `deviceCursorColor`). `EditorBindingSpec.awareness = null` in
  v1.
- **Telemetry and observability runtime** (`telemetry/*`, `observability/*`). Replaced by `DiagnosticsBundle`, and
  nothing leaves the device.
- **Plugin install/update flows** (`update/*`, `obsidianPluginInstall`, `pluginIntent`). Not part of sync.
- **Public API** (`publicApi.ts`). Can be re-added on top of `StatusSnapshot` later.
