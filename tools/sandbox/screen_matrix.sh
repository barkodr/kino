#!/bin/bash
# Runs the play scenarios on every screen of the sandbox (tv, tv1080, iphone, ipad, laptop, desktop), one screen after the other (never two sandbox runs at
# once on one machine, they slow each other down and the timing checks suffer), then prints a table of scenario x screen.
#   tools/sandbox/screen_matrix.sh                       all six screens: test_b_play, test_g_start (browser), test_j_play2
#   tools/sandbox/screen_matrix.sh tv iphone             only those screens
#   KINO_MATRIX_K="test_j_play2" tools/sandbox/screen_matrix.sh laptop      another pytest -k expression
# Each screen's results are in tools/sandbox/artifacts/matrix-<screen>/<run>/results.json, the table (markdown) goes to
# tools/sandbox/artifacts/matrix.md. The other scenario files choose their own screens (test_a, test_c, test_d and the rest), run those with run_all.sh.
set -uo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-$HOME/.venvs/kino/bin/python}"
[ -x "$PY" ] || PY=python3
SCREENS=("$@")
[ ${#SCREENS[@]} -eq 0 ] && SCREENS=(tv tv1080 iphone ipad laptop desktop)
K="${KINO_MATRIX_K:-test_b_play or test_g_start or test_j_play2}"
export KINO_SANDBOX_CACHE="${KINO_SANDBOX_CACHE:-$(mktemp -d "${TMPDIR:-/tmp}/kino-sandbox-cache.XXXXXX")}"
trap 'rm -rf "$KINO_SANDBOX_CACHE"' EXIT
cd "$HERE"
for s in "${SCREENS[@]}"; do
  echo "=== $s ==="
  KINO_SANDBOX_SCREEN="$s" KINO_J_SCREENS="$s" KINO_SANDBOX_ARTIFACTS="$HERE/artifacts/matrix-$s" \
    "$PY" -m pytest scenarios -p no:cacheprovider -rxXf -k "$K" -q 2>&1 | tail -25
done
"$PY" "$HERE/matrix_table.py" "${SCREENS[@]}" > "$HERE/artifacts/matrix.md"
cat "$HERE/artifacts/matrix.md"
