#!/usr/bin/env bash
# Finite real-Obsidian suite. No supervisor, systemd, retries, resume, or soak.
# Usage: ./run_finite_suite.sh --build DIR --relay URL [--out DIR] [--case-list FILE]
#        ./run_finite_suite.sh --list
# --only GLOB selects a diagnostic subset; its result is never a full-suite pass.
set -uo pipefail
umask 077
REPO=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
cd -- "$REPO" || exit 2
ROOT="$HOME/yaos-bench"
NODE=${NODE:-node}
BUILD= RELAY= OUT= CASE_FILE= ONLY='*' LIST=0 INSIDE=0
CASE_TIMEOUT=${CASE_TIMEOUT:-2700}
usage() { sed -n '2,6p' "$REPO/run_finite_suite.sh"; }
while (($#)); do
  case $1 in
    --build|--relay|--out|--only|--case-list)
      (($# >= 2)) || { usage >&2; exit 2; }
      case $1 in --build) BUILD=$2;; --relay) RELAY=$2;; --out) OUT=$2;; --only) ONLY=$2;; --case-list) CASE_FILE=$2;; esac
      shift 2;;
    --list) LIST=1; shift;;
    --inside) INSIDE=1; shift;;
    --help|-h) usage; exit 0;;
    *) printf 'Unknown argument: %s\n' "$1" >&2; exit 2;;
  esac
