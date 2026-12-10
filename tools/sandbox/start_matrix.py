"""The start matrix: presses OK on a Continue Watching card with each fake TorBox behaviour and checks the whole start, from the press to the
first moving picture, in the browser (web player) and on the Google TV emulator (the real app and its native player).

    python tools/sandbox/start_matrix.py --browser                 # every case in Edge, about 10 minutes
    python tools/sandbox/start_matrix.py --emulator                # every case on the emulator (emulator.sh start + install first), 30 to 40 min
    python tools/sandbox/start_matrix.py --emulator -k slow45 -k back
    tools/sandbox/play_matrix.sh                                   # both, then the table

What each case checks (see check()):
- one loading screen: the words are only the three steps (Finding ..., Getting the file ready, Starting), in that order, and a later look at
  the screen always starts with the lines of an earlier one (it never goes back, never switches to other words). On the emulator the page's
  lines and the native player's lines (logcat, KinoStart) are one sequence
- the outcome: the picture moves within the budget, or a clear message with Try Again and Back is up (never a silent return to Home)
- on the emulator: no black screen without words for more than 2 s (a screen recording, 2 frames a second)
- Back cases: the loading screen goes, the remote is back on the card it came from, the server's job is cancelled
Each case gets a fresh sandbox (Kino keeps a source's link for 10 minutes). Results go to artifacts/<run>/start-matrix-<layer>.json.
"""
import argparse
import contextlib
import json
import os
import re
import subprocess
import sys
import tempfile
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))

from launcher import Sandbox  # noqa: E402

SCREEN = os.environ.get("KINO_SANDBOX_SCREEN", "tv")   # tv, tv1080, iphone, ipad, laptop, desktop (screen_matrix.sh runs them all)
IS_TV = SCREEN in ("tv", "tv1080")
BUDGET_S = int(os.environ.get("KINO_START_BUDGET", "120"))   # app.js START_BUDGET_MS (shorter only to look at an old app quickly)
STEP_RX = [re.compile(r"^Finding .+$"), re.compile(r"^Getting the file ready$"), re.compile(r"^Starting$")]

# (id, card name, torbox behaviour, what is expected, extras)
#   expect: play | message (never playable) | back (Back is pressed during a step, see "back_at")
CASES = [
    ("instant", "Night Shift", {"mode": "instant"}, "play", {}),
    ("slow12", "Night Shift", {"mode": "slow", "seconds": 12}, "play", {}),
    ("slow20", "Harbor Lights", {"mode": "slow", "seconds": 20}, "play", {}),
    ("slow20-next-ep", "Night Shift", {"mode": "slow", "seconds": 20}, "play", {}),
    ("slow45", "Night Shift", {"mode": "slow", "seconds": 45}, "play", {}),
    ("fail-once", "Night Shift", {"mode": "fail_once"}, "play", {}),
    ("429-twice", "Night Shift", {"mode": "rate_limited", "seconds": 5, "fails": 2}, "play", {}),
    ("never-ready", "Night Shift", {"mode": "never_ready"}, "message", {}),
    ("deep-resume-20m", "The Long Watch", {"mode": "instant"}, "play", {"resume": 1200}),
    ("s1-s2-rollover", "Coastline", {"mode": "instant"}, "play", {}),
    ("long-list-s7e13", "Evergreen Street", {"mode": "slow", "seconds": 8}, "play", {}),
    ("double-ok", "Night Shift", {"mode": "slow", "seconds": 6}, "play", {"double": True}),
    ("back-finding", "Night Shift", {"mode": "instant"}, "back", {"back_at": "Finding", "torrentio": {"mode": "slow", "seconds": 10}}),
    ("back-getting-ready", "Night Shift", {"mode": "slow", "seconds": 40}, "back", {"back_at": "Getting the file ready"}),
    ("back-starting", "Harbor Lights", {"mode": "instant"}, "back", {"back_at": "Starting", "back_after": 0.2}),
    ("ten-in-a-row", "*", {"mode": "instant"}, "repeat", {"n": 10}),
]


