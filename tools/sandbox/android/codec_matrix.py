"""The codec matrix on the emulator (the real app, its WebView and its own player). Puts test videos in the running sandbox's Storage Box and
hands each to the app's player, then records what the TV shows: a picture (bright and moving, from two screenshots), whether sound is
playing (dumpsys audio), the native loading words and player events (logcat tag KinoStart), and how long to the first picture.

    tools/sandbox/run.sh                                   # the sandbox on 8282, then emulator.sh start / reverse 8282 / install / launch
    python tools/sandbox/android/codec_matrix.py tools/sandbox <videos dir> <out dir> [--engine android] [--only h264,hevc10] [--page]

<videos dir>: any folder of .mp4/.mkv files (fakes/media.py make_codec_videos makes the standard set). --engine android switches to the
Android player (the Player menu) six seconds in, like Reece did. --page starts through the page's own path (window.kinoDebugPlay, pages
from 5.4 with ?debug=1 set once) instead of a hand made intent, which is how an app from before 5.4 is tested. Results: <out>/matrix-<engine>.json
"""
import argparse
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
from pathlib import Path

import httpx

ap = argparse.ArgumentParser()
ap.add_argument("sandbox_tools")
ap.add_argument("videos")
ap.add_argument("out")
ap.add_argument("--engine", default="exo")
ap.add_argument("--only", default="")
ap.add_argument("--page", action="store_true")
ap.add_argument("--secs", type=int, default=24)
a = ap.parse_args()
sys.path.insert(0, a.sandbox_tools)
from android.cdp import ADB, adb, attach, native_player_open, native_texts, screencap  # noqa: E402

out = Path(a.out)
out.mkdir(parents=True, exist_ok=True)
info = json.loads(Path(tempfile.gettempdir(), "kino-sandbox-current.json").read_text())
base, root = info["url"], Path(info["root"])
c = httpx.Client(base_url=base, headers={"X-Kino": "1"}, timeout=60)
c.post("/api/profiles/1/select").raise_for_status()
c.post("/api/admin/login", json={"username": "reece", "password": "adminpassword123"}).raise_for_status()

vids = sorted(p for p in Path(a.videos).iterdir() if p.suffix in (".mp4", ".mkv"))
if a.only:
    vids = [p for p in vids if p.stem in a.only.split(",")]
names = {}
for p in vids:
    nm = "Codec " + p.stem.replace("_", " ").title()
    d = root / "media" / "torrents" / f"{nm} (2020)"
    d.mkdir(parents=True, exist_ok=True)
    tgt = d / f"{nm.replace(' ', '.')}.2020{p.suffix}"
    if not tgt.exists():
        shutil.copy(p, tgt)
    names[p.stem] = tgt.name
c.post("/api/admin/rescan")
fids = {}
for _ in range(60):
    for f in c.get("/api/library").json().get("titles", []):
        pass
    # files: search every title's files
    lib = c.get("/api/library").json()
    for t in lib.get("titles", []):
        if not str(t.get("name", "")).startswith("Codec"):
            continue
        for f in c.get(f"/api/title/{t['id']}").json().get("files") or []:
            for k, n in names.items():
                if f.get("name") == n or (isinstance(f, dict) and f.get("path", "").endswith(n)):
                    fids[k] = f["id"]
    if len(fids) == len(names):
        break
    time.sleep(1)
print("files:", fids, flush=True)


def audio_started():
    o = adb("shell", "dumpsys", "audio", check=False)
    seg = o.split("players:")[1][:6000] if "players:" in o else ""
    return "state:started" in seg


