#!/usr/bin/env bash
# Source from the single finite runner on its private bus, after Xvfb setup.
# The existing synthetic wallet fixture must already be copied into the run's
# isolated XDG_CONFIG_HOME/XDG_DATA_HOME before dbus-run-session starts.
finite_wallet_setup() {
  local root=$1 out=$2 binary="$1/run/finite-wallet-unlock"
  export YAOS_BENCH_KEYRING_ISOLATED=0
  for tool in c++ pkg-config; do
    command -v "$tool" >/dev/null || { printf 'Missing wallet prerequisite: %s\n' "$tool" >&2; return 1; }
  done
  c++ -std=c++17 -O2 -fPIC -pie "$REPO/e2e/obsidian/finite-wallet-unlock.cpp" -o "$binary" \
    $(pkg-config --cflags --libs Qt6Core Qt6DBus Qt6Network) > "$out/wallet-build.log" 2>&1 || return 1
  "$binary" unlock "$root" "$out/wallet-preflight.json" > "$out/wallet-unlock.log" 2>&1 || return 1
  export YAOS_FINITE_WALLET_HELPER="$binary"
  export YAOS_BENCH_KEYRING_ISOLATED=1
}

# Read-only prerequisite check before each encrypted-backend case. Never starts
# or unlocks a daemon again, and never downgrades to basic storage.
finite_wallet_verify() {
  [[ ${YAOS_BENCH_KEYRING_ISOLATED:-0} == 1 && -x ${YAOS_FINITE_WALLET_HELPER:-} ]] || return 1
  "$YAOS_FINITE_WALLET_HELPER" verify "$ROOT" "$1"
}
export -f finite_wallet_setup finite_wallet_verify