# ---------------------------------------------------------------- the words on the loading screens

def steps_of(text):
    """'[Show] Finding S2, E1 | Getting the file ready (note) || hint' (page) or 'Finding S2, E1 · note | Starting' (native) -> step words"""
    t = re.sub(r"^\[[^\]]*\]\s*", "", text or "").split(" || ")[0]
    out = []
    for part in t.split(" | "):
        w = re.split(r" \(| · ", part.strip())[0].strip()
        if w:
            out.append(w)
    return out


def check_words(snaps):
    """snaps: [(t, source, [steps])] in time order. Gives back a list of problems (empty when it is one loading screen that only moves on)"""
    bad, prev = [], []
    for t, src, st in snaps:
        if not st:
            continue
        for w in st:
            if not any(rx.match(w) for rx in STEP_RX):
                bad.append(f"{t:.1f}s {src}: '{w}' is not one of the three steps")
        idx = [next((i for i, rx in enumerate(STEP_RX) if rx.match(w)), -1) for w in st]
        if idx != sorted(idx) or len(set(idx)) != len(idx):
            bad.append(f"{t:.1f}s {src}: steps out of order {st}")
        # The same screen carried on: the earlier lines stay (the newest four are shown, three steps never push one out)
        if prev and st[:len(prev)] != prev and prev[:len(st)] != st:
            bad.append(f"{t:.1f}s {src}: the words changed from {prev} to {st}")
        if len(st) >= len(prev):
            prev = st
    return bad


# ---------------------------------------------------------------- browser

def run_browser_case(case, br, cache=None, artifacts=None):
    from tv.harness import PlaybackStalled, open_screen
    cid, card, tb, expect, ex = case
    rec = {"case": cid, "layer": "browser", "card": card, "torbox": tb, "screen": SCREEN}
    with Sandbox(cache=cache) as sb:
        sb.control(torbox=tb, **({"torrentio": ex["torrentio"]} if ex.get("torrentio") else {}))
        with open_screen(sb.url, SCREEN, br=br, name=f"g-start-{cid}-{SCREEN}", weak=True, artifacts=artifacts) as s:
            if expect == "repeat":
                return _browser_repeat(s, sb, rec, ex["n"])
            focus_card(s, card)
            t0, tw0 = s.now(), time.time()
            s.remote.press("Enter", settle=False)
            if ex.get("double"):
                time.sleep(0.4)
                s.remote.press("Enter", settle=False)
            outcome, ttff = None, None
            if expect == "back":
                outcome = _browser_back(s, t0, ex["back_at"], rec)
            else:
                end = time.time() + BUDGET_S + 15
                while time.time() < end:
                    v = s.video_state()
                    if v and v["rs"] >= 2 and not v["paused"] and v["ct"] > 0:
                        try:
                            got = s.wait_for_playback(2, timeout=20, name="play")
                            ttff, outcome = round(got["after"] - t0 - 2, 1), "played"
                            rec["played_from"] = got["from"]
                        except PlaybackStalled as e:
                            outcome, rec["stall"] = "stalled", str(e)[:800]
                        break
                    if s.js("() => !document.getElementById('pMsg').hidden"):
                        outcome = "message"
                        rec["message"] = s.js("() => document.getElementById('pMsg').innerText")
                        break
                    if s.js("() => document.getElementById('player').hidden"):
                        outcome = "closed"
                        break
                    time.sleep(0.25)
                outcome = outcome or "timeout"
            ev = [dict(x, t=x["wall"] / 1000 - tw0) for x in s.loaders() if x["wall"] / 1000 >= tw0 - 0.3]
            snaps = [(x["t"], "page", steps_of(x["text"])) for x in ev if x["name"] == "loading-screen" and x["shown"]]
            rec.update(outcome=outcome, ttff=ttff, loaders=[f"{x['t']:6.1f}s {x['name']} {'SHOW' if x['shown'] else 'hide'} {x['text'] or ''}" for x in ev],
                       appearances=_appearances(ev), names=sorted({x["name"] for x in ev if x["shown"]}),
                       api=[f"{c['t'] - t0:.1f}s {c['method']} {c['path']} {c['status']}" for c in s.net if c["t"] >= t0 and "/api/" in c["path"]][-40:],
                       fake=[f"{x['t']}s {x['server']} {x['what']} {x.get('result', '')}" for x in sb.fake_log() if x["what"] in ("resolve", "requestdl")][-12:],
                       screenshot=s.screenshot("end"))
            rec["word_problems"] = check_words(snaps)
            rec["words"] = _distinct([" | ".join(x[2]) for x in snaps])
            rec["problems"] = judge(rec, expect)
            return rec


