"""Runs the browser harness checks against the REAL Android app on the emulator.

The sandbox debug app (build_apk.sh) has WebView debugging on, so its page can be reached over the Chrome DevTools Protocol:
    adb forward tcp:9333 localabstract:webview_devtools_remote_<pid>
and Playwright attaches with connect_over_cdp. The Screen you get is the same class as in the browser (focused(), visibility, walk,
expect_focus_after, loaders, screenshots), but the remote presses go through adb as real DPAD key events, so they travel through
Android, MainActivity and the WebView exactly like a Google TV remote.

Only in the browser harness: wait_for_playback (the app plays video in its own native player, not in the page's <video>), the fake
YouTube trailers and the weak device switch. On the emulator, playback is checked from logcat (see wait_native_playback).

    with Sandbox(app_port=8282) as sb, attach() as s:     # after emulator.sh start/reverse/install/launch
        s.remote.press("Down"); print(s.focused())
"""
import contextlib
import os
import re
import subprocess
import sys
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent))

from tv.harness import ADB_KEYS, GAP, Screen  # noqa: E402

SDK = os.environ.get("ANDROID_HOME", "/opt/homebrew/share/android-commandlinetools")
ADB = os.path.join(SDK, "platform-tools", "adb")
PKG = "page.reece.kino.sandbox"
CDP_PORT = int(os.environ.get("KINO_CDP_PORT", "9333"))


def adb(*args, check=True, text=True, timeout=60):
    r = subprocess.run([ADB, *args], capture_output=True, text=text, timeout=timeout)
    if check and r.returncode:
        raise RuntimeError(f"adb {' '.join(args)} failed: {r.stderr or r.stdout}")
    return r.stdout


def app_pid():
    return adb("shell", "pidof", PKG, check=False).strip()


class AdbRemote:
    """Remote buttons as Android key events (adb shell input keyevent), the same path a Google TV remote takes"""

    def __init__(self, screen):
        self.s = screen

    def press(self, key, gap=GAP, settle=True):
        self.s.mark(f"adb press {key}")
        adb("shell", "input", "keyevent", str(ADB_KEYS.get(key, key)))
        time.sleep(gap)
        if settle:
            with contextlib.suppress(Exception):
                self.s.settle()

    def hold(self, key, ms=1200):
        self.s.mark(f"adb hold {key}")
        adb("shell", "input", "keyevent", "--longpress", str(ADB_KEYS.get(key, key)))
        time.sleep(GAP)

    def presses(self, keys, gap=GAP):
        for k in keys:
            self.press(k, gap=gap)


def screencap(path):
    """A screenshot of the whole TV (native player included), not only the WebView"""
    data = subprocess.run([ADB, "exec-out", "screencap", "-p"], capture_output=True, timeout=30).stdout
    Path(path).write_bytes(data)
    return str(path)


@contextlib.contextmanager
def attach(base_url=None, name="android", artifacts=None, wait=60):
    """Attaches Playwright to the Kino Sandbox app's WebView. The app has to be running (emulator.sh launch)"""
    from playwright.sync_api import sync_playwright
    end = time.time() + wait
    try:
        with sync_playwright() as pw:
            b = None
            # Right after a launch the WebView's debug socket can take a while to appear (and the pid can change), so both are asked again
            while time.time() < end:
                pid = app_pid()
                if not pid:
                    time.sleep(1)
                    continue
                if f"webview_devtools_remote_{pid}" not in adb("shell", "cat", "/proc/net/unix", check=False):
                    time.sleep(1)  # the WebView hasn't opened its debug socket yet (cold start)
                    continue
                adb("forward", f"tcp:{CDP_PORT}", f"localabstract:webview_devtools_remote_{pid}", check=False)
                try:
                    b = pw.chromium.connect_over_cdp(f"http://127.0.0.1:{CDP_PORT}", timeout=5000)
                    break
                except Exception:  # noqa: BLE001
                    time.sleep(1.5)
            if b is None:
                raise RuntimeError("couldn't attach to the WebView over CDP (is WebView debugging on? use the sandbox debug build)")
            page = None
            while time.time() < end and page is None:
                for ctx in b.contexts:
                    for p in ctx.pages:
                        if p.url.startswith("http"):
                            page = p
                if page is None:
                    time.sleep(0.5)
            if page is None:
                raise RuntimeError("the WebView has no Kino page open")
            base = base_url or re.match(r"^(https?://[^/]+)", page.url).group(1)
            s = Screen(page, base, name=name, artifacts=artifacts, kind="android")
            s.remote = AdbRemote(s)
            s.screencap = lambda n: screencap(s.dir / f"{n}-device.png")
            yield s
            with contextlib.suppress(Exception):
                b.close()
    finally:
        adb("forward", "--remove", f"tcp:{CDP_PORT}", check=False)


def logcat_since(mark_time=None, lines=400):
    """The app's recent log lines (main and crash buffers)"""
    pid = app_pid()
    args = ["logcat", "-d", "-v", "time", "-b", "main", "-b", "crash", "-t", str(lines)]
    if pid:
        args.insert(1, f"--pid={pid}")
    return adb(*args, check=False)


def native_player_open():
    """Whether the app's own player screen (PlayerActivity) is in front"""
    out = adb("shell", "dumpsys", "activity", "activities", check=False)
    m = re.search(r"(?:topResumedActivity|mResumedActivity)[^\n]*", out)
    return bool(m and "PlayerActivity" in m.group(0))


def native_texts():
    """The words on the native screens right now (the app's own player and its loading screen), from the view hierarchy"""
    adb("shell", "uiautomator", "dump", "/sdcard/kino-ui.xml", check=False, timeout=30)
    xml = adb("shell", "cat", "/sdcard/kino-ui.xml", check=False)
    out = []
    for m in re.finditer(r'<node [^>]*?text="([^"]*)"[^>]*?package="([^"]*)"', xml):
        if m.group(1).strip() and m.group(2) == PKG:
            out.append(m.group(1).strip())
    return out


def frames_moving(path_a, path_b, wait=2.0):
    """Takes two screenshots wait seconds apart and says whether the picture changed (the test video's counter moves every second)"""
    from PIL import Image, ImageChops
    screencap(path_a)
    time.sleep(wait)
    screencap(path_b)
    a, b = Image.open(path_a).convert("L"), Image.open(path_b).convert("L")
    diff = ImageChops.difference(a, b).getbbox()
    return diff is not None


def wait_native_playback(timeout=60):
    """Waits until the native player is in front. Moving video is then checked with frames_moving (two screenshots)"""
    end = time.time() + timeout
    while time.time() < end:
        if native_player_open():
            return True
        time.sleep(1)
    return False
