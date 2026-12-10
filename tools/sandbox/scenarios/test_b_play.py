"""(b) Play from Continue Watching (resume and Next episode) with each fake TorBox behaviour. Wanted: ONE loading screen that comes up once,
then the video plays (or, when the file can never be had, a clear message instead of a stuck loader). Reported on the TV: a loader, then a
different loader with other words, then it stalls without playing.

This runs in the browser harness (web player). On the real app the video goes to the native player: android/play_check.py does the same
presses on the emulator. Each case gets a fresh sandbox, Kino remembers sources and links for minutes"""
import os

import pytest

from helpers import CW, loader_story, to_cw_card
from start_matrix import focus_card
from tv.harness import PlaybackStalled, open_screen

SCREEN = os.environ.get("KINO_SANDBOX_SCREEN", "tv")   # tv, tv1080, iphone, ipad, laptop, desktop (screen_matrix.sh runs them all)

CASES = [
    # (id, card, torbox behaviour, can it play at all)
    ("next-ep-instant", 0, {"mode": "instant"}, True),
    ("next-ep-slow12", 0, {"mode": "slow", "seconds": 12}, True),
    ("next-ep-fail-once", 0, {"mode": "fail_once"}, True),
    ("next-ep-429-twice", 0, {"mode": "rate_limited", "seconds": 5, "fails": 2}, True),
    ("next-ep-never-ready", 0, {"mode": "never_ready"}, False),
    ("resume-instant", 1, {"mode": "instant"}, True),
    ("resume-slow20", 1, {"mode": "slow", "seconds": 20}, True),
    ("long-ep-deep-resume", 4, {"mode": "instant"}, True),
    ("long-list-next-ep-S7E13", 7, {"mode": "instant"}, True),
]


@pytest.mark.parametrize("cid,card,tb,playable", CASES, ids=[c[0] for c in CASES])
def test_play_from_continue_watching(fresh_sandbox, br, record, cid, card, tb, playable):
    sb = fresh_sandbox
    sb.control(torbox=tb)
    with open_screen(sb.url, SCREEN, br=br, name=f"b-play-{cid}-{SCREEN}", weak=True) as s:
        # A remote walks to the card, a pointer (phone, tablet, computer) goes straight to it (the card is pressed with Enter on its focus, like a tap)
        f = to_cw_card(s, card) if SCREEN in ("tv", "tv1080") else focus_card(s, CW[card])
        assert f["text"].startswith(CW[card]), f["text"]
        t0 = s.now()
        s.remote.press("Enter", settle=False)
        played, err = None, None
        try:
            played = s.wait_for_playback(3, timeout=75, name="play")
        except PlaybackStalled as e:
            err = str(e)
        story = loader_story(s, t0)
        msg = next((x["text"] for x in reversed(s.loaders()) if x["name"] == "player-message" and x["shown"]), None)
        fake = [x for x in sb.fake_log() if x["server"] in ("torbox", "torrentio") and x["what"] in ("resolve", "requestdl", "download")]
        record.update(card=f["text"], torbox=tb, played=played, loader=story, message=msg,
                      timeline=s.loader_timeline(t0), fake_calls=[f"{x['t']}s {x['server']} {x['what']} {x.get('result', '')}" for x in fake][-15:],
                      screenshot=s.screenshot("end"))
        if err:
            record["stall"] = err[:1500]
        others = [n for n in story["names"] if n != "loading-screen"]
        if playable:
            assert played, f"didn't play:\n{err}"
            assert story["loading_screen_appearances"] <= 1 and not others, f"more than one loader: {story}"
        else:
            # Nothing can play: the wanted end is a clear message, never a loader left up
            assert msg, f"no message after a source that can never be ready, loaders: {story}"
            assert story["loading_screen_appearances"] <= 1, f"the loading screen came back: {story}"