def _appearances(ev):
    n, was = 0, False
    for x in ev:
        if x["name"] == "loading-screen":
            if x["shown"] and not was:
                n += 1
            was = x["shown"]
    return n


def _distinct(xs):
    out = []
    for x in xs:
        if x and (not out or out[-1] != x):
            out.append(x)
    return out


def focus_card(s, name, wait=20):
    """Home, then the remote's focus on the Continue Watching card whose name starts with name (by script, so a test never depends on the
    row order, which changes after every play)"""
    s.home()
    # The monthly Kino Wrapped card pops up over Home once (the sandbox's clock decides when): it is put away first, it takes the focus
    _safe(lambda: s.js("() => { const b = [...document.querySelectorAll('button')].find((x) => x.textContent.trim() === 'Not Now'); if (b) b.click(); return !!b; }"))
    _safe(lambda: s.js("""async () => { const j = await (await fetch('/api/wrapped', {headers: {'X-Kino': '1'}, credentials: 'same-origin'})).json();
        if (j && j.popup) await fetch('/api/wrapped/seen', {method: 'POST', headers: {'X-Kino': '1', 'Content-Type': 'application/json'}, credentials: 'same-origin',
          body: JSON.stringify({period: j.popup.period, action: 'dismiss'})}); return !!(j && j.popup); }"""))
    end = time.time() + wait
    while time.time() < end:
        ok = s.js("""(n) => { const sec = [...document.querySelectorAll('section')].find((x) => /Continue Watching/.test(x.getAttribute('aria-label') || x.textContent.slice(0, 60)));
            if (!sec) return false; const c = [...sec.querySelectorAll('[data-cont], [data-play]')].find((x) => (x.getAttribute('aria-label') || x.textContent || '').trim().startsWith(n) || (x.textContent || '').includes(n));
            if (!c) return false; c.scrollIntoView({block: 'center'}); c.focus(); return true; }""", name)
        if ok:
            time.sleep(0.6)
            return s.focused()
        time.sleep(0.5)
    raise AssertionError(f"no Continue Watching card for {name}")


def _browser_back(s, t0, at, rec):
    end = time.time() + 60
    while time.time() < end:
        txt = s.js("() => { const l = document.getElementById('pLoad'); return l && !l.hidden ? l.innerText : '' }") or ""
        if at in txt:
            break
        time.sleep(0.2)
    else:
        return "never reached " + at
    time.sleep(1.5)
    rec["back_pressed_at"] = round(s.now() - t0, 1)
    s.remote.press("Back")
    time.sleep(2.5)
    rec["after_back_focus"] = s.focused().get("text")
    rec["loader_after_back"] = s.js("() => { const l = document.getElementById('pLoad'); return !!(l && !l.hidden) }")
    rec["player_after_back"] = s.js("() => !document.getElementById('player').hidden")
    return "back"


