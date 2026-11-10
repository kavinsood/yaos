#!/bin/bash
# A private X display and D-Bus session, supervised by the user's systemd manager.
# Start: bash e2e/obsidian/linux-display.sh
# Use:  source ~/yaos-bench/run/display.env
# Stop: systemctl --user stop yaos-display
set -euo pipefail
root="$HOME/yaos-bench"

if [[ "${1:-}" != --inside ]]; then
  for tool in Xvfb openbox xdpyinfo xauth dbus-run-session; do
    command -v "$tool" >/dev/null || { printf 'Missing dependency: %s\n' "$tool" >&2; exit 1; }
  done
  # D-Bus snapshots its activation environment when it starts. Setting DISPLAY
  # only in --inside left portal/secret services on the owner's desktop and XDG
  # directories. Give the daemon its isolated environment before launching it.
  services="$root/run/desktop-services"
  mkdir -p "$services/config" "$services/data" "$services/cache" "$services/runtime"
  chmod 700 "$services" "$services/config" "$services/data" "$services/cache" "$services/runtime"
  exec systemd-run --user --collect --unit=yaos-display \
    /usr/bin/env -u WAYLAND_DISPLAY -u SESSION_MANAGER \
    DISPLAY=:99 XAUTHORITY="$root/run/Xauthority" \
    XDG_CONFIG_HOME="$services/config" XDG_DATA_HOME="$services/data" \
    XDG_CACHE_HOME="$services/cache" XDG_RUNTIME_DIR="$services/runtime" \
    XDG_CURRENT_DESKTOP=Openbox QT_QPA_PLATFORM=xcb \
    /usr/bin/dbus-run-session -- /bin/bash "$(realpath "$0")" --inside
fi

umask 077
mkdir -p "$root/run"
export DISPLAY=:99 XAUTHORITY="$root/run/Xauthority"
unset WAYLAND_DISPLAY SESSION_MANAGER
if [[ -e /tmp/.X11-unix/X99 ]]; then
  echo 'Display :99 is already in use; refusing to replace it.' >&2
  exit 1
fi
cookie=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
touch "$XAUTHORITY"
xauth -f "$XAUTHORITY" add "$DISPLAY" . "$cookie"
Xvfb "$DISPLAY" -screen 0 1600x1000x24 -nolisten tcp -auth "$XAUTHORITY" &
xvfb=$!
wm=
cleanup() {
  trap - EXIT TERM INT
  rm -f "$root/run/display.env"
  [[ -z "$wm" ]] || kill "$wm" 2>/dev/null || true
  kill "$xvfb" 2>/dev/null || true
  wait || true
}
trap cleanup EXIT
trap 'exit 0' TERM INT
for ((i=0; i<100; i++)); do
  if xdpyinfo >/dev/null 2>&1; then break; fi
  kill -0 "$xvfb"
  sleep 0.1
done
xdpyinfo >/dev/null
openbox --sm-disable &
wm=$!
printf 'export DISPLAY=%q\nexport XAUTHORITY=%q\nexport DBUS_SESSION_BUS_ADDRESS=%q\nunset WAYLAND_DISPLAY SESSION_MANAGER\n' \
  "$DISPLAY" "$XAUTHORITY" "$DBUS_SESSION_BUS_ADDRESS" > "$root/run/display.env"
echo "Bench display ready: $DISPLAY; environment: $root/run/display.env"
wait -n "$xvfb" "$wm"
exit 1
