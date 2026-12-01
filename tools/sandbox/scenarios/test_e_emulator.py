"""(a) and (b) again, on the REAL Android app in the Google TV emulator. Skipped unless KINO_SANDBOX_EMULATOR=1.

Before: tools/sandbox/android/emulator.sh start, then build_apk.sh and emulator.sh install <apk> once. Port 8282 must be free (each case
starts its own sandbox there, the app on the device is built for 127.0.0.1:8282 and reaches the Mac through adb reverse).
The browser harness can't see the native player, so here playback is judged from the device: is the player in front, what do its screens
say (uiautomator), does the picture still move at the end (two screenshots)"""
import os
import subprocess
import time
from pathlib import Path

import pytest


pytestmark = pytest.mark.skipif(os.environ.get("KINO_SANDBOX_EMULATOR") != "1", reason="emulator scenarios: set KINO_SANDBOX_EMULATOR=1")

EMU = str(Path(__file__).resolve().parent.parent / "android" / "emulator.sh")


@pytest.fixture
def device_app(video_cache):
    from launcher import Sandbox
    with Sandbox(app_port=8282, cache=video_cache) as sb:
        if sb.ports["app"] != 8282:
            raise RuntimeError("port 8282 is taken, stop the other sandbox first")
        subprocess.run([EMU, "reverse", "8282"], check=True, capture_output=True)
        subprocess.run([EMU, "launch"], check=True, capture_output=True)
        time.sleep(5)
        yield sb


@pytest.mark.parametrize("row,below", [("New Episodes", "Continue Watching"), ("Continue Watching", "Top Picks")], ids=["new-episodes", "continue"])
def test_emulator_down_from_big_row(device_app, record, row, below):
    from android.cdp import attach
    from android.play_check import to_home
    from helpers import to_row_card
    with attach(name=f"e-emulator-down-{row.replace(' ', '-')}") as s:
        to_home(s)
        to_row_card(s, row)
        record["start"] = s.summarize({"key": None, "focus": s.focused()})
        record["card_rect"] = s.focused()["rect"]
        steps = s.walk(["Down"], name="down-once", shots=True)
        f = steps[-1]["focus"]
        record.update(walk=[s.summarize(x) for x in steps], screenshot=s.screencap("after-down"))
        assert (f["shelf"] or "").startswith(below) and f["vis"]["fully_visible"], s.summarize(steps[-1])


CASES = [("next-ep-instant", 0, {"mode": "instant"}), ("resume-slow20", 1, {"mode": "slow", "seconds": 20}),
         ("next-ep-never-ready", 0, {"mode": "never_ready"})]


@pytest.mark.parametrize("cid,card,tb", CASES, ids=[c[0] for c in CASES])
def test_emulator_play(device_app, record, cid, card, tb):
    from android.cdp import attach
    from android.play_check import watch_play
    device_app.control(torbox=tb)
    with attach(name=f"e-emulator-play-{cid}") as s:
        rep = watch_play(s, card, 50, say=lambda x: None)
    record.update({k: rep[k] for k in ("card", "screen_said", "video_moving_at_end", "ended_on_home", "screenshots")})
    record["torbox"] = tb
    subprocess.run([EMU, "key", "Back"], capture_output=True)
    # Since app 5.3 a start that fails is told on the page (its message box over the page, which uiautomator sees with the page's words around it)
    page_msg = [x for x in rep["page_loader_timeline"] if "player-message" in x and "SHOW" in x]
    record["page_message"] = page_msg
    assert not rep["ended_on_home"] or page_msg, f"the player closed back to Home without playing, the screen said: {rep['screen_said']}"
    gave_up = [x for x in rep["screen_said"] + page_msg if "won't play" in x or "didn't start" in x]
    if tb["mode"] == "never_ready":
        assert gave_up, rep["screen_said"]
    else:
        # The words come first: the picture can look like it moves behind an error screen
        assert not gave_up, f"the player gave up on a source that does play (the web player plays it), the screen said: {rep['screen_said']}"
        assert rep["video_moving_at_end"], f"no moving picture after 50 s, the screen said: {rep['screen_said']}"