def _browser_repeat(s, sb, rec, n):
    names = ["Night Shift", "Harbor Lights", "Paper Harbor", "Coastline", "The Long Watch"]
    runs = []
    for i in range(n):
        name = names[i % len(names)]
        focus_card(s, name)
        t0 = s.now()
        s.remote.press("Enter", settle=False)
        try:
            got = s.wait_for_playback(2, timeout=60, name=f"repeat-{i}")
            runs.append({"i": i, "card": name, "ok": True, "ttff": round(got["after"] - t0 - 2, 1)})
        except Exception as e:  # noqa: BLE001
            runs.append({"i": i, "card": name, "ok": False, "why": str(e)[:300]})
        s.remote.press("Back")
        time.sleep(2)
    rec.update(outcome="played" if all(r["ok"] for r in runs) else "failed", runs=runs, ttff=max((r.get("ttff") or 0) for r in runs),
               words=[], word_problems=[], appearances=None)
    rec["problems"] = [] if rec["outcome"] == "played" else [f"play {r['i']} ({r['card']}) failed: {r.get('why')}" for r in runs if not r["ok"]]
    return rec


def judge(rec, expect):
    p = list(rec.get("word_problems") or [])
    if rec.get("appearances") not in (None, 0, 1):
        p.append(f"the loading screen came up {rec['appearances']} times")
    if expect == "play":
        if not str(rec["outcome"]).startswith("played"):
            p.append(f"expected to play, got {rec['outcome']}")
        elif rec.get("ttff") is not None and rec["ttff"] > BUDGET_S:
            p.append(f"first picture after {rec['ttff']} s, over the {BUDGET_S} s budget")
    elif expect == "message":
        if rec["outcome"] != "message":
            p.append(f"expected a message with Try Again and Back, got {rec['outcome']}")
        elif not re.search(r"Try Again", rec.get("message") or "") or not re.search(r"Back", rec.get("message") or ""):
            p.append(f"the message has no Try Again and Back: {rec.get('message')!r}")
    elif expect == "back":
        if rec["outcome"] != "back":
            p.append(f"Back case: {rec['outcome']}")
        if rec.get("loader_after_back") or rec.get("player_after_back") or rec.get("native_after_back"):
            p.append("something was still up after Back")
        if IS_TV and not str(rec.get("after_back_focus") or "").startswith(rec["card"]):
            p.append(f"the remote is not back on the card after Back: {rec.get('after_back_focus')!r}")
    return p


# ---------------------------------------------------------------- emulator

EMU = str(HERE / "android" / "emulator.sh")


class Logcat:
    """adb logcat in the background, epoch times: the native player's KinoStart lines, the page's handoff log, activity starts"""

    def __init__(self, path):
        from android.cdp import ADB
        self.path = path
        subprocess.run([ADB, "logcat", "-c"], capture_output=True)
        self.f = open(path, "w")
        self.p = subprocess.Popen([ADB, "logcat", "-v", "epoch", "KinoStart:I", "chromium:I", "ActivityTaskManager:I", "AndroidRuntime:E", "*:S"],
                                  stdout=self.f, stderr=subprocess.DEVNULL)

    def lines(self):
        self.f.flush()
        try:
            return Path(self.path).read_text(errors="ignore").splitlines()
        except OSError:
            return []

    def stop(self):
        with contextlib.suppress(Exception):
            self.p.terminate()
            self.p.wait(5)
        self.f.close()


def native_events(lines, t0):
    """(t, what) for every KinoStart line and the page's handoff log, t in seconds from the press"""
    out = []
    for ln in lines:
        m = re.match(r"\s*(\d+\.\d+)\s+\d+\s+\d+\s+\w\s+(\S+)\s*:\s?(.*)$", ln)
        if not m:
            continue
        t, tag, msg = float(m.group(1)) - t0, m.group(2), m.group(3)
        if tag == "KinoStart":
            mm = re.match(r"t=-?\d+ (.*)$", msg)
            out.append((round(t, 2), "native", mm.group(1) if mm else msg))
        elif "kino handoff" in msg:
            mm = re.search(r'"stage":"([^"]+)"', msg)
            out.append((round(t, 2), "page-log", mm.group(1) if mm else msg[:80]))
        elif tag == "ActivityTaskManager" and "PlayerActivity" in msg and "START" in msg:
            out.append((round(t, 2), "android", "PlayerActivity start"))
        elif tag == "AndroidRuntime":
            out.append((round(t, 2), "crash", msg[:200]))
    return out


