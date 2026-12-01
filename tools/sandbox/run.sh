#!/bin/bash
# Starts the whole Kino sandbox (fake Cinemeta, addons and TorBox, a seeded profile, the real app) and keeps it up until Ctrl+C.
#   tools/sandbox/run.sh              app on 127.0.0.1:8282 (or a free port if that is taken)
#   tools/sandbox/run.sh --keep       keep the temp folder (database, logs) after it stops
#   tools/sandbox/run.sh --online     let the app reach the internet
# Ctrl+C stops every process and removes the temp folder.
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
PY="${PYTHON:-$HOME/.venvs/kino/bin/python}"
[ -x "$PY" ] || PY=python3
exec "$PY" "$HERE/launcher.py" "$@"
