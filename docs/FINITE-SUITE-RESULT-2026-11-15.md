# Finite suite: completed on 2026-11-15 IST

All 514 original case IDs now have a passing result on the unchanged product
bundle. The 426 original passes were retained; all 88 original failures were
resolved through selected runs. The two added owner-theme tab baselines also
passed. This is accumulated coverage, not a fresh execution of all 514 cases.
The randomized soak remains suspended. No supervisor or automatic retry was used.

## Evidence

All paths below are under `/home/kavin/yaos-bench/results/`; each run retains
its `results.tsv`, logs, source snapshot, recordings and native evidence.

| Run | Passed | Failed |
| --- | ---: | ---: |
| `finite-20261113-191452-manual2` | 426 | 88 |
| `finite-20261114-143832-preflight` | 1 | 0 |
| `finite-20261114-144023-targeted99` | 85 | 14 |
| `finite-20261114-184514-targeted14` | 10 | 4 |
| `finite-20261114-190948-targeted4` | 4 | 0 |

The final four-case Bash run exited successfully. All rows across these runs
have zero cleanup and archive failures. Historical failed rows remain failed;
their later passing replacements are separate captures. Reconciliation of the
actual TSV IDs gives 516 unique passing cases, including the two extra baselines.

## The fourteen remaining cases

The prepared fixes removed input-acknowledgement round trips from critical
windows, restored the native Files-tab prerequisite, and kept all existing
timing, recovery, oracle and cycle-count predicates. The first targeted run
passed ten cases. Four required these further fixture corrections:

- Both rapid-quit cases: inspect the registered command inventory. Obsidian's
  `listCommands()` hides the focus command before a Markdown editor exists.
- Save/read on 1.15.0: restore the sidebar state after the intentional native
  configuration-I/O window, and restore the native end cursor. The first seed
  previously left the sidebar closed, preventing seed 2 from opening its file.
- Sibling quit on 1.15.0: observe a clean, saved, durable base before inserting
  the fresh uncommitted prefix. Four old cycles succeeded; the fifth missed its
  precondition. Missing initial durability was inferred from the trace rather
  than directly observed in that failed poll. The new six base receipts prove
  the strengthened setup prerequisite; recovery checks remain unchanged.

The first-save negative also exposed a separate receipt mistake: Electron can
consume Ctrl+S before a renderer keydown. The observer now requires both trusted
typing receipts and an actual native save between their CM input events.
The strict initial-save-window predicate remains unchanged.

## Native results

| Case | Verified result |
| --- | --- |
| Explorer panel, both versions | Four hidden-panel windows per version; exact stopped files |
| Mixed file operations, both versions | 30 groups and 37 actions per version; zero violations |
| First save, 1.15.0 | Six seeds, six strict windows, 48 typed characters; exact stopped files |
| Save/read, 1.15.0 | Two seeds, 585 characters, 504 marked writes, two re-dirtied windows; exact stopped files |
| Folder watchers, 1.15.0 | Two descendant windows, two exact outside copies, all continued typing retained |
| Plugin lifecycle, 1.15.0 | Six cycles, six confirmed-prefix windows; zero violations |
| Rapid quit, both versions | Six checkpoints each; five/four post-ready bursts within the unchanged 700 ms limit |
| Worker quit: durable/uncommitted, 1.15.0 | Six faults, six native quits and six strict windows in each mode |
| Worker quit: siblings, both versions | Six faults/quits each; four/six strict recovery windows; exact stopped files |

Fresh negative controls caught their intended product failures:

- `finite-20261114-184233-negative-firstsave-receipts`: known-bad first-save
  bundle produced the exact `Z + original` false copy at seed 6, with a strict
  save window and no harness error. The earlier observer-failed capture remains
  preserved separately.
- `finite-20261114-183843-negative-siblings`: two actual sibling panes, 29
  recovery bytes, confirmed fatal worker stop, trusted native close input,
  then the expected 30-second quit hang.

## Delivered code and artifact

Harness changes are pushed to private `kavinsood/yaos-real-app`, branch
`real-obsidian`: `229cbb82`, `72199bb4`, `89706dc3`.
The final affected prefilter run passed all 26 tests; native results above are
the acceptance evidence. The single Bash runner architecture is unchanged.

Product source remains `c7653cbe4f44b3b6bf39c5450df8a4c683135560`.
No product changes were needed for this qualification.
Exact tested `main.js` SHA256:
`4fedc221097155d4eae278bfcc2880fbec1982050d20e574ece45d40318ba0cc`.

The private candidate is under
`/home/kavin/yaos-bench/releases/yaos-3.0.0-finite-candidate-20261114/`.
Its original tested bundle is preserved; it was not rebuilt after qualification.
Use its copied-vault and separate-Worker installation instructions.
No public release or deployment was performed. Mobile, insider builds and the
suspended soak are outside this completed finite desktop scope.