class Recorder:
    """The TV screen as a video (screenrecord only writes a frame when the picture changes), turned into 2 frames a second afterwards"""

    def __init__(self, secs):
        from android.cdp import ADB
        self.adb = ADB
        self.t0 = time.time()
        self.p = subprocess.Popen([ADB, "shell", "screenrecord", "--size", "960x540", "--bit-rate", "1500000", "--time-limit", str(int(secs)), "/sdcard/kino-start.mp4"],
                                  stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)

    def stop(self, out):
        subprocess.run([self.adb, "shell", "pkill", "-INT", "screenrecord"], capture_output=True)
        with contextlib.suppress(Exception):
            self.p.wait(10)
        time.sleep(1.0)
        subprocess.run([self.adb, "pull", "/sdcard/kino-start.mp4", str(out)], capture_output=True)
        subprocess.run([self.adb, "shell", "rm", "-f", "/sdcard/kino-start.mp4"], capture_output=True)
        return Path(out).exists()


def frames(mp4, fps=2, w=96, h=54):
    """Grey frames at fps from a screen recording: [(t, bytes)]. A gap in the recording is the screen not changing, the last frame is held"""
    try:
        raw = subprocess.run(["ffmpeg", "-v", "error", "-i", str(mp4), "-vf", f"fps={fps},scale={w}:{h}", "-f", "rawvideo", "-pix_fmt", "gray", "-"],
                             capture_output=True, timeout=120).stdout
    except Exception:  # noqa: BLE001
        return []
    n = w * h
    return [(i / fps, raw[i * n:(i + 1) * n]) for i in range(len(raw) // n)]


def screen_stats(fr):
    """Per frame: mean brightness and how much is going on (a black screen with no words is flat and dark)"""
    out = []
    for t, b in fr:
        if not b:
            continue
        mean = sum(b) / len(b)
        bright = sum(1 for x in b if x > 60) / len(b)
        out.append((t, mean, bright))
    return out


def black_runs(stats, dark=8, words=0.002, end=None):
    """Runs of frames that are black with nothing on them (no words, no logo): (start, length) in seconds. The recording has no frames while
    the screen does not change, so a black last frame lasts until the recording stopped (end)"""
    runs, start, last = [], None, None
    for t, mean, bright in stats:
        black = mean < dark and bright < words
        if black and start is None:
            start = t
        if not black and start is not None:
            runs.append((start, t - start))
            start = None
        last = t
    if start is not None and last is not None:
        runs.append((start, max(last + 0.5, end or 0) - start))
    return runs


def moving_at_end(fr, secs=3):
    """Whether the picture still changes in the last few seconds of the recording (the test video's counter moves every second)"""
    if len(fr) < secs * 2 + 1:
        return False
    a, b = fr[-1][1], fr[-(secs * 2)][1]
    return sum(abs(x - y) for x, y in zip(a, b)) / len(a) > 1.0


def run_emulator_case(case, cache=None, artifacts=None):
    from android.cdp import adb, attach
    from android.play_check import to_home
    cid, card, tb, expect, ex = case
    art = Path(artifacts or HERE / "artifacts") / f"emu-start-{cid}"
    art.mkdir(parents=True, exist_ok=True)
    rec = {"case": cid, "layer": "emulator", "card": card, "torbox": tb}
    with Sandbox(app_port=8282, cache=cache) as sb:
        if sb.ports["app"] != 8282:
            raise RuntimeError("port 8282 is taken, stop the other sandbox first")
        sb.control(torbox=tb, **({"torrentio": ex["torrentio"]} if ex.get("torrentio") else {}))
        subprocess.run([EMU, "reverse", "8282"], check=True, capture_output=True)
        subprocess.run([EMU, "launch"], check=True, capture_output=True)
        time.sleep(4)
        with attach(name=f"emu-start-{cid}", artifacts=art.parent) as s:
            to_home(s)
            if expect == "repeat":
                return _emu_repeat(s, sb, rec, ex["n"], art)
            focus_card(s, card)
            rec["focused_before"] = s.focused().get("text")
            lc = Logcat(art / "logcat.txt")
            rc = Recorder(BUDGET_S + 30)
            time.sleep(1.0)
            t0 = time.time()
            adb("shell", "input", "keyevent", "23")
            if ex.get("double"):
                time.sleep(0.4)
                adb("shell", "input", "keyevent", "23")
            outcome, ttff = None, None
            end = t0 + BUDGET_S + 15
            back_done = False
            page_ev = []
            while time.time() < end:
                # The page's loading screen changes, kept while the page is there (a 2 GB TV lets the page go while the player is open)
                got = _safe(lambda: s.loaders(), None)
                if got and len(got) >= len(page_ev):
                    page_ev = got
                ev = native_events(lc.lines(), t0)
                ff = next((t for t, src, w in ev if src == "native" and w == "first_frame"), None)
                closed = next((w for t, src, w in ev if src == "native" and w.startswith("close")), None)
                if expect == "back" and not back_done:
                    if _emu_at(s, ev, ex["back_at"]):
                        time.sleep(ex.get("back_after", 1.5))
                        rec["back_pressed_at"] = round(time.time() - t0, 1)
                        adb("shell", "input", "keyevent", "4")
                        back_done = True
                        time.sleep(3.5)
                        break
                if ff is not None and expect != "back":
                    ttff = ff
                    time.sleep(5)
                    outcome = "played"
                    break
                msg = _page_message(s)
                if msg:
                    outcome, rec["message"] = "message", msg
                    break
                if closed and not ff and expect != "back":
                    time.sleep(3)
                    msg = _page_message(s)
                    outcome = "message" if msg else f"closed ({closed}) with no message"
                    rec["message"] = msg
                    break
                if any("error_box" in w for t, src, w in ev):
                    outcome = "native error box"
                    break
                # An app from before 5.3 logs nothing (no KinoStart): the player being in front, then gone, is all there is to go by
                if not any(src == "native" for t, src, w in ev):
                    top = _top_is_player()
                    if top:
                        rec["legacy_player_seen"] = True
                    elif rec.get("legacy_player_seen") and expect != "back":
                        time.sleep(4)
                        if not _top_is_player():
                            msg = _page_message(s)
                            loading = _safe(lambda: s.js("() => { const l = document.getElementById('pLoad'); return !!(l && !l.hidden) }"))
                            if msg or not loading:
                                outcome = "message" if msg else "closed with no message"
                                rec["message"] = msg
                                break
                            rec["legacy_player_seen"] = False   # back on the page's loading screen (the next source), keep watching
                time.sleep(0.5)
            if expect == "back":
                outcome = "back" if back_done else "never reached " + ex["back_at"]
                # A 2 GB TV loads the page again after the player: give it time, and the probe has to go in again
                time.sleep(4)
                _safe(lambda: s.install_if_gone())
                rec["after_back_focus"] = _safe(lambda: s.focused().get("text"))
                rec["after_back_active"] = _safe(lambda: s.js("() => { const a = document.activeElement; return a ? a.tagName + ' ' + (a.className || '') + ' ' + (a.textContent || '').slice(0, 60) : null }"))
                rec["native_after_back"] = _top_is_player()
                rec["loader_after_back"] = _safe(lambda: s.js("() => { const l = document.getElementById('pLoad'); return !!(l && !l.hidden) }"))
            outcome = outcome or "timeout"
            stop_t = time.time() - t0
            rc.stop(art / "screen.mp4")
            lc_lines = lc.lines()
            lc.stop()
            ev = native_events(lc_lines, t0)
            fr = frames(art / "screen.mp4")
            # The recording starts about a second before the press
            off = t0 - rc.t0
            st = [(round(t - off, 1), m, b) for t, m, b in screen_stats(fr)]
            runs = [(round(a, 1), round(l, 1)) for a, l in black_runs([x for x in st if x[0] >= 0], end=stop_t)]
            rec["black_runs"] = runs
            rec["moving_at_end"] = moving_at_end(fr) if outcome in ("played", "timeout") else None
            if outcome == "timeout" and rec.get("legacy_player_seen") and rec["moving_at_end"]:
                outcome = "played (old app, seen from the recording)"
            page_snaps = []
            for x in (_safe(lambda: s.loaders(), None) or page_ev):
                if x["wall"] / 1000 >= t0 - 0.3 and x["name"] == "loading-screen" and x["shown"]:
                    page_snaps.append((round(x["wall"] / 1000 - t0, 2), "page", steps_of(x["text"])))
            nat = [(t, "native", steps_of(w[len("loader "):])) for t, src, w in ev if src == "native" and w.startswith("loader ")]
            snaps = sorted(page_snaps + nat, key=lambda x: x[0])
            rec.update(outcome=outcome, ttff=ttff, events=[f"{t:6.1f}s {src} {w}" for t, src, w in ev],
                       page_loaders=[f"{t:6.1f}s page {' | '.join(w)}" for t, _, w in page_snaps],
                       word_problems=check_words(snaps), words=_distinct([f"{x[1]}: " + " | ".join(x[2]) for x in snaps]),
                       fake=[f"{x['t']}s {x['server']} {x['what']} {x.get('result', '')}" for x in sb.fake_log() if x["what"] in ("resolve", "requestdl", "download")][-12:],
                       screen_mean=[f"{t}:{m:.0f}" for t, m, b in st][::2][:200])
            p = judge(rec, expect)
            long_black = [r for r in runs if r[1] > 2.0 and (outcome != "played" or ttff is None or r[0] < ttff)]
            if long_black:
                p.append(f"black screen with nothing on it for more than 2 s: {long_black}")
            if outcome == "played" and not rec["moving_at_end"]:
                p.append("the first frame came but the picture does not move")
            rec["problems"] = p
            (art / "result.json").write_text(json.dumps(rec, indent=1, default=str))
            adb("shell", "input", "keyevent", "4", check=False)
            time.sleep(1)
            return rec


def _safe(f, default=None):
    try:
        return f()
    except Exception:  # noqa: BLE001
        return default


def _page_message(s):
    return _safe(lambda: s.js("() => { const m = document.getElementById('pMsg'); const p = document.getElementById('player'); return m && !m.hidden && p && !p.hidden ? m.innerText : '' }"), "") or ""


def _top_is_player():
    from android.cdp import native_player_open
    return _safe(native_player_open, None)


def _emu_at(s, ev, at):
    """Whether the start has reached the step 'at' (on the page or in the native player)"""
    for t, src, w in ev:
        if src == "native" and w.startswith("loader ") and at in w:
            return True
    txt = _safe(lambda: s.js("() => { const l = document.getElementById('pLoad'); return l && !l.hidden ? l.innerText : '' }"), "") or ""
    return at in txt and at != "Starting"


def _emu_repeat(s, sb, rec, n, art):
    from android.cdp import adb
    names = ["Night Shift", "Harbor Lights", "Paper Harbor", "Coastline", "The Long Watch"]
    runs = []
    lc = Logcat(art / "logcat.txt")
    for i in range(n):
        name = names[i % len(names)]
        _safe(lambda: focus_card(s, name))
        before = len(native_events(lc.lines(), 0))
        t0 = time.time()
        adb("shell", "input", "keyevent", "23")
        ok, why = False, "timeout"
        while time.time() - t0 < 90:
            ev = native_events(lc.lines(), t0)[before:]
            if any(w == "first_frame" for t, src, w in ev if src == "native"):
                ok, why = True, ""
                break
            if any(w.startswith("close") for t, src, w in ev if src == "native") or _page_message(s):
                why = _page_message(s) or "closed"
                break
            time.sleep(0.5)
        ff = next((t for t, src, w in native_events(lc.lines(), t0)[before:] if w == "first_frame"), None)
        runs.append({"i": i, "card": name, "ok": ok, "ttff": ff, "why": why})
        time.sleep(4)
        adb("shell", "input", "keyevent", "4")
        time.sleep(5)
        # A low memory TV reloads the page after the player: attach again if the page went
        with contextlib.suppress(Exception):
            s.install_if_gone()
    lc.stop()
    rec.update(outcome="played" if all(r["ok"] for r in runs) else "failed", runs=runs, ttff=max((r["ttff"] or 0) for r in runs),
               words=[], word_problems=[], appearances=None)
    rec["problems"] = [] if rec["outcome"] == "played" else [f"play {r['i']} ({r['card']}) failed: {r['why']}" for r in runs if not r["ok"]]
    (art / "result.json").write_text(json.dumps(rec, indent=1, default=str))
    return rec


# ---------------------------------------------------------------- the table

def table(results):
    rows = [("case", "layer", "result", "first frame", "loaders seen (words, in order)", "problems")]
    for r in results:
        words = " -> ".join(r.get("words") or [])[:150]
        rows.append((r["case"], r["layer"], r.get("outcome", "?"), f"{r['ttff']} s" if r.get("ttff") is not None else "-", words or "-",
                     "OK" if not r.get("problems") else "; ".join(r["problems"])[:160]))
    wid = [max(len(str(x[i])) for x in rows) for i in range(4)]
    out = []
    for x in rows:
        out.append("  ".join(str(x[i]).ljust(wid[i]) for i in range(4)) + "  " + x[4] + ("" if x[5] in ("OK", "problems") else "\n" + " " * 4 + "PROBLEM: " + x[5]) + ("  " + x[5] if x[5] in ("OK", "problems") else ""))
    return "\n".join(out)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--browser", action="store_true")
    ap.add_argument("--emulator", action="store_true")
    ap.add_argument("-k", action="append", default=[], help="only cases whose id contains this (repeatable)")
    ap.add_argument("--out", default=None)
    a = ap.parse_args()
    cases = [c for c in CASES if not a.k or any(k in c[0] for k in a.k)]
    run = time.strftime("%Y%m%d-%H%M%S")
    art = Path(a.out or HERE / "artifacts" / f"start-matrix-{run}")
    art.mkdir(parents=True, exist_ok=True)
    cache = os.environ.get("KINO_SANDBOX_CACHE") or tempfile.mkdtemp(prefix="kino-sandbox-cache-")
    results = []
    if a.browser:
        from tv.harness import browser
        with browser() as br:
            for c in cases:
                try:
                    r = run_browser_case(c, br, cache=cache, artifacts=art)
                except Exception as e:  # noqa: BLE001
                    r = {"case": c[0], "layer": "browser", "outcome": "harness error", "problems": [f"{type(e).__name__}: {e}"[:400]]}
                results.append(r)
                print(f"browser  {c[0]:22} {r.get('outcome')!s:28} {'OK' if not r.get('problems') else r['problems']}", flush=True)
                (art / "start-matrix-browser.json").write_text(json.dumps([x for x in results if x["layer"] == "browser"], indent=1, default=str))
    if a.emulator:
        for c in cases:
            try:
                r = run_emulator_case(c, cache=cache, artifacts=art)
            except Exception as e:  # noqa: BLE001
                r = {"case": c[0], "layer": "emulator", "outcome": "harness error", "problems": [f"{type(e).__name__}: {e}"[:400]]}
            results.append(r)
            print(f"emulator {c[0]:22} {r.get('outcome')!s:28} {'OK' if not r.get('problems') else r['problems']}", flush=True)
            (art / "start-matrix-emulator.json").write_text(json.dumps([x for x in results if x["layer"] == "emulator"], indent=1, default=str))
    print()
    print(table(results))
    print(f"\nartifacts: {art}")
    sys.exit(1 if any(r.get("problems") for r in results) else 0)


if __name__ == "__main__":
    main()
