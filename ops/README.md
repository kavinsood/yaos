# Manual test operations

The owner stopped all YAOS testing on 2026-11-14 and revoked automatic recovery.
The release supervisor and its tests have been removed. All generated queue
bash wrappers were deleted from `~/yaos-bench/run/queue-snapshots`.

Do not recreate supervisors, retry workers, queue wrappers or timers. The owner
subsequently requested a single manual Bash runner, [`run_finite_suite.sh`](../run_finite_suite.sh).
It archives a failed case and continues independent cases, returning failure at
the end if any case failed. The randomized soak is suspended indefinitely.
Writing this runner does not start testing.

`release-plan-check.py` remains a read-only static checker, not an execution or
recovery service. Historical evidence and private backups remain preserved.
