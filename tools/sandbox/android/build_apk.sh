#!/bin/bash
# Builds the sandbox debug app (Kino Sandbox, page.reece.kino.sandbox) from a temp copy of android/.
# The real android/ folder is never changed, and no signing key is used (debug builds use the SDK's debug key).
#   tools/sandbox/android/build_apk.sh [port]      port the app opens on the device, default 8282 (see emulator.sh reverse)
# Prints the path of the apk. Works offline once Gradle has its dependencies cached (it tries --offline first).
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
REPO="$(cd "$HERE/../../.." && pwd)"
PORT="${1:-8282}"
export JAVA_HOME="${JAVA_HOME:-/opt/homebrew/opt/openjdk@17}"
SDK="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
OUT_DIR="${KINO_SANDBOX_APK_DIR:-${TMPDIR:-/tmp}/kino-sandbox-apk}"
WORK="$(mktemp -d "${TMPDIR:-/tmp}/kino-android-sandbox.XXXXXX")"
trap 'rm -rf "$WORK"' EXIT

rsync -a --exclude build --exclude .gradle --exclude local.properties --exclude app/build "$REPO/android/" "$WORK/android/"
echo "sdk.dir=$SDK" > "$WORK/android/local.properties"
"${PYTHON:-python3}" "$HERE/patch_sandbox.py" "$WORK/android" "$PORT"
cd "$WORK/android"
if ! ./gradlew assembleDebug --no-daemon -q --offline 2>"$WORK/gradle-offline.log"; then
  echo "offline build failed (missing cached dependencies?), trying with network" >&2
  tail -5 "$WORK/gradle-offline.log" >&2 || true
  ./gradlew assembleDebug --no-daemon -q
fi
mkdir -p "$OUT_DIR"
cp app/build/outputs/apk/debug/app-debug.apk "$OUT_DIR/kino-sandbox-debug.apk"
echo "$OUT_DIR/kino-sandbox-debug.apk"