done
declare -A selected_cases=() unknown_cases=()
if [[ -n $CASE_FILE ]]; then
  CASE_FILE=$(realpath -e -- "$CASE_FILE") || exit 2
  while IFS= read -r requested || [[ -n $requested ]]; do
    [[ -z $requested || $requested == '#'* ]] && continue
    [[ $requested =~ ^[a-z0-9][a-z0-9.-]*$ && -z ${selected_cases[$requested]:-} ]] || { echo 'Invalid or duplicate case-list entry' >&2; exit 2; }
    selected_cases[$requested]=1; unknown_cases[$requested]=1
  done < "$CASE_FILE"
  ((${#selected_cases[@]})) || { echo 'Case list is empty' >&2; exit 2; }
  # Validate the entire static selection before starting a display or any test.
  all_cases=$(bash "$REPO/run_finite_suite.sh" --list) || exit 2
  while IFS=$'\t' read -r known _; do unset 'unknown_cases[$known]'; done <<< "$all_cases"
  ((${#unknown_cases[@]} == 0)) || { printf 'Unknown case: %s\n' "${!unknown_cases[@]}" >&2; exit 2; }
fi
RUN_ID=$(printf '%s' "${FINITE_RUN_ID:-$(date -u +%Y%m%dT%H%M%SZ)-$$}" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-')
[[ -n $RUN_ID ]] || { echo 'Empty sanitized run ID' >&2; exit 2; }
PREFIX="finite-$RUN_ID"
OUT=${OUT:-$ROOT/results/$PREFIX}
export REPO ROOT NODE BUILD RELAY OUT CASE_TIMEOUT
source "$REPO/e2e/obsidian/finite-wallet.sh"
export -f finite_wallet_verify
failed=0 total=0 active_pid= xvfb_pid= wm_pid= wallet_pid=

# CDP/device labels permit lowercase ASCII letters, digits and hyphens only.
label_for() { printf '%s' "$PREFIX-$1" | tr '[:upper:]' '[:lower:]' | tr -cd 'a-z0-9-'; }

# Match an exact command-line argument, then include all descendants. Chromium
# need not forward arbitrary switches to its children. Launch receipts also
# identify mains that rewrite argv; start ticks protect against PID reuse.
stop_case_processes() {
  local marker=$1 receipt=${2:-} procfile pid rc=0 stat rest state pending i parent tick name changed
  local -a fields
  local -A parents=() starts=() selected=()
  for procfile in /proc/[0-9]*/stat; do
    read -r stat 2>/dev/null < "$procfile" || continue
    pid=${procfile#/proc/}; pid=${pid%/stat}; rest=${stat##*) }
    read -ra fields <<< "$rest"
    parents[$pid]=${fields[1]}; starts[$pid]=${fields[19]}
    if grep -zFxq -- "--yaos-finite-marker=$marker" "/proc/$pid/cmdline" 2>/dev/null; then selected[$pid]=1; fi
  done
  if [[ -n $receipt && -f $receipt ]]; then
    while IFS=$'\t' read -r pid tick name; do
      [[ $pid =~ ^[1-9][0-9]*$ && $name == "$marker"* && ${starts[$pid]:-} == "$tick" ]] || continue
      selected[$pid]=1
    done < "$receipt"
  fi
  # Freeze roots first so their process trees cannot keep growing during cleanup.
  for pid in "${!selected[@]}"; do kill -STOP "$pid" 2>/dev/null || true; done
  changed=1
  while ((changed)); do
    changed=0
    # Re-snapshot after freezing: catch children born during the initial scan.
    parents=()
    for procfile in /proc/[0-9]*/stat; do
      read -r stat 2>/dev/null < "$procfile" || continue
      pid=${procfile#/proc/}; pid=${pid%/stat}; rest=${stat##*) }
      read -ra fields <<< "$rest"
      parents[$pid]=${fields[1]}
    done
    for pid in "${!parents[@]}"; do
      parent=${parents[$pid]}
      if [[ -n ${selected[$parent]:-} && -z ${selected[$pid]:-} ]]; then
        selected[$pid]=1; changed=1; kill -STOP "$pid" 2>/dev/null || true
      fi
    done
  done
  for pid in "${!selected[@]}"; do kill -KILL "$pid" 2>/dev/null || [[ ! -d /proc/$pid ]] || rc=1; done
  # Detached apps must actually release their listeners before the next case.
  for ((i=0; i<100; i++)); do
    pending=0
    for pid in "${!selected[@]}"; do
      if [[ -r /proc/$pid/stat ]]; then
        read -r stat 2>/dev/null < "/proc/$pid/stat" || continue
        rest=${stat##*) }; state=${rest%% *}
        [[ $state == Z ]] || pending=1
      fi
    done
    ((pending)) || return "$rc"
    sleep 0.05
  done
  rc=1
  return "$rc"
}

cleanup() {
  trap - EXIT INT TERM
  if [[ -n ${current_marker:-} ]]; then stop_case_processes "$current_marker" "${current_pid_file:-}" || true; fi
  [[ -z $active_pid ]] || { kill -KILL -- "-$active_pid" 2>/dev/null || true; wait "$active_pid" 2>/dev/null || true; }
  [[ -z $wm_pid ]] || { kill "$wm_pid" 2>/dev/null || true; wait "$wm_pid" 2>/dev/null || true; }
  [[ -z $wallet_pid ]] || { kill "$wallet_pid" 2>/dev/null || true; wait "$wallet_pid" 2>/dev/null || true; }
  [[ -z $xvfb_pid ]] || { kill "$xvfb_pid" 2>/dev/null || true; wait "$xvfb_pid" 2>/dev/null || true; }
  stop_case_processes "$PREFIX-services" "$OUT/service-processes.tsv" || true
}

archive_failure() {
  local id=$1 label=$2 item
  local -a paths=()
  # Logs, screenshots, traces, models, IDB dumps and the physical failed devices.
  # Recovery keys are intentionally left in their private bench directory.
  for item in "$ROOT"/{profiles,vaults,devices,xdg,run,logs}/"$label"*; do
    [[ -e $item ]] && paths+=("${item#"$ROOT/"}")
  done
  # Output may be a custom directory, so the case logs are archived separately.
  if ! tar -czf "$OUT/failures/$id.logs.tar.gz" -C "$OUT" "$id"; then return 1; fi
  if ((${#paths[@]} > 0)); then
    tar -czf "$OUT/failures/$id.devices.tar.gz" -C "$ROOT" "${paths[@]}" || return 1
  fi
}

run_case() {
  local id=$1 label=$2 rc cleanup_rc=0 archive_rc=0 dir
  shift 2
  [[ $id == $ONLY ]] || return 0
  [[ -z $CASE_FILE || -n ${selected_cases[$id]:-} ]] || return 0
  if ((LIST)); then printf '%s\t' "$id"; printf '%q ' "$@"; printf '\n'; return 0; fi
  total=$((total + 1)); dir="$OUT/$id"
  mkdir -p "$dir" || { failed=1; return; }
  printf '\n[%s] %s\n' "$(date -u +%FT%TZ)" "$id"
  printf '%q ' "$@" > "$dir/command.txt"; printf '\n' >> "$dir/command.txt"
  current_marker=$label
  current_pid_file="$dir/processes.tsv"
  # One invocation, with a hard deadline. Readiness polling inside a scenario
  # does not rerun a failed test. setsid also contains ordinary child processes.
  YAOS_FINITE_CASE=$label YAOS_FINITE_PID_FILE=$current_pid_file setsid timeout --foreground --signal=TERM --kill-after=10s \
    "${CASE_TIMEOUT}s" bash -c '"$@"' "--yaos-finite-marker=$label" "$@" > "$dir/output.log" 2>&1 &
  active_pid=$!
  wait "$active_pid"; rc=$?
  # Preserve bytes by killing failure-frozen apps rather than asking them to save.
  stop_case_processes "$label" "$current_pid_file" || cleanup_rc=1
  kill -KILL -- "-$active_pid" 2>/dev/null || true
  active_pid= current_marker= current_pid_file=
  ((cleanup_rc == 0)) || { printf 'Case process cleanup failed\n' >> "$dir/output.log"; failed=1; }
  printf '%s\n' "$rc" > "$dir/exit-code"
  if ((rc != 0 || cleanup_rc != 0)); then
    failed=1
    archive_failure "$id" "$label" || archive_rc=1
  fi
  ((archive_rc == 0)) || { failed=1; printf 'Evidence archive failed: %s\n' "$id" >&2; }
  printf '%s\t%s\t%s\t%s\n' "$id" "$rc" "$cleanup_rc" "$archive_rc" >> "$OUT/results.tsv"
  printf '%s: exit %s; log %s\n' "$id" "$rc" "$dir/output.log"
}

# The first-session test's runtime validator must execute before device teardown.
key_survival() {
  local label=$1 version=$2 backend=$3 seed=$4 dir=$5
  if [[ $backend == kwallet6 ]]; then
    # This daemon setup is isolated on this script's private D-Bus bus. A missing
    # wallet prerequisite fails this case; it is never silently downgraded.
    finite_wallet_verify "$dir/wallet-preflight.json" || { echo 'Isolated KWallet prerequisite failed; see preflight receipt'; return 1; }
  fi
  "$NODE" e2e/obsidian/exp-fileops.mjs --label "$label" --build "$BUILD" --relay "$RELAY" \
    --out "$dir" --asar "$version" --port 9461 --profile disrupt --seed "$seed" \
    --vault-seed 1 --first-session --password-store "$backend" \
    --replay e2e/obsidian/replays/first-session-crash.json || return $?
  "$NODE" e2e/obsidian/check-first-session.mjs "$dir"
}
export -f key_survival

tab_close() {
  local label=$1 version=$2 mode=$3 dir=$4
  local -a extra=()
  [[ $mode == yaos ]] || extra+=(--vanilla)
  [[ $mode != owner ]] || extra+=(--owner-plugins)
  "$NODE" e2e/obsidian/exp-tab-close.mjs --label "$label" --build "$BUILD" --relay "$RELAY" \
    --out "$dir" --asar "$version" "${extra[@]}" || return $?
  if [[ $mode == yaos ]]; then
    "$NODE" --input-type=module -e '
      import assert from "node:assert/strict";
      import {readFileSync} from "node:fs";
      const read=p=>JSON.parse(readFileSync(p,"utf8"));
      const [vanilla,owner,yaos]=process.argv.slice(1).map(read);
      assert.equal(vanilla.harnessError,null);assert.equal(yaos.harnessError,null);
      assert.equal(owner.harnessError,null);assert.equal(owner.ownerPlugins,true);
      assert.equal(vanilla.rows.length,18);assert.equal(owner.rows.length,18);assert.equal(yaos.rows.length,18);
      for(const mode of ["mod-w","x","palette"]){
        const stuck=r=>r.rows.filter(row=>row.mode===mode&&!row.reopened).length;
        assert.ok(stuck(yaos)<=stuck(owner),"YAOS worsened theme-matched tab-close behavior: "+mode);
      }' "$OUT/tabs-$version-vanilla/result.json" "$OUT/tabs-$version-owner/result.json" "$dir/result.json"
  fi
}
export -f tab_close

native_proof() {
  local mode=$1 label=$2 version=$3 devices=$4 seed=$5 dir=$6 key
  local controls=${FINITE_CONTROLS_ROOT:-$ROOT/results} profile replay vault_seed negative validator
  case $mode in
    rename)
      profile=rename; replay=rename-large-self-link.json; vault_seed=1
      validator=check-rename-binding.mjs
      negative="$controls/sibling-pin-fileops-matrix-20261112-v15/spfm17r15-1145-rename-3";;
    reload)
      profile=disrupt; replay=delete-restore-dirty-reload.json; vault_seed=2
      validator=check-dirty-reload.mjs
      negative="$controls/reload-lineage-negative-20261105-v1/minimal3";;
    *) return 2;;
  esac
  "$NODE" e2e/obsidian/exp-fileops.mjs --label "$label" --build "$BUILD" --relay "$RELAY" \
    --out "$dir" --asar "$version" --port 9431 --profile "$profile" --seed "$seed" \
    --vault-seed "$vault_seed" --devices "$devices" --replay "e2e/obsidian/replays/$replay" || return $?
  for key in a b c; do
    [[ $key != c || $devices == 3 ]] || continue
    "$NODE" e2e/obsidian/bench.mjs down "$label-$key" || return $?
  done
  "$NODE" "e2e/obsidian/$validator" "$dir" "$negative"
}
export -f native_proof

if ((!LIST)); then
  [[ -n $BUILD && -n $RELAY ]] || { usage >&2; exit 2; }
  BUILD=$(realpath -e -- "$BUILD") || exit 2
  [[ $BUILD == "$ROOT/builds/"* && -f $BUILD/main.js && -f $BUILD/manifest.json ]] || { echo 'Use an isolated bench build' >&2; exit 2; }
  export BUILD
  [[ $RELAY == https://* ]] || { echo '--relay must be an HTTPS synthetic bench relay' >&2; exit 2; }
  [[ $CASE_TIMEOUT =~ ^[1-9][0-9]*$ ]] || exit 2
  for tool in "$NODE" Xvfb openbox xdpyinfo xauth dbus-run-session dbus-update-activation-environment setsid timeout tar grep flock; do
    command -v "$tool" >/dev/null || { printf 'Missing dependency: %s\n' "$tool" >&2; exit 2; }
  done
  "$NODE" -e 'if(Number(process.versions.node.split(".")[0])<24)process.exit(1)' || { echo 'Node 24+ required' >&2; exit 2; }
  if ((!INSIDE)); then
    [[ ! -e $OUT ]] || { echo 'Output must be a fresh directory' >&2; exit 2; }
    mkdir -p "$ROOT/run" || exit 2
    exec 9> "$ROOT/run/finite-suite.lock"
    flock -n 9 || { echo 'Another finite suite owns the bench' >&2; exit 2; }
    mkdir -p "$OUT" || exit 2
    OUT=$(realpath -e -- "$OUT") || exit 2
    [[ $OUT == "$ROOT/results/"* ]] || { echo 'Output must be under bench/results' >&2; exit 2; }
    # Set isolation before D-Bus snapshots its service activation environment.
    services="$ROOT/keyrings/$PREFIX"
    mkdir -p "$services"/{config,data,cache,runtime} || exit 2
    export XDG_CONFIG_HOME="$services/config" XDG_DATA_HOME="$services/data"
    export XDG_CACHE_HOME="$services/cache" XDG_RUNTIME_DIR="$services/runtime"
    export GNUPGHOME="$services/gnupg" XDG_SESSION_TYPE=x11
    export XDG_CURRENT_DESKTOP=Openbox QT_QPA_PLATFORM=xcb
    # Copy the existing synthetic encrypted wallet, never the owner's wallet.
    if [[ -d $ROOT/keyrings/session/config && -d $ROOT/keyrings/session/data ]]; then
      cp -a "$ROOT/keyrings/session/config/." "$services/config/" || exit 2
      cp -a "$ROOT/keyrings/session/data/." "$services/data/" || exit 2
    fi
    unset DISPLAY XAUTHORITY DBUS_SESSION_BUS_ADDRESS WAYLAND_DISPLAY SESSION_MANAGER
    export FINITE_RUN_ID=$RUN_ID
    selection_args=(--only "$ONLY")
    [[ -z $CASE_FILE ]] || selection_args+=(--case-list "$CASE_FILE")
    exec dbus-run-session -- bash "$REPO/run_finite_suite.sh" --inside \
      --build "$BUILD" --relay "$RELAY" --out "$OUT" "${selection_args[@]}"
  fi
  mkdir -p "$OUT/failures" || exit 2
  trap cleanup EXIT
  trap 'printf "Interrupted; suite incomplete\n" >&2; exit 130' INT
  trap 'printf "Terminated; suite incomplete\n" >&2; exit 143' TERM
  # Record our private bus and its descendants for final service cleanup.
  # This is a launch receipt, not an environment-variable process search.
  read -r shell_stat < "/proc/$$/stat"
  shell_fields=${shell_stat##*) }; read -ra shell_fields <<< "$shell_fields"
  bus_parent=${shell_fields[1]}
  if [[ -r /proc/$bus_parent/task/$bus_parent/children ]]; then
    read -ra bus_children < "/proc/$bus_parent/task/$bus_parent/children" || true
    for bus_pid in "${bus_children[@]}"; do
      [[ $(readlink "/proc/$bus_pid/exe" 2>/dev/null) == */dbus-daemon ]] || continue
      read -r bus_stat < "/proc/$bus_pid/stat" || continue
      bus_fields=${bus_stat##*) }; read -ra bus_fields <<< "$bus_fields"
      printf '%s\t%s\t%s-bus\n' "$bus_pid" "${bus_fields[19]}" "$PREFIX-services" >> "$OUT/service-processes.tsv"
    done
  fi
  printf 'case\texit_code\tcleanup_failed\tarchive_failed\n' > "$OUT/results.tsv"
  [[ -z $CASE_FILE ]] || cp -- "$CASE_FILE" "$OUT/case-list.txt"
  git rev-parse HEAD > "$OUT/source-commit.txt"
  git diff --binary HEAD > "$OUT/worktree.patch"
  sha256sum "$BUILD/main.js" "$BUILD/manifest.json" > "$OUT/build.sha256"
  # -displayfd chooses a free X server number. No fixed display or stale-lock deletion.
  export XAUTHORITY="$OUT/Xauthority"
  cookie=$(od -An -N16 -tx1 /dev/urandom | tr -d ' \n')
  touch "$XAUTHORITY"
  xauth -f "$XAUTHORITY" add :0 . "$cookie" || exit 1
  Xvfb -displayfd 3 -screen 0 1600x1000x24 -nolisten tcp -auth "$XAUTHORITY" \
    3> "$OUT/display-number" > "$OUT/xvfb.log" 2>&1 &
  xvfb_pid=$!
  for ((i=0; i<100; i++)); do
    [[ -s $OUT/display-number ]] && break
    kill -0 "$xvfb_pid" 2>/dev/null || { echo 'Xvfb failed' >&2; exit 1; }
    sleep 0.1
  done
  read -r display_number < "$OUT/display-number" || exit 1
  export DISPLAY=:$display_number
  xauth -f "$XAUTHORITY" add "$DISPLAY" . "$cookie" || exit 1
  unset cookie
  xdpyinfo > "$OUT/display-info.txt" 2>&1 || exit 1
  dbus-update-activation-environment DISPLAY XAUTHORITY || exit 1
  openbox --sm-disable > "$OUT/openbox.log" 2>&1 &
  wm_pid=$!
  # One supported private-bus activation/unlock, before the selected cases.
  # Each encrypted case subsequently verifies the same isolated wallet backend.
  export YAOS_BENCH_KEYRING_ISOLATED=0
  needs_wallet=0
  for version in 1.14.5 1.15.0; do for seed in 1 2 3; do
    wallet_case="keys-$version-kwallet6-s$seed"
    if [[ $wallet_case == $ONLY && ( -z $CASE_FILE || -n ${selected_cases[$wallet_case]:-} ) ]]; then needs_wallet=1; fi
  done; done
  if ((needs_wallet)); then
    finite_wallet_setup "$ROOT" "$OUT" > "$OUT/wallet.log" 2>&1 || echo 'Wallet preflight failed; encrypted cases will report failure' >&2
  fi
fi

# Accepted failing controls: historical captures, never scenarios re-executed here.
# Override their root by setting FINITE_CONTROLS_ROOT to a restored bench/results.
controls=${FINITE_CONTROLS_ROOT:-$ROOT/results}
negative_args=(
  --negative-drawing "$controls/native-prerequisites-20261105/drawing-offline-1145"
  --negative-conversion "$controls/drawing-conversion-negative-20261105-v2/1145"
  --negative-reload "$controls/reload-lineage-negative-20261105-v1/minimal3"
  --negative-first-save "$controls/initial-save-negative-20261106-v7"
  --negative-save-read "$controls/initial-save-concurrent-proof-20261106-v2"
  --negative-explorer-panel "$controls/save-read-fileops-matrix-20261106-v1/sqfm9-1145-mixed-2"
  --negative-root-command "$controls/explorer-panel-fileops-matrix-20261106-v1/sqfm10-1145-rename-3"
  --negative-editor-focus "$controls/root-command-fileops-matrix-20261106-v1/sqfm11-1145-edit-3"
  --negative-external-merge "$controls/editor-focus-fileops-matrix-20261106-v1/sqfm12-1145-extoverlap-3"
  --negative-external-large "$controls/external-merge-fileops-matrix-20261107-v1/sqfm13-1145-extoverlap-1"
  --negative-folder-watchers "$controls/random-overwrite-minimal-20261107-v3/case"
  --negative-key "$controls/first-session-basic-20261105-v3/fsb3-1145"
  --negative-plugin "$controls/plugin-ancestry-proof-20261105/negative"
  --negative-external "$controls/isolated-controls-20261105/external"
  --negative-quit "$controls/isolated-controls-20261105/quit"
  --negative-worker "$controls/native-worker-durable-atomic-negative-20261111-v3/case"
  --negative-uncommitted "$controls/native-uncommitted-atomic-negative-20261111-v3/case"
  --negative-worker-quit "$controls/isolated-controls-20261105/worker-quit"
  --negative-sibling-quit "$controls/record-replay-validation-20261111-v10/negative"
)
regressions=(drawing drawing-conversion dirty-reload first-save save-read explorer-panel root-command editor-focus external-merge folder-watchers first-session plugin external quit worker uncommitted worker-quit-durable worker-quit-uncommitted worker-quit-siblings)
scenarios=(concurrent solo-other solo-idle solo-open pauses switchback postsync folder big concurrent-ext offline offline-closed views)
plugins=(templater-obsidian dataview obsidian-excalidraw-plugin obsidian-linter omnisearch all)

for version in 1.14.5 1.15.0; do
  export OBSIDIAN_APP="$ROOT/apps/$version/obsidian"
  export YAOS_TEST_JOBS=1 YAOS_SIM_JOBS=1
  for test in "${regressions[@]}"; do
    id="regression-$version-$test"; label=$(label_for "$id")
    run_case "$id" "$label" "$NODE" e2e/obsidian/fast-regressions.mjs \
      --label "$label" --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" \
      --versions "$version" --cases "$test" "${negative_args[@]}"
  done
  id="regression-$version-large-rename"; label=$(label_for "$id")
  run_case "$id" "$label" native_proof rename "$label" "$version" 2 3 "$OUT/$id"
  for family in small h2m stress hub3 dirty dirty-h2m; do
    seeds=20; gaps=(150); extra=(--exp switch)
    case $family in
      small) gaps=(150 400); extra+=(--start small);;
      h2m) gaps=(150 400); extra+=(--hub-chars 2000000);;
      stress) extra+=(--stress 2);;
      hub3) extra+=(--vault-seed 3);;
      dirty) seeds=6; gaps=(0); extra=(--exp dirty);;
      dirty-h2m) seeds=6; gaps=(0); extra=(--exp dirty --hub-chars 2000000);;
    esac
    for ((seed=1; seed<=seeds; seed++)); do for gap in "${gaps[@]}"; do
      id="switch-$version-$family-s$seed-g$gap"; label=$(label_for "$id")
      run_case "$id" "$label" "$NODE" e2e/obsidian/matrix.mjs --label "$label" \
        --build "$BUILD" --relay "$RELAY" --asar "$version" --out "$OUT/$id" \
        --peer --seeds "$seed" --gaps "$gap" "${extra[@]}"
    done; done
  done
  for scenario in "${scenarios[@]}"; do
    seeds=2; [[ $scenario != big ]] || seeds=16
    [[ $scenario != folder && $scenario != pauses ]] || seeds=6
    for ((seed=1; seed<=seeds; seed++)); do
      id="edit-$version-$scenario-s$seed"; label=$(label_for "$id")
      run_case "$id" "$label" "$NODE" e2e/obsidian/edit-matrix.mjs --label "$label" \
        --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --asar "$version" \
        --scenarios "$scenario" --seed-start "$seed" --seeds 1
    done
  done
  for profile in mixed rename move tabs edit dirty disrupt net external extoverlap; do
    for seed in 1 2 3; do
      id="fileops-$version-$profile-s$seed"; label=$(label_for "$id")
      run_case "$id" "$label" "$NODE" e2e/obsidian/exp-fileops.mjs --label "$label" \
        --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --asar "$version" \
        --profile "$profile" --seed "$seed" --vault-seed 1 --steps 30 --devices 2
    done
  done
  for plugin in "${plugins[@]}"; do
    id="plugin-$version-$plugin"; label=$(label_for "$id")
    run_case "$id" "$label" "$NODE" e2e/obsidian/exp-plugin-matrix.mjs --label "$label" \
      --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --versions "$version" \
      --plugin-sets "$plugin" --compatibility-only
  done
  for entry in exp-plugin-workflows exp-excalidraw exp-local-undo exp-binary-undo exp-offline-history; do
    id="lifecycle-$version-$entry"; label=$(label_for "$id")
    run_case "$id" "$label" "$NODE" "e2e/obsidian/$entry.mjs" --label "$label" \
      --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --asar "$version"
  done
  id="lifecycle-$version-concurrent-ordinary-drawing"; label=$(label_for "$id")
  run_case "$id" "$label" "$NODE" e2e/obsidian/exp-excalidraw.mjs --label "$label" \
    --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --asar "$version" \
    --drawing-name 'qa drawing.md' --concurrent
  for devices in 2 3; do for seed in 1 2 3; do
    id="lifecycle-$version-reload-d$devices-s$seed"; label=$(label_for "$id")
    run_case "$id" "$label" native_proof reload "$label" "$version" "$devices" "$seed" "$OUT/$id"
  done; done
  for mode in vanilla owner yaos; do
    id="tabs-$version-$mode"; label=$(label_for "$id")
    run_case "$id" "$label" tab_close "$label" "$version" "$mode" "$OUT/$id"
  done
  for backend in basic kwallet6; do for seed in 1 2 3; do
    id="keys-$version-$backend-s$seed"; label=$(label_for "$id")
    run_case "$id" "$label" key_survival "$label" "$version" "$backend" "$seed" "$OUT/$id"
  done; done
  id="triple-$version"; label=$(label_for "$id")
  run_case "$id" "$label" "$NODE" e2e/obsidian/exp-fileops.mjs --label "$label" \
    --build "$BUILD" --relay "$RELAY" --out "$OUT/$id" --asar "$version" --devices 3 \
    --profile net --seed 1 --vault-seed 1 --replay e2e/obsidian/replays/three-peer-offline.json
done
if ((LIST)); then exit 0; fi
if ((total == 0)); then echo 'No cases selected' >&2; exit 1; fi
printf 'cases=%s\nfailed=%s\nselection=%s\nfull_suite=%s\n' "$total" "$failed" "$ONLY" \
  "$([[ $ONLY == '*' && -z $CASE_FILE ]] && echo true || echo false)" > "$OUT/status.txt"
[[ -z $CASE_FILE ]] || printf 'case_list=%s\n' "$CASE_FILE" >> "$OUT/status.txt"
printf '\nFinished %s cases; any failure=%s. Results: %s\n' "$total" "$failed" "$OUT/results.tsv"
exit "$failed"
