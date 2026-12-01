#!/bin/bash
# Runs the sandbox self-tests and every scenario (browser harness) in one go, about 10 minutes.
#   tools/sandbox/run_all.sh                 everything
#   tools/sandbox/run_all.sh -k selftest     only the self-tests (any pytest options work)
# Known bugs show as xfail (expected) and the run stays green. XPASS means a known bug no longer shows.
# Results: tools/sandbox/artifacts/<time>/results.json plus screenshots and dumps per scenario.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-$HOME/.venvs/kino/bin/python}"
[ -x "$PY" ] || PY=python3
"$PY" -c "import playwright, pytest" 2>/dev/null || { echo "Install the dev tools first: $PY -m pip install -r $HERE/requirements.txt"; exit 1; }
# The test videos are made once for the whole run and removed at the end
export KINO_SANDBOX_CACHE="${KINO_SANDBOX_CACHE:-$(mktemp -d "${TMPDIR:-/tmp}/kino-sandbox-cache.XXXXXX")}"
trap 'rm -rf "$KINO_SANDBOX_CACHE"' EXIT
cd "$HERE"
"$PY" -m pytest scenarios -p no:cacheprovider -rxXf "$@"
