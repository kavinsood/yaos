# Manual test operations

The owner stopped all YAOS testing on 2026-11-14 and revoked automatic recovery.
The release supervisor and its tests have been removed. All generated queue
bash wrappers were deleted from `~/yaos-bench/run/queue-snapshots`.

Do not recreate supervisors, retry workers, queue wrappers or timers. A failed
test preserves logs/raw evidence, exits nonzero, and waits for a human. No test
or soak may start without a new explicit owner instruction.

`release-plan-check.py` remains a read-only static checker, not an execution or
recovery service. Historical evidence and private backups remain preserved.
