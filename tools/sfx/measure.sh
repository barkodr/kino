#!/bin/sh
# Renders every Kino sound effect offline in headless Edge (from app/static/sfx-core.js), measures it and fails when one is outside the level
# targets. Needs ffmpeg, numpy and Playwright with Edge (the ~/.venvs/kino venv has them). Pass --out DIR to keep the WAV files.
set -e
cd "$(dirname "$0")/../.."
PY="${PYTHON:-$HOME/.venvs/kino/bin/python}"
[ -x "$PY" ] || PY=python3
exec "$PY" tools/sfx/measure.py "$@"