def stats(path):
    from PIL import Image, ImageStat
    im = Image.open(path).convert("L")
    w, h = im.size
    box = im.crop((w // 4, h // 4, 3 * w // 4, 3 * h // 4))
    return ImageStat.Stat(box).mean[0]


def moving(p1, p2):
    from PIL import Image, ImageChops
    x, y = Image.open(p1).convert("L"), Image.open(p2).convert("L")
    w, h = x.size
    bb = ImageChops.difference(x.crop((w // 8, h // 8, 7 * w // 8, 7 * h // 8)), y.crop((w // 8, h // 8, 7 * w // 8, 7 * h // 8))).getbbox()
    return bb is not None


def focus_desc(desc, tries=12):
    for _ in range(tries):
        adb("shell", "timeout", "8", "uiautomator", "dump", "/sdcard/kino-ui.xml", check=False, timeout=12)
        xml = adb("shell", "cat", "/sdcard/kino-ui.xml", check=False)
        m = re.search(r'<node [^>]*focused="true"[^>]*>', xml)
        cur = m.group(0) if m else ""
        if f'content-desc="{desc}"' in cur or f'text="{desc}"' in cur:
            return True
        adb("shell", "input", "keyevent", "22")
        time.sleep(0.5)
    return False


def kino_words():
    """The native loading screen's words and player events, from the KinoStart log the player writes"""
    o = adb("logcat", "-d", "-v", "brief", "-s", "KinoStart:*", check=False, timeout=20)
    ls = [ln.split(") ", 1)[-1] for ln in o.splitlines() if "KinoStart" in ln]
    return (ls[-1] if ls else "")[:200]


rows = []
for k, fid in fids.items():
    adb("logcat", "-c", check=False)
    fi = c.get(f"/api/file/{fid}").json()
    v = fi.get("video") or {}
    top = adb("shell", "dumpsys", "activity", "activities", check=False)
    m_ = re.search(r"topResumedActivity[^\n]*", top)
    if not m_ or "page.reece.kino.sandbox" not in m_.group(0) or "PlayerActivity" in m_.group(0):
        adb("shell", "input", "keyevent", "4"); time.sleep(1)
        subprocess.run([str(Path(a.sandbox_tools) / "android" / "emulator.sh"), "launch"], capture_output=True)
        time.sleep(10)
    with attach(base_url=None, name="m", artifacts=str(out), wait=90) as s:
        s.page.evaluate("location.hash = '#/home'")
        time.sleep(2)
        if a.page:
            if not s.page.evaluate("() => typeof window.kinoDebugPlay === 'function'"):
                s.page.evaluate("() => { localStorage.setItem('kino-debug', '1'); location.reload(); }")
                time.sleep(6)
            s.page.evaluate(f"() => window.kinoDebugPlay({json.dumps(fid)}, {{}})")
        else:
            intent = {"loader": {"lines": [{"text": "Getting the file ready", "secs": 0.5, "done": True}], "elapsed": 500}, "startBudget": 110000,
                      "isStream": False, "torbox": False, "moreSources": False, "art": {}, "video": v, "credits": 0, "autoplay": False,
                      "loadStats": True, "subSize": "m", "titleId": None, "next": None, "base": base, "ua": s.page.evaluate("navigator.userAgent"), "fid": fid,
                      "url": f"/api/stream/{fid}/direct", "title": k, "sub": "", "inPlace": False, "start": 0, "duration": fi.get("duration") or 0,
                      "audioN": 0, "audioChosen": False, "audioLang": "", "subLang": "", "subs": [], "checkFake": False, "expect": 0,
                      "autoNextSource": False, "intro": None, "autoSkip": False, "stillMins": 0, "dovi": bool(v.get("dovi")),
                      "forceHls": bool(v.get("codec") and v.get("codec") not in ["h264", "hevc", "av1", "vp9", "mpeg4", "mpeg2video", "vp8"])}
            s.page.evaluate("(j) => window.KinoAndroid.playNative(j)", json.dumps(intent))
    t0 = time.time()
    texts_seen, shots = [], []
    switched = False
    while time.time() - t0 < a.secs:
        el = time.time() - t0
        tx = kino_words()
        if tx and (not texts_seen or texts_seen[-1][1] != tx):
            texts_seen.append((round(el, 1), tx))
        if a.engine == "android" and not switched and el > 6 and native_player_open():
            switched = True
            adb("shell", "input", "keyevent", "23"); time.sleep(0.8)
            if focus_desc("Player"):
                adb("shell", "input", "keyevent", "23"); time.sleep(0.8)
                adb("shell", "input", "keyevent", "20"); time.sleep(0.4)
                adb("shell", "input", "keyevent", "23")
                t0 = time.time()  # the Android player's start counts from here
                texts_seen.append((0.0, "SWITCHED to Android player"))
        time.sleep(0.7)
    p1, p2 = out / f"{k}-{a.engine}-a.png", out / f"{k}-{a.engine}-b.png"
    screencap(p1); time.sleep(1.5); screencap(p2)
    aud = audio_started()
    bright, mov = stats(p2), moving(p1, p2)
    log = adb("logcat", "-d", "-v", "brief", "-s", "KinoStart:*", "KinoPlay:*", "MediaCodec:E", "ExoPlayerImplInternal:E", "NuPlayer:*", "NuPlayerDecoder:*", "GenericSource:*", "MediaPlayer:*", check=False)
    open_now = native_player_open()
    row = {"file": k, "probe": f"{v.get('codec')} {v.get('profile')} {v.get('pix_fmt', '')} {v.get('height')}p {v.get('transfer') or ''}".strip(),
           "engine": a.engine, "player_open": open_now, "audio": aud, "bright": round(bright, 1), "moving": mov,
           "picture": bright > 25 and mov, "texts": texts_seen[-6:], "log": [ln for ln in log.splitlines() if ln.strip()][-25:]}
    rows.append(row)
    print(json.dumps({x: row[x] for x in ("file", "probe", "engine", "player_open", "audio", "bright", "moving", "picture")}), flush=True)
    for t in texts_seen[-6:]:
        print("   ", t, flush=True)
    adb("shell", "input", "keyevent", "4"); time.sleep(1.5)
    if native_player_open():
        adb("shell", "input", "keyevent", "4"); time.sleep(1.5)
    time.sleep(4)
(out / f"matrix-{a.engine}.json").write_text(json.dumps(rows, indent=1))
