#!/bin/bash
# Starts a throwaway Kino with fake data for the UX sweep, and stops it again.
#   tools/ux-sweep/run.sh start WORK   # stubs, media, server, seed
#   tools/ux-sweep/run.sh stop WORK
# WORK is any empty folder (use a temp or scratch folder, never the repo).
# Ports: UX_PORT (Kino, 8650), UX_META_PORT (Cinemeta stub, 7650), UX_TB_PORT (TorBox stub, 7651). They are not
# the usual 8282 so the sweep can run next to a dev server.
# The server gets a clean environment with no real keys, and every outside address goes to a dead proxy,
# so nothing real is ever called. Only 127.0.0.1 is reached directly.
# APP_DIR runs another copy of app/ (for a before and after, unpack origin/main's app/ somewhere and point at it).
set -euo pipefail
cmd=${1:?start or stop}; WORK=${2:?work folder}
HERE=$(cd "$(dirname "$0")" && pwd); REPO=$(cd "$HERE/../.." && pwd)
PY=${PY:-$HOME/.venvs/kino/bin/python}
APP=${APP_DIR:-$REPO/app}
mkdir -p "$WORK"; WORK=$(cd "$WORK" && pwd)
export UX_PORT=${UX_PORT:-8650} UX_META_PORT=${UX_META_PORT:-7650} UX_TB_PORT=${UX_TB_PORT:-7651}

kenv() {
  exec env -i PATH="$PATH" HOME="$WORK" LANG=en_GB.UTF-8 \
    MEDIA_DIR="$WORK/media" DATA_DIR="$WORK/data" KINO_SECRET=testsecret COOKIE_SECURE=0 ASSUME_MOUNTED=1 \
    ADDON_ALLOW_PRIVATE=1 TORBOX_API_KEY=x TORBOX_API=http://127.0.0.1:$UX_TB_PORT CINEMETA_URL=http://127.0.0.1:$UX_META_PORT \
    SYNC_STATUS="$WORK/data/sync.json" WATCHDOG_STATUS="$WORK/data/watchdog.json" SEMANTIC_SEARCH=0 \
    HTTP_PROXY=http://127.0.0.1:9 HTTPS_PROXY=http://127.0.0.1:9 ALL_PROXY=http://127.0.0.1:9 NO_PROXY=127.0.0.1,localhost \
    "$@"
}

if [ "$cmd" = start ]; then
  "$PY" "$HERE/stubs.py" < /dev/null > "$WORK/stubs.log" 2>&1 & echo $! > "$WORK/stubs.pid"
  (cd "$APP" && kenv "$PY" "$HERE/seed.py" media "$WORK")
  (cd "$APP" && kenv "$PY" -m uvicorn app:app --port "$UX_PORT") < /dev/null > "$WORK/server.log" 2>&1 & echo $! > "$WORK/server.pid"
  for _ in $(seq 60); do curl --noproxy "*" -sf "http://127.0.0.1:$UX_PORT/healthz" >/dev/null && break; sleep 1; done
  "$PY" "$HERE/seed.py" api
else
  for p in server stubs; do [ -f "$WORK/$p.pid" ] && kill "$(cat "$WORK/$p.pid")" 2>/dev/null || true; rm -f "$WORK/$p.pid"; done
fi
