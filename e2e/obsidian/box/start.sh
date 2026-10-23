#!/bin/sh
# Box init: the virtual display, a session bus, and a long-lived health server on :8080 (`curl localhost:8080`).
# Obsidian devices and runs are started by the harness over SSH. A box restored from a snapshot keeps its whole disk,
# including lock files of processes that no longer exist; clear those first (processes do not survive a restore).
# PID 1 must reap: Obsidian leaves orphans, and su (the old PID 1) never waits for them.
[ "$$" = 1 ] && [ -x /usr/bin/tini ] && exec /usr/bin/tini -- "$0" "$@"
rm -f /tmp/.X99-lock /tmp/.X11-unix/X99
find /home/bench -maxdepth 6 \( -name SingletonLock -o -name SingletonSocket -o -name SingletonCookie \) -exec rm -f {} + 2>/dev/null
Xvfb :99 -screen 0 1400x900x24 -nolisten tcp > /tmp/xvfb.log 2>&1 &
mkdir -p /home/bench/work /home/bench/bench
chown bench:bench /home/bench /home/bench/work /home/bench/bench
exec su bench -c "export DISPLAY=:99; eval \$(dbus-launch --sh-syntax); exec node /home/bench/box/health.mjs"
