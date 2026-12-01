#!/bin/bash
# The whole start matrix (start_matrix.py) in the browser and on the emulator, then one table: case, loaders seen in order, time to the
# first frame, result.
#   tools/sandbox/play_matrix.sh                 browser and emulator
#   tools/sandbox/play_matrix.sh --browser       browser only (no emulator needed)
#   tools/sandbox/play_matrix.sh --emulator -k slow45 -k back
# The emulator part needs: android/emulator.sh start, build_apk.sh and emulator.sh install <apk>, and port 8282 free.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-$HOME/.venvs/kino/bin/python}"
[ -x "$PY" ] || PY=python3
export KINO_SANDBOX_CACHE="${KINO_SANDBOX_CACHE:-$(mktemp -d "${TMPDIR:-/tmp}/kino-sandbox-cache.XXXXXX")}"
trap 'rm -rf "$KINO_SANDBOX_CACHE"' EXIT
args=("$@")
if [ ${#args[@]} -eq 0 ] || { [[ " ${args[*]} " != *" --browser "* ]] && [[ " ${args[*]} " != *" --emulator "* ]]; }; then
  args+=(--browser --emulator)
fi
cd "$HERE"
"$PY" start_matrix.py "${args[@]}"
