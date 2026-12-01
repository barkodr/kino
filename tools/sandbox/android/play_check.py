"""Presses Play on a Continue Watching card in the REAL Android app (emulator) and records what happens, with a fake TorBox behaviour.

    python tools/sandbox/android/play_check.py --card 1 --torbox '{"mode": "slow", "seconds": 20}' --secs 60

Needs: a running sandbox on port 8282 (run.sh, its info is read from $TMPDIR/kino-sandbox-current.json), the emulator with the sandbox
app open (emulator.sh start, reverse 8282, install, launch) and a profile picked. Prints a timeline of: the page's loading screen (over CDP,
while the page is reachable), whether the native player is in front, and the words on the native screens (uiautomator). Screenshots and
a JSON report go to tools/sandbox/artifacts/<name>/. Two screenshots at the end say if the picture still moves.
Kino remembers where a source led for 10 minutes and the Continue Watching order changes after a play, so restart run.sh between runs.
"""
import argparse
import json
import sys
import tempfile
import time
from pathlib import Path

import httpx

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from android.cdp import attach, frames_moving, logcat_since, native_player_open, native_texts, screencap  # noqa: E402


def to_home(s):
    """Home with a profile open. Picks the first profile when Who's Watching is up"""
    s.page.evaluate("location.hash = '#/home'")
    time.sleep(2)
    s.install_if_gone()
    if s.js("() => !!document.querySelector('.who-tile')"):
        s.remote.press("Enter")
        time.sleep(3)
        s.install_if_gone()
    # The monthly Kino Wrapped offer takes the remote over Home once, it is put away first
    sys.path.insert(0, str(Path(__file__).resolve().parent.parent / "scenarios"))
    from helpers import dismiss_wrapped
    dismiss_wrapped(s)
    time.sleep(1)


def wall_timeline(s, since):
    """The page's loader changes since a wall clock time (the probe's own clock starts again when the page loads, a 2 GB TV reloads it)"""
    out = []
    for x in s.loaders():
        if x["wall"] / 1000 < since - 0.3 or x["name"] == "toast" and not x["shown"]:
            continue
        out.append(f"{x['wall'] / 1000 - since:7.2f}s {x['name']:15} {'SHOW' if x['shown'] else 'hide'} {x['text'] or ''}")
    return out


def watch_play(s, card, secs, say=print):
    """From Home: down to Continue Watching, right to card, OK, then samples the device every second for secs"""
    to_home(s)
    for _ in range(6):
        if (s.focused().get("shelf") or "").startswith("Continue Watching"):
            break
        s.remote.press("Down")
    for _ in range(card):
        s.remote.press("Right")
    name = s.focused().get("text")
    say(f"pressing OK on: {name}")
    t0 = time.time()
    s.remote.press("Enter", settle=False)
    page_t0 = time.time()
    rows, shots = [], []
    while time.time() - t0 < secs:
        row = {"t": round(time.time() - t0, 1), "native": native_player_open()}
        try:
            tl = wall_timeline(s, page_t0)
            row["page_last"] = tl[-1].strip() if tl else ""
        except Exception as e:  # noqa: BLE001
            row["page_last"] = f"(page not reachable: {type(e).__name__})"
        row["native_texts"] = native_texts()
        rows.append(row)
        say(f"{row['t']:6.1f}s native={row['native']!s:5} page: {row['page_last'][:90]!s:90} screen: {' | '.join(row['native_texts'])[:110]}")
        if len(rows) % 4 == 1:
            shots.append(screencap(s.dir / f"t{int(row['t']):03d}.png"))
        time.sleep(1.0)
    moving = frames_moving(s.dir / "end-a.png", s.dir / "end-b.png")
    try:
        timeline = wall_timeline(s, page_t0)
    except Exception:  # noqa: BLE001
        timeline = []
    # The distinct things the screen said, in order (a new set of words on a loader is what a viewer sees as another loader)
    said = []
    for r in rows:
        w = " | ".join(r["native_texts"][:3])
        if w and (not said or said[-1] != w):
            said.append(w)
    return {"card": name, "rows": rows, "screen_said": said, "page_loader_timeline": timeline, "video_moving_at_end": moving,
            "ended_on_home": bool(rows and not rows[-1]["native"] and any("Continue Watching" in t or "Home" in t for t in rows[-1]["native_texts"])),
            "screenshots": shots + [str(s.dir / "end-a.png"), str(s.dir / "end-b.png")], "logcat_tail": logcat_since(lines=300)[-20000:]}


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--card", type=int, default=0, help="which Continue Watching card, 0 is the first")
    ap.add_argument("--torbox", default='{"mode": "instant"}', help="fake TorBox behaviour (JSON), see the README")
    ap.add_argument("--secs", type=float, default=60, help="how long to watch after pressing OK")
    ap.add_argument("--name", default=None)
    a = ap.parse_args()
    info = json.loads(Path(tempfile.gettempdir(), "kino-sandbox-current.json").read_text())
    tb = json.loads(a.torbox)
    httpx.post(info["fakes"]["torbox"] + "/_control", json={"torbox": tb}, timeout=10).raise_for_status()
    with attach(name=a.name or f"emu-play-card{a.card}-{tb.get('mode')}") as s:
        rep = watch_play(s, a.card, a.secs, say=lambda x: print(x, flush=True))
        rep["torbox"] = tb
        try:
            rep["fake_log"] = httpx.get(info["fakes"]["torbox"] + "/_control", timeout=10).json()["log"][-60:]
        except Exception:  # noqa: BLE001
            pass
        p = s.save_report("report", rep)
        print("screen said, in order:\n  " + "\n  ".join(rep["screen_said"]))
        print(f"video moving at the end: {rep['video_moving_at_end']}, ended back on Home: {rep['ended_on_home']}\nreport: {p}")


if __name__ == "__main__":
    main()
