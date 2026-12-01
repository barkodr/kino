#!/bin/bash
# The Google TV emulator for the sandbox.
#   emulator.sh start [--window]   boots the gtv AVD (headless unless --window) and waits until Android has finished starting
#   emulator.sh reverse <port>     lets the app on the device reach the sandbox on this Mac: device 127.0.0.1:8282 -> Mac 127.0.0.1:<port>
#   emulator.sh install <apk>      installs (or reinstalls) the sandbox app
#   emulator.sh launch             opens Kino Sandbox (cold start)
#   emulator.sh key Down|Up|Left|Right|Enter|Back|Menu|PlayPause ...   presses remote buttons (DPAD key events)
#   emulator.sh shot <file.png>    screenshot of the TV
#   emulator.sh ui <file.xml>      the native view hierarchy (uiautomator)
#   emulator.sh logcat <file>      app log (Kino's pid plus crashes) until Ctrl+C
#   emulator.sh stop               shuts the emulator down
set -euo pipefail
SDK="${ANDROID_HOME:-/opt/homebrew/share/android-commandlinetools}"
ADB="$SDK/platform-tools/adb"
EMU="$SDK/emulator/emulator"
AVD="${KINO_AVD:-gtv}"
PKG="page.reece.kino.sandbox"
cmd="${1:-}"; shift || true

case "$cmd" in
  start)
    if "$ADB" devices | grep -q "^emulator-"; then echo "an emulator is already running"; exit 0; fi
    win="-no-window"; [ "${1:-}" = "--window" ] && win=""
    LOG="${TMPDIR:-/tmp}/kino-sandbox-emulator.log"
    # arm64 image on Apple silicon: hardware acceleration (Hypervisor.framework) is used by default. swiftshader keeps the GPU in software,
    # which is what works headless. No snapshot is saved, so every start is a clean boot of the same image
    nohup "$EMU" -avd "$AVD" $win -no-audio -no-boot-anim -gpu swiftshader_indirect -no-snapshot-save -netdelay none -netspeed full >"$LOG" 2>&1 &
    echo "booting $AVD (log: $LOG)"
    "$ADB" wait-for-device
    for i in $(seq 1 180); do
      [ "$("$ADB" shell getprop sys.boot_completed 2>/dev/null | tr -d '\r')" = "1" ] && { echo "booted in ~$((i * 2))s"; exit 0; }
      sleep 2
    done
    echo "the emulator didn't finish booting in 6 minutes, see $LOG" >&2; exit 1 ;;
  reverse)
    "$ADB" reverse tcp:8282 "tcp:${1:?port of the sandbox app on this Mac}"; echo "device 127.0.0.1:8282 -> Mac 127.0.0.1:$1" ;;
  install)
    "$ADB" install -r -g "${1:?apk}" ;;
  launch)
    "$ADB" shell am force-stop "$PKG" || true
    "$ADB" shell am start -W -n "$PKG/page.reece.kino.MainActivity" ;;
  key)
    for k in "$@"; do
      case "$k" in
        Up) c=19;; Down) c=20;; Left) c=21;; Right) c=22;; Enter|OK) c=23;; Back) c=4;; Menu) c=82;; PlayPause) c=85;; Search) c=84;;
        *) c="$k";;
      esac
      "$ADB" shell input keyevent "$c"; sleep "${KINO_KEY_GAP:-0.45}"
    done ;;
  shot)
    "$ADB" exec-out screencap -p > "${1:?file.png}"; echo "$1" ;;
  ui)
    "$ADB" shell uiautomator dump /sdcard/kino-ui.xml >/dev/null && "$ADB" pull /sdcard/kino-ui.xml "${1:?file.xml}" >/dev/null && echo "$1" ;;
  logcat)
    pid="$("$ADB" shell pidof "$PKG" | tr -d '\r')"
    "$ADB" logcat -c
    if [ -n "$pid" ]; then "$ADB" logcat --pid="$pid" -b main -b crash -v time | tee "${1:?file}"; else "$ADB" logcat -b crash -v time | tee "${1:?file}"; fi ;;
  stop)
    "$ADB" emu kill || true ;;
  *)
    sed -n '2,13p' "$0"; exit 1 ;;
esac
